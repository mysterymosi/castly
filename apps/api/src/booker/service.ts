import type { Db } from "@workspace/db"
import { schema } from "@workspace/db"
import type {
  BookerProfileState,
  BookerVertical,
  ProjectType,
  updateBookerProfileInput,
} from "@workspace/schema"
import { and, asc, eq, exists, or, sql } from "drizzle-orm"
import type { z } from "zod"

import { imageThumbUrl } from "../media/service.js"
import { BookerError } from "./errors.js"
import { activeProfessionalApproval, effectiveBookerTier, pendingProfessionalRequest } from "./verification.js"

// The schema package's enum lists must match the database enums exactly, in both directions.
type DbVertical = (typeof schema.bookerVertical.enumValues)[number]
type DbProjectType = (typeof schema.projectType.enumValues)[number]
const _sameVerticals = (v: DbVertical): BookerVertical => v
const _sameVerticalsBack = (v: BookerVertical): DbVertical => v
const _sameTypes = (t: DbProjectType): ProjectType => t
const _sameTypesBack = (t: ProjectType): DbProjectType => t
void [_sameVerticals, _sameVerticalsBack, _sameTypes, _sameTypesBack]

export async function activeCities(db: Db) {
  return db
    .select({ id: schema.cities.id, name: schema.cities.name, slug: schema.cities.slug })
    .from(schema.cities)
    .where(eq(schema.cities.active, true))
    .orderBy(asc(schema.cities.name))
}

async function loadProfile(db: Db, userId: string) {
  const [row] = await db
    .select({
      profile: schema.bookerProfiles,
      cityName: schema.cities.name,
      avatar: schema.mediaAssets,
      verificationTier: effectiveBookerTier(db),
      professionalVerificationPending: exists(db
        .select({ id: schema.verifications.id })
        .from(schema.verifications)
        .where(pendingProfessionalRequest(schema.bookerProfiles.userId)),
      ).mapWith(Boolean),
    })
    .from(schema.bookerProfiles)
    .leftJoin(schema.cities, eq(schema.bookerProfiles.cityId, schema.cities.id))
    .leftJoin(schema.mediaAssets, eq(schema.mediaAssets.id, schema.bookerProfiles.avatarMediaId))
    .where(eq(schema.bookerProfiles.userId, userId))
    .limit(1)
  if (!row) return null
  const { profile } = row
  return {
    userId: profile.userId,
    vertical: profile.vertical,
    companyName: profile.companyName,
    avatarUrl: imageThumbUrl(row.avatar),
    cityId: profile.cityId,
    cityName: row.cityName,
    typicalProjectTypes: profile.typicalProjectTypes,
    verificationTier: row.verificationTier,
    professionalVerificationPending: row.professionalVerificationPending,
    verificationRequestedAt: profile.verificationRequestedAt?.toISOString() ?? null,
  }
}

/** The booker's profile (null until setup is finished) and the cities the setup offers. */
export async function getBookerProfileState(db: Db, userId: string): Promise<BookerProfileState> {
  return {
    profile: await loadProfile(db, userId),
    cities: await activeCities(db),
  }
}

/** Creates or replaces the profile. `cac_number` and the verification fields are not touched. */
export async function updateBookerProfile(
  db: Db,
  userId: string,
  input: z.output<typeof updateBookerProfileInput>,
): Promise<BookerProfileState> {
  const [city] = await db
    .select({ id: schema.cities.id })
    .from(schema.cities)
    .where(and(eq(schema.cities.id, input.cityId), eq(schema.cities.active, true)))
    .limit(1)
  if (!city) throw new BookerError("Choose a city from the list", "unknown_city")

  const values = {
    vertical: input.vertical,
    companyName: input.companyName,
    cityId: input.cityId,
    typicalProjectTypes: input.typicalProjectTypes,
  }
  await db
    .insert(schema.bookerProfiles)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: schema.bookerProfiles.userId,
      set: { ...values, updatedAt: new Date() },
    })

  return getBookerProfileState(db, userId)
}

/**
 * Records the request before the booker chooses a method. The profile timestamp keeps the first
 * request time. An existing pending request or active approval prevents duplicate requests. After
 * rejection or expiry, a new request gets a fresh `created_at` for the review queue.
 */
export async function submitBookerVerification(
  db: Db,
  userId: string,
): Promise<BookerProfileState> {
  await db.transaction(async (tx) => {
    // The update holds a row lock until commit, so concurrent submits for one booker serialise
    // and the existence check below cannot race with another insert.
    const [profile] = await tx
      .update(schema.bookerProfiles)
      .set({
        verificationRequestedAt: sql`coalesce(${schema.bookerProfiles.verificationRequestedAt}, now())`,
        updatedAt: new Date(),
      })
      .where(eq(schema.bookerProfiles.userId, userId))
      .returning({ requestedAt: schema.bookerProfiles.verificationRequestedAt })
    if (!profile?.requestedAt) {
      throw new BookerError("Finish your booker profile first", "profile_required")
    }
    const [open] = await tx
      .select({ id: schema.verifications.id })
      .from(schema.verifications)
      .where(
        or(activeProfessionalApproval(userId), pendingProfessionalRequest(userId)),
      )
      .limit(1)
    if (open) return
    await tx.insert(schema.verifications).values({ userId, tier: "professional" })
  })
  return getBookerProfileState(db, userId)
}
