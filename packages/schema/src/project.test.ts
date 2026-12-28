import { describe, expect, it } from "vitest"

import { removeOpenRoleInput, roleSchema } from "./project.js"

describe("board removal reason", () => {
  const { boardRemoval } = roleSchema.shape

  it("reads a reason this app version doesn't know as a general breach", () => {
    // An installed app must still open the project when the API gains a reason.
    expect(boardRemoval.parse("a_later_reason")).toBe("policy_breach")
    expect(boardRemoval.parse("prohibited_question")).toBe("prohibited_question")
    expect(boardRemoval.parse(null)).toBeNull()
  })

  it("still refuses an unknown reason when ops take a role down", () => {
    const roleId = "01a2b2cc-c406-74f4-89d8-717d281bff16"
    expect(removeOpenRoleInput.safeParse({ roleId, reason: "a_later_reason" }).success).toBe(false)
  })
})
