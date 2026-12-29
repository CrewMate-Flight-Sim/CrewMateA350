import { Phrases, Progress } from "@/components/status/StatusParts"
import type { VoiceHintPhase } from "@/services/voiceHints/voiceHintResolver"
import type { Checklist } from "@/types/checklist"
import type { Flow } from "@/types/flow"

type FlowProgressProps = { flow: Flow; index: number; hints: VoiceHintPhase | null }

export function FlowProgress({ flow, index, hints }: FlowProgressProps) {
  return (
    <>
      <Progress title={flow.steps[index].label} index={index} total={flow.steps.length} />
      <p className="truncate text-[13px] text-muted-foreground">{flow.name}</p>
      <Phrases phase={hints} />
    </>
  )
}

type ChecklistProgressProps = {
  checklist: Checklist
  index: number
  // A flow can run at the same time and gets one line under the item
  flowLine: string | null
  hints: VoiceHintPhase | null
}

export function ChecklistProgress({ checklist, index, flowLine, hints }: ChecklistProgressProps) {
  return (
    <>
      <Progress title={checklist.items[index].label} index={index} total={checklist.items.length} />
      {flowLine && <p className="truncate text-[13px] text-muted-foreground">{flowLine}</p>}
      {checklist.mode === "silent" ? (
        <p className="text-[13px] text-muted-foreground">The FO is checking this alone.</p>
      ) : (
        <Phrases phase={hints} />
      )}
    </>
  )
}

export function ControlsCheckProgress({ step }: { step: { label: string; index: number; total: number } }) {
  return (
    <>
      <Progress title={step.label} index={step.index} total={step.total} />
      <p className="text-[13px] text-muted-foreground">
        Your flight controls check. The FO calls each position as you reach it.
      </p>
    </>
  )
}
