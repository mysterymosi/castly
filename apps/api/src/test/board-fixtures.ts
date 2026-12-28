import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"

import { db } from "../db.js"
import { booker, caller, liveTalent, tag, type Caller, type World } from "./deck-fixtures.js"

/** Open-roles board fixtures, on top of a deck `world`. Cleaned up by `cleanupDeckFixtures`. */

/** Publishes a role per entry, oldest first, all from one new verified booker. */
export async function publishRoles(
  w: World,
  roles: { name: string; categoryId?: string; cityId?: string; shootStartsOn?: string; shootEndsOn?: string }[],
) {
  const b = await booker(w, `board-booker-${tag()}`)
  const project = await b.api.project.create({ name: "Film" })
  const ids: string[] = []
  for (const [i, role] of roles.entries()) {
    const { roles: all } = await b.api.role.create({
      projectId: project.id,
      name: role.name,
      brief: "A written brief.",
      categoryId: role.categoryId ?? w.categoryId,
      cityId: role.cityId ?? w.cityId,
      shootStartsOn: null,
      shootEndsOn: null,
      rateMin: null,
      rateMax: null,
    })
    const id = all.find((r) => r.name === role.name)!.id
    await b.api.role.publish({ roleId: id })
    // The far future keeps these at the top of a database that holds other roles. Shoot dates are
    // set after publishing, because a role whose shoot is over can't be published.
    await db
      .update(schema.roles)
      .set({
        publishedAt: new Date(Date.UTC(2090, 0, 1 + i)),
        shootStartsOn: role.shootStartsOn ?? null,
        shootEndsOn: role.shootEndsOn ?? null,
      })
      .where(eq(schema.roles.id, id))
    ids.push(id)
  }
  return { ...b, ids }
}

/** A live talent in talent mode, in the world's city and category unless told otherwise. */
export async function talentIn(w: World, where?: { cityId?: string; categoryId?: string }): Promise<{ userId: string; api: Caller }> {
  const userId = await liveTalent(w, `board-talent-${tag()}`, where)
  const api = caller(userId)
  await api.auth.enableMode({ mode: "talent" })
  return { userId, api }
}
