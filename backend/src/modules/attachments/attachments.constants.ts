/** Largest accepted upload: 5 MB. */
export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;

/** The image types a job photo may have. The key is the real (detected) type. */
export const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

export type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES;

export const DEFAULT_UPLOAD_DIR = 'uploads';
