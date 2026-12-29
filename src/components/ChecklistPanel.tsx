import { useEffect, useState } from "react"

import { RunRow } from "@/components/RunRow"
import { ALL_CHECKLISTS } from "@/services/checklists/checklistLoader"
import { abortChecklist, executeChecklist } from "@/services/checklists/checklistRunner"
import { useChecklistStore } from "@/store/checklistStore"

export function ChecklistPanel({ disabled }: { disabled: boolean }) {
  const currentChecklist = useChecklistStore((s) => s.currentChecklist)
  const isRunning = useChecklistStore((s) => s.executionState === "running")
  const [selectedId, setSelectedId] = useState(ALL_CHECKLISTS[0].id)

  useEffect(() => {
    if (currentChecklist) setSelectedId(currentChecklist.id)
  }, [currentChecklist])

  return (
    <RunRow
      label="Checklist"
      value={selectedId}
      running={isRunning}
      disabled={disabled}
      onChange={setSelectedId}
      onRun={() => executeChecklist(selectedId)}
      onStop={abortChecklist}
    >
      {ALL_CHECKLISTS.map((cl) => (
        <option key={cl.id} value={cl.id}>
          {cl.name}
        </option>
      ))}
    </RunRow>
  )
}
