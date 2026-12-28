import { emit, listen } from "@tauri-apps/api/event"
import { useEffect, useState } from "react"

import { usePerformanceStore, type TakeoffData } from "@/store/performanceStore"
import { useTelemetryStore, type Telemetry } from "@/store/telemetryStore"

type FmsTakeoff = Pick<TakeoffData, "v1" | "vr" | "v2" | "thrustSetting" | "packs" | "antiIce" | "flaps">

const FMS_TAKEOFF_EVENT = "fms-takeoff"
// The relay add-on answers every 5 s
const RELAY_TIMEOUT_MS = 15000

const THRUST: Record<number, string> = { 0: "toga", 1: "flex" }
const ANTI_ICE: Record<number, string> = { 0: "off", 1: "oneng", 2: "onengwing" }

// The relay sends 27 as 270, 27L as 271, 27C as 272, 27R as 273, and 0 when the FMS has no runway
function readFmsRunway(code: number): string {
  return code > 0 ? String(Math.floor(code / 10)).padStart(2, "0") + ["", "L", "C", "R"][code % 10] : ""
}

function readFmsTakeoff(t: Telemetry, planPacks?: string): FmsTakeoff | null {
  const thrustSetting = THRUST[t.fmsThrust]
  const antiIce = ANTI_ICE[t.fmsAntiIce]
  const speedsSet = t.fmsV1 > 0 && t.fmsVr > 0 && t.fmsV2 > 0
  // A new flight and a half-filled PERF page read 0, which also means TOGA, packs off and anti ice off
  if (!speedsSet || ![1, 2, 3].includes(t.fmsFlaps) || !thrustSetting || !antiIce) return null

  // The FMS has one OFF/APU option, so a plan already on APU TO PACK keeps it
  const packs = t.fmsPacks === 1 ? "on" : planPacks === "apu" ? "apu" : "off"
  return { v1: t.fmsV1, vr: t.fmsVr, v2: t.fmsV2, thrustSetting, packs, antiIce, flaps: String(t.fmsFlaps) }
}

// Main window only: fills the Takeoff Plan from the optional FMS relay add-on
export function useFmsTakeoff() {
  useEffect(() => {
    let lastReplies: number | null = null
    let lastApplied = ""
    let lastRunway = ""

    return useTelemetryStore.subscribe(({ telemetry: t }) => {
      if (!t || t.fmsReplies === lastReplies) return
      // The first count seen can be left over from a relay that has stopped
      const isNewReply = lastReplies !== null && t.fmsReplies > 0
      lastReplies = t.fmsReplies
      if (!isNewReply) return

      // Filled on its own, because the runway is usually known before the speeds
      const runway = readFmsRunway(t.fmsRunway)
      if (runway && runway !== lastRunway) {
        console.log("[FmsTakeoff] Takeoff runway filled from the FMS:", runway)
        void emit("takeoff-updated", { runway })
      }
      lastRunway = runway

      const fms = readFmsTakeoff(t, usePerformanceStore.getState().takeoff.packs)
      if (!fms) return
      void emit(FMS_TAKEOFF_EVENT, { ...fms, runway })

      // Only an FMS change is applied, so a manual edit stays until then
      const key = [t.fmsV1, t.fmsVr, t.fmsV2, t.fmsThrust, t.fmsPacks, t.fmsAntiIce, t.fmsFlaps].join()
      if (key === lastApplied) return
      lastApplied = key
      console.log("[FmsTakeoff] Takeoff Plan filled from the FMS:", fms)
      void emit("takeoff-updated", fms)
    })
  }, [])
}

// For the Takeoff Plan window: whether the plan matches the FMS, or null while the relay is silent
export function useMatchesFms(plan: TakeoffData): boolean | null {
  const [fms, setFms] = useState<(FmsTakeoff & { runway: string }) | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unlisten = listen<FmsTakeoff & { runway: string }>(FMS_TAKEOFF_EVENT, (event) => {
      setFms(event.payload)
      clearTimeout(timer)
      timer = setTimeout(() => setFms(null), RELAY_TIMEOUT_MS)
    })
    return () => {
      clearTimeout(timer)
      unlisten.then((f) => f())
    }
  }, [])

  if (!fms) return null
  // OFF and APU TO PACK are the same FMS option
  const { runway, packs, ...rest } = fms
  const packsMatch = (packs === "on") === (plan.packs === "on")
  const runwayMatches = !runway || runway === plan.runway.padStart(runway.length, "0")
  return packsMatch && runwayMatches && (Object.keys(rest) as (keyof typeof rest)[]).every((k) => rest[k] === plan[k])
}
