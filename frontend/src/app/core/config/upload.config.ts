/** Job photo limits. They mirror the backend (5 MB; jpeg, png, webp) so users get an instant answer. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
/** For <input type="file" accept>. */
export const PHOTO_ACCEPT = ALLOWED_PHOTO_TYPES.join(',');
