import { OtpRateLimited } from "./rate-limit.js"

/** Shown for a wrong, expired, or absent code. Same text whether or not the email is registered. */
export const INVALID_OTP_MESSAGE = "That code is invalid or has expired."

/** Shown to a suspended or deleted account, only once the caller has proved it is theirs. */
export const BLOCKED_ACCOUNT_MESSAGE = "This account can't be used. Contact support."

export class AuthRejected extends Error {
  constructor(message = "That sign-in attempt was not accepted.") {
    super(message)
    this.name = "AuthRejected"
  }
}

/**
 * Supabase could not send the code: its mailer or SMS hook failed, or it was unreachable.
 * The client sees a retryable message; the Supabase detail stays on `cause` for logs.
 */
export class OtpDeliveryFailed extends Error {
  constructor(options?: ErrorOptions) {
    super("We couldn't send your code right now. Try again in a moment.", options)
    this.name = "OtpDeliveryFailed"
  }
}

export type AuthSession = {
  accessToken: string
  refreshToken: string
  expiresIn: number
  userId: string
  email: string
  phoneConfirmedAt?: Date
}

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

function authHeaders() {
  const key = required("SUPABASE_SECRET_KEY")
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  }
}

function baseUrl() {
  return (process.env.SUPABASE_URL || "http://127.0.0.1:54321").replace(
    /\/$/,
    ""
  )
}

async function readError(response: Response, clientMessage?: string) {
  if (response.status === 429) throw new OtpRateLimited(60)
  // 401 and 404 come from the gateway: our key or URL is wrong. Calling that a refusal would sign
  // out everyone who renews. Supabase refuses the user's own code or token with 400, 403 or 422.
  const misconfigured = response.status === 401 || response.status === 404
  if (response.status >= 400 && response.status < 500 && !misconfigured) {
    throw new AuthRejected(clientMessage)
  }
  throw new Error(`Supabase auth failed (${response.status})`)
}

function sessionFrom(
  body: {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    user?: {
      id?: string
      email?: string | null
      phone?: string | null
      phone_confirmed_at?: string | null
    }
  },
  fallbackEmail: string
): AuthSession {
  if (
    !body.access_token ||
    !body.refresh_token ||
    !body.user?.id ||
    body.expires_in == null
  ) {
    throw new Error("Supabase auth returned an incomplete session")
  }
  const phoneConfirmedAt =
    body.user.phone?.trim() && body.user.phone_confirmed_at
      ? new Date(body.user.phone_confirmed_at)
      : undefined
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresIn: body.expires_in,
    userId: body.user.id,
    email: body.user.email || fallbackEmail,
    ...(phoneConfirmedAt && Number.isFinite(phoneConfirmedAt.getTime())
      ? { phoneConfirmedAt }
      : {}),
  }
}

export const supabaseAuth = {
  async requestOtp(email: string) {
    let response: Response
    try {
      response = await fetch(`${baseUrl()}/auth/v1/otp`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ email, create_user: true }),
      })
    } catch (error) {
      throw new OtpDeliveryFailed({ cause: error })
    }
    if (response.status >= 500) {
      const detail = await response.text().catch(() => "")
      throw new OtpDeliveryFailed({
        cause: new Error(`Supabase auth failed (${response.status}): ${detail}`),
      })
    }
    if (!response.ok) await readError(response)
  },

  async verifyOtp(email: string, token: string) {
    const response = await fetch(`${baseUrl()}/auth/v1/verify`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ type: "email", email, token }),
    })
    if (!response.ok) await readError(response, INVALID_OTP_MESSAGE)
    return sessionFrom(
      (await response.json()) as Parameters<typeof sessionFrom>[0],
      email
    )
  },

  async refresh(refreshToken: string) {
    const response = await fetch(
      `${baseUrl()}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ refresh_token: refreshToken }),
      }
    )
    if (!response.ok) await readError(response)
    return sessionFrom(
      (await response.json()) as Parameters<typeof sessionFrom>[0],
      ""
    )
  },

  /**
   * Ends the session `accessToken` belongs to, so its refresh token stops working. Other devices
   * stay signed in. An access token already issued still verifies until it expires.
   */
  async signOut(accessToken: string) {
    const response = await fetch(`${baseUrl()}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: { ...authHeaders(), Authorization: `Bearer ${accessToken}` },
    })
    // 403: the session is already over, or the token has expired and can no longer end it.
    if (!response.ok && response.status !== 403) await readError(response)
  },
}

export type AuthClient = typeof supabaseAuth
