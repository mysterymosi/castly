export type BookerErrorCode =
  | "unknown_city"
  | "profile_required"
  | "unknown_category"
  | "shortlist_not_found"
  | "saved_filter_not_found"
  | "saved_filter_name_taken"
  | "saved_filter_limit"
  | "not_on_shortlist"
  | "work_email_unavailable"
  | "verification_already_pending"
  | "approval_required"
  | "invalid_avatar"

export class BookerError extends Error {
  readonly code: BookerErrorCode

  constructor(message: string, code: BookerErrorCode) {
    super(message)
    this.name = "BookerError"
    this.code = code
  }
}
