import { browseOpenRolesInput, openRoleListSchema, raiseHandOutput, roleIdInput, whosHiringSchema } from "@workspace/schema"

import { callProcedure } from "../trpc/errors.js"
import { router, talentProcedure } from "../trpc/trpc.js"
import { browseOpenRoles, raiseHand, whosHiring } from "./service.js"

/** The open-roles board, as talent sees it (PRD §7.4). */
export const openRoleRouter = router({
  browse: talentProcedure
    .input(browseOpenRolesInput)
    .output(openRoleListSchema)
    .query(({ ctx, input }) => {
      return callProcedure(() => browseOpenRoles(ctx.db, ctx.userId, input))
    }),

  /** One tap, no message. Lifts the talent in that role's deck; the booker owes no reply. */
  raiseHand: talentProcedure
    .input(roleIdInput)
    .output(raiseHandOutput)
    .mutation(({ ctx, input }) => {
      return callProcedure(() => raiseHand(ctx.db, ctx.userId, input.roleId))
    }),

  /** Proof of demand: totals by kind of booker, with no one to contact. */
  whosHiring: talentProcedure
    .output(whosHiringSchema)
    .query(({ ctx }) => callProcedure(() => whosHiring(ctx.db, ctx.userId))),
})
