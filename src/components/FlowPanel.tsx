import { useEffect, useMemo, useState } from "react"

import { RunRow } from "@/components/RunRow"
import { getFlowGroups, getFlowPhase } from "@/services/flows/flowGroups"
import { ALL_FLOWS } from "@/services/flows/flowLoader"
import { abortFlow, executeFlow } from "@/services/flows/flowRunner"
import { useFlowStore } from "@/store/flowStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import { useVoiceHintProgressStore } from "@/store/voiceHintProgressStore"

export function FlowPanel({ disabled }: { disabled: boolean }) {
  const currentFlow = useFlowStore((s) => s.currentFlow)
  const isRunning = useFlowStore((s) => s.executionState === "running")
  const lastCompletedFlowId = useVoiceHintProgressStore((s) => s.lastCompletedFlowId)
  const phase = useTelemetryStore((s) => getFlowPhase(s.telemetry, lastCompletedFlowId))
  const groups = useMemo(() => getFlowGroups(phase), [phase])
  const [selectedId, setSelectedId] = useState(ALL_FLOWS[0].id)

  useEffect(() => {
    if (currentFlow) setSelectedId(currentFlow.id)
  }, [currentFlow])

  return (
    <RunRow
      label="Flow"
      value={selectedId}
      running={isRunning}
      disabled={disabled}
      onChange={setSelectedId}
      onRun={() => executeFlow(selectedId)}
      onStop={abortFlow}
    >
      {groups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.flows.map((flow) => (
            <option key={flow.id} value={flow.id}>
              {flow.name}
            </option>
          ))}
        </optgroup>
      ))}
    </RunRow>
  )
}
