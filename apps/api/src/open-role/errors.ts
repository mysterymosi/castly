export type OpenRoleErrorCode =
  | "role_not_open"
  | "already_raised"
  | "weekly_cap_reached"
  | "portfolio_not_live"
  | "category_mismatch"

export class OpenRoleError extends Error {
  readonly code: OpenRoleErrorCode

  constructor(message: string, code: OpenRoleErrorCode) {
    super(message)
    this.name = "OpenRoleError"
    this.code = code
  }
}
