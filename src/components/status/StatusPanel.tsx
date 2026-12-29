import { Loader2 } from "lucide-react"
import { useEffect, useState } from "react"

import { RelayPrompt } from "@/components/status/RelayPrompt"
import { FailedChecklist, FailedFlow, FlowError, VoiceError } from "@/components/status/RunProblems"
import { ChecklistProgress, ControlsCheckProgress, FlowProgress } from "@/components/status/RunProgress"
import { Message, Phrases, Title } from "@/components/status/StatusParts"
import { Button } from "@/components/ui/button"
import { useRelayPrompt } from "@/hooks/useRelayPrompt"
import { useRunResult } from "@/hooks/useRunResult"
import { recheckFailedSteps } from "@/services/flows/flowRunner"
import type { VoiceHintPhase } from "@/services/voiceHints/voiceHintResolver"
import { useChecklistStore } from "@/store/checklistStore"
import { useFlightControlsCheckStore } from "@/store/flightControlsCheckStore"
import { useFlowStore } from "@/store/flowStore"
import { useFoPresenceStore } from "@/store/foPresenceStore"
import { usePreflightTimerStore } from "@/store/preflightTimerStore"
import { isParked, useTelemetryStore } from "@/store/telemetryStore"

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

  // In priority order: the first message that applies is the one shown
  const renderBody = () => {
    if (!connected) return relay.step ? <RelayPrompt {...relay} /> : <WaitingForAircraft />

    if (currentChecklist && checklistItem) {
      return (
        <ChecklistProgress
          checklist={currentChecklist}
          index={checklist.currentStepIndex}
          flowLine={
            currentFlow && flowStep
              ? `${currentFlow.name}: ${flowStep.label} (${flow.currentStepIndex + 1} of ${currentFlow.steps.length})`
              : null
          }
          hints={hintPhase}
        />
      )
    }
    if (controlsCheckStep) return <ControlsCheckProgress step={controlsCheckStep} />
    if (currentFlow && flowStep)
      return <FlowProgress flow={currentFlow} index={flow.currentStepIndex} hints={hintPhase} />

    if (flow.error) return <FlowError flow={currentFlow} error={flow.error} />
    if (currentFlow && showFailedSteps) {
      return (
        <FailedFlow
          flow={currentFlow}
          failedLabels={failedSteps.map((s) => s.label)}
          onDismiss={() => setDismissed(flow.stepStatuses)}
        />
      )
    }
    if (currentChecklist && checklist.executionState === "error" && dismissed !== checklist.stepStatuses) {
      const failedItems = currentChecklist.items.filter((_, i) => checklist.stepStatuses[i] === "failed")
      return (
        <FailedChecklist
          checklist={currentChecklist}
          lines={checklist.error ? [checklist.error] : failedItems.map((item) => item.label)}
          onDismiss={() => setDismissed(checklist.stepStatuses)}
        />
      )
    }
    if (speechEngineError) return <VoiceError error={speechEngineError} />

    // Only at the gate: once the engines run, the panel belongs to the flight
    if (relay.step && parked) return <RelayPrompt {...relay} />

    if (!voiceEnabled)
      return <Message title="The mic is off" text="Turn it on to talk to the FO, or run a flow below." />
    if (holdMuted) return <Message title="The FO can't hear you" text="Release Hold to mute to talk." />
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

function WaitingForAircraft() {
  return (
    <div className="flex items-center gap-3">
      <Loader2 className="size-5 shrink-0 animate-spin text-progress motion-reduce:animate-none" />
      <Message title="Waiting for the aircraft" text="CrewMate connects once the A350 is loaded." />
    </div>
  )
}
