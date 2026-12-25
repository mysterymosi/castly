import { initTRPC, TRPCError } from "@trpc/server"

import { BLOCKED_ACCOUNT_MESSAGE } from "../auth/supabase.js"
import { isBlocked, listModes } from "../auth/users.js"
import { hasProfessionalApproval } from "../booker/verification.js"
import type { Context } from "./context.js"
import { zodErrorShape } from "./error-shape.js"
import { logApiEvent } from "./log.js"

class ProfessionalVerificationRequired extends Error {}

const t = initTRPC.context<Context>().create({
  isDev: process.env.NODE_ENV !== "production",
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        zodError: zodErrorShape(error.cause),
        verificationRequired: error.cause instanceof ProfessionalVerificationRequired,
      },
    }
  },
})

const requestLogMiddleware = t.middleware(async ({ ctx, next, path, type }) => {
  const start = Date.now()
  try {
    const result = await next()
    logApiEvent({
      level: "info",
      requestId: ctx.requestId,
      path,
      type,
      ok: true,
      ms: Date.now() - start,
      userId: ctx.userId,
    })
    return result
  } catch (error) {
    logApiEvent({
      level: "info",
      requestId: ctx.requestId,
      path,
      type,
      ok: false,
      ms: Date.now() - start,
      userId: ctx.userId,
      error: errorDetail(error),
    })
    throw error
  }
})

export function bearerToken(ctx: Pick<Context, "authorization">) {
  return ctx.authorization?.startsWith("Bearer ")
    ? ctx.authorization.slice("Bearer ".length)
    : null
}

async function resolveUser(ctx: Context) {
  const token = bearerToken(ctx)
  if (!token) throw new TRPCError({ code: "UNAUTHORIZED" })
  try {
    return await ctx.verifyAccessToken(token)
  } catch {
    throw new TRPCError({ code: "UNAUTHORIZED" })
  }
}

const authedMiddleware = t.middleware(async ({ ctx, next }) => {
  const { userId, signedInAt } = await resolveUser(ctx)
  // Checked on every call: an access token outlives a suspension by up to an hour.
  if (await isBlocked(ctx.db, userId)) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: BLOCKED_ACCOUNT_MESSAGE })
  }
  return next({ ctx: { userId, signedInAt } })
})

type AppMode = "talent" | "booker" | "admin"

function errorDetail(error: unknown) {
  if (!(error instanceof Error)) return "unknown"
  const cause = error.cause
  if (cause instanceof Error && cause.message !== error.message) {
    return `${error.message}: ${cause.message}`
  }
  return error.message
}

function requireMode(mode: AppMode) {
  return t.middleware(async ({ ctx, next }) => {
    if (!ctx.userId) throw new TRPCError({ code: "UNAUTHORIZED" })
    const modes = await listModes(ctx.db, ctx.userId)
    if (!modes.includes(mode)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `This action requires ${mode} mode`,
      })
    }
    return next({ ctx: { userId: ctx.userId } })
  })
}

/** Admin access ends this long after signing in, however active the session is. */
const ADMIN_SESSION_DAYS = 7

const recentSignIn = t.middleware(({ ctx, next }) => {
  const age = ctx.signedInAt ? Date.now() - ctx.signedInAt.getTime() : Infinity
  if (age >= ADMIN_SESSION_DAYS * 86_400_000) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Your session has ended. Sign in again." })
  }
  return next()
})

export const router = t.router
export const publicProcedure = t.procedure.use(requestLogMiddleware)
export const authedProcedure = publicProcedure.use(authedMiddleware)
export const talentProcedure = authedProcedure.use(requireMode("talent"))
export const bookerProcedure = authedProcedure.use(requireMode("booker"))
export async function requireProfessionalVerification(ctx: Pick<Context, "db"> & { userId: string }) {
  if (await hasProfessionalApproval(ctx.db, ctx.userId)) return
  const message = "Professional verification is required"
  throw new TRPCError({
    code: "FORBIDDEN",
    message,
    cause: new ProfessionalVerificationRequired(message),
  })
}

export const verifiedBookerProcedure = bookerProcedure.use(async ({ ctx, next }) => {
  await requireProfessionalVerification(ctx)
  return next()
})
export const adminProcedure = authedProcedure.use(requireMode("admin")).use(recentSignIn)
