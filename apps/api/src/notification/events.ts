import { schema, type Db } from "@workspace/db"
import { and, eq } from "drizzle-orm"

export type NotificationCategory =
  (typeof schema.notificationCategory.enumValues)[number]
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export const categories = schema.notificationCategory.enumValues

/** Pushes a day by default. A talent may match many roles, and the rest stay on the board. */
const defaultCaps: Partial<Record<NotificationCategory, number>> = {
  message: 20,
  open_role: 1,
}

export function defaultPreference(category: NotificationCategory) {
  return {
    category,
    enabled: true,
    cadence:
      category === "brief" ? ("weekly" as const) : ("immediate" as const),
    frequencyCap: defaultCaps[category] ?? null,
  }
}

// Monday at 09:00 in Lagos (UTC+1 year-round).
export function nextDigest(now: Date) {
  const next = new Date(now)
  next.setUTCHours(8, 0, 0, 0)
  next.setUTCDate(next.getUTCDate() + ((8 - next.getUTCDay()) % 7))
  if (next <= now) next.setUTCDate(next.getUTCDate() + 7)
  return next
}

export async function recordPush(
  tx: Tx,
  category: NotificationCategory,
  subjectId: string,
  userIds: string[]
) {
  if (userIds.length === 0) return
  const digestAt = category === "brief" ? nextDigest(new Date()) : null
  await tx
    .insert(schema.pushNotifications)
    .values(
      userIds.map((userId) => ({ userId, category, subjectId, digestAt }))
    )
    .onConflictDoNothing({
      target: [
        schema.pushNotifications.userId,
        schema.pushNotifications.category,
        schema.pushNotifications.subjectId,
      ],
    })
}

/**
 * Records a push for a subject that has changed since its last one. A processed row would make
 * `recordPush` treat the new event as a repeat, so it goes first.
 */
export async function replacePush(
  tx: Tx,
  category: NotificationCategory,
  subjectId: string,
  userId: string
) {
  const { pushNotifications } = schema
  await tx
    .delete(pushNotifications)
    .where(
      and(
        eq(pushNotifications.userId, userId),
        eq(pushNotifications.category, category),
        eq(pushNotifications.subjectId, subjectId)
      )
    )
  await recordPush(tx, category, subjectId, [userId])
}
