import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const FOLDER_MAP: Record<string, string> = {
  profiles: 'student_profiles',
  covers: 'student_covers',
  posts: 'student_posts',
  chat: 'student_chat',
  stories: 'student_stories',
};

const ALLOWED_FORMATS = 'jpg,jpeg,png,webp';

function isConfiguredValue(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  return !upper.startsWith('YOUR_') && !upper.startsWith('MY_');
}

function getCloudinaryServerConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (isConfiguredValue(cloudName) && isConfiguredValue(apiKey) && isConfiguredValue(apiSecret)) {
    return { cloudName, apiKey, apiSecret };
  }
  return null;
}

function getFirebaseWebApiKey(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: unknown };
    return typeof parsed.apiKey === 'string' && parsed.apiKey.trim() ? parsed.apiKey.trim() : null;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; emailVerified: boolean } | null> {
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey || !idToken) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || user.disabled) return null;
    return {
      uid: user.localId,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/cloudinary/status', (_req: Request, res: Response) => {
    const signedReady = Boolean(getCloudinaryServerConfig());
    const unsignedReady =
      isConfiguredValue(process.env.VITE_CLOUDINARY_CLOUD_NAME) &&
      isConfiguredValue(process.env.VITE_CLOUDINARY_UPLOAD_PRESET);
    res.json({
      configured: signedReady || unsignedReady,
      mode: signedReady ? 'signed' : unsignedReady ? 'unsigned' : 'unconfigured',
    });
  });

  app.post('/api/cloudinary/sign', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const idToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (!idToken) {
      res.status(401).json({ error: 'Authentication required to upload images.' });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(idToken);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
      return;
    }
    if (!verifiedUser.emailVerified) {
      res.status(403).json({ error: 'Please verify your email address before uploading images.' });
      return;
    }

    const rawFolder = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    const folder = Object.prototype.hasOwnProperty.call(FOLDER_MAP, rawFolder)
      ? FOLDER_MAP[rawFolder]
      : '';
    if (!folder) {
      res.status(400).json({ error: 'Invalid upload category.' });
      return;
    }

    const cfg = getCloudinaryServerConfig();
    if (!cfg) {
      res.status(503).json({
        error:
          'Image upload service is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Secrets.',
      });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000);
    // Cloudinary requires signed parameters sorted alphabetically, followed directly by api_secret
    const paramsToSign = `allowed_formats=${ALLOWED_FORMATS}&folder=${folder}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash('sha1')
      .update(`${paramsToSign}${cfg.apiSecret}`)
      .digest('hex');

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      timestamp,
      signature,
      folder,
      allowedFormats: ALLOWED_FORMATS,
    });
  });

  if (!IS_PRODUCTION) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexHtml = path.resolve(distDir, 'index.html');
      if (!indexHtml.startsWith(distDir + path.sep)) {
        res.status(403).end();
        return;
      }
      res.sendFile(indexHtml);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyLoop server listening on port ${PORT}`);
  });
}

void startServer();
