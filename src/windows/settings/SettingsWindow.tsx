import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { FolderOpen, Volume2, Option, Mic, X } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { useSettingsStore } from "@/store/settingsStore"
import type { InputBinding, VoiceMode } from "@/types/input"

type BindingTarget = "ptt" | "toggle" | "holdMute"

export function SettingsWindow() {
  const [availableSoundPacks, setAvailableSoundPacks] = useState<string[]>([])
  interface AudioDevice {
    index: string
    name: string
    is_default?: boolean
  }

  const [availableOutputDevices, setAvailableOutputDevices] = useState<AudioDevice[]>([])
  const [availableInputDevices, setAvailableInputDevices] = useState<AudioDevice[]>([])

  const soundPack = useSettingsStore((s) => s.soundPack)
  const setSoundPack = useSettingsStore((s) => s.setSoundPack)
  const soundVolume = useSettingsStore((s) => s.soundVolume)
  const setSoundVolume = useSettingsStore((s) => s.setSoundVolume)
  const confidenceThreshold = useSettingsStore((s) => s.confidenceThreshold)
  const setConfidenceThreshold = useSettingsStore((s) => s.setConfidenceThreshold)
  const outputDevice = useSettingsStore((s) => s.outputDevice)
  const setOutputDevice = useSettingsStore((s) => s.setOutputDevice)
  const inputDevice = useSettingsStore((s) => s.inputDevice)
  const setInputDevice = useSettingsStore((s) => s.setInputDevice)
  const geSoundPack = useSettingsStore((s) => s.geSoundPack)
  const setGeSoundPack = useSettingsStore((s) => s.setGeSoundPack)

  const postLandingShutdownEnabled = useSettingsStore((s) => s.postLandingShutdownEnabled)
  const setPostLandingShutdownEnabled = useSettingsStore((s) => s.setPostLandingShutdownEnabled)
  const deviationCallsEnabled = useSettingsStore((s) => s.deviationCallsEnabled)
  const setDeviationCallsEnabled = useSettingsStore((s) => s.setDeviationCallsEnabled)

  const holdOnIncorrect = useSettingsStore((s) => s.holdOnIncorrect)
  const setHoldOnIncorrect = useSettingsStore((s) => s.setHoldOnIncorrect)

  const lightsControlMode = useSettingsStore((s) => s.lightsControlMode)
  const setLightsControlMode = useSettingsStore((s) => s.setLightsControlMode)

  const voiceMode = useSettingsStore((s) => s.voiceMode)
  const setVoiceMode = useSettingsStore((s) => s.setVoiceMode)
  const pttBinding = useSettingsStore((s) => s.pttBinding)
  const setPttBinding = useSettingsStore((s) => s.setPttBinding)
  const micToggleBinding = useSettingsStore((s) => s.micToggleBinding)
  const setMicToggleBinding = useSettingsStore((s) => s.setMicToggleBinding)
  const holdMuteBinding = useSettingsStore((s) => s.holdMuteBinding)
  const setHoldMuteBinding = useSettingsStore((s) => s.setHoldMuteBinding)

  const [capturing, setCapturing] = useState<BindingTarget | null>(null)

  useEffect(() => {
    const fetchSoundPacks = async () => {
      try {
        const packs = await invoke<string[]>("get_sound_packs")
        const valid = packs ?? []
        setAvailableSoundPacks(valid)
        const copilot = valid.filter((p) => !p.startsWith("GE_"))
        if (copilot.length > 0 && !copilot.includes(soundPack)) {
          setSoundPack(copilot[0])
        }
        const ge = valid.filter((p) => p.startsWith("GE_"))
        if (ge.length > 0 && !ge.includes(geSoundPack)) {
          setGeSoundPack(ge[0])
        }
      } catch (error) {
        console.error("[SettingsWindow] Failed to fetch sound packs:", error)
      }
    }

    fetchSoundPacks()
  }, [soundPack, setSoundPack, geSoundPack, setGeSoundPack])

  useEffect(() => {
    const fetchDevices = async () => {
      try {
        const devices = await invoke<AudioDevice[]>("get_available_output_devices")
        setAvailableOutputDevices(devices ?? [])
        if (devices && devices.length > 0 && outputDevice == null) {
          // keep current selection if present; otherwise default -> "default"
          setOutputDevice("default")
          invoke("set_output_device", { device: "default" }).catch(() => {})
        }
      } catch (e) {
        console.error("[SettingsWindow] Failed to fetch output devices:", e)
      }
    }

    fetchDevices()
  }, [outputDevice, setOutputDevice])

  useEffect(() => {
    const fetchInputDevices = async () => {
      try {
        const devices = await invoke<AudioDevice[]>("get_speech_input_devices")
        setAvailableInputDevices(devices ?? [])
      } catch (e) {
        console.error("[SettingsWindow] Failed to fetch input devices:", e)
      }
    }

    fetchInputDevices()

    // Re-fetch when the sidecar restarts
    const unlistenReady = listen<{ status: string }>("speech_engine_status", (event) => {
      if (event.payload?.status === "ready") fetchInputDevices()
    })

    return () => {
      unlistenReady.then((f) => f())
    }
  }, [])

  useEffect(() => {
    getCurrentWindow()
      .show()
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!capturing) return
    let active = true
    const unlisten = Promise.all([
      listen<InputBinding>("input_captured", (event) => {
        if (capturing === "ptt") setPttBinding(event.payload)
        else if (capturing === "toggle") setMicToggleBinding(event.payload)
        else setHoldMuteBinding(event.payload)
        setCapturing(null)
      }),
      listen("input_capture_cancelled", () => setCapturing(null))
    ])
    // Listeners must be live before Rust starts scanning, or a quick press is lost
    unlisten.then(() => {
      if (active) invoke("start_input_capture").catch(() => setCapturing(null))
    })
    return () => {
      active = false
      invoke("cancel_input_capture").catch(() => {})
      unlisten.then((fns) => fns.forEach((f) => f()))
    }
  }, [capturing, setPttBinding, setMicToggleBinding, setHoldMuteBinding])

  return (
    <div className="min-h-screen bg-black text-white p-4">
      <div className="space-y-4">
        <SectionHeader icon={<Volume2 className="h-3 w-3 text-cyan-400 shrink-0" />} label="Audio" />

        <div className="grid grid-cols-[110px_1fr] items-center gap-3">
          <Label htmlFor="soundPack" className="text-sm text-slate-300">
            Copilot
          </Label>
          <Select value={soundPack} onValueChange={setSoundPack}>
            <SelectTrigger
              id="soundPack"
              className="bg-slate-900/50 border-slate-600 text-white text-sm focus:ring-cyan-500 w-56 truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-600 text-white max-w-[20rem]">
              {availableSoundPacks
                .filter((p) => !p.startsWith("GE_"))
                .map((pack) => (
                  <SelectItem key={pack} value={pack} className="truncate">
                    {pack}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-[110px_1fr] items-center gap-3">
          <Label htmlFor="geSoundPack" className="text-sm text-slate-300">
            Ground Eng.
          </Label>
          <Select value={geSoundPack} onValueChange={setGeSoundPack}>
            <SelectTrigger
              id="geSoundPack"
              className="bg-slate-900/50 border-slate-600 text-white text-sm focus:ring-cyan-500 w-56 truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-600 text-white max-w-[20rem]">
              {availableSoundPacks
                .filter((p) => p.startsWith("GE_"))
                .map((pack) => (
                  <SelectItem key={pack} value={pack} className="truncate">
                    {pack.replace(/^GE_/, "")}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-[110px_1fr] items-center gap-3">
          <Label htmlFor="outputDevice" className="text-sm text-slate-300">
            Output Device
          </Label>
          <Select
            value={outputDevice ?? "default"}
            onValueChange={(v) => {
              setOutputDevice(v === "default" ? null : v)
              invoke("set_output_device", { device: v === "default" ? null : v }).catch(() => {})
            }}
          >
            <SelectTrigger
              id="outputDevice"
              className="bg-slate-900/50 border-slate-600 text-white text-sm focus:ring-cyan-500 w-56 truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-600 text-white max-w-[20rem]">
              {availableOutputDevices.map((d) => (
                <SelectItem key={d.index} value={d.index} className="truncate">
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-[110px_1fr] items-center gap-3">
          <Label htmlFor="inputDevice" className="flex items-center gap-1 text-sm text-slate-300">
            Input Device
          </Label>
          <Select
            value={inputDevice ?? "default"}
            onValueChange={(v) => {
              const device = v === "default" ? null : v
              setInputDevice(device)
              invoke("set_input_device", { device }).catch(() => {})
            }}
          >
            <SelectTrigger
              id="inputDevice"
              className="bg-slate-900/50 border-slate-600 text-white text-sm focus:ring-cyan-500 w-56 truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-600 text-white max-w-[20rem]">
              <SelectItem value="default" className="truncate">
                Default
              </SelectItem>
              {availableInputDevices.map((d) => (
                <SelectItem key={d.index} value={d.name} className="truncate">
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <SliderRow label="Sound Volume" value={soundVolume} onChange={setSoundVolume} min={0} max={200} step={1} />
        <SliderRow
          label="Voice Sensitivity"
          value={confidenceThreshold}
          onChange={setConfidenceThreshold}
          min={50}
          max={100}
          step={1}
        />

        <SectionHeader icon={<Mic className="h-3 w-3 text-cyan-400 shrink-0" />} label="Microphone" />

        <div className="grid grid-cols-[110px_1fr] items-center gap-3">
          <Label htmlFor="voiceMode" className="text-sm text-slate-300">
            Voice Mode
          </Label>
          <Select value={voiceMode} onValueChange={(v) => setVoiceMode(v as VoiceMode)}>
            <SelectTrigger
              id="voiceMode"
              className="bg-slate-900/50 border-slate-600 text-white text-sm focus:ring-cyan-500 w-56 truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-600 text-white max-w-[20rem]">
              <SelectItem value="continuous">Always listening</SelectItem>
              <SelectItem value="ptt">Push-to-talk</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <BindingRow
          label="PTT Button"
          binding={pttBinding}
          capturing={capturing === "ptt"}
          disabled={capturing !== null && capturing !== "ptt"}
          onSet={() => setCapturing("ptt")}
          onCancel={() => setCapturing(null)}
          onClear={() => setPttBinding(null)}
        />
        <BindingRow
          label="Mic On/Off"
          binding={micToggleBinding}
          capturing={capturing === "toggle"}
          disabled={capturing !== null && capturing !== "toggle"}
          onSet={() => setCapturing("toggle")}
          onCancel={() => setCapturing(null)}
          onClear={() => setMicToggleBinding(null)}
        />
        <BindingRow
          label="Hold to Mute"
          binding={holdMuteBinding}
          capturing={capturing === "holdMute"}
          disabled={capturing !== null && capturing !== "holdMute"}
          onSet={() => setCapturing("holdMute")}
          onCancel={() => setCapturing(null)}
          onClear={() => setHoldMuteBinding(null)}
        />
        {voiceMode === "ptt" && !pttBinding && (
          <p className="text-xs text-slate-400">Push-to-talk needs a PTT button, or the FO hears nothing.</p>
        )}

        <SectionHeader icon={<Option className="h-3 w-3 text-cyan-400 shrink-0" />} label="Options" />

        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <Label htmlFor="holdOnIncorrect" className="text-sm text-slate-300 cursor-pointer">
            Hold checklist on incorrect item
          </Label>
          <Checkbox
            id="holdOnIncorrect"
            checked={holdOnIncorrect}
            onCheckedChange={(checked) => setHoldOnIncorrect(checked === true)}
          />
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <Label htmlFor="lightsControlMode" className="text-sm text-slate-300 cursor-pointer">
            Auto Ground lights control
          </Label>
          <Checkbox
            id="lightsControlMode"
            checked={lightsControlMode === "virtual"}
            onCheckedChange={(checked) => setLightsControlMode(checked ? "virtual" : "user")}
          />
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <Label htmlFor="postLandingShutdownEnabled" className="text-sm text-slate-300 cursor-pointer">
            5 minutes cool down (for engine shutoff)
          </Label>
          <Checkbox
            id="postLandingShutdownEnabled"
            checked={postLandingShutdownEnabled}
            onCheckedChange={(checked) => setPostLandingShutdownEnabled(checked === true)}
          />
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <Label htmlFor="deviationCallsEnabled" className="text-sm text-slate-300 cursor-pointer">
            Approach deviation calls
          </Label>
          <Checkbox
            id="deviationCallsEnabled"
            checked={deviationCallsEnabled}
            onCheckedChange={(checked) => setDeviationCallsEnabled(checked === true)}
          />
        </div>

        <Button
          onClick={() => invoke("open_app_data_folder")}
          className="w-full bg-slate-800 border border-slate-500 text-white hover:bg-slate-700 font-semibold py-2"
        >
          <FolderOpen className="h-4 w-4 mr-2" />
          Open App Data Folder
        </Button>

        <Button
          onClick={() => getCurrentWindow().close()}
          className="w-full bg-cyan-700 hover:bg-cyan-800 text-white font-semibold py-2"
        >
          Close
        </Button>
      </div>
    </div>
  )
}

function SectionHeader({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      {icon}
      <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest">{label}</span>
      <div className="flex-1 h-px bg-slate-700/60" />
    </div>
  )
}

function BindingRow({
  label,
  binding,
  capturing,
  disabled,
  onSet,
  onCancel,
  onClear
}: {
  label: string
  binding: InputBinding | null
  capturing: boolean
  disabled: boolean
  onSet: () => void
  onCancel: () => void
  onClear: () => void
}) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-3">
      <Label className="text-sm text-slate-300">{label}</Label>
      <div className="flex items-center gap-2 w-56">
        <span
          className={`flex-1 truncate text-xs font-mono ${capturing ? "text-amber-300 animate-pulse" : binding ? "text-cyan-400" : "text-slate-500"}`}
          title={binding?.label}
        >
          {capturing ? "Press a key or button…" : (binding?.label ?? "Not set")}
        </span>
        <Button
          onClick={capturing ? onCancel : onSet}
          disabled={disabled}
          className="h-7 px-2 text-xs bg-slate-800 border border-slate-500 text-white hover:bg-slate-700"
        >
          {capturing ? "Cancel" : "Set"}
        </Button>
        {binding && !capturing && (
          <Button
            onClick={onClear}
            disabled={disabled}
            title="Clear"
            className="h-7 w-7 p-0 bg-transparent border border-slate-600 text-slate-300 hover:bg-slate-700"
          >
            <X className="h-3 w-3" />
          </Button>
        )}
      </div>
    </div>
  )
}

function SliderRow({
  label,
  value,
  onChange,
  min,
  max,
  step
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
}) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-center gap-3">
      <Label className="text-sm text-slate-300">{label}</Label>
      <div className="flex items-center gap-3">
        <Slider
          aria-label={label}
          className="flex-1"
          value={[value]}
          onValueChange={(v) => onChange(v[0])}
          min={min}
          max={max}
          step={step}
        />
        <span className="w-12 text-right text-xs text-cyan-400 font-mono">{value}%</span>
      </div>
    </div>
  )
}
