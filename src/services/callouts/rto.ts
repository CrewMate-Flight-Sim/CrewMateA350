import { playSound, isSoundPlaying } from "@/services/audio/playSounds"
import { brakesApplied, isReverseSelected } from "@/services/callouts/indications"
import type { Telemetry } from "@/store/telemetryStore"

// FCOM PRO-ABN-ABN-00: REVERSE GREEN, then DECEL or NO DECEL; no spoilers call, and nothing about a reverse never selected

interface RtoState {
  active: boolean
  startedAt: number | null
  calledReverse: boolean
  calledDecel: boolean
}

const RTO_ARM_MIN_IAS = 40
const RTO_END_IAS = 30
const RTO_DECEL_TIMEOUT = 5000

export const newRtoState = (): RtoState => ({
  active: false,
  startedAt: null,
  calledReverse: false,
  calledDecel: false
})

// Only on the ground above 40 kt, so a stray "stop" at the gate or in the cruise does nothing
export function startRto(rto: RtoState, t: Telemetry | null) {
  if (!t || !t.onGround || t.ias <= RTO_ARM_MIN_IAS) return
  Object.assign(rto, newRtoState(), { active: true, startedAt: Date.now() })
}

function handleRto(rto: RtoState, t: Telemetry, prevSpeed: number, now: number) {
  if (!rto.calledReverse && isReverseSelected(t)) {
    playSound("reverse_green.ogg")
    rto.calledReverse = true
    return
  }

  if (rto.calledDecel) return

  const elapsed = rto.startedAt ? now - rto.startedAt : 0

  if (brakesApplied(t) && t.ias < prevSpeed) {
    playSound("decel.ogg")
    rto.calledDecel = true
  } else if (elapsed >= RTO_DECEL_TIMEOUT) {
    playSound("no_decel.ogg")
    rto.calledDecel = true
  }
}

export async function callRto(rto: RtoState, t: Telemetry, prevSpeed: number, now: number) {
  if (!rto.active) return

  if (!t.onGround || t.ias < RTO_END_IAS) {
    Object.assign(rto, newRtoState())
  } else if (!(await isSoundPlaying())) {
    handleRto(rto, t, prevSpeed, now)
  }
}
