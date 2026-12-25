import { Redirect, type Href } from "expo-router"
import { useEffect, useState } from "react"

import { useSession } from "@/auth/session-provider"
import { modeHome, useActiveMode, type ActiveMode } from "@/mode/active-mode"

const modeSetup: Record<ActiveMode, Href> = {
  talent: "/studio/quick-start",
  booker: "/booker-setup",
}

/** Where the app opens: the active side's home tab, or its setup straight after signing up. */
export default function Index() {
  const { status, firstSetup, firstSetupOpened } = useSession()
  const mode = useActiveMode()
  // Held for this mount, so marking it opened doesn't change where this redirect is heading.
  const [setup] = useState(firstSetup)

  useEffect(() => {
    if (setup) firstSetupOpened()
  }, [setup, firstSetupOpened])

  if (status !== "signedIn") return <Redirect href="/welcome" />
  // With its anchor, so quick start opens over the studio and closes back to it.
  if (setup) return <Redirect href={modeSetup[setup]} withAnchor />
  return <Redirect href={modeHome[mode]} />
}
