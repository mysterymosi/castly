import type { Db } from "@workspace/db"
import { schema } from "@workspace/db"
import type { BookerProfileState } from "@workspace/schema"
import { eq } from "drizzle-orm"

import { scheduleMediaCleanup } from "../media/cleanup.js"
import { getMediaStatuses } from "../media/service.js"
import { BookerError } from "./errors.js"
import { getBookerProfileState } from "./service.js"

/** Only the booker's own image that did not fail; one still processing shows once it is ready. */
async function assertAvatar(db: Db, userId: string, mediaId: string) {
  const row = (await getMediaStatuses(db, userId, [mediaId]))[mediaId]
  if (!row) throw new BookerError("Photo not found", "invalid_avatar")
  if (row.kind !== "image") throw new BookerError("Only a photo goes here", "invalid_avatar")
  if (row.status === "failed" || row.status === "quarantined")
    throw new BookerError("That photo didn't go through", "invalid_avatar")
}

/** Sets the profile photo, or clears it with null. The photo it replaces is deleted if unused. */
export async function setBookerAvatar(
  db: Db,
  userId: string,
  mediaId: string | null,
): Promise<BookerProfileState> {
  if (mediaId) await assertAvatar(db, userId, mediaId)
  const previous = await db.transaction(async (tx) => {
    // Locked so two changes at once each see, and clean up, the photo they replaced.
    const [profile] = await tx
      .select({ avatarMediaId: schema.bookerProfiles.avatarMediaId })
      .from(schema.bookerProfiles)
      .where(eq(schema.bookerProfiles.userId, userId))
      .for("update")
    if (!profile) throw new BookerError("Finish your booker profile first", "profile_required")
    await tx
      .update(schema.bookerProfiles)
      .set({ avatarMediaId: mediaId, updatedAt: new Date() })
      .where(eq(schema.bookerProfiles.userId, userId))
    return profile.avatarMediaId
  })
  if (previous && previous !== mediaId) scheduleMediaCleanup(db, userId, [previous])
  return getBookerProfileState(db, userId)
}
