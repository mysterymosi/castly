import {
  adminBookerIdInput,
  adminBookerSearchInput,
  adminBookerSearchSchema,
  adminDeckBookerSchema,
  adminDeckRunInput,
  adminDeckRunSchema,
  adminDeckSessionInput,
  adminDeckSessionSchema,
  adminOpenRolesInput,
  adminOpenRolesSchema,
  adminSensitiveAuditInput,
  adminSensitiveAuditSchema,
  healthSchema,
  professionalApprovalsInput,
  professionalApprovalsSchema,
  professionalQueueInput,
  professionalQueueSchema,
  rankingSettingsSchema,
  rankingSettingUpdateInput,
  removeOpenRoleInput,
  reviewProfessionalVerificationInput,
  roleIdInput,
  updateVerticalWeightInput,
  verticalWeightsStateSchema,
  withdrawVerificationInput,
} from "@workspace/schema"

import { listVerticalWeights, setVerticalWeight } from "../booker/vertical-weights.js"
import { listProfessionalVerifications, reviewProfessionalVerification } from "../booker/professional-review.js"
import { listApprovals, withdrawVerification } from "../booker/withdrawal.js"
import { listForModeration, liftRemoval, removeFromBoard } from "../open-role/moderation.js"
import { callProcedure } from "../trpc/errors.js"
import { inspectorBooker, inspectSession, runInspectorDeck, searchBookers } from "./deck-inspector.js"
import { listRankingSettings, updateRankingSetting } from "./ranking-settings.js"
import { listSensitiveAudit } from "./sensitive-audit.js"
import { adminProcedure, router } from "../trpc/trpc.js"

/** Ops console procedures. Every one is behind `adminProcedure` (the `user_modes` admin row). */
export const adminRouter = router({
  verification: router({
    queue: adminProcedure
      .input(professionalQueueInput)
      .output(professionalQueueSchema)
      .query(({ ctx, input }) => callProcedure(() => listProfessionalVerifications(ctx.db, input.page))),
    review: adminProcedure
      .input(reviewProfessionalVerificationInput)
      .output(healthSchema)
      .mutation(({ ctx, input }) => callProcedure(() => reviewProfessionalVerification(ctx.db, ctx.userId, input))),

    /** Bookers who are verified now, or approvals that were withdrawn. */
    approvals: adminProcedure
      .input(professionalApprovalsInput)
      .output(professionalApprovalsSchema)
      .query(({ ctx, input }) => callProcedure(() => listApprovals(ctx.db, input))),

    /** Ends a booker's access to talent. There is no undo; they apply again. */
    withdraw: adminProcedure
      .input(withdrawVerificationInput)
      .output(healthSchema)
      .mutation(({ ctx, input }) => callProcedure(() => withdrawVerification(ctx.db, ctx.userId, input))),
  }),

  /** Booker vertical → category cold-start weights (PRD §7.9), editable without a deploy. */
  verticalWeights: router({
    list: adminProcedure.output(verticalWeightsStateSchema).query(({ ctx }) => {
      return callProcedure(() => listVerticalWeights(ctx.db))
    }),

    update: adminProcedure
      .input(updateVerticalWeightInput)
      .output(verticalWeightsStateSchema)
      .mutation(({ ctx, input }) => {
        return callProcedure(() => setVerticalWeight(ctx.db, ctx.userId, input))
      }),
  }),

  bookers: router({
    search: adminProcedure
      .input(adminBookerSearchInput)
      .output(adminBookerSearchSchema)
      .query(({ ctx, input }) => callProcedure(() => searchBookers(ctx.db, input.query))),
  }),

  openRoles: router({
    list: adminProcedure
      .input(adminOpenRolesInput)
      .output(adminOpenRolesSchema)
      .query(({ ctx, input }) => callProcedure(() => listForModeration(ctx.db, input))),

    /** Takes a role off the board, e.g. one that asks talent for a fee. It stays off until `restore`. */
    unpublish: adminProcedure
      .input(removeOpenRoleInput)
      .output(healthSchema)
      .mutation(({ ctx, input }) => callProcedure(() => removeFromBoard(ctx.db, ctx.userId, input))),

    /** Lets the booker publish a removed role again. */
    restore: adminProcedure
      .input(roleIdInput)
      .output(healthSchema)
      .mutation(({ ctx, input }) => callProcedure(() => liftRemoval(ctx.db, input.roleId))),
  }),

  sensitiveAudit: router({
    list: adminProcedure.input(adminSensitiveAuditInput).output(adminSensitiveAuditSchema)
      .query(({ ctx, input }) => callProcedure(() => listSensitiveAudit(ctx.db, input))),
  }),

  /** Deck inspector (TECH_SPEC §19): why each card ranked where it did. Sensitive replays are audited. */
  deck: router({
    booker: adminProcedure
      .input(adminBookerIdInput)
      .output(adminDeckBookerSchema)
      .query(({ ctx, input }) => callProcedure(() => inspectorBooker(ctx.db, input.bookerId))),

    run: adminProcedure
      .input(adminDeckRunInput)
      .output(adminDeckRunSchema)
      .query(({ ctx, input }) => callProcedure(() => runInspectorDeck(ctx.db, ctx.userId, input))),

    session: adminProcedure
      .input(adminDeckSessionInput)
      .output(adminDeckSessionSchema)
      .query(({ ctx, input }) => callProcedure(() => inspectSession(ctx.db, input))),
  }),

  /** Stage 2 weights and stage 3 fairness settings (`ranking_weights`), editable live. */
  rankingWeights: router({
    list: adminProcedure
      .output(rankingSettingsSchema)
      .query(({ ctx }) => callProcedure(() => listRankingSettings(ctx.db))),

    update: adminProcedure
      .input(rankingSettingUpdateInput)
      .output(rankingSettingsSchema)
      .mutation(({ ctx, input }) => callProcedure(() => updateRankingSetting(ctx.db, ctx.userId, input))),
  }),
})
