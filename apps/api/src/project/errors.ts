export type ProjectErrorCode =
  | "project_not_found"
  | "role_not_found"
  | "project_archived"
  | "booker_profile_required"
  | "unknown_category"
  | "invalid_requirement"
  | "sensitive_requires_brief"
  | "unknown_city"
  | "board_incomplete"
  | "removed_from_board"
  | "shoot_over"
  | "approval_lapsed"

export class ProjectError extends Error {
  readonly code: ProjectErrorCode

  constructor(message: string, code: ProjectErrorCode) {
    super(message)
    this.name = "ProjectError"
    this.code = code
  }
}
