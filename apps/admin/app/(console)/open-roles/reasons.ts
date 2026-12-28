import type { BoardRemovalReason } from "@workspace/schema"

export const removalReasonLabels: Record<BoardRemovalReason, string> = {
  fee_solicitation: "Asks talent to pay",
  prohibited_question: "Asks for prohibited details",
  policy_breach: "Other policy breach",
}
