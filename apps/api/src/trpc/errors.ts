import { TRPCError } from "@trpc/server"
import { PortfolioSectionValidationError } from "@workspace/schema"

import { AdminError } from "../admin/errors.js"
import { InvalidDateOfBirth, UnderageError } from "../auth/age.js"
import { OtpRateLimited } from "../auth/rate-limit.js"
import { AuthRejected, OtpDeliveryFailed } from "../auth/supabase.js"
import { BookerError } from "../booker/errors.js"
import { DeckError } from "../deck/errors.js"
import { InterestError } from "../interest/errors.js"
import { MatchError } from "../match/errors.js"
import { MediaError } from "../media/errors.js"
import { MessageError } from "../message/errors.js"
import { OpenRoleError } from "../open-role/errors.js"
import { ProjectError } from "../project/errors.js"
import { StudioError } from "../talent/errors.js"
import { PublicReadRateLimited } from "../talent/public-rate-limit.js"

const mediaCode = {
  media_not_found: "NOT_FOUND",
  media_forbidden: "FORBIDDEN",
  upload_token_invalid: "BAD_REQUEST",
  upload_token_consumed: "BAD_REQUEST",
  upload_token_expired: "BAD_REQUEST",
  invalid_kind: "BAD_REQUEST",
  delete_not_allowed: "BAD_REQUEST",
} as const

const studioCode = {
  section_not_found: "NOT_FOUND",
  invalid_section_order: "BAD_REQUEST",
  unknown_attribute: "BAD_REQUEST",
  profile_create_failed: "INTERNAL_SERVER_ERROR",
  publish_not_ready: "PRECONDITION_FAILED",
  profile_suspended: "FORBIDDEN",
  talent_not_found: "NOT_FOUND",
  invalid_canvas: "BAD_REQUEST",
  unknown_category: "BAD_REQUEST",
  unknown_city: "BAD_REQUEST",
  unknown_skill: "BAD_REQUEST",
  unknown_language: "BAD_REQUEST",
  unknown_accent: "BAD_REQUEST",
  invalid_attribute_value: "BAD_REQUEST",
  credit_not_found: "NOT_FOUND",
  invalid_credit_order: "BAD_REQUEST",
  invalid_availability: "BAD_REQUEST",
  invalid_photo: "BAD_REQUEST",
  invalid_showreel: "BAD_REQUEST",
  photo_slots_full: "BAD_REQUEST",
} as const

const bookerCode = {
  unknown_city: "BAD_REQUEST",
  profile_required: "PRECONDITION_FAILED",
  unknown_category: "BAD_REQUEST",
  shortlist_not_found: "NOT_FOUND",
  saved_filter_not_found: "NOT_FOUND",
  saved_filter_name_taken: "CONFLICT",
  saved_filter_limit: "PRECONDITION_FAILED",
  not_on_shortlist: "BAD_REQUEST",
  work_email_unavailable: "PRECONDITION_FAILED",
  verification_already_pending: "CONFLICT",
  approval_required: "FORBIDDEN",
  invalid_avatar: "BAD_REQUEST",
} as const

const deckCode = {
  unknown_attribute: "BAD_REQUEST",
  sensitive_requires_brief: "BAD_REQUEST",
  invalid_attribute_filter: "BAD_REQUEST",
  session_not_found: "NOT_FOUND",
  session_ended: "PRECONDITION_FAILED",
  card_not_served: "BAD_REQUEST",
  already_decided: "CONFLICT",
  undo_limit: "FORBIDDEN",
  nothing_to_undo: "PRECONDITION_FAILED",
  interest_answered: "CONFLICT",
} as const

const interestCode = {
  interest_not_found: "NOT_FOUND",
  interest_closed: "CONFLICT",
  interest_expired: "PRECONDITION_FAILED",
  talent_profile_required: "PRECONDITION_FAILED",
} as const

const adminCode = {
  audit_cursor_not_found: "BAD_REQUEST",
  booker_not_found: "NOT_FOUND",
  invalid_ranking_setting: "BAD_REQUEST",
  role_not_on_board: "CONFLICT",
  role_not_removed: "CONFLICT",
  verification_not_active: "CONFLICT",
  verification_not_pending: "CONFLICT",
  verification_self_review: "PRECONDITION_FAILED",
  verification_manual_decision: "BAD_REQUEST",
} as const

const projectCode = {
  project_not_found: "NOT_FOUND",
  role_not_found: "NOT_FOUND",
  project_archived: "PRECONDITION_FAILED",
  booker_profile_required: "PRECONDITION_FAILED",
  unknown_category: "BAD_REQUEST",
  invalid_requirement: "BAD_REQUEST",
  sensitive_requires_brief: "BAD_REQUEST",
  unknown_city: "BAD_REQUEST",
  board_incomplete: "PRECONDITION_FAILED",
  removed_from_board: "FORBIDDEN",
  shoot_over: "PRECONDITION_FAILED",
  approval_lapsed: "FORBIDDEN",
} as const

const openRoleCode = {
  role_not_open: "NOT_FOUND",
  already_raised: "CONFLICT",
  weekly_cap_reached: "TOO_MANY_REQUESTS",
  portfolio_not_live: "PRECONDITION_FAILED",
  category_mismatch: "PRECONDITION_FAILED",
} as const

const matchCode = {
  match_not_found: "NOT_FOUND",
  role_not_found: "NOT_FOUND",
  role_required: "BAD_REQUEST",
  role_has_no_brief: "PRECONDITION_FAILED",
} as const

const messageCode = {
  conversation_not_found: "NOT_FOUND",
  media_not_usable: "BAD_REQUEST",
} as const

/** Map known domain failures to tRPC codes. Unexpected errors stay 500 and keep their cause. */
export function throwTrpc(error: unknown): never {
  if (error instanceof MediaError) {
    throw new TRPCError({
      code: mediaCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof StudioError) {
    throw new TRPCError({
      code: studioCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof ProjectError) {
    throw new TRPCError({
      code: projectCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof OpenRoleError) {
    throw new TRPCError({
      code: openRoleCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof AdminError) {
    throw new TRPCError({
      code: adminCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof DeckError) {
    throw new TRPCError({
      code: deckCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof InterestError) {
    throw new TRPCError({
      code: interestCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof MatchError) {
    throw new TRPCError({
      code: matchCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof MessageError) {
    throw new TRPCError({
      code: messageCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof BookerError) {
    throw new TRPCError({
      code: bookerCode[error.code],
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof PortfolioSectionValidationError) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof OtpRateLimited || error instanceof PublicReadRateLimited) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof UnderageError || error instanceof InvalidDateOfBirth) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof AuthRejected) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof OtpDeliveryFailed) {
    // Stays a 500 so Sentry still reports it; only the client-facing text is friendlier.
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: error.message,
      cause: error,
    })
  }
  if (error instanceof TRPCError) throw error
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Request failed",
    cause: error,
  })
}

export async function callProcedure<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throwTrpc(error)
  }
}
