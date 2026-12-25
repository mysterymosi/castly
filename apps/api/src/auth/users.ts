import { and, eq, sql } from "drizzle-orm"
import { schema, type Db } from "@workspace/db"

const { userModes, users, verifications } = schema

export async function findUserByEmail(db: Db, email: string) {
  const [user] = await db
    .select({ id: users.id, dateOfBirth: users.dateOfBirth })
    .from(users)
    .where(eq(users.email, email))
    .limit(1)
  return user ?? null
}

/** Whether the account was suspended or deleted. One with no row yet is still signing up. */
export async function isBlocked(db: Db, userId: string) {
  const [user] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return !!user && user.status !== "active"
}

export async function recordSignup(
  db: Db,
  input: {
    id: string
    email: string
    dateOfBirth?: string
    phoneConfirmedAt?: Date
  }
) {
  // A birthday is stored once. Sign-in omits it, and a later sign-up must not replace it.
  const { dateOfBirth } = input
  const lastActiveAt = new Date()
  await db.transaction(async (tx) => {
    await tx
      .insert(users)
      .values({
        id: input.id,
        email: input.email,
        dateOfBirth,
        lastActiveAt,
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: input.email,
          lastActiveAt,
          ...(dateOfBirth
            ? {
                dateOfBirth: sql`coalesce(${users.dateOfBirth}, ${dateOfBirth})`,
              }
            : {}),
        },
      })

    if (input.phoneConfirmedAt) {
      await tx
        .insert(verifications)
        .values({
          userId: input.id,
          tier: "phone",
          provider: "supabase_phone_otp",
          providerRef: input.id,
          status: "approved",
          reviewedAt: input.phoneConfirmedAt,
        })
        .onConflictDoNothing()
    }
  })
}

export async function listModes(db: Db, userId: string) {
  const rows = await db
    .select({ mode: userModes.mode })
    .from(userModes)
    .where(eq(userModes.userId, userId))
  return rows.map((row) => row.mode)
}

/** Turns `mode` on and makes it the side the app shows: turning a mode on is choosing it. */
export async function enableUserMode(db: Db, userId: string, mode: "talent" | "booker") {
  await db.transaction(async (tx) => {
    await tx.insert(userModes).values({ userId, mode }).onConflictDoNothing()
    await tx.update(users).set({ lastActiveMode: mode }).where(eq(users.id, userId))
  })
  return listModes(db, userId)
}

/**
 * Records the side the app is showing. Only a mode the account has on is recorded; returns false
 * when it is off, so nothing points a new device at a side it can't open.
 */
export async function setLastActiveMode(db: Db, userId: string, mode: "talent" | "booker") {
  const enabled = await db
    .select({ mode: userModes.mode })
    .from(userModes)
    .where(and(eq(userModes.userId, userId), eq(userModes.mode, mode)))
    .limit(1)
  if (enabled.length === 0) return false
  await db.update(users).set({ lastActiveMode: mode }).where(eq(users.id, userId))
  return true
}

export async function readMe(db: Db, userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      phone: users.phone,
      dateOfBirth: users.dateOfBirth,
      lastActiveMode: users.lastActiveMode,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user) return null
  await db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, userId))
  const modes = await listModes(db, userId)
  // Only a side that is still on, and never admin (a stale value is ignored, not trusted).
  const { lastActiveMode } = user
  const lastClientMode =
    (lastActiveMode === "talent" || lastActiveMode === "booker") && modes.includes(lastActiveMode)
      ? lastActiveMode
      : null
  return { ...user, modes, lastActiveMode: lastClientMode }
}
