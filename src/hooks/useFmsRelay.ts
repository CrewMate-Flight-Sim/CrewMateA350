import { invoke } from "@tauri-apps/api/core"
import { emit, listen } from "@tauri-apps/api/event"
import { useCallback, useEffect, useState } from "react"

const RELAY_INSTALLED_EVENT = "relay-installed"

export type RelayStatus = "no-sim" | "missing" | "outdated" | "installed" | "restart" | "failed"

type RelayInfo = { status: RelayStatus; bundledVersion: string }

// The optional FMS Relay add-on in the MSFS Community folder
export function useFmsRelay() {
  const [status, setStatus] = useState<RelayStatus | null>(null)
  const [bundledVersion, setBundledVersion] = useState("")
  const [isInstalling, setIsInstalling] = useState(false)

  useEffect(() => {
    invoke<RelayInfo>("get_relay_status")
      .then((info) => {
        setStatus(info.status)
        setBundledVersion(info.bundledVersion)
      })
      .catch((error) => console.error("[FmsRelay] Failed to check the add-on:", error))

    // Installed from the main window or from Settings: both show it
    const unlisten = listen(RELAY_INSTALLED_EVENT, () => setStatus("restart"))
    return () => {
      unlisten.then((f) => f())
    }
  }, [])

  const install = useCallback(async () => {
    setIsInstalling(true)
    try {
      await invoke("install_relay")
      console.log("[FmsRelay] Add-on installed")
      await emit(RELAY_INSTALLED_EVENT)
    } catch (error) {
      console.error("[FmsRelay] Failed to install the add-on:", error)
      setStatus("failed")
    } finally {
      setIsInstalling(false)
    }
  }, [])

  return { status, bundledVersion, isInstalling, install }
}
