import { LOCAL_DATABASE_URL, schema } from "@workspace/db"
import { eq, like, sql } from "drizzle-orm"
import postgres from "postgres"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, city, cleanupDeckFixtures, liveTalent, role, tag, world } from "../test/deck-fixtures.js"

const audit = schema.sensitiveFilterAudit
const sensitive = { attributes: { gender: { anyOf: ["female"] } } }

function auditRows(bookerId: string) {
  return db.select().from(audit).where(eq(audit.bookerId, bookerId))
}

/**
 * Latency is checked only with LIVE_COUNT_BENCH=1, on a quiet machine: a timing assertion on a
 * shared database would fail correctness runs for reasons unrelated to the code. Without it, each
 * path still runs and its result is checked.
 */
const bench = process.env.LIVE_COUNT_BENCH === "1"

async function measureCount(label: string, run: () => Promise<{ count: number | string }>, expected: number | string) {
  const durations = []
  for (let i = 0; i < (bench ? 20 : 1); i++) {
    const start = performance.now()
    const result = await run()
    durations.push(performance.now() - start)
    expect(result).toEqual({ count: expected })
  }
  const sorted = durations.sort((a, b) => a - b)
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1]!
  if (!bench) return
  console.info(`search.count ${label} p95 ${p95.toFixed(2)} ms (${durations.length} requests)`)
  expect(p95).toBeLessThan(300)
}

describe("search.count live counts", () => {
  afterEach(cleanupDeckFixtures)

  it("labels any pool of 1,000 or more as 1,000+ and counts smaller pools exactly", async () => {
    const w = await world()
    const narrowCityId = await city()
    const operator = await liveTalent(w, "live-count-one", { cityId: narrowCityId })
    const [equipment] = await db.select({ id: schema.attributeDefinitions.id }).from(schema.attributeDefinitions)
      .where(eq(schema.attributeDefinitions.key, "equipment"))
    await db.insert(schema.talentAttributes).values({ talentId: operator, definitionId: equipment!.id, valueText: "ARRI camera" })
    const { api, userId } = await booker(w, "live-count-large", "other")
    const roleId = await role(userId, { brief: "Lead in a Lagos drama" })
    const prefix = `live-count-${tag()}-`
    const admin = postgres(process.env.DATABASE_URL ?? LOCAL_DATABASE_URL, { max: 1 })

    try {
      // Create real profiles in bulk so the normal projection trigger supplies search rows.
      await admin`
        with accounts as (
          insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data,
                                  raw_user_meta_data, created_at, updated_at)
          select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
                 ${prefix} || n || '@example.invalid', '{}'::jsonb, '{}'::jsonb, now(), now()
          from generate_series(1, 1200) as n
          returning id, email
        ), people as (
          insert into public.users (id, email, date_of_birth)
          select id, email, '1990-01-01' from accounts
          returning id
        )
        insert into public.talent_profiles (user_id, slug, display_name, city_id, status, published_at)
        select id, ${prefix} || id, 'Count fixture', ${w.cityId}, 'live', now() from people
      `
      await admin`analyze public.talent_search`

      await measureCount("unfiltered (1,201 live profiles)", () => api.search.count(), "1,000+")
      await measureCount("one matching city", () => api.search.count({ filters: { cityIds: [narrowCityId] } }), 1)
      // A text filter the planner can only guess at: the label comes from real matches, not the guess.
      expect(await api.search.count({ filters: { attributes: { equipment: { anyOf: ["camera"] } } } })).toEqual({ count: 1 })
      // Narrowing below the cap gives an exact count under 1,000, never a larger number than before.
      await admin`update public.talent_profiles set city_id = ${narrowCityId}
        where user_id in (select id from public.users where email like ${`${prefix}%@example.invalid`} limit 998)`
      expect(await api.search.count({ filters: { cityIds: [narrowCityId] } })).toEqual({ count: 999 })
      await admin`update public.talent_profiles set city_id = ${narrowCityId}
        where user_id in (select id from public.users where email like ${`${prefix}%@example.invalid`}
          and id not in (select user_id from public.talent_profiles where city_id = ${narrowCityId}) limit 1)`
      expect(await api.search.count({ filters: { cityIds: [narrowCityId] } })).toEqual({ count: "1,000+" })

      expect(await api.search.count({ roleId, filters: sensitive })).toEqual({ count: "1,000+" })
      const rows = await auditRows(userId)
      expect(rows).toEqual([expect.objectContaining({
        roleId, source: "search.count", resultCount: 1_000, resultCountIsLowerBound: true,
      })])
    } finally {
      try {
        await db.delete(schema.users).where(like(schema.users.email, `${prefix}%@example.invalid`))
        await admin`delete from auth.users where email like ${`${prefix}%@example.invalid`}`
        await db.delete(audit).where(eq(audit.bookerId, userId))
        await admin`analyze public.talent_search`
      } finally {
        await admin.end()
      }
    }
  })

  it("times out waiting for the search table and allows the next count to succeed", async () => {
    const w = await world()
    await liveTalent(w, "live-count-after-timeout")
    const { api, userId } = await booker(w, "live-count-timeout")
    const roleId = await role(userId, { categoryId: w.categoryId, brief: "Lead in a Lagos drama" })

    try {
      await db.transaction(async (tx) => {
        // A different connection blocks planning until Postgres cancels the live count.
        await tx.execute(sql`lock table public.talent_search in access exclusive mode`)
        const start = performance.now()
        await expect(api.search.count({ roleId, filters: sensitive })).rejects.toMatchObject({ code: "TIMEOUT" })
        expect(performance.now() - start).toBeLessThan(1_500)
      })
      expect(await auditRows(userId)).toEqual([])
      expect(await api.search.count({ roleId, filters: sensitive })).toEqual({ count: 1 })
      expect(await auditRows(userId)).toEqual([expect.objectContaining({
        roleId, source: "search.count", resultCount: 1, resultCountIsLowerBound: false,
      })])
    } finally {
      await db.delete(audit).where(eq(audit.bookerId, userId))
    }
  })
})
