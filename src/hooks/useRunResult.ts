import { useEffect, useState } from "react"

import { useChecklistStore } from "@/store/checklistStore"
import { useFlowStore } from "@/store/flowStore"

const RESULT_MS = 8000

// Some checklists already have the word in their name
const checklistTitle = (name: string) => (name.endsWith("Checklist") ? name : `${name} checklist`)

// Names the flow or checklist that just ended, for a few seconds
export function useRunResult(): string | null {
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = (text: string) => {
      clearTimeout(timer)
      setResult(text)
      timer = setTimeout(() => setResult(null), RESULT_MS)
    }
    const unsubscribeFlow = useFlowStore.subscribe((state, prev) => {
      if (prev.executionState !== "running" || !state.currentFlow) return
      const hasFailures = state.stepStatuses.includes("failed")
      if (state.executionState === "completed" && !hasFailures) show(`${state.currentFlow.name} flow complete`)
      if (state.executionState === "aborted") show(`${state.currentFlow.name} flow stopped`)
    })
    const unsubscribeChecklist = useChecklistStore.subscribe((state, prev) => {
      if (prev.executionState !== "running" || !state.currentChecklist) return
      if (state.executionState === "completed") show(`${checklistTitle(state.currentChecklist.name)} complete`)
      if (state.executionState === "aborted") show(`${checklistTitle(state.currentChecklist.name)} stopped`)
    })
    return () => {
      clearTimeout(timer)
      unsubscribeFlow()
      unsubscribeChecklist()
    }
  }, [])

  return result
}
