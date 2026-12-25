/**
 * The admin session lives in httpOnly cookies: the API's access token, its refresh token, when the
 * access token expires, and when the console was last used. Only the server reads them; `proxy.ts` refreshes the access
 * token before it lapses, and sign-in / sign-out set and clear them.
 */
export const ACCESS_COOKIE = "castly_admin_access"
export const REFRESH_COOKIE = "castly_admin_refresh"
export const EXPIRES_COOKIE = "castly_admin_expires"
export const SEEN_COOKIE = "castly_admin_seen"
export const SESSION_COOKIES = [ACCESS_COOKIE, REFRESH_COOKIE, EXPIRES_COOKIE, SEEN_COOKIE]

/** Refresh this long before the access token expires, so a request never carries a dead one. */
export const REFRESH_LEEWAY_SECONDS = 60

/** How long the console can go unused before the admin signs in again. */
const IDLE_SECONDS = 12 * 3600

/**
 * The API refuses admin calls this long after sign-in (`ADMIN_SESSION_DAYS` there), so the
 * cookies needn't outlive it.
 */
const SESSION_DAYS = 7

type Session = { accessToken: string; refreshToken: string; expiresIn: number }

const base = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
}

/** Name, value and options for each session cookie, ready for `cookies().set`. */
export function sessionCookies(session: Session, now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + session.expiresIn
  return [
    { name: ACCESS_COOKIE, value: session.accessToken, options: { ...base, maxAge: session.expiresIn } },
    { name: REFRESH_COOKIE, value: session.refreshToken, options: { ...base, maxAge: SESSION_DAYS * 86_400 } },
    { name: EXPIRES_COOKIE, value: String(expiresAt), options: { ...base, maxAge: SESSION_DAYS * 86_400 } },
    seenCookie(now),
  ]
}

/**
 * Records that the console is in use. Its own cookie, so a request can restart the idle clock
 * without writing back a refresh token that a parallel request has just replaced.
 */
export function seenCookie(now = Date.now()) {
  return { name: SEEN_COOKIE, value: String(Math.floor(now / 1000)), options: { ...base, maxAge: IDLE_SECONDS } }
}

/** Whether the console has gone unused too long, or there is no telling. */
export function isIdle(seen: string | undefined, now = Date.now()) {
  return !(now / 1000 - Number(seen || NaN) < IDLE_SECONDS)
}

/** Whether the access token is missing or about to expire. */
export function needsRefresh(access: string | undefined, expires: string | undefined, now = Date.now()) {
  if (!access || !expires) return true
  return Number(expires) - REFRESH_LEEWAY_SECONDS <= now / 1000
}
