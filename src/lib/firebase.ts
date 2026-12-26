import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { FIREBASE_CONFIG } from '../config';

const app = initializeApp(FIREBASE_CONFIG);

// CRITICAL: pass named database ID explicitly so AI Studio Enterprise Firestore connects reliably
export const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on nonexistent /test/connection is expected with default-deny rules
    return true;
  }
}

/**
 * Ensures the Firebase Auth ID token sent to Firestore has the latest
 * `email_verified` claim (prevents stale unverified JWT errors right after
 * clicking the verification email link).
 */
export async function ensureFreshVerifiedToken(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    const cached = await user.getIdTokenResult(false);
    if (cached.claims.email_verified === true) return true;
    await user.reload();
    const refreshed = await user.getIdTokenResult(true);
    return refreshed.claims.email_verified === true;
  } catch {
    return Boolean(user.emailVerified);
  }
}

export function getFriendlyErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback;
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('permission-denied') || parsed.error.includes('Missing or insufficient permissions')) {
        return 'Permission denied. Please ensure your email is verified and your account is active.';
      }
      if (parsed.error.includes('Quota exceeded')) {
        return 'Daily Firestore free-tier quota exceeded. It resets at midnight Pacific time.';
      }
      return parsed.error;
    }
  } catch {
    // not JSON
  }
  if (raw.includes('auth/email-already-in-use')) return 'An account with this email already exists.';
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Invalid email or password. Please check your credentials.';
  }
  if (raw.includes('auth/weak-password')) return 'Password must be at least 6 characters.';
  if (raw.includes('auth/too-many-requests')) return 'Too many attempts. Please wait a moment and try again.';
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in your Firebase Console. See the Setup Guide for step-by-step instructions.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Permission denied. Verify your email address to unlock this action.';
  }
  return raw.length < 180 ? raw : fallback;
}
