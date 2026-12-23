import { z } from "zod"

export * from "./portfolio/index"
export * from "./talent/studio"
export * from "./talent/dto"
export * from "./talent/public"
export * from "./media"
export * from "./canvas"
export * from "./booker"
export * from "./professional-verification"
export * from "./project"
export * from "./attributes"
export * from "./deck"
export * from "./search"
export * from "./shortlist"
export * from "./interest"
export * from "./message"
export * from "./match"
export * from "./admin-deck"
export * from "./admin-sensitive-audit"

export const healthSchema = z.object({
  ok: z.literal(true),
})

export type Health = z.infer<typeof healthSchema>

export const dateOfBirthSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email())
export const phoneSchema = z.string().trim().min(10).max(16)
export const otpSchema = z.string().regex(/^\d{6}$/)
export const clientModeSchema = z.enum(["talent", "booker"])

export const requestOtpInput = z.object({
  email: emailSchema,
  /** Required to create an account. Omitted when signing in to an account that already exists. */
  dateOfBirth: dateOfBirthSchema.optional(),
})

export const verifyOtpInput = requestOtpInput.extend({
  token: otpSchema,
})

export const refreshInput = z.object({
  refreshToken: z.string().min(1),
})

export const enableModeInput = z.object({
  mode: clientModeSchema,
})

/** `auth.setActiveMode`: records the side the app is showing. The mode must already be on. */
export const setActiveModeInput = enableModeInput

export const sessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number(),
})

export const meSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  dateOfBirth: z.string().nullable(),
  modes: z.array(z.enum(["talent", "booker", "admin"])),
  /** The side last used, on any device: where a fresh install opens. Null until one is chosen. */
  lastActiveMode: clientModeSchema.nullable(),
})

export type Session = z.infer<typeof sessionSchema>
export type Me = z.infer<typeof meSchema>
