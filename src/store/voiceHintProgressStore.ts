import { create } from "zustand"

interface VoiceHintProgressStore {
  lastCompletedChecklistId: string | null
  lastCompletedFlowId: string | null

  recordChecklistCompleted: (id: string) => void
  recordFlowCompleted: (id: string) => void
  /** After shutdown flow or engines cold on ground — full reset for next turnaround */
  resetForColdGround: () => void
}

export const useVoiceHintProgressStore = create<VoiceHintProgressStore>()((set) => ({
  lastCompletedChecklistId: null,
  lastCompletedFlowId: null,

  recordChecklistCompleted: (id) =>
    set({
      lastCompletedChecklistId: id
    }),

  recordFlowCompleted: (id) =>
    set({
      lastCompletedFlowId: id
    }),

  resetForColdGround: () =>
    set({
      lastCompletedChecklistId: null,
      lastCompletedFlowId: null
    })
}))
