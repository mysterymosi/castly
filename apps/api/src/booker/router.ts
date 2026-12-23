import {
  bookerProfileStateSchema,
  professionalVerificationStateSchema,
  setBookerAvatarInput,
  submitProfessionalVerificationInput,
  updateBookerProfileInput,
} from "@workspace/schema"

import { callProcedure } from "../trpc/errors.js"
import { bookerProcedure, router } from "../trpc/trpc.js"
import { setBookerAvatar } from "./avatar.js"
import { getProfessionalVerification, submitProfessionalVerification } from "./professional-review.js"
import {
  getBookerProfileState,
  submitBookerVerification,
  updateBookerProfile,
} from "./service.js"

/**
 * Booker mode is checked against the `user_modes` row on every call (`bookerProcedure`); no
 * client-sent mode is ever trusted.
 */
export const bookerRouter = router({
  getProfile: bookerProcedure.output(bookerProfileStateSchema).query(({ ctx }) => {
    return callProcedure(() => getBookerProfileState(ctx.db, ctx.userId))
  }),

  updateProfile: bookerProcedure
    .input(updateBookerProfileInput)
    .output(bookerProfileStateSchema)
    .mutation(({ ctx, input }) => {
      return callProcedure(() => updateBookerProfile(ctx.db, ctx.userId, input))
    }),

  /** The profile photo, from an uploaded image of the booker's own; null removes it. */
  setAvatar: bookerProcedure
    .input(setBookerAvatarInput)
    .output(bookerProfileStateSchema)
    .mutation(({ ctx, input }) => {
      return callProcedure(() => setBookerAvatar(ctx.db, ctx.userId, input.mediaId))
    }),

  /** Records a pending request. Reviews and approvals are handled separately. */
  submitVerification: bookerProcedure.output(bookerProfileStateSchema).mutation(({ ctx }) => {
    return callProcedure(() => submitBookerVerification(ctx.db, ctx.userId))
  }),

  professionalVerification: router({
    status: bookerProcedure
      .output(professionalVerificationStateSchema)
      .query(({ ctx }) => callProcedure(() => getProfessionalVerification(ctx.db, ctx.userId))),
    submit: bookerProcedure
      .input(submitProfessionalVerificationInput)
      .output(professionalVerificationStateSchema)
      .mutation(({ ctx, input }) => callProcedure(() => submitProfessionalVerification(ctx.db, ctx.userId, input))),
  }),
})
