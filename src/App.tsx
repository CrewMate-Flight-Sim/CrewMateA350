import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useRef, useState } from "react"

import { ChecklistPanel } from "@/components/ChecklistPanel"
import { FlowPanel } from "@/components/FlowPanel"
import { Footer } from "@/components/Footer"
import { IconToolbar } from "@/components/IconToolbar"
import { StatusPanel } from "@/components/status/StatusPanel"
import { useAutoFlows } from "@/hooks/useAutoFlows"
import { useBaroSync } from "@/hooks/useBaroSync"
import { useCallouts } from "@/hooks/useCallouts"
import { useCloseConfirm } from "@/hooks/useCloseConfirm"
import { useFmsTakeoff } from "@/hooks/useFmsTakeoff"
import { usePreflightTimer } from "@/hooks/usePreflightTimer"
import { useSimConnection } from "@/hooks/useSimConnection"
import { useSpeechCommands } from "@/hooks/useSpeechCommands"
import { useVoiceHints } from "@/hooks/useVoiceHints"
import { FoMfd } from "@/services/foMfd/foMfd"
import { usePerformanceStore } from "@/store/performanceStore"
import { useSettingsStore } from "@/store/settingsStore"
import { useTelemetryStore } from "@/store/telemetryStore"

import "./App.css"

function App() {
  useSimConnection()
  useBaroSync()
  useFmsTakeoff()

  const status = useTelemetryStore((state) => state.status)
  const connected = status === "connected"

  const voiceEnabled = useSettingsStore((state) => state.voiceEnabled)
  const setVoiceEnabled = useSettingsStore((state) => state.setVoiceEnabled)
  const voiceMode = useSettingsStore((state) => state.voiceMode)
  const [isPttHeld, setIsPttHeld] = useState(false)
  const [isHoldMuted, setIsHoldMuted] = useState(false)
  const takeoffVr = usePerformanceStore((state) => state.takeoff.vr)

  // Latest values for the hardware mic listeners, without re-subscribing on every change
  const voiceEnabledRef = useRef(voiceEnabled)
  voiceEnabledRef.current = voiceEnabled
  const connectedRef = useRef(connected)
  connectedRef.current = connected

  // Mutable memory to persist preference state across connection dropouts
  const wasVoiceEnabledBeforeDisconnect = useRef<boolean | null>(null)

  useCallouts(takeoffVr)
  useAutoFlows()
  usePreflightTimer()
  const { recognizedText, isValidCommand, isUnrecognized, ignoredReason, speechKey, speechEngineError } =
    useSpeechCommands({
      voiceEnabled
    })
  const voiceHintPhase = useVoiceHints({ voiceEnabled, connected })

  useCloseConfirm()

  useEffect(() => {
    getCurrentWindow()
      .show()
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (connected) FoMfd.prepare()
  }, [connected])

  // Context-Aware Mute Engine: re-runs on voice toggles too, so voice turned on while disconnected stays muted
  useEffect(() => {
    if (!connected) {
      if (wasVoiceEnabledBeforeDisconnect.current === null) {
        wasVoiceEnabledBeforeDisconnect.current = voiceEnabled
      }
      invoke("set_muted", { muted: true }).catch(() => {})
    } else {
      if (wasVoiceEnabledBeforeDisconnect.current !== null) {
        const previousState = wasVoiceEnabledBeforeDisconnect.current
        setVoiceEnabled(previousState)
        invoke("set_muted", { muted: !previousState }).catch(() => {})
        wasVoiceEnabledBeforeDisconnect.current = null
      } else {
        invoke("set_muted", { muted: !voiceEnabled }).catch(() => {})
      }
    }
  }, [connected, voiceEnabled, setVoiceEnabled])

  // Only the main window acts on hardware mic buttons, so an open Settings window can't toggle twice
  useEffect(() => {
    const unlistenToggle = listen("mic_toggle_pressed", () => {
      if (connectedRef.current) setVoiceEnabled(!voiceEnabledRef.current)
    })
    const unlistenPtt = listen<{ held: boolean }>("ptt_state", (event) => setIsPttHeld(event.payload.held))
    const unlistenHoldMute = listen<{ held: boolean }>("hold_mute_state", (event) => setIsHoldMuted(event.payload.held))
    return () => {
      unlistenToggle.then((f) => f())
      unlistenPtt.then((f) => f())
      unlistenHoldMute.then((f) => f())
    }
  }, [setVoiceEnabled])

  return (
    <main className="flex h-screen flex-col gap-[7px] bg-background p-2.5 text-foreground">
      <IconToolbar
        connected={connected}
        voiceAvailable={!speechEngineError}
        voiceEnabled={voiceEnabled}
        voiceMode={voiceMode}
        pttHeld={isPttHeld}
        holdMuted={isHoldMuted}
        onToggleVoice={() => setVoiceEnabled(!voiceEnabled)}
      />
      <StatusPanel
        connected={connected}
        voiceEnabled={voiceEnabled}
        holdMuted={isHoldMuted}
        speechEngineError={speechEngineError}
        hintPhase={voiceHintPhase}
      />
      <FlowPanel disabled={!connected} />
      <ChecklistPanel disabled={!connected} />
      <Footer
        text={recognizedText}
        isValidCommand={isValidCommand}
        isUnrecognized={isUnrecognized}
        ignoredReason={ignoredReason}
        speechKey={speechKey}
      />
    </main>
  )
}

export default App
