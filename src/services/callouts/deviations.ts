import { playSound, isSoundPlaying } from "@/services/audio/playSounds"
import { useSettingsStore } from "@/store/settingsStore"
import type { Telemetry } from "@/store/telemetryStore"

// FCOM PRO-NOR-SCO "Flight parameters, approach"; re-armed at most every 5 s so a value on the limit doesn't chatter

type DeviationCall = "speed" | "sinkRate" | "bank" | "pitch" | "loc" | "glide"

const DEVIATION_MIN_RA = 50
const DEVIATION_MAX_RA = 1000
const DEVIATION_REARM_MS = 5000
const LOC_DOTS_LIMIT = 0.5
// Half a dot is called on every small wobble of the diamond
const GLIDE_DOTS_LIMIT = 1
// The glideslope signal is unreliable this close to the runway, and the PF is looking outside
const GLIDE_MIN_RA = 100

const DEVIATION_SOUNDS: Record<DeviationCall, string> = {
  speed: "speed.ogg",
  sinkRate: "sink_rate.ogg",
  bank: "bank.ogg",
  pitch: "pitch.ogg",
  loc: "loc.ogg",
  glide: "glide.ogg"
}

function exceededDeviations(t: Telemetry): Record<DeviationCall, boolean> {
  // The sim reports nose up as negative pitch
  const pitchUp = -t.pitchDegrees
  const lsValid = t.locValid > 0.5
  return {
    speed: t.speedTarget > 0 && (t.ias < t.speedTarget - 5 || t.ias > t.speedTarget + 10),
    sinkRate: t.vs < -1000,
    bank: Math.abs(t.bankDegrees) > 6,
    pitch: pitchUp > 10 || pitchUp < 0,
    loc: lsValid && Math.abs(t.locDeviation) > LOC_DOTS_LIMIT,
    glide: lsValid && t.radioAlt >= GLIDE_MIN_RA && Math.abs(t.glideDeviation) > GLIDE_DOTS_LIMIT
  }
}

interface DeviationState {
  // When each deviation call last played, or null while it is armed
  calledAt: Record<DeviationCall, number | null>
  // Takeoff and go-around pitch and climb would trip the approach limits, so the calls wait until the next approach
  inhibited: boolean
}

const allArmed = (): DeviationState["calledAt"] => ({
  speed: null,
  sinkRate: null,
  bank: null,
  pitch: null,
  loc: null,
  glide: null
})

export const newDeviationState = (): DeviationState => ({ calledAt: allArmed(), inhibited: false })

const isInWindow = (state: DeviationState, t: Telemetry) =>
  useSettingsStore.getState().deviationCallsEnabled &&
  !state.inhibited &&
  !t.onGround &&
  t.landingGear > 0.5 &&
  t.radioAlt >= DEVIATION_MIN_RA &&
  t.radioAlt <= DEVIATION_MAX_RA

export async function callDeviations(state: DeviationState, t: Telemetry, now: number) {
  if (t.onGround) state.inhibited = true
  else if (t.radioAlt > DEVIATION_MAX_RA) state.inhibited = false

  if (!isInWindow(state, t)) {
    state.calledAt = allArmed()
    return
  }

  const exceeded = exceededDeviations(t)
  const { calledAt } = state
  const pending = (Object.keys(exceeded) as DeviationCall[]).filter((call) => {
    if (!exceeded[call]) {
      if (calledAt[call] !== null && now - calledAt[call] >= DEVIATION_REARM_MS) calledAt[call] = null
      return false
    }
    return calledAt[call] === null
  })

  // One call per tick so they never talk over each other or the other callouts
  if (pending.length > 0 && !(await isSoundPlaying())) {
    playSound(DEVIATION_SOUNDS[pending[0]])
    calledAt[pending[0]] = now
  }
}
