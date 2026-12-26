import { browseOpenRolesInput, openRoleListSchema } from "@workspace/schema"

import { callProcedure } from "../trpc/errors.js"
import { router, talentProcedure } from "../trpc/trpc.js"
import { browseOpenRoles } from "./service.js"

/** The open-roles board, as talent sees it (PRD §7.4). */
export const openRoleRouter = router({
  browse: talentProcedure
    .input(browseOpenRolesInput)
    .output(openRoleListSchema)
    .query(({ ctx, input }) => {
      return callProcedure(() => browseOpenRoles(ctx.db, ctx.userId, input))
    }),
})
