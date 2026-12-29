import { useEffect, useRef } from "react"

import { useTelemetryTick } from "@/hooks/useTelemetryTick"
import { executeFlow } from "@/services/flows/flowRunner"
import { useFlowStore } from "@/store/flowStore"
import { useGoAroundStore } from "@/store/goAroundStore"
import { useTelemetryStore } from "@/store/telemetryStore"

// Auto flows fire once per phase; the ground/airborne transitions re-arm them
interface TriggeredFlags {
  afterStart: boolean
  packsOn: boolean
  afterTakeoff: boolean
  landing: boolean
  afterLanding: boolean
  climbTenK: boolean
  descTenK: boolean
  shutdown: boolean
}

interface PrevValues {
  ignitionKnob: number
  flapsIndex: number
  spoilersArmed: number
  landingGear: number
  alt: number
  mixture1: number
  mixture2: number
  thrustLeverClb: number
}

export function useAutoFlows() {
  const triggered = useRef<TriggeredFlags>({
    afterStart: false,
    packsOn: false,
    afterTakeoff: false,
    landing: false,
    afterLanding: false,
    climbTenK: false,
    descTenK: false,
    shutdown: false
  })

  const prev = useRef<PrevValues>({
    ignitionKnob: 0,
    flapsIndex: 0,
    spoilersArmed: 0,
    landingGear: 1,
    alt: 0,
    mixture1: 1,
    mixture2: 1,
    thrustLeverClb: 0
  })

  const phase = useRef<"ground" | "airborne">("ground")
  const primed = useRef(false)

  // Re-arm after-takeoff flow on go-around
  const goAroundCount = useRef(useGoAroundStore.getState().count)
  useEffect(() => {
    return useGoAroundStore.subscribe((s) => {
      if (s.count !== goAroundCount.current) {
        goAroundCount.current = s.count
        triggered.current.afterTakeoff = false
        triggered.current.landing = false
      }
    })
  }, [])

  const tick = () => {
    const t = useTelemetryStore.getState().telemetry
    if (!t || t.isSlewActive) return

    // Seeded from live telemetry, or a switch already on at app start (e.g. ignition) would look like an edge
    if (!primed.current) {
      primed.current = true
      prev.current.ignitionKnob = t.ignitionKnob ?? 0
      prev.current.flapsIndex = t.flapsIndex ?? 0
      prev.current.spoilersArmed = t.spoilersArmed ?? 0
      prev.current.landingGear = t.landingGear ?? 1
      prev.current.alt = t.alt ?? 0
      prev.current.thrustLeverClb = t.thrustLeverClb ?? 0
      prev.current.mixture1 = t.mixture1 ?? 1
      prev.current.mixture2 = t.mixture2 ?? 1
      phase.current = t.onGround ? "ground" : "airborne"
      return
    }

    const fl = triggered.current
    const p = prev.current
    const isRunning = useFlowStore.getState().executionState === "running"

    if (phase.current === "ground" && !t.onGround && t.vs > 200) {
      // Ground → Airborne
      phase.current = "airborne"
      fl.afterStart = false
      fl.shutdown = false
      fl.afterLanding = false
    }

    if (phase.current === "airborne" && t.onGround && t.ias < 80) {
      // Airborne → Ground
      phase.current = "ground"
      fl.afterTakeoff = false
      fl.landing = false
      fl.packsOn = false
      fl.climbTenK = false
      fl.descTenK = false
    }

    if (!isRunning) {
      // After Start: ignition knob 0 → 1 while on ground
      if (!fl.afterStart && t.onGround && p.ignitionKnob === 2 && t.ignitionKnob === 1) {
        fl.afterStart = true
        executeFlow("after_start")
      }

      // Packs on: THR lever moved to CLB detent while airborne
      else if (!fl.packsOn && !t.onGround && !p.thrustLeverClb && t.thrustLeverClb === 1) {
        fl.packsOn = true
        executeFlow("packs_on")
      }

      // Landing: gear extended while airborne
      else if (!fl.landing && !t.onGround && p.landingGear === 0 && t.landingGear === 1) {
        fl.landing = true
        executeFlow("landing")
      }

      if (!fl.afterTakeoff && !t.onGround && p.flapsIndex > 0 && t.flapsIndex === 0) {
        fl.afterTakeoff = true
        executeFlow("after_takeoff")
      }

      // After Landing: spoilers disarmed on ground
      else if (!fl.afterLanding && t.onGround && p.spoilersArmed === 1 && t.spoilersArmed === 0) {
        fl.afterLanding = true
        executeFlow("after_landing")
      }

      // Climb through 10,000 ft
      else if (!fl.climbTenK && !t.onGround && t.vs > 100 && p.alt < 10000 && t.alt >= 10000) {
        fl.climbTenK = true
        executeFlow("climb_ten_thousand_flow")
      }

      // Descend through 10,000 ft
      else if (!fl.descTenK && !t.onGround && t.vs < -100 && p.alt > 10000 && t.alt <= 10000) {
        fl.descTenK = true
        executeFlow("desc_ten_thousand_flow")
      }

      // Shutdown: both engine master switches to cutoff on ground
      else if (
        !fl.shutdown &&
        t.onGround &&
        (p.mixture1 === 1 || p.mixture2 === 1) &&
        t.mixture1 === 0 &&
        t.mixture2 === 0
      ) {
        fl.shutdown = true
        executeFlow("shutdown")
      }
    }

    p.thrustLeverClb = t.thrustLeverClb ?? 0
    p.ignitionKnob = t.ignitionKnob ?? 0
    p.flapsIndex = t.flapsIndex ?? 0
    p.spoilersArmed = t.spoilersArmed ?? 0
    p.landingGear = t.landingGear ?? 1
    p.alt = t.alt ?? 0
    // Not updated while a flow runs, so an engine cut off by its own flow still triggers the shutdown flow
    if (!isRunning) {
      p.mixture1 = t.mixture1 ?? 1
      p.mixture2 = t.mixture2 ?? 1
    }
  }

  useTelemetryTick(tick)
}
