import {
  ALLOWED_IMAGE_TYPES,
  CLOUDINARY_FOLDERS,
  MAX_IMAGE_SIZE_BYTES,
  getActiveCloudinaryConfig,
} from '../config';
import { auth } from './firebase';

export type CloudinaryFolderKey = keyof typeof CLOUDINARY_FOLDERS;
export type CloudinaryPresetSize = 'avatar' | 'cover' | 'feed' | 'thumb' | 'lightbox';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
}

interface SignedUploadPayload {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
}

/**
 * Validates file type (JPG, PNG, WebP) and max size (5 MB).
 */
export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    return 'Only JPG, PNG, and WebP images are allowed.';
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return `Image must be under 5 MB (selected file is ${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  }
  return null;
}

/**
 * Compresses and resizes an image client-side before uploading to Cloudinary
 * so students on slow connections save bandwidth and stay inside free-tier limits.
 */
async function compressImage(
  file: File,
  maxDimension: number,
  quality = 0.82
): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outputType = file.type === 'image/png' && file.size < 400_000 ? 'image/png' : 'image/webp';
      canvas.toBlob(
        (blob) => {
          resolve(blob || file);
        },
        outputType,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

let cachedSignedMode: boolean | null = null;

async function isServerSignedMode(): Promise<boolean> {
  if (cachedSignedMode !== null) return cachedSignedMode;
  try {
    const res = await fetch('/api/cloudinary/status');
    if (!res.ok) {
      cachedSignedMode = false;
      return false;
    }
    const data = (await res.json()) as { mode?: string };
    cachedSignedMode = data.mode === 'signed';
    return cachedSignedMode;
  } catch {
    cachedSignedMode = false;
    return false;
  }
}

async function requestSignedUpload(folderKey: CloudinaryFolderKey): Promise<SignedUploadPayload | null> {
  const signedEnabled = await isServerSignedMode();
  if (!signedEnabled) {
    return null;
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to upload images.');
  }
  const idToken = await user.getIdToken();
  const response = await fetch('/api/cloudinary/sign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ folder: folderKey }),
  });

  if (response.status === 503 || response.status === 404) {
    cachedSignedMode = false;
    return null;
  }

  const data = (await response.json().catch(() => ({}))) as Partial<SignedUploadPayload> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || 'Could not authorize image upload.');
  }
  if (!data.cloudName || !data.apiKey || !data.signature || !data.timestamp || !data.folder) {
    throw new Error('Unexpected signature response from server.');
  }
  return {
    cloudName: data.cloudName,
    apiKey: data.apiKey,
    timestamp: data.timestamp,
    signature: data.signature,
    folder: data.folder,
    allowedFormats: data.allowedFormats || 'jpg,jpeg,png,webp',
  };
}

/**
 * Uploads an image directly to Cloudinary using a server-signed signature
 * (keeps CLOUDINARY_API_SECRET strictly on the backend), falling back to an
 * unsigned upload preset only if server secrets are not configured.
 */
export async function uploadImageToCloudinary(
  file: File,
  folderKey: CloudinaryFolderKey,
  onProgress?: (percent: number) => void
): Promise<CloudinaryUploadResult> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const signed = await requestSignedUpload(folderKey);
  const unsignedFallback = !signed ? getActiveCloudinaryConfig() : null;

  if (!signed && (!unsignedFallback || !unsignedFallback.isConfigured)) {
    throw new Error('Image upload service is not configured yet. Please contact the site administrator.');
  }

  const maxDim =
    folderKey === 'profiles' ? 600 : folderKey === 'covers' ? 1600 : folderKey === 'chat' ? 1200 : 1440;
  const compressed = await compressImage(file, maxDim, folderKey === 'posts' ? 0.85 : 0.82);

  const formData = new FormData();
  formData.append('file', compressed, file.name.replace(/\.[^.]+$/, '') + '.webp');

  let cloudName = '';
  if (signed) {
    cloudName = signed.cloudName;
    formData.append('api_key', signed.apiKey);
    formData.append('timestamp', String(signed.timestamp));
    formData.append('signature', signed.signature);
    formData.append('folder', signed.folder);
    formData.append('allowed_formats', signed.allowedFormats);
  } else if (unsignedFallback) {
    cloudName = unsignedFallback.cloudName;
    formData.append('upload_preset', unsignedFallback.uploadPreset);
    formData.append('folder', CLOUDINARY_FOLDERS[folderKey]);
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText) as {
            secure_url: string;
            public_id: string;
            width: number;
            height: number;
            bytes: number;
          };
          resolve({
            secureUrl: res.secure_url,
            publicId: res.public_id,
            width: res.width,
            height: res.height,
            bytes: res.bytes,
          });
        } catch {
          reject(new Error('Unexpected response from Cloudinary.'));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText) as { error?: { message?: string } };
          reject(new Error(err.error?.message || `Cloudinary upload failed (HTTP ${xhr.status}).`));
        } catch {
          reject(new Error(`Cloudinary upload failed (HTTP ${xhr.status}).`));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading image to Cloudinary.'));
    };

    xhr.send(formData);
  });
}

/**
 * Applies Cloudinary delivery transformations (`q_auto,f_auto`, resizing/cropping)
 * automatically for Cloudinary URLs. Leaves local asset paths untouched.
 */
export function getCloudinaryUrl(url: string | undefined | null, preset: CloudinaryPresetSize): string {
  if (!url) return '';
  if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) {
    return url;
  }
  const transformMap: Record<CloudinaryPresetSize, string> = {
    avatar: 'q_auto,f_auto,w_200,h_200,c_fill,g_face',
    cover: 'q_auto,f_auto,w_1400,h_420,c_fill',
    feed: 'q_auto,f_auto,w_1080,c_limit',
    thumb: 'q_auto,f_auto,w_320,h_240,c_fill',
    lightbox: 'q_auto,f_auto,w_1920,c_limit',
  };
  const transform = transformMap[preset];
  return url.replace('/upload/', `/upload/${transform}/`);
}
