import { useEffect, useRef } from "react"

import { useTelemetryTick } from "@/hooks/useTelemetryTick"
import { playSound } from "@/services/audio/playSounds"
import { callDeviations, newDeviationState } from "@/services/callouts/deviations"
import { callLanding, newLandingState } from "@/services/callouts/landing"
import { callRto, newRtoState, startRto } from "@/services/callouts/rto"
import { postLandingCooldown } from "@/services/postLandingCooldown"
import { useGoAroundStore } from "@/store/goAroundStore"
import { usePassingAltitudeStore } from "@/store/passingAltitudeStore"
import { useRtoStore } from "@/store/rtoStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { Telemetry } from "@/store/telemetryStore"

interface SpeedCalloutFlags {
  calledThrustSet: boolean
  called100: boolean
  called70: boolean
  calledVr: boolean
  vrInhibit: boolean
}

interface AltitudeCalloutFlags {
  positiveClimb: boolean
  tenThousandClimb: boolean
  tenThousandDescent: boolean
  transitionAltitude: boolean
  transitionLevel: boolean
  oneToGo: boolean
}

const THRUST_SET_MARGIN = 3
const BARO_MODE_STD = 3

const getTakeoffThrustTarget = (t: Telemetry) => {
  if ((t.iniFlexTemperature ?? 0) > 1) {
    return t.iniThrustFlexN1 ?? 0
  }

  return t.iniThrustTogaN1 ?? 0
}

const getTakeoffN1 = (t: Telemetry) => Math.min(t.engine1N1 ?? 0, t.engine2N1 ?? 0)

const isCabinReady = (t: Telemetry) => (t.cabinIsReady ?? 0) > 0.5

const crossedUp = (prev: number, curr: number, threshold: number) => prev < threshold && curr >= threshold

const crossedDown = (prev: number, curr: number, threshold: number) => prev > threshold && curr <= threshold

function rearmOnTransitions(sp: SpeedCalloutFlags, al: AltitudeCalloutFlags, t: Telemetry, p: Telemetry) {
  // Re-arm one-to-go when FCU altitude changes
  if (t.fcuAlt !== p.fcuAlt) {
    al.oneToGo = false
  }

  if (!t.onGround && p.onGround) {
    sp.called100 = false
    sp.vrInhibit = true
    al.positiveClimb = false
    al.tenThousandClimb = false
    al.transitionAltitude = false
    al.oneToGo = false
  }

  if (t.onGround && !p.onGround) {
    sp.called70 = false
    sp.vrInhibit = true
    al.tenThousandDescent = false
    al.transitionLevel = false
    al.oneToGo = false
  }
}

function callSpeeds(sp: SpeedCalloutFlags, t: Telemetry, p: Telemetry, vr: number) {
  if (!t.onGround) return

  if (!sp.vrInhibit && vr && !isNaN(vr) && t.ias >= vr && t.ias < vr + 5 && !sp.calledVr) {
    playSound("rotate.ogg")
    sp.calledVr = true
    sp.vrInhibit = true
  }

  if (crossedUp(p.ias, t.ias, 100) && !sp.called100) {
    playSound("100_knots.ogg")
    sp.called100 = true
  }

  if (crossedDown(p.ias, t.ias, 70) && !sp.called70) {
    playSound("70_knots.ogg")
    sp.called70 = true
    postLandingCooldown.start()
  }

  const thrustTarget = getTakeoffThrustTarget(t)
  if (
    t.ias < 80 &&
    thrustTarget > 0 &&
    crossedUp(getTakeoffN1(p), getTakeoffN1(t), thrustTarget - THRUST_SET_MARGIN) &&
    !sp.calledThrustSet
  ) {
    playSound("thrust_set.ogg")
    sp.calledThrustSet = true
  }
}

function callAltitudes(al: AltitudeCalloutFlags, t: Telemetry, p: Telemetry) {
  if (t.onGround) return

  const climbing = t.vs > 100
  const descending = t.vs < -100
  const fcuAlt = t.fcuAlt ?? 0

  if (t.vs > 120 && t.radioAlt > 30 && !al.positiveClimb) {
    playSound("positive_climb.ogg")
    al.positiveClimb = true
  }

  if (climbing && !al.tenThousandClimb && crossedUp(p.alt, t.alt, 10000)) {
    playSound(t.transitionAltitude < 10000 ? "fl_100.ogg" : "ten_thousand.ogg")
    al.tenThousandClimb = true
  }

  if (descending && !al.tenThousandDescent && crossedDown(p.alt, t.alt, 10000)) {
    playSound(t.transitionLevel < 10000 ? "fl_100.ogg" : "ten_thousand.ogg")
    al.tenThousandDescent = true
  }

  const oneToGo =
    (climbing && crossedUp(p.alt, t.alt, fcuAlt - 1000)) || (descending && crossedDown(p.alt, t.alt, fcuAlt + 1000))
  if (!al.oneToGo && fcuAlt > 0 && oneToGo) {
    playSound("one_to_go.ogg")
    al.oneToGo = true
  }

  // Both calls prompt an altimeter change, so they are skipped once it is made (XMLVAR_Baro1_Mode)
  const baroMode = t.baroMode ?? -1
  const onStandard = baroMode === BARO_MODE_STD
  const baroKnown = baroMode >= 0

  if (climbing && !al.transitionAltitude && t.transitionAltitude > 0 && crossedUp(p.alt, t.alt, t.transitionAltitude)) {
    if (!baroKnown || !onStandard) playSound("transiton_altitude.ogg")
    al.transitionAltitude = true
  }

  if (descending && !al.transitionLevel && t.transitionLevel > 0 && crossedDown(p.alt, t.alt, t.transitionLevel)) {
    if (!baroKnown || onStandard) playSound("transiton_level.ogg")
    al.transitionLevel = true
  }
}

function callPassingAltitude(t: Telemetry) {
  const store = usePassingAltitudeStore.getState()
  if (store.targetAltitude === null || store.hasCalled) return

  // Pressure altitude too, because the indicated one jumps when standard is set
  if (t.alt >= store.targetAltitude || t.pAlt >= store.targetAltitude) {
    playSound("now_at.ogg")
    store.markCalled()
    setTimeout(() => store.reset(), 500)
  }
}

function rearmAtTaxiSpeed(sp: SpeedCalloutFlags, t: Telemetry) {
  if (!t.onGround || t.ias >= 30) return
  sp.calledThrustSet = false
  sp.calledVr = false
  sp.called100 = false
  sp.vrInhibit = false
  usePassingAltitudeStore.getState().reset()
}

export function useCallouts(vrSpeed: number) {
  const speed = useRef<SpeedCalloutFlags>({
    calledThrustSet: false,
    called100: false,
    called70: false,
    calledVr: false,
    vrInhibit: true
  })

  const altitude = useRef<AltitudeCalloutFlags>({
    positiveClimb: false,
    tenThousandClimb: false,
    tenThousandDescent: false,
    transitionAltitude: false,
    transitionLevel: false,
    oneToGo: false
  })

  const landing = useRef(newLandingState())
  const rto = useRef(newRtoState())
  const deviations = useRef(newDeviationState())
  const prev = useRef<Telemetry | null>(null)

  const vrSpeedRef = useRef(vrSpeed)
  vrSpeedRef.current = vrSpeed

  // Re-arm positive-climb callout on go-around
  const goAroundCount = useRef(useGoAroundStore.getState().count)
  useEffect(() => {
    return useGoAroundStore.subscribe((s) => {
      if (s.count !== goAroundCount.current) {
        goAroundCount.current = s.count
        altitude.current.positiveClimb = false
        deviations.current.inhibited = true
      }
    })
  }, [])

  const rtoCount = useRef(useRtoStore.getState().count)
  useEffect(() => {
    return useRtoStore.subscribe((s) => {
      if (s.count === rtoCount.current) return
      rtoCount.current = s.count
      startRto(rto.current, useTelemetryStore.getState().telemetry)
    })
  }, [])

  const tick = async () => {
    const t = useTelemetryStore.getState().telemetry
    if (!t) {
      // Sim closed: the next flight starts fresh
      prev.current = null
      landing.current = newLandingState()
      rto.current = newRtoState()
      deviations.current = newDeviationState()
      return
    }
    if (t.isSlewActive) return

    // Seeded from live telemetry, so an app opened in flight doesn't see an edge from zero
    const p = prev.current ?? t
    const now = Date.now()

    rearmOnTransitions(speed.current, altitude.current, t, p)
    callSpeeds(speed.current, t, p, vrSpeedRef.current)
    if (isCabinReady(t) && !isCabinReady(p)) playSound("cabin_ready.ogg")
    callAltitudes(altitude.current, t, p)
    callPassingAltitude(t)
    rearmAtTaxiSpeed(speed.current, t)

    await callDeviations(deviations.current, t, now)
    await callRto(rto.current, t, p.ias, now)
    await callLanding(landing.current, t, now)

    prev.current = t
  }

  useTelemetryTick(tick)
}
