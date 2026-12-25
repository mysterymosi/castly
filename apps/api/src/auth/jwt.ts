import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose"

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

function keySet() {
  if (!jwks) {
    const base = (process.env.SUPABASE_URL || "http://127.0.0.1:54321").replace(/\/$/, "")
    jwks = createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`))
  }
  return jwks
}

/**
 * When the session began. Supabase signs it into every token (`amr`) and renewing keeps it, unlike
 * `iat`, which moves with each renewal. Undefined when the token doesn't say.
 */
export function signedInAt(payload: JWTPayload) {
  const methods: unknown[] = Array.isArray(payload.amr) ? payload.amr : []
  const times = methods.flatMap((method) => {
    const timestamp = (method as { timestamp?: unknown } | null)?.timestamp
    return typeof timestamp === "number" ? [timestamp] : []
  })
  return times.length > 0 ? new Date(Math.min(...times) * 1000) : undefined
}

export async function verifyAccessToken(token: string): Promise<{ userId: string; signedInAt?: Date }> {
  const { payload } = await jwtVerify(token, keySet(), { audience: "authenticated" })
  if (!payload.sub) throw new Error("JWT is missing a subject")
  return { userId: payload.sub, signedInAt: signedInAt(payload) }
}
