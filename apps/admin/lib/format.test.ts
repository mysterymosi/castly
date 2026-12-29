import { expect, it } from "vitest"

import { pageParam } from "./format"

it("reads a page number from the URL", () => {
  expect(pageParam("3")).toBe(3)
  expect(pageParam(["2", "5"])).toBe(2)
})

it("falls back to the first page for a missing or malformed number", () => {
  for (const value of [undefined, "", "abc", "-1", "1.5", "Infinity", "10001", "0x3", "1e2"]) expect(pageParam(value)).toBe(0)
})
