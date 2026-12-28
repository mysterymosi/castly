import { expect, it } from "vitest"

import { goalTracker } from "@/deck/goal-reached"

const swiped = (shortlisted: number, target: number | null = 5) => ({
  shortlistId: "list",
  goal: { target, shortlisted },
})

it("reports the interest that reaches the goal, and none before or after it", () => {
  const reached = goalTracker()
  expect(reached("s1", "interest", swiped(4))).toBeNull()
  expect(reached("s1", "interest", swiped(5))).toEqual({ sessionId: "s1", target: 5, shortlistId: "list" })
  expect(reached("s1", "interest", swiped(6))).toBeNull()
})

it("stays quiet for a pass or a save made while the count sits at the goal", () => {
  const reached = goalTracker()
  expect(reached("s1", "pass", swiped(5))).toBeNull()
  expect(reached("s1", "save", swiped(5))).toBeNull()
})

it("reports once when an undo and another interest reach the same goal again", () => {
  const reached = goalTracker()
  expect(reached("s1", "interest", swiped(5))).not.toBeNull()
  expect(reached("s1", "interest", swiped(5))).toBeNull()
})

it("reports again for a higher goal, and for the same goal in a new session", () => {
  const reached = goalTracker()
  expect(reached("s1", "interest", swiped(5))).not.toBeNull()
  expect(reached("s1", "interest", swiped(10, 10))).toMatchObject({ target: 10 })
  expect(reached("s2", "interest", swiped(5))).toMatchObject({ sessionId: "s2" })
})

it("never reports without a goal", () => {
  expect(goalTracker()("s1", "interest", swiped(5, null))).toBeNull()
})
