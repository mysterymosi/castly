import { readdirSync, readFileSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

/**
 * 8.8 / PRD §7.3.1: sensitive-filter use stays in the admin-only audit and never feeds aggregate
 * dashboards or exports. Any new code that reads the audit table or calls its procedure must be
 * added here on purpose. A marketplace health dashboard that charted complexion from the audit
 * would fail this test until someone made that decision explicitly.
 */
const ALLOWED = new Map<string, string>([
  ["packages/db/src/schema/safety.ts", "table definition"],
  ["packages/db/src/schema/index.ts", "schema registry"],
  ["apps/api/src/search/talent-pool.ts", "writes one row per allowed use (8.4)"],
  ["apps/api/src/admin/sensitive-audit.ts", "the admin-only audit list"],
  ["apps/api/src/admin/router.ts", "mounts the audit list behind adminProcedure"],
  ["apps/admin/app/(console)/sensitive-audit/page.tsx", "the ops audit page"],
])

const root = fileURLToPath(new URL("../../../../", import.meta.url))
const AUDIT_REFERENCE = /sensitiveFilterAudit|sensitive_filter_audit|\bsensitiveAudit\b/
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", "dist", "build", ".expo", ".turbo", "coverage"])

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(path)
    return /\.(ts|tsx|mts|cts|js|jsx|mjs)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

describe("sensitive-filter audit readers", () => {
  it("only the audit itself reads sensitive_filter_audit", () => {
    const readers = ["apps", "packages"].flatMap((top) => sourceFiles(join(root, top)))
      .filter((path) => AUDIT_REFERENCE.test(readFileSync(path, "utf8")))
      .map((path) => relative(root, path).split(sep).join("/"))
      .sort()
    expect(readers).toEqual([...ALLOWED.keys()].sort())
  })
})
