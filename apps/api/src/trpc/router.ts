import { TRPCError } from "@trpc/server"
import {
  enableModeInput,
  setActiveModeInput,
  healthSchema,
  meSchema,
  refreshInput,
  requestOtpInput,
  sessionSchema,
  verifyOtpInput,
} from "@workspace/schema"

import { adminRouter } from "../admin/router.js"
import { bookerRouter } from "../booker/router.js"
import { deckRouter } from "../deck/router.js"
import { interestRouter } from "../interest/router.js"
import { matchRouter } from "../match/router.js"
import { mediaRouter } from "../media/router.js"
import { messageRouter } from "../message/router.js"
import { notificationRouter } from "../notification/router.js"
import { openRoleRouter } from "../open-role/router.js"
import { projectRouter, roleRouter } from "../project/router.js"
import { searchRouter } from "../search/router.js"
import { shortlistRouter } from "../shortlist/router.js"
import { talentRouter } from "../talent/router.js"
import { assertAdult } from "../auth/age.js"
import { otpLimiter } from "../auth/rate-limit.js"
import {
  AuthRejected,
  BLOCKED_ACCOUNT_MESSAGE,
  INVALID_OTP_MESSAGE,
  type AuthSession,
} from "../auth/supabase.js"
import {
  enableUserMode,
  findUserByEmail,
  isBlocked,
  readMe,
  recordSignup,
  setLastActiveMode,
} from "../auth/users.js"
import type { Context } from "./context.js"
import { callProcedure } from "./errors.js"
import {
  authedProcedure,
  bearerToken,
  bookerProcedure,
  publicProcedure,
  talentProcedure,
  verifiedBookerProcedure,
  adminProcedure,
  router,
} from "./trpc.js"

const pingSchema = healthSchema

/** Lightweight probes for middleware integration tests and ops checks. */
const accessRouter = router({
  authedPing: authedProcedure
    .output(pingSchema)
    .query(() => ({ ok: true as const })),
  talentPing: talentProcedure
    .output(pingSchema)
    .query(() => ({ ok: true as const })),
  bookerPing: bookerProcedure
    .output(pingSchema)
    .query(() => ({ ok: true as const })),
  verifiedBookerPing: verifiedBookerProcedure
    .output(pingSchema)
    .query(() => ({ ok: true as const })),
  adminPing: adminProcedure
    .output(pingSchema)
    .query(() => ({ ok: true as const })),
})

/** Refuses a session Supabase just issued to a blocked account, and ends it there too. */
async function assertNotBlocked(ctx: Context, session: AuthSession) {
  if (!(await isBlocked(ctx.db, session.userId))) return
  await ctx.auth.signOut(session.accessToken).catch(() => {})
  throw new AuthRejected(BLOCKED_ACCOUNT_MESSAGE)
}

const authRouter = router({
  requestOtp: publicProcedure
    .input(requestOtpInput)
    .mutation(({ ctx, input }) =>
      callProcedure(async () => {
        if (input.dateOfBirth) assertAdult(input.dateOfBirth)
        otpLimiter.consume(input.email, ctx.ip)
        const existing = await findUserByEmail(ctx.db, input.email)
        // Unknown sign-in looks exactly like a sent code, and does not create a Supabase user.
        if (!input.dateOfBirth && !existing) return { ok: true as const }
        await ctx.auth.requestOtp(input.email)
        return { ok: true as const }
      })
    ),

  verifyOtp: publicProcedure
    .input(verifyOtpInput)
    .output(sessionSchema)
    .mutation(({ ctx, input }) =>
      callProcedure(async () => {
        if (input.dateOfBirth) assertAdult(input.dateOfBirth)
        const existing = await findUserByEmail(ctx.db, input.email)
        // Same failure as a wrong code, so a missing account is not distinguishable.
        if (!input.dateOfBirth && !existing) {
          throw new AuthRejected(INVALID_OTP_MESSAGE)
        }
        const session = await ctx.auth.verifyOtp(input.email, input.token)
        await assertNotBlocked(ctx, session)
        await recordSignup(ctx.db, {
          id: session.userId,
          email: input.email,
          ...(session.phoneConfirmedAt ? { phoneConfirmedAt: session.phoneConfirmedAt } : {}),
          ...(input.dateOfBirth ? { dateOfBirth: input.dateOfBirth } : {}),
        })
        return {
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          expiresIn: session.expiresIn,
        }
      })
    ),

  refresh: publicProcedure
    .input(refreshInput)
    .output(sessionSchema)
    .mutation(({ ctx, input }) =>
      callProcedure(async () => {
        const session = await ctx.auth.refresh(input.refreshToken)
        await assertNotBlocked(ctx, session)
        return {
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          expiresIn: session.expiresIn,
        }
      })
    ),

  /** Ends this device's session. Public, so a blocked account can still sign out. */
  signOut: publicProcedure.mutation(({ ctx }) =>
    callProcedure(async () => {
      const token = bearerToken(ctx)
      if (token) await ctx.auth.signOut(token)
      return { ok: true as const }
    })
  ),

  me: authedProcedure.output(meSchema).query(({ ctx }) =>
    callProcedure(async () => {
      const me = await readMe(ctx.db, ctx.userId)
      if (!me) throw new TRPCError({ code: "UNAUTHORIZED" })
      return me
    })
  ),

  enableMode: authedProcedure
    .input(enableModeInput)
    .mutation(({ ctx, input }) =>
      callProcedure(async () => {
        const modes = await enableUserMode(ctx.db, ctx.userId, input.mode)
        return { modes }
      })
    ),

  setActiveMode: authedProcedure
    .input(setActiveModeInput)
    .mutation(({ ctx, input }) =>
      callProcedure(async () => {
        const recorded = await setLastActiveMode(ctx.db, ctx.userId, input.mode)
        if (!recorded) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Turn on ${input.mode} mode first` })
        }
        return { mode: input.mode }
      })
    ),
})

export const appRouter = router({
  admin: adminRouter,
  booker: bookerRouter,
  deck: deckRouter,
  interest: interestRouter,
  shortlist: shortlistRouter,
  match: matchRouter,
  media: mediaRouter,
  message: messageRouter,
  notification: notificationRouter,
  openRole: openRoleRouter,
  project: projectRouter,
  role: roleRouter,
  search: searchRouter,
  talent: talentRouter,
  health: publicProcedure.output(healthSchema).query(() => {
    // Temporary M1 Sentry probe — set SENTRY_PROBE=1 in .env, restart API, then GET /trpc/health
    if (process.env.SENTRY_PROBE === "1") {
      throw new Error(`Sentry API probe ${Date.now()}`)
    }
    return { ok: true as const }
  }),
  access: accessRouter,
  auth: authRouter,
})

export type AppRouter = typeof appRouter

export { createContext } from "./context.js"
