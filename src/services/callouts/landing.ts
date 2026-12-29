import { playSound, isSoundPlaying } from "@/services/audio/playSounds"
import { brakesApplied, isReverseSelected } from "@/services/callouts/indications"
import { usePassingAltitudeStore } from "@/store/passingAltitudeStore"
import type { Telemetry } from "@/store/telemetryStore"

type LandingPhase = "idle" | "spoilers" | "reverser" | "autobrake" | "decel"

interface LandingSequenceState {
  wasAirborne: boolean
  phase: LandingPhase
  phaseStartTime: number | null
  readySince: number | null
  pauseMs: number
  done: boolean
}

const CALL_PAUSE = { MIN: 500, MAX: 1200 }

const randomPause = () => CALL_PAUSE.MIN + Math.random() * (CALL_PAUSE.MAX - CALL_PAUSE.MIN)

const advancePhase = (ls: LandingSequenceState, next: LandingPhase, now: number) => {
  ls.phase = next
  ls.phaseStartTime = now
  ls.readySince = null
  ls.pauseMs = randomPause()
}

const completeLanding = (ls: LandingSequenceState) => {
  ls.phase = "idle"
  ls.phaseStartTime = null
  ls.done = true
}

const resetLanding = (ls: LandingSequenceState) => {
  ls.phase = "idle"
  ls.phaseStartTime = null
  ls.readySince = null
  ls.done = false
}

// The FO speaks a moment after seeing the indication and finishing the last call, not on the same frame
const sawIndication = (ls: LandingSequenceState, indication: boolean, now: number) => {
  if (!indication) {
    ls.readySince = null
    return false
  }
  ls.readySince ??= now
  return now - ls.readySince >= ls.pauseMs
}

export const newLandingState = (): LandingSequenceState => ({
  wasAirborne: false,
  phase: "idle",
  phaseStartTime: null,
  readySince: null,
  pauseMs: CALL_PAUSE.MIN,
  done: false
})

const SPOILER_TIMEOUT = 3000
const REVERSER_TIMEOUT = 3000
const DECEL_TIMEOUT = 10000

// Timeouts only fire while nothing was seen, so a late indication still in its pause isn't called missing
function handleSpoilersPhase(ls: LandingSequenceState, t: Telemetry, elapsed: number, now: number) {
  if (sawIndication(ls, t.spoilersHandlePosition > 0.1, now)) {
    playSound("spoilers.ogg")
    advancePhase(ls, "reverser", now)
  } else if (ls.readySince === null && elapsed >= SPOILER_TIMEOUT) {
    playSound("no_spoilers.ogg")
    advancePhase(ls, "reverser", now)
  }
}

function handleReverserPhase(ls: LandingSequenceState, t: Telemetry, elapsed: number, now: number) {
  if (sawIndication(ls, isReverseSelected(t), now)) {
    playSound("reverse_green.ogg")
    advancePhase(ls, "autobrake", now)
  } else if (ls.readySince === null && elapsed >= REVERSER_TIMEOUT) {
    playSound("no_reverse_engine_1_and_2.ogg")
    advancePhase(ls, "autobrake", now)
  }
}

// FCOM PRO-NOR-SOP-210: with BTV the PM announces it between REVERSE GREEN and DECEL
const AUTOBRAKE_BTV = 1

function handleAutobrakePhase(ls: LandingSequenceState, t: Telemetry, _elapsed: number, now: number) {
  if (t.autobrakeLevel !== AUTOBRAKE_BTV) {
    advancePhase(ls, "decel", now)
  } else if (sawIndication(ls, true, now)) {
    playSound("BTV.ogg")
    advancePhase(ls, "decel", now)
  }
}

function handleDecelPhase(ls: LandingSequenceState, t: Telemetry, elapsed: number, now: number) {
  if (sawIndication(ls, brakesApplied(t) && t.ias > 40, now)) {
    playSound("decel.ogg")
    completeLanding(ls)
  } else if (ls.readySince === null && elapsed >= DECEL_TIMEOUT) {
    completeLanding(ls)
  }
}

const PHASE_HANDLERS: Record<
  LandingPhase,
  (ls: LandingSequenceState, t: Telemetry, elapsed: number, now: number) => void
> = {
  idle: () => {},
  spoilers: handleSpoilersPhase,
  reverser: handleReverserPhase,
  autobrake: handleAutobrakePhase,
  decel: handleDecelPhase
}

function updateLandingArming(ls: LandingSequenceState, t: Telemetry, now: number) {
  // Height rather than a climb, so a flight started on approach still arms; a bounce stays below 100 ft
  if (!t.onGround && t.radioAlt > 100) {
    ls.wasAirborne = true
  }

  if (t.onGround && ls.wasAirborne && ls.phase === "idle" && !ls.done) {
    advancePhase(ls, "spoilers", now)
    ls.wasAirborne = false
  }

  // Reset on sustained climb-away
  if (!t.onGround && t.vs > 500) {
    // Only reset passing altitude on actual go-around (landing sequence was active)
    if (ls.phase !== "idle" || ls.done) {
      usePassingAltitudeStore.getState().reset()
    }
    resetLanding(ls)
    ls.wasAirborne = false
  }

  // Reset on taxi
  if (t.onGround && t.ias < 30) {
    resetLanding(ls)
  }
}

export async function callLanding(ls: LandingSequenceState, t: Telemetry, now: number) {
  updateLandingArming(ls, t, now)
  if (ls.phase === "idle") return

  // Waits for the previous call to finish so the sequence never overlaps; the pause counts from its end
  if (await isSoundPlaying()) {
    ls.readySince = null
    return
  }

  const elapsed = ls.phaseStartTime ? now - ls.phaseStartTime : 0
  PHASE_HANDLERS[ls.phase](ls, t, elapsed, now)
}
