"use server"

import { TRPCClientError } from "@trpc/client"
import { reviewProfessionalVerificationInput, withdrawVerificationInput } from "@workspace/schema"
import { refresh } from "next/cache"

import { adminCall } from "@/lib/api"

export async function reviewVerification(_: string | null, formData: FormData) {
  const input = reviewProfessionalVerificationInput.safeParse({
    verificationId: formData.get("verificationId"),
    decision: formData.get("decision"),
  })
  if (!input.success) return "Choose a valid review decision"
  try {
    await adminCall((api) => api.admin.verification.review.mutate(input.data))
  } catch (error) {
    if (!(error instanceof TRPCClientError)) throw error
    if (error.data?.code === "CONFLICT") refresh()
    return error.message
  }
  refresh()
  return null
}

export async function withdrawVerification(_: string | null, formData: FormData) {
  const input = withdrawVerificationInput.safeParse({
    verificationId: formData.get("verificationId"),
    reason: formData.get("reason"),
  })
  if (!input.success) return "Choose a reason"
  try {
    await adminCall((api) => api.admin.verification.withdraw.mutate(input.data))
  } catch (error) {
    if (!(error instanceof TRPCClientError)) throw error
    // Refreshing would drop this booker from the list, and the explanation with them.
    if (error.data?.code === "CONFLICT") return `${error.message}. Reload the page to see the latest list.`
    return error.message
  }
  refresh()
  return null
}
