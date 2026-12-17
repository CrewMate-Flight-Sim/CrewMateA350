import { getVersion } from "@tauri-apps/api/app"
import { useEffect, useState } from "react"

import { TextBar, type TextBarProps } from "./TextBar"
import { UpdateChecker } from "./UpdateChecker"

export function Footer(heard: TextBarProps) {
  const [version, setVersion] = useState("")

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch((error) => console.error("[Footer] Failed to get app version:", error))
  }, [])

  return (
    <footer className="flex h-6 shrink-0 items-center gap-2 text-xs text-muted-foreground">
      <TextBar {...heard} />
      <UpdateChecker />
      {version && <span className="shrink-0 tabular-nums">v{version}</span>}
    </footer>
  )
}
