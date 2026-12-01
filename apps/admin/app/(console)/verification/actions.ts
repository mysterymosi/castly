"use server"

import { TRPCClientError } from "@trpc/client"
import { reviewProfessionalVerificationInput } from "@workspace/schema"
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
