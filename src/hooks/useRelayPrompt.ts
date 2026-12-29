import { useEffect, useState } from "react"

import { useFmsRelay } from "@/hooks/useFmsRelay"
import { useRelayPromptStore } from "@/store/relayPromptStore"

type RelayPromptStep = "install" | "update" | "restart" | "failed"

// Main window only: offers the FMS Relay once, and again only for a newer version
export function useRelayPrompt() {
  const { status, bundledVersion, isInstalling, install } = useFmsRelay()
  const installDeclined = useRelayPromptStore((s) => s.installDeclined)
  const declinedUpdate = useRelayPromptStore((s) => s.declinedUpdate)
  const [isClosed, setIsClosed] = useState(false)

  // An install from Settings after a "No thanks" still says to restart MSFS
  useEffect(() => setIsClosed(false), [status])

  const getStep = (): RelayPromptStep | null => {
    if (isClosed) return null
    if (status === "missing" && !installDeclined) return "install"
    if (status === "outdated" && declinedUpdate !== bundledVersion) return "update"
    if (status === "restart" || status === "failed") return status
    return null
  }
  const step = getStep()

  const dismiss = () => {
    if (step === "install") useRelayPromptStore.setState({ installDeclined: true })
    else if (step === "update") useRelayPromptStore.setState({ declinedUpdate: bundledVersion })
    else setIsClosed(true)
  }

  return { step, isInstalling, install, dismiss }
}
