import { describe, expect, it } from "vitest"

import { colors, contrastPairs, contrastRatio, type ColorScheme } from "./index.js"

const schemes: ColorScheme[] = ["light", "dark"]

describe("WCAG AA contrast", () => {
  for (const scheme of schemes) {
    for (const pair of contrastPairs) {
      const min = pair.large ? 3 : 4.5
      it(`${scheme}: ${pair.fg} on ${pair.bg} >= ${min}:1`, () => {
        const ratio = contrastRatio(colors[scheme][pair.fg], colors[scheme][pair.bg])
        expect(ratio).toBeGreaterThanOrEqual(min)
      })
    }
  }
})

describe("web theme", () => {
  it("maps every scheme to the same variables and scopes dark under the light block", async () => {
    const { webThemeCss, webThemeVars } = await import("./index.js")
    expect(Object.keys(webThemeVars("dark"))).toEqual(Object.keys(webThemeVars("light")))
    const css = webThemeCss()
    expect(css.startsWith("html.castly{--background:#F2F1EE;")).toBe(true)
    expect(css).toContain("html.castly.dark{--background:#0D0D0F;")
  })
})
