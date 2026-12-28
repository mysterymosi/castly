import type { ProfessionalWithdrawalReason } from "@workspace/schema"

export const withdrawalReasonLabels: Record<ProfessionalWithdrawalReason, string> = {
  evidence_not_theirs: "Evidence belongs to someone else",
  no_longer_valid: "Evidence no longer valid",
  misconduct: "Broke Castly's rules",
}
