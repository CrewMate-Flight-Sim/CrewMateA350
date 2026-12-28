import { create } from "zustand"
import { persist } from "zustand/middleware"

interface RelayPromptStore {
  installDeclined: boolean
  // The version turned down, so only a newer one asks again
  declinedUpdate: string | null
}

export const useRelayPromptStore = create<RelayPromptStore>()(
  persist((): RelayPromptStore => ({ installDeclined: false, declinedUpdate: null }), { name: "relay-prompt" })
)
