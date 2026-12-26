import { describe, expect, it } from "vitest"

import { bookerCountLabel } from "./booker.js"

describe("bookerCountLabel", () => {
  it("counts bookers in the words for their work", () => {
    expect(bookerCountLabel("casting_director", 1)).toBe("1 casting director")
    expect(bookerCountLabel("casting_director", 3)).toBe("3 casting directors")
    expect(bookerCountLabel("brand_or_agency", 1)).toBe("1 brand or agency")
    expect(bookerCountLabel("brand_or_agency", 2)).toBe("2 brands or agencies")
    expect(bookerCountLabel("other", 1)).toBe("1 other booker")
    expect(bookerCountLabel("other", 4)).toBe("4 other bookers")
  })
})
