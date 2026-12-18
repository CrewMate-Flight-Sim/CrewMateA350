import { invoke } from "@tauri-apps/api/core"
import { Clock, Mic, MicOff, Pin, PlaneLanding, PlaneTakeoff, Settings } from "lucide-react"

import { Button, type ButtonProps } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useFlowStore } from "@/store/flowStore"
import { usePreflightTimerStore } from "@/store/preflightTimerStore"
import { useSettingsStore } from "@/store/settingsStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { VoiceMode } from "@/types/input"
import { openLandingWindow, openSettingsWindow, openTakeoffWindow } from "@/windows/windowsHandler"

type MicState = "off" | "listening" | "armed" | "talking" | "muted" | "waiting" | "unavailable"

type IconToolbarProps = {
  connected: boolean
  voiceAvailable: boolean
  voiceEnabled: boolean
  voiceMode: VoiceMode
  pttHeld: boolean
  holdMuted: boolean
  onToggleVoice: () => void
}

const N1_IDLE_MAX = 15

const MIC_HEARD = "border-transparent bg-success text-success-foreground hover:bg-success/85"
const MIC_ATTENTION = "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/85"
const MIC_QUIET = "border-input bg-transparent text-muted-foreground hover:bg-accent"

const MIC_STATES: Record<MicState, { word: string; hint: string; className: string }> = {
  off: { word: "Mic off", hint: "Turn the mic on", className: MIC_QUIET },
  listening: { word: "Listening", hint: "Turn the mic off", className: MIC_HEARD },
  armed: {
    word: "Hold to talk",
    hint: "Hold your PTT button to talk, or click to turn the mic off",
    className: "border-success-text bg-transparent text-success-text hover:bg-success/20"
  },
  talking: { word: "Talking", hint: "Turn the mic off", className: MIC_HEARD },
  muted: {
    word: "Muted",
    hint: "Release Hold to mute to be heard again",
    className: "border-caution bg-transparent text-caution hover:bg-caution/20"
  },
  waiting: { word: "Waiting", hint: "The FO hears you once the aircraft is loaded", className: MIC_QUIET },
  unavailable: { word: "No voice", hint: "Voice recognition is unavailable", className: MIC_ATTENTION }
}

export function IconToolbar({
  connected,
  voiceAvailable,
  voiceEnabled,
  voiceMode,
  pttHeld,
  holdMuted,
  onToggleVoice
}: IconToolbarProps) {
  const alwaysOnTop = useSettingsStore((s) => s.alwaysOnTop)
  const setAlwaysOnTop = useSettingsStore((s) => s.setAlwaysOnTop)

  const timerRunning = usePreflightTimerStore((s) => s.isRunning)
  const minutesLeft = usePreflightTimerStore((s) => Math.floor(s.remainingSeconds / 60))
  const startTimer = usePreflightTimerStore((s) => s.start)
  const skipMinute = usePreflightTimerStore((s) => s.skipMinute)
  const flowRunning = useFlowStore((s) => s.executionState === "running")
  const parked = useTelemetryStore(
    ({ telemetry: t }) =>
      t !== null &&
      t.onGround > 0.5 &&
      t.engine1N1 < N1_IDLE_MAX &&
      t.engine2N1 < N1_IDLE_MAX &&
      t.mixture1 < 0.5 &&
      t.mixture2 < 0.5
  )
  const timerBlocked = !connected || flowRunning || !parked

  const getMicState = (): MicState => {
    if (!voiceAvailable) return "unavailable"
    if (!connected) return "waiting"
    if (!voiceEnabled) return "off"
    if (holdMuted) return "muted"
    if (voiceMode === "ptt") return pttHeld ? "talking" : "armed"
    return "listening"
  }

  const micState = getMicState()
  const mic = MIC_STATES[micState]
  const micBlocked = micState === "waiting" || micState === "unavailable"
  const MicIcon = ["listening", "armed", "talking"].includes(micState) ? Mic : MicOff

  const getTimerLabel = () => {
    if (flowRunning) return "Preflight countdown waits for the flow"
    if (timerBlocked) return "Preflight countdown needs the engines off"
    return timerRunning ? `${minutesLeft} min left, skip 1 min` : "Start preflight countdown"
  }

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
    <TooltipProvider>
      <div className="flex shrink-0 gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* aria-disabled instead of disabled, so the tooltip can still say why */}
            <Button
              onClick={micBlocked ? undefined : onToggleVoice}
              aria-disabled={micBlocked}
              aria-label={`${mic.word}. ${mic.hint}`}
              className={cn(
                "h-9 min-w-0 flex-1 gap-1.5 border px-2 font-bold shadow-none [&_svg]:size-[18px]",
                mic.className,
                micBlocked && "cursor-default"
              )}
            >
              <MicIcon />
              {mic.word}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" collisionPadding={8}>
            {mic.hint}
          </TooltipContent>
        </Tooltip>

        <ToolButton
          label={alwaysOnTop ? "Stop keeping on top" : "Keep on top"}
          onClick={handleToggleAlwaysOnTop}
          variant={alwaysOnTop ? "active" : "secondary"}
        >
          <Pin className={cn(alwaysOnTop && "fill-current")} />
        </ToolButton>
        <ToolButton
          label={getTimerLabel()}
          onClick={timerBlocked ? undefined : timerRunning ? skipMinute : startTimer}
          aria-disabled={timerBlocked}
          variant={timerRunning ? "active" : "secondary"}
          className={cn(timerBlocked && "cursor-default", timerBlocked && !timerRunning && "opacity-50")}
        >
          {timerRunning ? <span className="text-xs font-semibold tabular-nums">{minutesLeft}m</span> : <Clock />}
        </ToolButton>
        <ToolButton label="Takeoff Plan" onClick={openTakeoffWindow}>
          <PlaneTakeoff />
        </ToolButton>
        <ToolButton label="Landing Plan" onClick={openLandingWindow}>
          <PlaneLanding />
        </ToolButton>
        <ToolButton label="Settings" onClick={openSettingsWindow}>
          <Settings />
        </ToolButton>
      </div>
    </TooltipProvider>
  )
}

function ToolButton({ label, className, ...props }: ButtonProps & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="secondary"
          aria-label={label}
          className={cn("size-9 shrink-0 p-0 shadow-none [&_svg]:size-[18px]", className)}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent side="bottom" collisionPadding={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
