import { CircleAlert, Loader2, X } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { useRelayPrompt } from "@/hooks/useRelayPrompt"
import { executeChecklist } from "@/services/checklists/checklistRunner"
import { executeFlow, recheckFailedSteps } from "@/services/flows/flowRunner"
import type { VoiceHintPhase } from "@/services/voiceHints/voiceHintResolver"
import { useChecklistStore } from "@/store/checklistStore"
import { useFlightControlsCheckStore } from "@/store/flightControlsCheckStore"
import { useFlowStore } from "@/store/flowStore"
import { useFoPresenceStore } from "@/store/foPresenceStore"
import { usePreflightTimerStore } from "@/store/preflightTimerStore"
import { isParked, useTelemetryStore } from "@/store/telemetryStore"

const MAX_PROBLEM_LINES = 3
const RESULT_MS = 8000
const RECHECK_MS = 2000

type StatusPanelProps = {
  connected: boolean
  voiceEnabled: boolean
  holdMuted: boolean
  speechEngineError: string | null
  hintPhase: VoiceHintPhase | null
}

export function StatusPanel({ connected, voiceEnabled, holdMuted, speechEngineError, hintPhase }: StatusPanelProps) {
  const flow = useFlowStore()
  const checklist = useChecklistStore()
  const timelineEvent = usePreflightTimerStore((s) => s.currentEvent)
  const countdownRunning = usePreflightTimerStore((s) => s.isRunning)
  const stopCountdown = usePreflightTimerStore((s) => s.reset)
  const foAway = useFoPresenceStore((s) => s.isActive)
  const controlsCheckStep = useFlightControlsCheckStore((s) => s.step)
  // Step statuses are a new array on every run, so a repeated failure shows again after a dismiss
  const [dismissed, setDismissed] = useState<unknown>(null)

  const result = useRunResult()
  const relay = useRelayPrompt()
  const parked = useTelemetryStore(isParked)

  const { currentFlow } = flow
  const { currentChecklist } = checklist
  const flowStep = flow.executionState === "running" ? currentFlow?.steps[flow.currentStepIndex] : undefined
  const checklistItem =
    checklist.executionState === "running" ? currentChecklist?.items[checklist.currentStepIndex] : undefined
  const failedSteps = currentFlow?.steps.filter((_, i) => flow.stepStatuses[i] === "failed") ?? []
  const showFailedSteps = flow.executionState !== "running" && failedSteps.length > 0 && dismissed !== flow.stepStatuses

  useEffect(() => {
    if (!showFailedSteps) return
    const timer = setInterval(() => void recheckFailedSteps(), RECHECK_MS)
    return () => clearInterval(timer)
  }, [showFailedSteps])

  const renderBody = () => {
    if (!connected) {
      if (relay.step) return <RelayPrompt {...relay} />
      return (
        <div className="flex items-center gap-3">
          <Loader2 className="size-5 shrink-0 animate-spin text-progress motion-reduce:animate-none" />
          <Message title="Waiting for the aircraft" text="CrewMate connects once the A350 is loaded." />
        </div>
      )
    }

    if (currentChecklist && checklistItem) {
      return (
        <>
          <Progress
            title={checklistItem.label}
            index={checklist.currentStepIndex}
            total={currentChecklist.items.length}
          />
          {currentFlow && flowStep && (
            <p className="truncate text-[13px] text-muted-foreground">
              {currentFlow.name}: {flowStep.label} ({flow.currentStepIndex + 1} of {currentFlow.steps.length})
            </p>
          )}
          {currentChecklist.mode === "silent" ? (
            <p className="text-[13px] text-muted-foreground">The FO is checking this alone.</p>
          ) : (
            <Phrases phase={hintPhase} />
          )}
        </>
      )
    }

    if (controlsCheckStep) {
      return (
        <>
          <Progress title={controlsCheckStep.label} index={controlsCheckStep.index} total={controlsCheckStep.total} />
          <p className="text-[13px] text-muted-foreground">
            Your flight controls check. The FO calls each position as you reach it.
          </p>
        </>
      )
    }

    if (currentFlow && flowStep) {
      return (
        <>
          <Progress title={flowStep.label} index={flow.currentStepIndex} total={currentFlow.steps.length} />
          <p className="truncate text-[13px] text-muted-foreground">{currentFlow.name}</p>
          <Phrases phase={hintPhase} />
        </>
      )
    }

    if (flow.error) {
      return (
        <Problem
          title={currentFlow ? "Flow stopped" : "Flow not started"}
          lines={[flow.error]}
          onDismiss={() => useFlowStore.setState({ error: null, executionState: "idle" })}
        />
      )
    }

    if (currentFlow && showFailedSteps) {
      return (
        <Problem
          title={`Not confirmed: ${currentFlow.name}`}
          lines={failedSteps.map((s) => s.label)}
          action="Run again"
          onAction={() => executeFlow(currentFlow.id)}
          onDismiss={() => setDismissed(flow.stepStatuses)}
        />
      )
    }

    if (currentChecklist && checklist.executionState === "error" && dismissed !== checklist.stepStatuses) {
      const failedItems = currentChecklist.items.filter((_, i) => checklist.stepStatuses[i] === "failed")
      return (
        <Problem
          title={`Not complete: ${currentChecklist.name}`}
          lines={checklist.error ? [checklist.error] : failedItems.map((item) => item.label)}
          action="Check again"
          onAction={() => executeChecklist(currentChecklist.id)}
          onDismiss={() => setDismissed(checklist.stepStatuses)}
        />
      )
    }

    if (speechEngineError) {
      const noMic = speechEngineError.toLowerCase().includes("no default audio input")
      return (
        <Problem
          title="Voice recognition unavailable"
          lines={[
            noMic
              ? "No default microphone was found. Set one in Windows Settings → System → Sound → Input, then restart CrewMate."
              : speechEngineError
          ]}
        />
      )
    }

    // Only at the gate: once the engines run, the panel belongs to the flight
    if (relay.step && parked) return <RelayPrompt {...relay} />

    if (!voiceEnabled) {
      return <Message title="The mic is off" text="Turn it on to talk to the FO, or run a flow below." />
    }

    if (holdMuted) {
      return <Message title="The FO can't hear you" text="Release Hold to mute to talk." />
    }

    if (hintPhase && hintPhase.phrases.length > 0) {
      return (
        <>
          <Title>You can say</Title>
          <Phrases phase={hintPhase} />
        </>
      )
    }

    return <Message title="The FO is ready" text="Say a command, or run a flow below." />
  }

  const isRunning = flowStep !== undefined || checklistItem !== undefined || controlsCheckStep !== null
  const notice = [foAway && "FO outside", timelineEvent ?? (countdownRunning && "Preflight countdown")]
    .filter(Boolean)
    .join(" · ")

  return (
    <section
      aria-label="Status"
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto rounded-lg bg-card px-2.5 py-1.5"
    >
      {connected && notice && (
        <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <p title={notice} className="min-w-0 flex-1 truncate">
            {notice}
          </p>
          {countdownRunning && (
            // The negative margin keeps the click area at 24px without making the line taller
            <Button
              variant="ghost"
              onClick={stopCountdown}
              title="Stop the preflight countdown"
              className="-my-1 h-6 px-1.5 text-xs text-foreground"
            >
              Stop
            </Button>
          )}
        </div>
      )}
      <div className="my-auto flex flex-col gap-1">
        {connected && result && !isRunning && (
          <p role="status" className="truncate text-[13px] text-muted-foreground">
            {result}
          </p>
        )}
        {renderBody()}
      </div>
    </section>
  )
}

// Names the flow or checklist that just ended, for a few seconds
function useRunResult(): string | null {
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = (name: string, outcome: string) => {
      clearTimeout(timer)
      setResult(`${name} ${outcome}`)
      timer = setTimeout(() => setResult(null), RESULT_MS)
    }
    const unsubscribeFlow = useFlowStore.subscribe((state, prev) => {
      if (prev.executionState !== "running" || !state.currentFlow) return
      const hasFailures = state.stepStatuses.includes("failed")
      if (state.executionState === "completed" && !hasFailures) show(state.currentFlow.name, "flow complete")
      if (state.executionState === "aborted") show(state.currentFlow.name, "flow stopped")
    })
    const unsubscribeChecklist = useChecklistStore.subscribe((state, prev) => {
      if (prev.executionState !== "running" || !state.currentChecklist) return
      if (state.executionState === "completed") show(state.currentChecklist.name, "checklist complete")
      if (state.executionState === "aborted") show(state.currentChecklist.name, "checklist stopped")
    })
    return () => {
      clearTimeout(timer)
      unsubscribeFlow()
      unsubscribeChecklist()
    }
  }, [])

  return result
}

function Title({ children }: { children: string }) {
  return (
    <h1
      aria-live="polite"
      title={children}
      className="min-w-0 truncate text-[17px] font-semibold leading-[22px] text-card-foreground"
    >
      {children}
    </h1>
  )
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-w-0">
      <Title>{title}</Title>
      <p className="text-[13px] text-muted-foreground">{text}</p>
    </div>
  )
}

function Progress({ title, index, total }: { title: string; index: number; total: number }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <Title>{title}</Title>
        <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
          {index + 1} of {total}
        </span>
      </div>
      <div className="h-1 shrink-0 overflow-hidden rounded-full bg-border">
        <div
          className="h-full origin-left bg-progress transition-transform duration-200 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${index / total})` }}
        />
      </div>
    </>
  )
}

function Phrases({ phase }: { phase: VoiceHintPhase | null }) {
  if (!phase || phase.phrases.length === 0) return null

  return (
    <ul aria-label="You can say" className="flex flex-wrap gap-1">
      {phase.phrases.map((p) => (
        <li key={p} className="rounded-md bg-secondary px-1.5 text-[13px] leading-[22px]">
          {p}
        </li>
      ))}
    </ul>
  )
}

function RelayPrompt({ step, installing, install, dismiss }: ReturnType<typeof useRelayPrompt>) {
  if (step === "failed") {
    return (
      <Problem
        title="FMS Relay not installed"
        lines={["CrewMate couldn't copy it to your Community folder. Close MSFS and try again."]}
        action={installing ? "Installing…" : "Try again"}
        onAction={install}
        onDismiss={dismiss}
      />
    )
  }

  if (step === "restart") {
    return (
      <div className="flex flex-col gap-1.5">
        <Message title="FMS Relay installed" text="If MSFS is running, restart it to load the add-on." />
        <Button variant="secondary" onClick={dismiss} className="h-7 self-start px-2.5 text-[13px] shadow-none">
          Got it
        </Button>
      </div>
    )
  }

  const isUpdate = step === "update"
  return (
    <div className="flex flex-col gap-1.5">
      <Message
        title={isUpdate ? "Update the FMS Relay?" : "Install the FMS Relay?"}
        text={
          isUpdate
            ? "CrewMate comes with a newer version of the add-on that fills your Takeoff Plan from the FMS."
            : "This optional MSFS 2024 add-on fills your Takeoff Plan from the FMS. You can also install it later in Settings."
        }
      />
      <div className="flex gap-1.5">
        <Button onClick={install} disabled={installing} className="h-7 px-2.5 text-[13px] shadow-none">
          {installing ? "Installing…" : isUpdate ? "Update" : "Install"}
        </Button>
        <Button variant="ghost" onClick={dismiss} disabled={installing} className="h-7 px-2.5 text-[13px]">
          {isUpdate ? "Skip this version" : "No thanks"}
        </Button>
      </div>
    </div>
  )
}

type ProblemProps = {
  title: string
  lines: string[]
  action?: string
  onAction?: () => void
  onDismiss?: () => void
}

function Problem({ title, lines, action, onAction, onDismiss }: ProblemProps) {
  // "and n more" takes the last line
  const shown = lines.length > MAX_PROBLEM_LINES ? lines.slice(0, MAX_PROBLEM_LINES - 1) : lines
  const hiddenCount = lines.length - shown.length

  return (
    <div role="alert" className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <CircleAlert className="size-4 shrink-0 text-danger" />
        <p title={title} className="min-w-0 flex-1 truncate text-[15px] font-semibold">
          {title}
        </p>
        {onDismiss && (
          <Button variant="ghost" onClick={onDismiss} aria-label="Dismiss" className="size-6 p-0">
            <X />
          </Button>
        )}
      </div>
      <ul className="text-[13px] leading-[18px] text-danger">
        {shown.map((line, i) => (
          <li key={i} className="break-words">
            {line}
          </li>
        ))}
        {hiddenCount > 0 && <li>and {hiddenCount} more</li>}
      </ul>
      {action && (
        <Button variant="secondary" onClick={onAction} className="h-7 self-start px-2.5 text-[13px] shadow-none">
          {action}
        </Button>
      )}
    </div>
  )
}
