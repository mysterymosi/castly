import { withSpring } from "react-native-reanimated"

/** The welcome screen's entrance: everything drops from above and settles with a little weight. */
export const fall = {
  /** Lets the splash screen finish fading before anything moves. */
  start: 220,
  to(value: number) {
    "worklet"
    return withSpring(value, { duration: 900, dampingRatio: 0.74 })
  },
}

/** The hero panel sliding up and down. Carries the finger's velocity when there is one. */
export function slide(value: number, velocity = 0) {
  "worklet"
  return withSpring(value, { duration: 480, dampingRatio: 0.9, velocity })
}
