import { useEffect, useRef } from "react"

const TELEMETRY_TICK_MS = 100

export function useTelemetryTick(onTick: () => void | Promise<void>, intervalMs = TELEMETRY_TICK_MS) {
  const callback = useRef(onTick)
  callback.current = onTick
  const busy = useRef(false)

  useEffect(() => {
    const id = setInterval(async () => {
      // A slow sound check can outlast the interval, and overlapping ticks repeat calls that are already done
      if (busy.current) return
      busy.current = true
      try {
        await callback.current()
      } finally {
        busy.current = false
      }
    }, intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
}
