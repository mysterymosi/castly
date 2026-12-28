export type AdminErrorCode =
  | "audit_cursor_not_found"
  | "booker_not_found"
  | "invalid_ranking_setting"
  | "role_not_on_board"
  | "role_not_removed"
  | "verification_not_active"
  | "verification_not_pending"
  | "verification_self_review"
  | "verification_manual_decision"

export class AdminError extends Error {
  readonly code: AdminErrorCode

  constructor(message: string, code: AdminErrorCode) {
    super(message)
    this.name = "AdminError"
    this.code = code
  }
}
