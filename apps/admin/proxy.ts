import { TRPCClientError } from "@trpc/client"
import { NextResponse, type NextRequest } from "next/server"

import { publicApi } from "@/lib/api"
import {
  ACCESS_COOKIE,
  EXPIRES_COOKIE,
  isIdle,
  needsRefresh,
  REFRESH_COOKIE,
  SEEN_COOKIE,
  seenCookie,
  SESSION_COOKIES,
  sessionCookies,
} from "@/lib/session-cookies"

/**
 * Optimistic session handling, cookies only: no session, or one left unused too long, goes to
 * sign-in, and an access token about to lapse is refreshed here, the one place before rendering
 * that can set cookies. Pages still check the admin mode with the API (`requireAdmin`).
 */
export async function proxy(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value
  if (!refreshToken) return NextResponse.redirect(new URL("/sign-in", request.url))
  if (isIdle(request.cookies.get(SEEN_COOKIE)?.value)) return expired(request)

  const access = request.cookies.get(ACCESS_COOKIE)?.value
  if (!needsRefresh(access, request.cookies.get(EXPIRES_COOKIE)?.value)) return inUse()

  let session
  try {
    session = await publicApi.auth.refresh.mutate({ refreshToken })
  } catch (error) {
    // Only a refusal ends the session. In an outage the cookies stay, for the next request to try.
    if (!(error instanceof TRPCClientError && error.data?.code === "UNAUTHORIZED")) return inUse()
    return expired(request)
  }
  const cookies = sessionCookies(session)
  // The render of this same request reads the new token from the request; the browser keeps it
  // from the response.
  for (const { name, value } of cookies) request.cookies.set(name, value)
  const response = NextResponse.next({ request })
  for (const { name, value, options } of cookies) response.cookies.set(name, value, options)
  return response
}

/** Lets the request through and restarts the idle clock. */
function inUse() {
  const response = NextResponse.next()
  const { name, value, options } = seenCookie()
  response.cookies.set(name, value, options)
  return response
}

function expired(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/sign-in?reason=expired", request.url))
  for (const name of SESSION_COOKIES) response.cookies.delete(name)
  return response
}

export const config = {
  // Everything but sign-in and Next's own assets.
  matcher: ["/((?!sign-in|_next/static|_next/image|favicon.ico).*)"],
}
