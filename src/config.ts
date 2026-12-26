/**
 * =============================================================================
 * STUDYLOOP CONFIGURATION — FIREBASE (FREE TIER) & CLOUDINARY UNSIGNED PRESET
 * =============================================================================
 *
 * 1. Firebase Configuration:
 *    Automatically loaded from `/firebase-applet-config.json` (provisioned for
 *    Auth + Cloud Firestore free tier — NO Firebase Storage used).
 *    To use your own Firebase project manually, replace values in
 *    `firebase-applet-config.json` or paste your web app config below.
 *
 * 2. Cloudinary Configuration (ALL Image Uploads & Delivery):
 *    Recommended (Signed Upload — keeps your API Secret strictly on the server):
 *    Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`
 *    in the Secrets panel (or `.env`). The backend `/api/cloudinary/sign` route
 *    signs every upload for verified users automatically.
 *
 *    Optional Fallback (Unsigned Upload Preset):
 *    Set `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET`
 *    only if not using server-side signed uploads.
 */

import appletFirebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_CONFIG = {
  apiKey: appletFirebaseConfig.apiKey,
  authDomain: appletFirebaseConfig.authDomain,
  projectId: appletFirebaseConfig.projectId,
  messagingSenderId: appletFirebaseConfig.messagingSenderId,
  appId: appletFirebaseConfig.appId,
  // Required for Firestore Enterprise / named database provisioned in AI Studio
  firestoreDatabaseId: appletFirebaseConfig.firestoreDatabaseId || '(default)',
};

export const CLOUDINARY_DEFAULT_CONFIG = {
  // Cloudinary Cloud Name (public identifier)
  cloudName: (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined) || 'bh977wli',
  // Cloudinary Unsigned Upload Preset name (public identifier — Signing Mode: Unsigned)
  uploadPreset: (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined) || 'bh977wli',
};

export const CLOUDINARY_FOLDERS = {
  profiles: 'student_profiles',
  covers: 'student_covers',
  posts: 'student_posts',
  chat: 'student_chat',
  stories: 'student_stories',
} as const;

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB max
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

// Bootstrapped admin email (enforced in Firestore rules with email_verified == true)
export const BOOTSTRAPPED_ADMIN_EMAIL = 'nxvsms@gmail.com';

// Bundled local visual assets (generated via generate_image)
export const APP_ASSETS = {
  heroStudy: '/src/assets/images/hero_study_collab_1798186363632.jpg',
  defaultCover: '/src/assets/images/cover_default_academic_1798186362227.jpg',
  samplePhysics: '/src/assets/images/sample_problem_physics_1798186363701.jpg',
  sampleMath: '/src/assets/images/sample_problem_math_1798186363010.jpg',
} as const;

export function getActiveCloudinaryConfig(): { cloudName: string; uploadPreset: string; isConfigured: boolean } {
  const cloudName = CLOUDINARY_DEFAULT_CONFIG.cloudName.trim();
  const uploadPreset = CLOUDINARY_DEFAULT_CONFIG.uploadPreset.trim();
  const isConfigured =
    Boolean(cloudName) &&
    Boolean(uploadPreset) &&
    !cloudName.startsWith('YOUR_') &&
    !cloudName.startsWith('MY_') &&
    !uploadPreset.startsWith('YOUR_') &&
    !uploadPreset.startsWith('MY_');
  return { cloudName, uploadPreset, isConfigured };
}

