import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { useEffect, useState } from "react"

import { useChecklistStore } from "@/store/checklistStore"
import { useFoPresenceStore } from "@/store/foPresenceStore"
import {
  CHECKLIST_ABORT_COMMANDS,
  dispatchFoCommand,
  FO_AWAY_ALLOWED_COMMANDS,
  isFoCommand
} from "@/voice/commandDispatch"

type SpeechRecognizedPayload = {
  type?: string
  text?: string
  confidence?: number
  commandType?: string
  payload?: Record<string, unknown>
}

type UseSpeechCommandsOptions = {
  voiceEnabled: boolean
}

export function useSpeechCommands({ voiceEnabled }: UseSpeechCommandsOptions) {
  const [recognizedText, setRecognizedText] = useState<string | null>(null)
  const [isValidCommand, setIsValidCommand] = useState(false)
  const [isUnrecognized, setIsUnrecognized] = useState(false)
  const [ignoredReason, setIgnoredReason] = useState<string | null>(null)
  const [speechKey, setSpeechKey] = useState(0)
  const [speechEngineError, setSpeechEngineError] = useState<string | null>(null)

  // Detect missing language
  useEffect(() => {
    invoke<string | null>("get_speech_engine_error")
      .then((err) => {
        if (err) setSpeechEngineError(err)
      })
      .catch(() => {})

    const unlistenError = listen<{ message?: string }>("speech_engine_error", (event) => {
      if (event.payload?.message) setSpeechEngineError(event.payload.message)
    })

    const unlistenStatus = listen<{ status?: string }>("speech_engine_status", (event) => {
      if (event.payload?.status === "ready") setSpeechEngineError(null)
    })

    return () => {
      unlistenError.then((f) => f())
      unlistenStatus.then((f) => f())
    }
  }, [])

  useEffect(() => {
    const unlistenSpeech = listen<SpeechRecognizedPayload>("speech_recognized", async (event) => {
      if (!voiceEnabled) return

      const spokenText = event.payload?.text?.trim().toLowerCase()
      if (!spokenText) return

      setSpeechKey((k) => k + 1)
      setIgnoredReason(null)

      // Sidecar heard speech but it didn't match any known grammar — show in amber
      if (event.payload?.type === "speech_unrecognized") {
        setRecognizedText(spokenText)
        setIsValidCommand(false)
        setIsUnrecognized(true)
        return
      }

      setIsUnrecognized(false)

      const { commandType, payload } = event.payload

      const foAway = useFoPresenceStore.getState().isActive
      const isAllowedWhileAway = commandType === "discrete" && FO_AWAY_ALLOWED_COMMANDS.has(payload?.command as string)

      if (foAway && !isAllowedWhileAway) {
        setIgnoredReason("FO outside")
        setRecognizedText(spokenText)
        setIsValidCommand(false)
        return
      }

      // The checklist runner takes the speech itself, so only abort gets through; the text still shows
      const checklistRunning = useChecklistStore.getState().executionState === "running"
      const isAbortCommand = commandType === "discrete" && CHECKLIST_ABORT_COMMANDS.has(payload?.command as string)

      if (checklistRunning && !isAbortCommand) {
        // Anything else is most likely an answer to the checklist
        if (commandType === "discrete" && isFoCommand(payload?.command)) setIgnoredReason("checklist running")
        setRecognizedText(spokenText)
        setIsValidCommand(false)
        return
      }

      setRecognizedText(spokenText)

      if (commandType && payload !== undefined) {
        const handled = await dispatchFoCommand(commandType, payload)
        setIsValidCommand(handled)
        if (!handled && commandType === "missed_approach_altitude") setIgnoredReason("no altitude set")
        return
      }

      // Fallback: commandType present but no payload (fma_callout emits no payload)
      if (commandType) {
        const handled = await dispatchFoCommand(commandType, {})
        setIsValidCommand(handled)
        return
      }

      setIsValidCommand(false)
    })

    return () => {
      unlistenSpeech.then((f) => f())
    }
  }, [voiceEnabled])

  return { recognizedText, isValidCommand, isUnrecognized, ignoredReason, speechKey, speechEngineError }
}
