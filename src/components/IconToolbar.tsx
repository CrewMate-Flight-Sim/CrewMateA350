import { invoke } from "@tauri-apps/api/core"
import { PlaneTakeoff, PlaneLanding, PinIcon, PinOff, Mic, MicOff, SettingsIcon, Clock } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useFlowStore } from "@/store/flowStore"
import { usePreflightTimerStore } from "@/store/preflightTimerStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { VoiceMode } from "@/types/input"
import { openLandingWindow, openSettingsWindow, openTakeoffWindow } from "@/windows/windowsHandler"

type IconToolbarProps = {
  voiceEnabled: boolean
  voiceMode: VoiceMode
  pttHeld: boolean
  holdMuted: boolean
  onToggleVoice: () => void
  voiceDisabled: boolean
}

const BASE_BTN = "w-9 h-9 p-0 bg-transparent border border-slate-700/50 transition"

export function IconToolbar({
  voiceEnabled,
  voiceMode,
  pttHeld,
  holdMuted,
  onToggleVoice,
  voiceDisabled
}: IconToolbarProps) {
  const [alwaysOnTop, setAlwaysOnTop] = useState(false)

  // In push-to-talk the mic is only armed; it goes live while the PTT button is held
  const pttArmed = voiceEnabled && voiceMode === "ptt"
  const micLive = voiceEnabled && !holdMuted && (!pttArmed || pttHeld)

  const timerRunning = usePreflightTimerStore((s) => s.isRunning)
  const remainingSeconds = usePreflightTimerStore((s) => s.remainingSeconds)
  const startTimer = usePreflightTimerStore((s) => s.start)
  const skipMinute = usePreflightTimerStore((s) => s.skipMinute)

  const flowRunning = useFlowStore((s) => s.executionState === "running")

  const telemetry = useTelemetryStore((s) => s.telemetry)
  const N1_IDLE_MAX = 15
  const onGround = (telemetry?.onGround ?? 0) > 0.5
  const enginesOn =
    (telemetry?.engine1N1 ?? 0) >= N1_IDLE_MAX ||
    (telemetry?.engine2N1 ?? 0) >= N1_IDLE_MAX ||
    (telemetry?.mixture1 ?? 0) >= 0.5 ||
    (telemetry?.mixture2 ?? 0) >= 0.5

  const timeDisplay = String(Math.floor(remainingSeconds / 60)).padStart(2, "0")

  // Each icon button shows its tooltip text and also uses it as the screen reader name
  const micLabel = !voiceEnabled ? "Start Listening" : pttArmed ? "Stop Listening (push-to-talk)" : "Stop Listening"
  const pinLabel = alwaysOnTop ? "Unpin App" : "Pin App"
  const timerLabel = timerRunning ? "Skip 1 min" : "Start preflight countdown"

  const handleToggleAlwaysOnTop = async () => {
    const newValue = !alwaysOnTop
    try {
      await invoke("set_always_on_top", { alwaysOnTop: newValue })
      setAlwaysOnTop(newValue)
    } catch (error) {
      console.error("[IconToolbar] Failed to set always on top:", error)
    }
  }

  return (
    <div className="flex items-center gap-5">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={onToggleVoice}
              disabled={voiceDisabled}
              aria-label={micLabel}
              className={cn(
                BASE_BTN,
                "hover:bg-cyan-400/10",
                micLive && pttArmed && "border-emerald-400 hover:border-emerald-400",
                micLive && !pttArmed && "border-red-400 hover:border-red-400",
                !micLive && voiceEnabled && "border-red-400/40 hover:border-red-400/40"
              )}
            >
              {!voiceEnabled ? (
                <MicOff className="w-5 h-5 text-cyan-300" />
              ) : holdMuted ? (
                <MicOff className="w-5 h-5 text-red-400/40" />
              ) : (
                <Mic
                  className={cn(
                    "w-5 h-5",
                    pttArmed ? (pttHeld ? "text-emerald-400" : "text-red-400/40") : "text-red-400"
                  )}
                />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{micLabel}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={handleToggleAlwaysOnTop}
              aria-label={pinLabel}
              className={cn(BASE_BTN, "hover:bg-amber-400/10", alwaysOnTop && "border-amber-400")}
            >
              {alwaysOnTop ? (
                <PinOff className="w-5 h-5 text-amber-400" />
              ) : (
                <PinIcon className="w-5 h-5 text-amber-300" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{pinLabel}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={timerRunning ? skipMinute : startTimer}
              disabled={flowRunning || !onGround || enginesOn}
              aria-label={timerLabel}
              className={cn(
                BASE_BTN,
                timerRunning ? "border-blue-600 hover:bg-blue-600/10 w-auto px-2 gap-1.5" : "hover:bg-blue-400/10"
              )}
            >
              <Clock className={cn("w-5 h-5", timerRunning ? "text-blue-600" : "text-blue-400")} />
              {timerRunning && <span className="text-xs font-mono text-blue-300">{timeDisplay}m</span>}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{timerLabel}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={openTakeoffWindow}
              aria-label="Takeoff Plan"
              className={cn(BASE_BTN, "hover:bg-emerald-400/10")}
            >
              <PlaneTakeoff className="w-5 h-5 text-emerald-400" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Takeoff Plan</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={openLandingWindow}
              aria-label="Landing Plan"
              className={cn(BASE_BTN, "hover:bg-violet-400/10")}
            >
              <PlaneLanding className="w-5 h-5 text-violet-400" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Landing Plan</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={openSettingsWindow}
              aria-label="Settings"
              className={cn(BASE_BTN, "hover:bg-slate-400/10")}
            >
              <SettingsIcon className="w-5 h-5 text-slate-300" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Settings</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  )
}
