"use client"

import { useEffect, useState } from "react"

export function QueueAge({ initialSeconds }: { initialSeconds: number }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  const total = initialSeconds + elapsed
  const days = Math.floor(total / 86400)
  const hours = Math.floor(total / 3600) % 24
  const minutes = Math.floor(total / 60) % 60
  const seconds = total % 60
  return (
    <span className="tabular-nums">
      {days > 0 ? `${days}d ` : ""}{hours > 0 || days > 0 ? `${hours}h ` : ""}
      {minutes}m{days === 0 && hours === 0 ? ` ${seconds}s` : ""}
    </span>
  )
}
