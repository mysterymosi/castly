"use server"

import { TRPCClientError } from "@trpc/client"
import { removeOpenRoleInput, roleIdInput } from "@workspace/schema"
import { refresh } from "next/cache"

import { adminCall } from "@/lib/api"

/** Refreshes on success, and on a conflict: someone else already changed the role. */
async function run(call: Parameters<typeof adminCall>[0]) {
  try {
    await adminCall(call)
  } catch (error) {
    if (!(error instanceof TRPCClientError)) throw error
    if (error.data?.code === "CONFLICT") refresh()
    return error.message
  }
  refresh()
  return null
}

export async function removeRole(_: string | null, formData: FormData) {
  const input = removeOpenRoleInput.safeParse({ roleId: formData.get("roleId"), reason: formData.get("reason") })
  if (!input.success) return "Choose a reason"
  return run((api) => api.admin.openRoles.unpublish.mutate(input.data))
}

export async function allowRole(_: string | null, formData: FormData) {
  const input = roleIdInput.safeParse({ roleId: formData.get("roleId") })
  if (!input.success) return "Reload the page and try again"
  return run((api) => api.admin.openRoles.restore.mutate(input.data))
}
