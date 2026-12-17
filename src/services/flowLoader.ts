import { readSimvar } from "@/API/simvarApi"
import afterTakeoff from "@/data/flows/10_after_takeoff.json"
import climbTenThousand from "@/data/flows/11_climb_ten_thousand_flow.json"
import descTenThousand from "@/data/flows/12_desc_ten_thousand_flow.json"
import landing from "@/data/flows/13_landing.json"
import afterLanding from "@/data/flows/14_after_landing.json"
import shutdown_e1 from "@/data/flows/14a_shutdown_eng1.json"
import shutdown_e2 from "@/data/flows/14b_shutdown_eng2.json"
import parking from "@/data/flows/15_shutdown.json"
import prelimCockpitPrep from "@/data/flows/1_prelim_cockpit_prep.json"
import cockpitPrep from "@/data/flows/2_cockpit_prep.json"
import beforeStart from "@/data/flows/3_before_start.json"
import afterStart from "@/data/flows/4_after_start.json"
import afterStartE2 from "@/data/flows/4a_after_start_e2.json"
import clearLeft from "@/data/flows/5_clear_left.json"
import afterControlsCheck from "@/data/flows/6_after_flight_controls_check.json"
import beforeTakeoff from "@/data/flows/7_before_takeoff.json"
import takeoff from "@/data/flows/8_takeoff.json"
import packsOn from "@/data/flows/9_packs_on.json"
import curtains_close from "@/data/flows/curtains_close.json"
import curtains_open from "@/data/flows/curtains_open.json"
import table_close from "@/data/flows/table_close.json"
import table_open from "@/data/flows/table_open.json"
import { usePerformanceStore } from "@/store/performanceStore"
import type { Flow, FlowStep } from "@/types/flow"

export const ALL_FLOWS: Flow[] = [
  prelimCockpitPrep,
  cockpitPrep,
  beforeStart,
  afterStart,
  afterStartE2,
  clearLeft,
  afterControlsCheck,
  beforeTakeoff,
  takeoff,
  packsOn,
  afterTakeoff,
  climbTenThousand,
  descTenThousand,
  landing,
  afterLanding,
  shutdown_e1,
  shutdown_e2,
  parking,
  curtains_open,
  curtains_close,
  table_open,
  table_close
] as Flow[]

export function getFlowById(id: string): Flow | undefined {
  return ALL_FLOWS.find((f) => f.id === id)
}

// A switch the flow sets from the plan: the write to make, and the value that confirms it
function switchVars(name: string, lvar: string, on: boolean): Record<string, string> {
  const value = on ? "1" : "0"
  return { [`${name}_cmd`]: `${value} (>L:${lvar})`, [`${name}_expect`]: value }
}

// The FMS PERF TO flaps since iniBuilds 1.2.6: 5 → flaps 1, 2 → flaps 2, 3 → flaps 3
const TO_FLAPS_MAP: Record<number, string> = { 5: "1", 2: "2", 3: "3" }

async function getTemplateVars(): Promise<Record<string, string>> {
  const { takeoff, landing } = usePerformanceStore.getState()

  const toFlapsConf = await readSimvar("(L:TO_FLAPS_CONF)")

  // With APU TO PACK the packs stay on and run on APU bleed
  const packsOn = takeoff.packs !== "off"
  const apuPacks = takeoff.packs === "apu"

  const antiIce = takeoff.antiIce ?? "off"
  const engAntiIce = antiIce === "oneng" || antiIce === "onengwing"
  const wingAntiIce = antiIce === "onengwing"
  const landingAntiIce = (landing.antiIce ?? "off") === "oneng"
  const landingLs = landing.ls === true

  return {
    flaps: toFlapsConf !== null ? (TO_FLAPS_MAP[toFlapsConf] ?? "") : "",
    ...switchVars("pack1", "INI_AIR_PACK1_BUTTON", packsOn),
    ...switchVars("pack2", "INI_AIR_PACK2_BUTTON", packsOn),
    ...switchVars("apu_bleed", "INI_AIR_BLEED_APU", apuPacks),
    ...switchVars("anti_ice_eng1", "INI_ENG_ANTI_ICE1_STATE", engAntiIce),
    ...switchVars("anti_ice_eng2", "INI_ENG_ANTI_ICE2_STATE", engAntiIce),
    ...switchVars("anti_ice_wing", "INI_WING_ANTI_ICE1_STATE", wingAntiIce),
    ...switchVars("landing_anti_ice_eng1", "INI_ENG_ANTI_ICE1_STATE", landingAntiIce),
    ...switchVars("landing_anti_ice_eng2", "INI_ENG_ANTI_ICE2_STATE", landingAntiIce),
    ...switchVars("landing_ls", "INI_LS_FO", landingLs)
  }
}

function resolveString(str: string, vars: Record<string, string>): string {
  return str.replace(/\{(\w+)\}/g, (match, key: string) => vars[key] ?? match)
}

async function resolveStep(step: FlowStep, vars?: Record<string, string>): Promise<FlowStep> {
  const templateVars = vars ?? (await getTemplateVars())
  const resolvedOnlyIf = step.only_if
    ? {
        ...step.only_if,
        ...("read" in step.only_if
          ? { read: resolveString(step.only_if.read, templateVars) }
          : { option: resolveString(step.only_if.option, templateVars) }),
        one_of: step.only_if.one_of.map((value) =>
          typeof value === "string" ? resolveString(value, templateVars) : value
        )
      }
    : undefined

  return {
    ...step,
    label: resolveString(step.label, templateVars),
    read: resolveString(step.read, templateVars),
    on: resolveString(step.on, templateVars),
    release: step.release ? resolveString(step.release, templateVars) : undefined,
    expect: typeof step.expect === "string" ? parseFloat(resolveString(step.expect, templateVars)) : step.expect,
    only_if: resolvedOnlyIf
  }
}

export async function resolveFlow(flow: Flow): Promise<Flow> {
  const vars = await getTemplateVars()
  return {
    ...flow,
    steps: await Promise.all(flow.steps.map((s) => resolveStep(s, vars)))
  }
}
