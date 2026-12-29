import { ALL_FLOWS } from "@/services/flows/flowLoader"
import type { Telemetry } from "@/store/telemetryStore"
import type { Flow } from "@/types/flow"

type FlowPhase = "preflight" | "departure" | "flight" | "arrival"

const PHASES: { id: FlowPhase; label: string; flowIds: string[] }[] = [
  { id: "preflight", label: "Preflight", flowIds: ["prelim_cockpit_prep", "cockpit_prep", "before_start"] },
  {
    id: "departure",
    label: "Start, taxi and takeoff",
    flowIds: ["after_start", "after_start_e2", "clear_left", "after_flight_controls_check", "before_takeoff", "takeoff"]
  },
  {
    id: "flight",
    label: "In flight",
    flowIds: ["packs_on", "after_takeoff", "climb_ten_thousand_flow", "desc_ten_thousand_flow", "landing"]
  },
  {
    id: "arrival",
    label: "After landing",
    flowIds: ["after_landing", "shutdown_eng1", "shutdown_eng2", "shutdown", "securing_aircraft"]
  }
]

const ARRIVAL_AFTER = new Set(["desc_ten_thousand_flow", "landing", "after_landing", "shutdown_eng1", "shutdown_eng2"])
const PHASE_FLOW_IDS = new Set(PHASES.flatMap((p) => p.flowIds))

export function getFlowPhase(telemetry: Telemetry | null, lastCompletedFlowId: string | null): FlowPhase {
  if (!telemetry) return "preflight"
  if (telemetry.onGround < 0.5) return "flight"
  if (lastCompletedFlowId && ARRIVAL_AFTER.has(lastCompletedFlowId)) return "arrival"
  return telemetry.mixture1 >= 0.5 || telemetry.mixture2 >= 0.5 ? "departure" : "preflight"
}

// The current phase comes first; flows in no phase (curtains, table) go last
export function getFlowGroups(phase: FlowPhase): { label: string; flows: Flow[] }[] {
  const ordered = [...PHASES.filter((p) => p.id === phase), ...PHASES.filter((p) => p.id !== phase)]
  const groups = ordered.map((p) => ({ label: p.label, flows: ALL_FLOWS.filter((f) => p.flowIds.includes(f.id)) }))
  return [...groups, { label: "Cabin", flows: ALL_FLOWS.filter((f) => !PHASE_FLOW_IDS.has(f.id)) }]
}
