import { readSimvar, simvarSet } from "@/api/simvarApi"
import { delay } from "@/lib/utils"
import { playSound, playSoundAndWait } from "@/services/audio/playSounds"
import { moveFlapsLever } from "@/services/flapsLever"
import { getFlowById, resolveFlow } from "@/services/flows/flowLoader"
import { selectSurvDefaults, selectXpdrStandby } from "@/services/foMfd/survPage"
import { postLandingCooldown } from "@/services/postLandingCooldown"
import { useFlowStore } from "@/store/flowStore"
import { usePerformanceStore } from "@/store/performanceStore"
import { useSettingsStore } from "@/store/settingsStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import { useVoiceHintProgressStore } from "@/store/voiceHintProgressStore"
import type { Flow, FlowStep, FlowConditionValue } from "@/types/flow"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STEP_DELAY = { MIN: 500, MAX: 1500 }
const STEP_VERIFY = { RETRIES: 5, DELAY: 300 }
const DRIVE = { POLL_INTERVAL: 100, DEFAULT_TIMEOUT: 20000 }

const BLOCKED_FLOWS = new Set(["shutdown_eng1", "shutdown_eng2"])
const ENGINE_SHUTDOWN_FLOWS = new Set([...BLOCKED_FLOWS, "shutdown"])
const FUZZY_EPS = 0.5

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

const getRandomStepDelay = () => Math.random() * (STEP_DELAY.MAX - STEP_DELAY.MIN) + STEP_DELAY.MIN
const fuzzyEquals = (a: number, b: number, eps = FUZZY_EPS) => Math.abs(a - b) < eps
const toNumber = (v: number | string) => (typeof v === "string" ? parseFloat(v) : v)

// ---------------------------------------------------------------------------
// SimVar I/O
// ---------------------------------------------------------------------------

async function writeSimvar(expression: string): Promise<void> {
  try {
    await simvarSet(expression)
  } catch (err) {
    console.error(`[FlowRunner] Failed to write "${expression}":`, err)
    throw err
  }
}

// ---------------------------------------------------------------------------
// Condition evaluation
// ---------------------------------------------------------------------------

function resolveFlowOption(path: string): unknown {
  const { takeoff, landing } = usePerformanceStore.getState()
  const { lightsControlMode, descentWingLightsEnabled } = useSettingsStore.getState()
  const root: Record<string, unknown> = {
    takeoff,
    landing,
    settings: { lightsControlMode, descentWingLightsEnabled }
  }
  return path.split(".").reduce<unknown>((acc, key) => {
    if (!acc || typeof acc !== "object") return undefined
    return (acc as Record<string, unknown>)[key]
  }, root)
}

function optionMatchesExpected(actual: unknown, expected: FlowConditionValue): boolean {
  if (typeof actual === "number" && typeof expected === "number") return fuzzyEquals(actual, expected)
  const a = Number(actual)
  const e = Number(expected)
  if (!Number.isNaN(a) && !Number.isNaN(e)) return fuzzyEquals(a, e)
  return String(actual) === String(expected)
}

function simvarMatchesExpected(actual: number | null, expected: FlowConditionValue): boolean {
  if (typeof expected !== "number" && typeof expected !== "string") return false
  return actual !== null && fuzzyEquals(actual, toNumber(expected))
}

async function shouldExecuteStep(step: FlowStep): Promise<boolean> {
  const condition = step.only_if
  if (!condition) return true

  if ("option" in condition) {
    const optionValue = resolveFlowOption(condition.option)
    if (optionValue === undefined) {
      console.warn(`[FlowRunner] Step "${step.label}" condition option not found: "${condition.option}"`)
      return false
    }
    return condition.one_of.some((expected) => optionMatchesExpected(optionValue, expected))
  }

  const conditionValue = await readSimvar(condition.read)
  if (conditionValue === null) {
    console.warn(`[FlowRunner] Step "${step.label}" condition read failed for "${condition.read}"`)
    return false
  }

  return condition.one_of.some((expected) => simvarMatchesExpected(conditionValue, expected))
}

// ---------------------------------------------------------------------------
// Flow runner
// ---------------------------------------------------------------------------

class FlowRunner {
  private abortController: AbortController | null = null

  private async checkPreconditions(flowId: string): Promise<string | null> {
    const { telemetry } = useTelemetryStore.getState()

    if (telemetry && telemetry.onGround < 0.5 && ENGINE_SHUTDOWN_FLOWS.has(flowId)) {
      return "The engines can't be shut down in flight."
    }

    // This flow turns off crew oxygen, the emergency lights and the APU
    if (flowId === "securing_aircraft") {
      const secured = telemetry && telemetry.onGround >= 0.5 && telemetry.mixture1 < 0.5 && telemetry.mixture2 < 0.5
      if (!secured) return "The aircraft can only be secured on the ground with the engines off."
    }

    if (BLOCKED_FLOWS.has(flowId) && postLandingCooldown.isCoolingDown()) {
      await playSound("five_minutes_not_passed.ogg")
      return "The engines are still cooling down after landing."
    }

    return null
  }

  // ── Public API ────────────────────────────────────────────────────────────

  abort(): void {
    this.abortController?.abort()
    this.abortController = null
    useFlowStore.getState().setExecutionState("aborted")
  }

  async execute(flowId: string): Promise<void> {
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }

    const store = useFlowStore.getState()
    const rawFlow = getFlowById(flowId)
    if (!rawFlow) {
      store.setError(`Flow "${flowId}" not found`)
      return
    }

    // Scenario 2 Check: Blocks flow & plays sound if timer is running
    const preconditionError = await this.checkPreconditions(flowId)
    if (preconditionError) {
      // No current flow tells the status panel that this one never started
      store.reset()
      store.setError(preconditionError)
      return
    }

    const flow: Flow = resolveFlow(rawFlow)
    store.setFlow(flow)
    store.setExecutionState("running")

    const controller = new AbortController()
    this.abortController = controller
    const { signal } = controller

    try {
      await this.playFlowStartSound(flow, signal)
      await this.runSteps(flow, signal)
      signal.throwIfAborted()

      useFlowStore.getState().setExecutionState("completed")
      this.onFlowCompleted(flow)

      await this.playFlowEndSound(flow)
    } catch (err) {
      if (signal.aborted) {
        // If another flow replaced this one, the status already belongs to the new flow
        if (!this.abortController) useFlowStore.getState().setExecutionState("aborted")
      } else {
        useFlowStore.getState().setError(err instanceof Error ? err.message : String(err))
        useFlowStore.getState().setExecutionState("error")
      }
    } finally {
      // A replaced flow can end after the new one starts, and must not clear the new one's controller
      if (this.abortController === controller) this.abortController = null
    }
  }

  // ── Step iteration ────────────────────────────────────────────────--------

  private async runSteps(flow: Flow, signal: AbortSignal): Promise<void> {
    const { setStepIndex, setStepStatus } = useFlowStore.getState()
    const lastIdx = flow.steps.length - 1

    for (let i = 0; i <= lastIdx; i++) {
      signal.throwIfAborted()
      const step = flow.steps[i]
      setStepIndex(i)
      setStepStatus(i, "executing")

      if (!(await shouldExecuteStep(step))) {
        setStepStatus(i, "skipped")
        if (i < lastIdx && !step.skip_delay) await this.abortableSleep(getRandomStepDelay(), signal)
        continue
      }

      await this.executeStep(step, i, flow, signal)
      if (i < lastIdx && !step.skip_delay) await this.abortableSleep(getRandomStepDelay(), signal)
    }
  }

  // ── Single step execution ─────────────────────────────────────────────────

  private async executeStep(step: FlowStep, index: number, flow: Flow, signal: AbortSignal): Promise<void> {
    const { setStepStatus } = useFlowStore.getState()

    if (index > 0 && flow.steps[index - 1]?.skip_delay) {
      await this.abortableSleep(100, signal)
    }

    if (step.until) {
      await this.driveUntil(step, index, signal)
      return
    }

    if (step.surv) {
      const selected = await (step.surv === "defaults" ? selectSurvDefaults() : selectXpdrStandby())
      signal.throwIfAborted()
      setStepStatus(index, selected ? "done" : "failed")
      return
    }

    const expectedValue = toNumber(step.expect)
    // An unresolved target, like takeoff flaps left empty in the Takeoff Plan, gives the FO nothing to set
    if (Number.isNaN(expectedValue)) {
      console.warn(`[FlowRunner] Step "${step.label}" has no target value, not executed`)
      setStepStatus(index, "failed")
      if (step.flaps_lever) await this.playSyncSound("check_flaps.ogg", signal)
      return
    }

    const currentValue = await readSimvar(step.read)
    signal.throwIfAborted()

    console.log(`[FlowRunner] Step "${step.label}": read=${currentValue}, expect=${expectedValue}`)

    if (simvarMatchesExpected(currentValue, expectedValue)) {
      if (step.wait_ms) await this.abortableSleep(step.wait_ms, signal)
      setStepStatus(index, "skipped")
      return
    }

    if (step.flaps_lever) await moveFlapsLever(expectedValue)
    else await writeSimvar(step.on)
    signal.throwIfAborted()

    await this.handlePostWrite(step, signal)

    if (step.hold_ms) {
      await this.abortableSleep(step.hold_ms, signal)
      const releaseExpr = step.release ?? step.on.replace(/^-?\d+\s+/, "0 ")
      await writeSimvar(releaseExpr)
      signal.throwIfAborted()
    }

    if (step.skip_verify) {
      setStepStatus(index, "done")
    } else {
      await this.verifyAndFinish(step, index, expectedValue, signal)
    }
  }

  // ── Drive-until phase ─────────────────────────────────────────────────────
  // For controls that only move while held; the release is always written so nothing is left running

  private async driveUntil(step: FlowStep, index: number, signal: AbortSignal): Promise<void> {
    const { setStepStatus } = useFlowStore.getState()
    const release = step.release
    if (!release) throw new Error(`Step "${step.label}" uses "until" but has no "release" to stop it`)

    const target = toNumber(step.expect)
    const reached = (value: number | null) =>
      value !== null && (step.until === "at_least" ? value >= target : value <= target)

    const startValue = await readSimvar(step.read)
    signal.throwIfAborted()
    console.log(`[FlowRunner] Step "${step.label}": read=${startValue}, drive ${step.until} ${target}`)

    if (reached(startValue)) {
      if (step.wait_ms) await this.abortableSleep(step.wait_ms, signal)
      setStepStatus(index, "skipped")
      return
    }

    const timeoutMs = step.timeout_ms ?? DRIVE.DEFAULT_TIMEOUT
    let arrived = false
    try {
      await writeSimvar(step.on)
      // Not awaited: blocking on the sound would let the control overshoot
      if (step.sound_on_execute) void playSound(step.sound_on_execute)

      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        if (reached(await readSimvar(step.read))) {
          arrived = true
          break
        }
        await this.abortableSleep(DRIVE.POLL_INTERVAL, signal)
      }
    } finally {
      try {
        await writeSimvar(release)
      } catch {
        // writeSimvar already logged it; don't mask the original error
      }
    }

    if (step.wait_ms) await this.abortableSleep(step.wait_ms, signal)

    if (!arrived) {
      console.warn(`[FlowRunner] Step "${step.label}" did not reach ${step.until} ${target} within ${timeoutMs} ms`)
      setStepStatus(index, "failed")
      return
    }

    setStepStatus(index, "done")
  }

  // ── Post-write phase ──────────────────────────────────────────────────────

  private async handlePostWrite(step: FlowStep, signal: AbortSignal): Promise<void> {
    if (step.sound_on_execute) await this.playSyncSound(step.sound_on_execute, signal)
    if (step.wait_ms) await this.abortableSleep(step.wait_ms, signal)
  }

  // ── Verify phase ──────────────────────────────────────────────────────────

  private async verifyAndFinish(
    step: FlowStep,
    index: number,
    expectedValue: number,
    signal: AbortSignal
  ): Promise<void> {
    const { setStepStatus } = useFlowStore.getState()
    setStepStatus(index, "verifying")

    // The aircraft copies some LVars (TCAS) back every frame and can overwrite the FO's write; held buttons must not be pressed twice
    const canRewrite = step.on.includes("(>L:") && !step.hold_ms

    let verified = false
    for (let attempt = 0; attempt < STEP_VERIFY.RETRIES; attempt++) {
      signal.throwIfAborted()
      // A quick step may check at once, but retries still give the sim time to report the new value
      if (attempt > 0 || !step.skip_delay) await delay(STEP_VERIFY.DELAY)
      const newValue = await readSimvar(step.read)
      signal.throwIfAborted()
      if (simvarMatchesExpected(newValue, expectedValue)) {
        verified = true
        break
      }
      if (canRewrite && attempt < STEP_VERIFY.RETRIES - 1) await writeSimvar(step.on)
    }

    if (!verified) {
      console.warn(`[FlowRunner] Step "${step.label}" verification failed (expected ${expectedValue})`)
      setStepStatus(index, "failed")
      return
    }

    setStepStatus(index, "done")
  }

  // ── Sound helpers ─────────────────────────────────────────────────────────

  private async playSyncSound(soundFile: string, signal?: AbortSignal): Promise<void> {
    await playSoundAndWait(soundFile)
    signal?.throwIfAborted()
  }

  private async playFlowStartSound(flow: Flow, signal: AbortSignal): Promise<void> {
    if (flow.sound_start) await this.playSyncSound(flow.sound_start, signal)
  }

  private async playFlowEndSound(flow: Flow): Promise<void> {
    if (flow.sound_end) await this.playSyncSound(flow.sound_end)
  }

  // ── Flow completion side-effects ──────────────────────────────────────────

  private onFlowCompleted(flow: Flow): void {
    postLandingCooldown.flowCompleted(flow.id)
    const voiceHints = useVoiceHintProgressStore.getState()
    voiceHints.recordFlowCompleted(flow.id)
  }

  // ── Abort / sleep helpers ─────────────────────────────────────────────────

  private async abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
    for (let elapsed = 0; elapsed < ms; elapsed += 100) {
      signal.throwIfAborted()
      await delay(Math.min(100, ms - elapsed))
    }
  }
}

// ---------------------------------------------------------------------------
// Module-level singleton + public API
// ---------------------------------------------------------------------------

const runner = new FlowRunner()

export const executeFlow = (flowId: string): Promise<void> => runner.execute(flowId)
export const abortFlow = (): void => runner.abort()

// Clears failed steps that have taken effect since, like spoilers armed once the speedbrake is stowed
export async function recheckFailedSteps(): Promise<void> {
  const { currentFlow, stepStatuses } = useFlowStore.getState()
  if (!currentFlow) return

  for (const [i, step] of currentFlow.steps.entries()) {
    // Most SURV buttons can't be read, so there is no way to tell that a failed step was fixed by hand
    if (step.surv) continue
    if (stepStatuses[i] !== "failed" || !simvarMatchesExpected(await readSimvar(step.read), step.expect)) continue
    const now = useFlowStore.getState()
    // A flow started during the read has its own steps
    if (now.currentFlow !== currentFlow || now.executionState === "running") return
    now.setStepStatus(i, "done")
  }
}
