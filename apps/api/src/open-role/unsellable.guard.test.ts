import { readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const here = dirname(fileURLToPath(import.meta.url))
const core = join(here, "../../../../packages/core/src")

/**
 * PRD §7.4: raising a hand is never sellable. `can()` refuses to grant it; this stops the code
 * that counts raises from reading a plan or subscription some other way. If M10 makes this fail,
 * move the plan check out of here. Do not add an exception.
 */
describe("raising a hand ignores what a talent pays", () => {
  const sources = [
    ...readdirSync(here).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => join(here, name)),
    join(core, "raised-hand.ts"),
  ]

  it("covers the code that counts raises", () => {
    expect(sources.some((path) => readFileSync(path, "utf8").includes("insert(raisedHands)"))).toBe(true)
  })

  it.each(sources.map((path) => [basename(path), path]))("%s never mentions a plan, subscription, entitlement or paid boost", (_name, path) => {
    const found = readFileSync(path, "utf8").match(/\b\w*(?:entitle|subscri|boost|paystack)\w*|\bplans?\b|\bcan\(/gi)
    expect(found ?? []).toEqual([])
  })
})
