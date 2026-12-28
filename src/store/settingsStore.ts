import { invoke } from "@tauri-apps/api/core"
import { emit, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { InputBinding, VoiceMode } from "@/types/input"

type LightsControlMode = "virtual" | "user"

const DEFAULT_LIGHTS_CONTROL_MODE: LightsControlMode = "user"

interface SettingsStore {
  voiceEnabled: boolean
  voiceMode: VoiceMode
  pttBinding: InputBinding | null
  micToggleBinding: InputBinding | null
  holdMuteBinding: InputBinding | null
  soundPack: string
  geSoundPack: string
  soundVolume: number
  outputDevice?: string | null
  inputDevice?: string | null
  holdOnIncorrect: boolean
  lightsControlMode: LightsControlMode
  confidenceThreshold: number
  postLandingShutdownEnabled: boolean
  deviationCallsEnabled: boolean
  eclTickingEnabled: boolean
  descentWingLightsEnabled: boolean
  alwaysOnTop: boolean
  setVoiceEnabled: (enabled: boolean) => void
  setVoiceMode: (mode: VoiceMode) => void
  setPttBinding: (binding: InputBinding | null) => void
  setMicToggleBinding: (binding: InputBinding | null) => void
  setHoldMuteBinding: (binding: InputBinding | null) => void
  setSoundPack: (pack: string) => void
  setGeSoundPack: (pack: string) => void
  setSoundVolume: (volume: number) => void
  setOutputDevice: (device: string | null) => void
  setInputDevice: (device: string | null) => void
  setHoldOnIncorrect: (hold: boolean) => void
  setLightsControlMode: (mode: LightsControlMode) => void
  setConfidenceThreshold: (threshold: number) => void
  setPostLandingShutdownEnabled: (enabled: boolean) => void
  setDeviationCallsEnabled: (enabled: boolean) => void
  setEclTickingEnabled: (enabled: boolean) => void
  setDescentWingLightsEnabled: (enabled: boolean) => void
  setAlwaysOnTop: (enabled: boolean) => void
}

let isUpdatingFromEvent = false

const normalizeThreshold = (threshold: number) => Math.min(100, Math.max(0, threshold))
const toEngineThreshold = (threshold: number) => normalizeThreshold(threshold) / 100

const applyConfidenceThreshold = async (threshold: number) => {
  await invoke("set_confidence_threshold", { threshold: toEngineThreshold(threshold) })
}

const applyMicBindings = async ({
  pttBinding,
  micToggleBinding,
  holdMuteBinding
}: Pick<SettingsStore, "pttBinding" | "micToggleBinding" | "holdMuteBinding">) => {
  await invoke("set_mic_bindings", { ptt: pttBinding, toggle: micToggleBinding, holdMute: holdMuteBinding })
}

type SettingsValues = {
  [K in keyof SettingsStore as SettingsStore[K] extends (...args: never[]) => unknown ? never : K]: SettingsStore[K]
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => {
      // Other windows apply the change straight to their state, so it never echoes back here
      const update = (change: Partial<SettingsValues>) => {
        set(change)
        if (!isUpdatingFromEvent) emit("settings-changed", change)
      }

      const syncMicBindings = () =>
        applyMicBindings(get()).catch((err) => {
          console.error("[SettingsStore] Failed to apply mic bindings:", err)
        })

      return {
        voiceEnabled: false,
        voiceMode: "continuous",
        pttBinding: null,
        micToggleBinding: null,
        holdMuteBinding: null,
        soundPack: "Jenny",
        geSoundPack: "GE_Christopher",
        soundVolume: 100,
        outputDevice: null,
        inputDevice: null,
        holdOnIncorrect: false,
        lightsControlMode: DEFAULT_LIGHTS_CONTROL_MODE,
        confidenceThreshold: 85,
        postLandingShutdownEnabled: true,
        deviationCallsEnabled: true,
        eclTickingEnabled: true,
        descentWingLightsEnabled: true,
        alwaysOnTop: false,

        setVoiceEnabled: (enabled) => {
          update({ voiceEnabled: enabled })
          invoke("set_muted", { muted: !enabled }).catch(() => {})
        },
        setVoiceMode: (mode) => {
          update({ voiceMode: mode })
          invoke("set_voice_mode", { mode }).catch((err) => {
            console.error("[SettingsStore] Failed to apply voice mode:", err)
          })
        },
        setPttBinding: (binding) => {
          update({ pttBinding: binding })
          syncMicBindings()
        },
        setMicToggleBinding: (binding) => {
          update({ micToggleBinding: binding })
          syncMicBindings()
        },
        setHoldMuteBinding: (binding) => {
          update({ holdMuteBinding: binding })
          syncMicBindings()
        },
        setSoundPack: (pack) => update({ soundPack: pack }),
        setGeSoundPack: (pack) => update({ geSoundPack: pack }),
        setSoundVolume: (volume) => update({ soundVolume: volume }),
        setOutputDevice: (device) => update({ outputDevice: device }),
        setInputDevice: (device) => update({ inputDevice: device }),
        setHoldOnIncorrect: (hold) => update({ holdOnIncorrect: hold }),
        setLightsControlMode: (mode) => update({ lightsControlMode: mode }),
        setConfidenceThreshold: (threshold) => {
          const safeThreshold = normalizeThreshold(threshold)
          update({ confidenceThreshold: safeThreshold })
          applyConfidenceThreshold(safeThreshold).catch((err) => {
            console.error("[SettingsStore] Failed to apply confidence threshold:", err)
          })
        },
        setPostLandingShutdownEnabled: (enabled) => update({ postLandingShutdownEnabled: enabled }),
        setDeviationCallsEnabled: (enabled) => update({ deviationCallsEnabled: enabled }),
        setEclTickingEnabled: (enabled) => update({ eclTickingEnabled: enabled }),
        setDescentWingLightsEnabled: (enabled) => update({ descentWingLightsEnabled: enabled }),
        // Only the main window has this button, so there is no other window to tell
        setAlwaysOnTop: (enabled) => set({ alwaysOnTop: enabled })
      }
    },
    {
      name: "voice-settings",
      onRehydrateStorage: () => (state) => {
        if (state) {
          const safeThreshold = normalizeThreshold(state.confidenceThreshold)
          if (safeThreshold !== state.confidenceThreshold) {
            useSettingsStore.setState({ confidenceThreshold: safeThreshold })
          }
          applyConfidenceThreshold(safeThreshold).catch((err) => {
            console.error("[SettingsStore] Failed to restore confidence threshold:", err)
          })
        }
        // Every window loads this store, and setting the input device restarts the speech engine
        const isMainWindow = getCurrentWindow().label === "main"
        if (isMainWindow && state?.outputDevice) {
          invoke("set_output_device", { device: state.outputDevice }).catch(() => {})
        }
        if (isMainWindow && state?.alwaysOnTop) {
          invoke("set_always_on_top", { alwaysOnTop: true }).catch((err) => {
            console.error("[SettingsStore] Failed to restore keep on top:", err)
          })
        }
        if (isMainWindow && state?.inputDevice) {
          invoke("set_input_device", { device: state.inputDevice }).catch(() => {})
        }
        if (state) {
          invoke("set_voice_mode", { mode: state.voiceMode }).catch((err) => {
            console.error("[SettingsStore] Failed to restore voice mode:", err)
          })
          applyMicBindings(state).catch((err) => {
            console.error("[SettingsStore] Failed to restore mic bindings:", err)
          })
        }
      }
    }
  )
)

listen<Partial<SettingsValues>>("settings-changed", (event) => {
  // undefined means "not part of this change"; null is a real value, such as a cleared binding
  const change = Object.fromEntries(Object.entries(event.payload).filter(([, value]) => value !== undefined))
  isUpdatingFromEvent = true
  useSettingsStore.setState(change)
  isUpdatingFromEvent = false
})
