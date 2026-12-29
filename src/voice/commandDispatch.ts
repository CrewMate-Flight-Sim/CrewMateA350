import { simvarGet, simvarSet } from "@/API/simvarApi"
import { delay } from "@/lib/utils"
import { playSound, playSoundSequence } from "@/services/audio/playSounds"
import { buildGoAroundAltSequence, buildPassingAltitudeSequence } from "@/services/audio/soundSequences"
import { abortChecklist, executeChecklist } from "@/services/checklists/checklistRunner"
import { executeFlow } from "@/services/flows/flowRunner"
import { useFlowStore } from "@/store/flowStore"
import { useGroundEngineerStore } from "@/store/groundEngineerStore"
import { usePassingAltitudeStore } from "@/store/passingAltitudeStore"
import { usePerformanceStore } from "@/store/performanceStore"
import { usePreflightTimerStore } from "@/store/preflightTimerStore"
import { useRtoStore } from "@/store/rtoStore"
import { useSettingsStore } from "@/store/settingsStore"
import { useTelemetryStore } from "@/store/telemetryStore"

import { setEngAntiIce, setWingAntiIce } from "./commands/antiIce"
import { setStartAPU } from "./commands/apu"
import {
  setAirspeedDial,
  setAltitudeDial,
  setAPPR,
  setAutoPilot,
  setBird,
  setFlightDirector,
  setHeadingDial,
  setLOC,
  setLevelOff,
  setManagedAlt,
  setManagedHeading,
  setManagedSpeed,
  setSelAlt,
  setSelHeading,
  setSelSpeed
} from "./commands/autoPilot"
import { setStdBaro } from "./commands/baro"
import { setBrakeFan } from "./commands/brakeFan"
import { setDoorSlides } from "./commands/doorSlides"
import { setIgnKnob, startEngine2 } from "./commands/engine"
import { setFlaps } from "./commands/flaps"
import { flightControlsCheck } from "./commands/flightControlsCheck"
import { setGearHandle } from "./commands/gear"
import { executeGoAround } from "./commands/goAround"
import { callPushback, disconnectAllGround, setACU, setASU, setGPU } from "./commands/groundServices"
import { setLandingLights, setStrobeLights, setTaxiLights } from "./commands/lights"
import { setSeatBelts } from "./commands/seatBelts"
import { setWipers } from "./commands/wipers"

const randomDelay = (min: number, max: number) => delay(min + Math.random() * (max - min))

const gePack = () => useSettingsStore.getState().geSoundPack

// Commands that are allowed to fire even while a checklist is running.
export const CHECKLIST_ABORT_COMMANDS = new Set(["checklist_cancel"])

// Still work during the walkaround: the ground engineer is someone else, and the timer is how the PF gets through it
export const FO_AWAY_ALLOWED_COMMANDS = new Set([
  "ground_call",
  "pushback_request",
  "connect_gpu",
  "disconnect_gpu",
  "connect_asu",
  "disconnect_asu",
  "connect_acu",
  "disconnect_acu",
  "disconnect_all_ground",
  "prepare_aircraft"
])

// ─── Discrete command map ─────────────────────────────────────────────────────

type CommandHandler = () => void | Promise<void>

// The FO answers "check" while doing it
const ack =
  (action: () => unknown): CommandHandler =>
  async () => {
    playSound("check.ogg")
    await action()
  }

// Not every A350 has brake fans, and the FO questions the call on one without them
const brakeFan =
  (position: number): CommandHandler =>
  async () => {
    const isFitted = (await simvarGet("(L:INI_OPTION_BRAKE_FANS)")) === 1
    if (isFitted) {
      playSound("check.ogg")
      await setBrakeFan(position)
    } else {
      playSound("are_you_sure.ogg")
    }
  }

// The ground engineer only answers after "ground call", once per call, and takes a moment to do it
const groundService =
  (action: () => Promise<void>, sound: string, minMs = 3000, maxMs = 8000): CommandHandler =>
  async () => {
    if (!useGroundEngineerStore.getState().isActive) return
    useGroundEngineerStore.getState().deactivate()
    await randomDelay(minMs, maxMs)
    await action()
    await playSound(sound, { pack: gePack() })
  }

// No checklist if the flow was cancelled or refused
const secureAircraft = async () => {
  await executeFlow("securing_aircraft")
  const { currentFlow, executionState } = useFlowStore.getState()
  if (currentFlow?.id === "securing_aircraft" && executionState === "completed")
    await executeChecklist("secure_aircraft")
}

export const DISCRETE_COMMAND_MAP: Record<string, CommandHandler> = {
  // ── Gear ──────────────────────────────────────────────────────────────────
  gear_up: () => setGearHandle(0),
  gear_down: () => setGearHandle(1),

  // ── Flaps ─────────────────────────────────────────────────────────────────
  flaps_0: () => setFlaps(0),
  flaps_1: () => setFlaps(1),
  flaps_2: () => setFlaps(2),
  flaps_3: () => setFlaps(3),
  flaps_full: () => setFlaps(4),
  go_around_flaps: () => executeGoAround(),

  // ── Brake Fan ─────────────────────────────────────────────────────────────
  brake_fan_on: brakeFan(1),
  brake_fan_off: brakeFan(0),

  // Control handover
  you_have_ctrl: () => playSound("i_have_ctrl.ogg"),
  i_have_ctrl: () => playSound("you_have_ctrl.ogg"),

  // ── Lights ────────────────────────────────────────────────────────────────
  landing_lights_on: ack(() => setLandingLights(1)),
  landing_lights_off: ack(() => setLandingLights(0)),
  takeoff_lights_on: ack(() => setTaxiLights(0)),
  taxi_lights_on: ack(() => setTaxiLights(1)),
  taxi_lights_off: ack(() => setTaxiLights(2)),
  strobe_lights_on: ack(() => setStrobeLights(0)),
  strobe_lights_auto: ack(() => setStrobeLights(1)),
  strobe_lights_off: ack(() => setStrobeLights(2)),

  // ── Flight director & bird ────────────────────────────────────────────────
  flight_director_on: ack(() => setFlightDirector(1)),
  flight_director_off: ack(() => setFlightDirector(0)),
  flight_director_off_bird_on: ack(async () => {
    await setFlightDirector(0)
    await setBird(1)
  }),
  bird_on: ack(() => setBird(1)),
  bird_off: ack(() => setBird(0)),

  // ── Autopilot  ──────────────────────────────────────────────
  autopilot_engage: ack(() => setAutoPilot(1)),
  autopilot_disconnect: () => setAutoPilot(0),

  // ── FCU knob commands ──────────────────────────────
  pull_heading: ack(() => setSelHeading(1)),
  manage_nav: ack(() => setManagedHeading(1)),
  pull_altitude: ack(() => setSelAlt(1)),
  manage_altitude: ack(() => setManagedAlt(1)),
  pull_speed: ack(() => setSelSpeed(1)),
  manage_speed: ack(() => setManagedSpeed(1)),
  push_to_level_off: ack(() => setLevelOff(1)),
  arm_approach: ack(() => setAPPR(1)),
  arm_localizer: ack(() => setLOC(1)),
  set_runway_track: () => {
    const hdg = useTelemetryStore.getState().telemetry?.arrRunwayHdg
    if (hdg != null) {
      playSound("check.ogg")
      setHeadingDial(hdg)
    }
  },

  // ── Baro ──────────────────────────────────────────────────────────────────
  set_standard: () => {
    const t = useTelemetryStore.getState().telemetry
    const passingAlt = usePassingAltitudeStore.getState()

    setStdBaro(3)

    if (t && !t.onGround && t.vs > 100 && !passingAlt.isTracking()) {
      const targetAlt = t.pAlt + t.vs * (9 / 60)

      const sequence = buildPassingAltitudeSequence(targetAlt)
      playSoundSequence(sequence)

      // Store target for "now" callout detection
      passingAlt.setTarget(targetAlt)
    }
  }, // might need a look, it breaks when you want to preset

  set_altimeter: ack(async () => {
    await setStdBaro(0)
    await delay(500)
    await simvarSet("(>K:BAROMETRIC)")
  }),

  // ── APU and Engine ───────────────────────────────────────────────────────────────────
  apu_start: ack(() => setStartAPU(1)),
  start_engine_2: async () => {
    playSound("check.ogg")
    setIgnKnob(2)
    playSound("starting_engine_2.ogg")
    await delay(4000)
    startEngine2(1)
  },

  // ── Anti-ice ──────────────────────────────────────────────────────────────
  engine_anti_ice_on: ack(() => setEngAntiIce(1)),
  engine_anti_ice_off: ack(() => setEngAntiIce(0)),
  wing_anti_ice_on: ack(() => setWingAntiIce(1)),
  wing_anti_ice_off: ack(() => setWingAntiIce(0)),

  // ── Seat belts ────────────────────────────────────────────────────────────
  seat_belts_on: ack(() => setSeatBelts(0)),
  seat_belts_off: ack(() => setSeatBelts(2)),
  seat_belts_auto: ack(() => setSeatBelts(1)),

  // ── Wipers ────────────────────────────────────────────────────────────────
  wipers_off: () => setWipers(3),
  wipers_slow: () => setWipers(4),
  wipers_fast: () => setWipers(5),
  wipers_slow_intermittent: () => setWipers(0),
  wipers_medium_intermittent: () => setWipers(1),
  wipers_fast_intermittent: () => setWipers(2),

  // ── Cabin crew / doors ────────────────────────────────────────────────────
  cabin_crew_arm_slides: () => setDoorSlides(true),
  cabin_crew_disarm_slides: () => setDoorSlides(false),

  // ── Brake check ───────────────────────────────────────────────────────────
  brake_check: () => playSound("pressure_zero.ogg"),

  // ── Flight controls ───────────────────────────────────────────────────────
  flight_controls_check: async () => {
    await playSound("ready.ogg")
    await flightControlsCheck()
  },

  // ── Preflight timer ───────────────────────────────────────────────────────
  prepare_aircraft: () => usePreflightTimerStore.getState().start(),

  // ── Engine start ──────────────────────────────────────────────────────────
  engine_start_1: () => playSound("check.ogg"),
  engine_start_2: () => playSound("check.ogg"),

  // ── Flows ─────────────────────────────────────────────────────────────────
  clear_left: () => executeFlow("clear_left"),
  before_start: () => executeFlow("before_start"),
  runway_entry_procedure: () => executeFlow("before_takeoff"),
  shutdown_engine_1: () => executeFlow("shutdown_eng1"),
  shutdown_engine_2: () => executeFlow("shutdown_eng2"),
  clear_for_takeoff: () => executeFlow("takeoff"),

  // ── Checklists ────────────────────────────────────────────────────────────
  checklist_cockpit_preparation: () => executeChecklist("cockpit_preparation"),
  checklist_departure_change: () => executeChecklist("departure_change"),
  checklist_before_start: () => executeChecklist("before_start"),
  checklist_after_start: () => executeChecklist("after_start"),
  checklist_taxi: () => executeChecklist("taxi"),
  checklist_lineup: () => executeChecklist("line_up"),
  checklist_approach: () => executeChecklist("approach"),
  checklist_landing: () => executeChecklist("landing"),
  checklist_parking: () => executeChecklist("parking"),
  checklist_secure_aircraft: secureAircraft,
  checklist_cancel: () => abortChecklist(),

  // ── RTO / Continue  ─────────────────────────────────────
  abort_takeoff: () => useRtoStore.getState().trigger(),
  continue: () => playSound("check.ogg"),

  // ── Ground engineer ───────────────────────────────────────────────────────
  pushback_request: async () => {
    if (!useGroundEngineerStore.getState().isActive) return
    useGroundEngineerStore.getState().deactivate()
    await callPushback()
  },
  ground_call: async () => {
    await randomDelay(2000, 6000)
    await playSound("go_ahead.ogg", { pack: gePack() })
    useGroundEngineerStore.getState().activate()
  },
  connect_gpu: groundService(() => setGPU(true), "gpu_on.ogg"),
  disconnect_gpu: groundService(() => setGPU(false), "gpu_off.ogg"),
  connect_asu: groundService(() => setASU(true), "asu_on.ogg"),
  disconnect_asu: groundService(() => setASU(false), "asu_off.ogg"),
  connect_acu: groundService(() => setACU(true), "acu_on.ogg"),
  disconnect_acu: groundService(() => setACU(false), "acu_off.ogg"),
  disconnect_all_ground: groundService(disconnectAllGround, "all_off.ogg", 5000, 12000)
}

export function isFoCommand(command: unknown): boolean {
  return typeof command === "string" && command in DISCRETE_COMMAND_MAP
}

// ─── FO command dispatcher (heading, altitude, speed, fma) ────────

export async function dispatchFoCommand(commandType: string, payload: Record<string, unknown>): Promise<boolean> {
  const verb = (payload.verb as string | undefined) ?? "set"
  const isPull = verb === "pull"
  const isMng = verb === "manage"

  switch (commandType) {
    case "discrete": {
      const cmd = payload.command as string | undefined
      if (!cmd) return false
      const handler = DISCRETE_COMMAND_MAP[cmd]
      if (!handler) return false
      await handler()
      return true
    }

    case "heading": {
      const value = payload.value as number
      if (isPull) {
        setSelHeading(1)
        await delay(500)
      }
      setHeadingDial(value)
      return true
    }

    case "altitude": {
      playSound("check.ogg")
      const feet = payload.flightLevel != null ? (payload.flightLevel as number) * 100 : (payload.value as number)
      setAltitudeDial(feet)
      await delay(200)
      if (isPull) {
        setSelAlt(1)
      } else if (isMng) {
        setManagedAlt(1)
      }
      return true
    }

    case "speed": {
      const value = payload.value as number
      if (isPull) {
        setSelSpeed(1)
        await delay(500)
      }
      setAirspeedDial(value)
      return true
    }

    case "fma_callout": {
      playSound("check.ogg")
      return true
    }

    case "missed_approach_altitude": {
      const altValue =
        (payload.mode as string) === "auto"
          ? usePerformanceStore.getState().landing?.missedAltitude
          : (payload.value as number | undefined)
      // An empty Landing Plan field is stored as 0
      if (!altValue) return false
      setAltitudeDial(altValue)
      playSoundSequence(buildGoAroundAltSequence(altValue))
      return true
    }

    default:
      return false
  }
}
