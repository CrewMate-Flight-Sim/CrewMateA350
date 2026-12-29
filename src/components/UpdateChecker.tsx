import * as updater from "@tauri-apps/plugin-updater"
import { Download, RefreshCcw } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const MESSAGE_MS = 5000

type StatusKind = "idle" | "info" | "success" | "error"

interface Status {
  message: string
  kind: StatusKind
}

const STATUS_COLOUR: Record<StatusKind, string> = {
  idle: "",
  info: "text-foreground",
  success: "text-success-text",
  error: "text-danger"
}

export function UpdateChecker() {
  const [status, setStatus] = useState<Status>({ message: "", kind: "idle" })
  const [isChecking, setIsChecking] = useState(false)
  const [isInstalling, setIsInstalling] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<updater.Update | null>(null)

  // Results clear to give the space back; an available update and its progress stay
  useEffect(() => {
    const isResult = status.kind === "error" || (status.kind === "success" && !updateInfo)
    if (!isResult) return
    const timer = setTimeout(() => setStatus({ message: "", kind: "idle" }), MESSAGE_MS)
    return () => clearTimeout(timer)
  }, [status, updateInfo])

  const handleCheck = async () => {
    setIsChecking(true)
    setStatus({ message: "Checking…", kind: "info" })
    try {
      const res = await updater.check()
      if (!res) {
        setStatus({ message: "Up to date", kind: "success" })
        setUpdateInfo(null)
      } else {
        setStatus({ message: `v${res.version} available`, kind: "info" })
        setUpdateInfo(res)
      }
    } catch (e) {
      console.error("[UpdateChecker] Update check failed:", e)
      setStatus({
        message: "Check failed, try again",
        kind: "error"
      })
    } finally {
      setIsChecking(false)
    }
  }

  const handleInstall = async () => {
    if (!updateInfo) return
    setIsInstalling(true)
    setStatus({ message: "Starting download…", kind: "info" })

    let downloaded = 0
    let total = 0

    try {
      await updateInfo.downloadAndInstall((ev) => {
        if (ev.event === "Started") {
          total = ev.data.contentLength ?? 0
          setStatus({ message: "Downloading…", kind: "info" })
        } else if (ev.event === "Progress") {
          downloaded += ev.data.chunkLength
          const pct = total > 0 ? Math.round((downloaded / total) * 100) : null
          setStatus({ message: pct !== null ? `Downloading… ${pct}%` : "Downloading…", kind: "info" })
        } else if (ev.event === "Finished") {
          setStatus({ message: "Installing…", kind: "info" })
        }
      })
      setStatus({ message: "Relaunch to update", kind: "success" })
    } catch (e) {
      console.error("[UpdateChecker] Install failed:", e)
      setStatus({
        message: "Update failed, try again",
        kind: "error"
      })
    } finally {
      setIsInstalling(false)
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            {updateInfo ? (
              <Button
                aria-label="Install update"
                variant="ghost"
                onClick={handleInstall}
                disabled={isInstalling}
                className="size-6 shrink-0 p-0"
              >
                <Download className={cn("w-4 h-4", isInstalling && "animate-pulse motion-reduce:animate-none")} />
              </Button>
            ) : (
              <Button
                aria-label="Check for updates"
                variant="ghost"
                onClick={handleCheck}
                disabled={isChecking || isInstalling}
                className="size-6 shrink-0 p-0"
              >
                <RefreshCcw className={cn("w-4 h-4", isChecking && "animate-spin motion-reduce:animate-none")} />
              </Button>
            )}
          </TooltipTrigger>
          <TooltipContent side="top">{updateInfo ? "Install update" : "Check for updates"}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      {status.message && (
        <span
          aria-live="polite"
          title={status.message}
          className={cn("truncate max-w-[150px] transition-colors", STATUS_COLOUR[status.kind])}
        >
          {status.message}
        </span>
      )}
    </div>
  )
}
