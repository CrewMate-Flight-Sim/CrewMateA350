import { Problem } from "@/components/status/StatusParts"
import { executeChecklist } from "@/services/checklists/checklistRunner"
import { executeFlow } from "@/services/flows/flowRunner"
import { useFlowStore } from "@/store/flowStore"
import type { Checklist } from "@/types/checklist"
import type { Flow } from "@/types/flow"

// Without a current flow, this one was refused before it started
export function FlowError({ flow, error }: { flow: Flow | null; error: string }) {
  return (
    <Problem
      title={flow ? "Flow stopped" : "Flow not started"}
      lines={[error]}
      onDismiss={() => useFlowStore.setState({ error: null, executionState: "idle" })}
    />
  )
}

type FailedFlowProps = { flow: Flow; failedLabels: string[]; onDismiss: () => void }

export function FailedFlow({ flow, failedLabels, onDismiss }: FailedFlowProps) {
  return (
    <Problem
      title={`Not confirmed: ${flow.name}`}
      lines={failedLabels}
      action="Run again"
      onAction={() => executeFlow(flow.id)}
      onDismiss={onDismiss}
    />
  )
}

type FailedChecklistProps = { checklist: Checklist; lines: string[]; onDismiss: () => void }

export function FailedChecklist({ checklist, lines, onDismiss }: FailedChecklistProps) {
  return (
    <Problem
      title={`Not complete: ${checklist.name}`}
      lines={lines}
      action="Check again"
      onAction={() => executeChecklist(checklist.id)}
      onDismiss={onDismiss}
    />
  )
}

export function VoiceError({ error }: { error: string }) {
  const noMic = error.toLowerCase().includes("no default audio input")
  return (
    <Problem
      title="Voice recognition unavailable"
      lines={[
        noMic
          ? "No default microphone was found. Set one in Windows Settings → System → Sound → Input, then restart CrewMate."
          : error
      ]}
    />
  )
}
