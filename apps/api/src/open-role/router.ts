import { openRoleListSchema } from "@workspace/schema"

import { callProcedure } from "../trpc/errors.js"
import { router, talentProcedure } from "../trpc/trpc.js"
import { listOpenRoles } from "./service.js"

/** The open-roles board, as talent sees it (PRD §7.4). */
export const openRoleRouter = router({
  browse: talentProcedure.output(openRoleListSchema).query(({ ctx }) => {
    return callProcedure(async () => ({ roles: await listOpenRoles(ctx.db) }))
  }),
})
