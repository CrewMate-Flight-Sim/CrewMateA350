import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect } from "react"

// An open dropdown or tooltip handles Esc first and marks the event as handled
export function useCloseOnEscape(canClose?: () => boolean) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return
      if (canClose && !canClose()) return
      getCurrentWindow()
        .close()
        .catch((error) => console.error("[useCloseOnEscape] Failed to close window:", error))
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [canClose])
}
