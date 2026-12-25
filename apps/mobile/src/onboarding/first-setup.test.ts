import { beforeEach, expect, it, vi } from "vitest"

import { needsFirstSetup } from "@/onboarding/first-setup"
import { queryClient } from "@/trpc/query-client"

const answers = vi.hoisted(() => ({ booker: vi.fn(), studio: vi.fn() }))

vi.mock("@/trpc/query-client", async () => {
  const { QueryClient } = await import("@tanstack/react-query")
  return {
    queryClient: new QueryClient(),
    trpcQuery: {
      booker: { getProfile: { queryOptions: () => ({ queryKey: ["booker"], queryFn: answers.booker }) } },
      talent: { studio: { get: { queryOptions: () => ({ queryKey: ["studio"], queryFn: answers.studio }) } } },
    },
  }
})

const studio = (quickStartCompletedAt: string | null) => ({ talent: { profile: { quickStartCompletedAt } } })

beforeEach(() => {
  queryClient.clear()
})

it("sends a new booker and a new talent to setup", async () => {
  answers.booker.mockResolvedValue({ profile: null, cities: [] })
  answers.studio.mockResolvedValue(studio(null))
  expect(await needsFirstSetup("booker")).toBe(true)
  expect(await needsFirstSetup("talent")).toBe(true)
})

it("skips setup for an existing account that already finished it", async () => {
  answers.booker.mockResolvedValue({ profile: { vertical: "film" }, cities: [] })
  answers.studio.mockResolvedValue(studio("2026-12-01T00:00:00.000Z"))
  expect(await needsFirstSetup("booker")).toBe(false)
  expect(await needsFirstSetup("talent")).toBe(false)
})

it("opens the home tab, without retrying, when the profile can't be read", async () => {
  answers.booker.mockReset().mockRejectedValue(new Error("offline"))
  expect(await needsFirstSetup("booker")).toBe(false)
  expect(answers.booker).toHaveBeenCalledTimes(1)
})
