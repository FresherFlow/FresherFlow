/**
 * Build-time public configuration for the app.
 *
 * Expo replaces `process.env.EXPO_PUBLIC_*` with a literal at bundle time, so
 * these must stay member expressions on `process.env` — a dynamic lookup or a
 * runtime env proxy returns `undefined` in the shipped bundle. That is why this
 * module exists: it is the one place that touches those names, and screens
 * import the constants instead of repeating the string.
 */

/** API origin the app talks to. */
export const EXPO_API_URL = process.env.EXPO_PUBLIC_API_URL;

/** CDN origin, when the build points at a non-default one. */
export const EXPO_CDN_URL = process.env.EXPO_PUBLIC_CDN_URL;

/** "true" makes a local build fetch feed objects from the local CDN proxy. */
export const EXPO_USE_LOCAL_CDN = process.env.EXPO_PUBLIC_USE_LOCAL_CDN;

/** development | staging | production, used for Firebase and OTA channels. */
export const EXPO_APP_ENV = process.env.EXPO_PUBLIC_APP_ENV;

/** Firebase Realtime Database URL for crash/analytics logging. */
export const EXPO_FIREBASE_RTDB_URL = process.env.EXPO_PUBLIC_FIREBASE_RTDB_URL;

/** Public site origin, for links opened outside the app. */
export const EXPO_SITE_URL = process.env.EXPO_PUBLIC_SITE_URL;

/** Comma-separated URL prefixes the app should claim as deep links. */
export const EXPO_LINKING_PREFIXES = process.env.EXPO_PUBLIC_LINKING_PREFIXES;

/** Crash reporter environment: explicit app env, else development. */
export const APP_ENVIRONMENT = EXPO_APP_ENV || 'development';

/** True when this build is the staging build. */
export const IS_STAGING = EXPO_APP_ENV === 'staging';
