/**
 * Where the E2E runs.
 */

/**
 * The app. Opened on localhost: redirect_uri is made from the origin of the request, and a browser
 * accepts Secure cookies over http on localhost only.
 */
export const APP_PORT = 8788
export const APP_ORIGIN = `http://localhost:${APP_PORT}`

/** The fake GitHub / Google. Another site (127.0.0.1) than the app (localhost), like the real ones. */
export const PROVIDER_PORT = 8789
export const PROVIDER_ORIGIN = `http://127.0.0.1:${PROVIDER_PORT}`
