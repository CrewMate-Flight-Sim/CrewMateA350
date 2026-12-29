import { useEffect, useRef } from "react"

import { useTelemetryTick } from "@/hooks/useTelemetryTick"
import { executeFlow } from "@/services/flows/flowRunner"
import { useFlowStore } from "@/store/flowStore"
import { useGoAroundStore } from "@/store/goAroundStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { Telemetry } from "@/store/telemetryStore"

interface AutoFlow {
  flowId: string
  when: (t: Telemetry, prev: Telemetry) => boolean
  // Each flow fires once, until this happens
  rearmOn: "takeoff" | "touchdown"
  rearmOnGoAround?: boolean
}

// At most one flow per group starts in a tick, the first that matches
const AUTO_FLOW_GROUPS: AutoFlow[][] = [
  [
    {
      flowId: "after_start",
      when: (t, prev) => !!t.onGround && prev.ignitionKnob === 2 && t.ignitionKnob === 1,
      rearmOn: "takeoff"
    },
    {
      // THR levers moved to the CLB detent
      flowId: "packs_on",
      when: (t, prev) => !t.onGround && !prev.thrustLeverClb && t.thrustLeverClb === 1,
      rearmOn: "touchdown"
    },
    {
      flowId: "landing",
      when: (t, prev) => !t.onGround && prev.landingGear === 0 && t.landingGear === 1,
      rearmOn: "touchdown",
      rearmOnGoAround: true
    }
  ],
  [
    {
      flowId: "after_takeoff",
      when: (t, prev) => !t.onGround && prev.flapsIndex > 0 && t.flapsIndex === 0,
      rearmOn: "touchdown",
      rearmOnGoAround: true
    },
    {
      flowId: "after_landing",
      when: (t, prev) => !!t.onGround && prev.spoilersArmed === 1 && t.spoilersArmed === 0,
      rearmOn: "takeoff"
    },
    {
      flowId: "climb_ten_thousand_flow",
      when: (t, prev) => !t.onGround && t.vs > 100 && prev.alt < 10000 && t.alt >= 10000,
      rearmOn: "touchdown"
    },
    {
      flowId: "desc_ten_thousand_flow",
      when: (t, prev) => !t.onGround && t.vs < -100 && prev.alt > 10000 && t.alt <= 10000,
      rearmOn: "touchdown"
    },
    {
      flowId: "shutdown",
      when: (t, prev) =>
        !!t.onGround && (prev.mixture1 === 1 || prev.mixture2 === 1) && t.mixture1 === 0 && t.mixture2 === 0,
      rearmOn: "takeoff"
    }
  ]
]

const AUTO_FLOWS = AUTO_FLOW_GROUPS.flat()

export function useAutoFlows() {
  const triggered = useRef(new Set<string>())
  const prev = useRef<Telemetry | null>(null)
  const phase = useRef<"ground" | "airborne">("ground")

  const rearm = (matches: (flow: AutoFlow) => boolean | undefined) => {
    for (const flow of AUTO_FLOWS) if (matches(flow)) triggered.current.delete(flow.flowId)
  }

  const goAroundCount = useRef(useGoAroundStore.getState().count)
  useEffect(() => {
    return useGoAroundStore.subscribe((s) => {
      if (s.count !== goAroundCount.current) {
        goAroundCount.current = s.count
        rearm((flow) => flow.rearmOnGoAround)
      }
    })
  }, [])

  const tick = () => {
    const t = useTelemetryStore.getState().telemetry
    if (!t) {
      // Sim closed: the next flight starts fresh
      prev.current = null
      triggered.current.clear()
      return
    }
    if (t.isSlewActive) return

    // Seeded from live telemetry, or a switch already on at app start (e.g. ignition) would look like an edge
    const p = prev.current
    if (!p) {
      prev.current = t
      phase.current = t.onGround ? "ground" : "airborne"
      return
    }

    if (phase.current === "ground" && !t.onGround && t.vs > 200) {
      phase.current = "airborne"
      rearm((flow) => flow.rearmOn === "takeoff")
    }

    if (phase.current === "airborne" && t.onGround && t.ias < 80) {
      phase.current = "ground"
      rearm((flow) => flow.rearmOn === "touchdown")
    }

    if (useFlowStore.getState().executionState === "running") {
      // Mixtures keep their old value, so an engine cut off by its own flow still triggers the shutdown flow
      prev.current = { ...t, mixture1: p.mixture1, mixture2: p.mixture2 }
      return
    }

    for (const group of AUTO_FLOW_GROUPS) {
      const due = group.find((flow) => !triggered.current.has(flow.flowId) && flow.when(t, p))
      if (!due) continue
      triggered.current.add(due.flowId)
      void executeFlow(due.flowId)
    }

    prev.current = t
  }

  useTelemetryTick(tick)
}
