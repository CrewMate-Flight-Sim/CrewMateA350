import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { BookOpen, FolderOpen, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { InfoHint } from "@/components/InfoHint"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { useCloseOnEscape } from "@/hooks/useCloseOnEscape"
import { cn } from "@/lib/utils"
import { useSettingsStore } from "@/store/settingsStore"
import type { InputBinding, VoiceMode } from "@/types/input"

import { RelayRow } from "./RelayRow"

type BindingTarget = "ptt" | "toggle" | "holdMute"

const openManual = () => {
  invoke("open_manual").catch((error) => console.error("[SettingsWindow] Failed to open the manual:", error))
}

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
  const eclTickingEnabled = useSettingsStore((s) => s.eclTickingEnabled)
  const setEclTickingEnabled = useSettingsStore((s) => s.setEclTickingEnabled)

  const descentWingLightsEnabled = useSettingsStore((s) => s.descentWingLightsEnabled)
  const setDescentWingLightsEnabled = useSettingsStore((s) => s.setDescentWingLightsEnabled)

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
  const captureActiveRef = useRef(false)

  useCloseOnEscape(useCallback(() => !captureActiveRef.current, []))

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
    captureActiveRef.current = true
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
      // The Esc that cancels a capture can arrive just after it, and must not close the window
      setTimeout(() => (captureActiveRef.current = false), 300)
      invoke("cancel_input_capture").catch(() => {})
      unlisten.then((fns) => fns.forEach((f) => f()))
    }
  }, [capturing, setPttBinding, setMicToggleBinding, setHoldMuteBinding])

  const toPackOptions = (packs: string[]) => packs.map((p) => ({ value: p, label: p.replace(/^GE_/, "") }))

  return (
    <main className="flex min-h-screen flex-col gap-3 bg-background p-4 text-foreground">
      <Section title="Audio">
        <SelectRow
          id="soundPack"
          label="Copilot"
          value={soundPack}
          onChange={setSoundPack}
          options={toPackOptions(availableSoundPacks.filter((p) => !p.startsWith("GE_")))}
        />
        <SelectRow
          id="geSoundPack"
          label="Ground engineer"
          value={geSoundPack}
          onChange={setGeSoundPack}
          options={toPackOptions(availableSoundPacks.filter((p) => p.startsWith("GE_")))}
        />
        <SelectRow
          id="outputDevice"
          label="Output device"
          value={outputDevice ?? "default"}
          onChange={(v) => {
            const device = v === "default" ? null : v
            setOutputDevice(device)
            invoke("set_output_device", { device }).catch(() => {})
          }}
          options={availableOutputDevices.map((d) => ({ value: d.index, label: d.name }))}
        />
        <SelectRow
          id="inputDevice"
          label="Input device"
          value={inputDevice ?? "default"}
          onChange={(v) => {
            const device = v === "default" ? null : v
            setInputDevice(device)
            invoke("set_input_device", { device }).catch(() => {})
          }}
          options={[
            { value: "default", label: "Default" },
            ...availableInputDevices.map((d) => ({ value: d.name, label: d.name }))
          ]}
        />
        <SliderRow label="Sound volume" value={soundVolume} onChange={setSoundVolume} min={0} max={200} />
        <SliderRow
          label="Required confidence"
          value={confidenceThreshold}
          onChange={setConfidenceThreshold}
          min={50}
          max={100}
          hint="How sure the FO must be before acting on a command. Lower it if commands are missed, raise it if wrong ones are accepted."
        />
      </Section>

      <Section title="Microphone">
        <SelectRow
          id="voiceMode"
          label="Voice mode"
          value={voiceMode}
          onChange={(v) => setVoiceMode(v as VoiceMode)}
          options={[
            { value: "continuous", label: "Always listening" },
            { value: "ptt", label: "Push-to-talk" }
          ]}
        />
        <BindingRow
          label="PTT button"
          binding={pttBinding}
          capturing={capturing === "ptt"}
          disabled={capturing !== null && capturing !== "ptt"}
          onSet={() => setCapturing("ptt")}
          onCancel={() => setCapturing(null)}
          onClear={() => setPttBinding(null)}
        />
        <BindingRow
          label="Mic on/off"
          binding={micToggleBinding}
          capturing={capturing === "toggle"}
          disabled={capturing !== null && capturing !== "toggle"}
          onSet={() => setCapturing("toggle")}
          onCancel={() => setCapturing(null)}
          onClear={() => setMicToggleBinding(null)}
        />
        <BindingRow
          label="Hold to mute"
          binding={holdMuteBinding}
          capturing={capturing === "holdMute"}
          disabled={capturing !== null && capturing !== "holdMute"}
          onSet={() => setCapturing("holdMute")}
          onCancel={() => setCapturing(null)}
          onClear={() => setHoldMuteBinding(null)}
        />
        {voiceMode === "ptt" && !pttBinding && (
          <p className="text-[13px] leading-4 text-danger">Set a PTT button, or the FO hears nothing.</p>
        )}
      </Section>

      <Section title="Options">
        <CheckboxRow
          id="holdOnIncorrect"
          label="Hold checklist on incorrect item"
          checked={holdOnIncorrect}
          onChange={setHoldOnIncorrect}
        />
        <CheckboxRow
          id="lightsControlMode"
          label="Auto ground lights control"
          checked={lightsControlMode === "virtual"}
          onChange={(checked) => setLightsControlMode(checked ? "virtual" : "user")}
        />
        <CheckboxRow
          id="descentWingLightsEnabled"
          label="Wing lights on at 10,000 ft in descent"
          checked={descentWingLightsEnabled}
          onChange={setDescentWingLightsEnabled}
        />
        <CheckboxRow
          id="postLandingShutdownEnabled"
          label="5 minutes cool down (for engine shutoff)"
          checked={postLandingShutdownEnabled}
          onChange={setPostLandingShutdownEnabled}
        />
        <CheckboxRow
          id="deviationCallsEnabled"
          label="Approach deviation calls"
          checked={deviationCallsEnabled}
          onChange={setDeviationCallsEnabled}
        />
        <CheckboxRow
          id="eclTickingEnabled"
          label="Tick checklists on the FO MFD"
          checked={eclTickingEnabled}
          onChange={setEclTickingEnabled}
        />
        <RelayRow />
      </Section>

      <div className="mt-auto flex gap-2">
        <Button variant="secondary" onClick={() => invoke("open_app_data_folder")} className="px-3">
          <FolderOpen />
          App data
        </Button>
        <Button variant="secondary" onClick={openManual} className="px-3">
          <BookOpen />
          Manual
        </Button>
        <Button onClick={() => getCurrentWindow().close()} className="flex-1">
          Close
        </Button>
      </div>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <div className="flex flex-col gap-1.5">{children}</div>
    </section>
  )
}

type RowProps = {
  label: string
  htmlFor?: string
  hint?: string
  children: ReactNode
}

function Row({ label, htmlFor, hint, children }: RowProps) {
  return (
    <div className="flex h-8 items-center gap-2">
      <div className="flex w-[154px] shrink-0 items-center gap-0.5">
        <Label htmlFor={htmlFor} className="font-normal text-muted-foreground">
          {label}
        </Label>
        {hint && <InfoHint label={label} text={hint} />}
      </div>
      {children}
    </div>
  )
}

type SelectRowProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}

function SelectRow({ id, label, value, onChange, options }: SelectRowProps) {
  return (
    <Row label={label} htmlFor={id}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[20rem]">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  )
}

type CheckboxRowProps = {
  id: string
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

function CheckboxRow({ id, label, checked, onChange }: CheckboxRowProps) {
  return (
    <div className="flex h-6 items-center justify-between">
      <Label htmlFor={id} className="flex-1 cursor-pointer py-1 font-normal text-muted-foreground">
        {label}
      </Label>
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
    </div>
  )
}

type BindingRowProps = {
  label: string
  binding: InputBinding | null
  capturing: boolean
  disabled: boolean
  onSet: () => void
  onCancel: () => void
  onClear: () => void
}

function BindingRow({ label, binding, capturing, disabled, onSet, onCancel, onClear }: BindingRowProps) {
  return (
    <Row label={label}>
      <span
        aria-live="polite"
        title={binding?.label}
        className={cn("min-w-0 flex-1 truncate text-sm", !binding && !capturing && "text-muted-foreground")}
      >
        {capturing ? "Press a button…" : (binding?.label ?? "Not set")}
      </span>
      {binding && !capturing && (
        <Button
          variant="ghost"
          onClick={onClear}
          disabled={disabled}
          aria-label={`Clear ${label}`}
          title="Clear"
          className="size-7 p-0"
        >
          <X />
        </Button>
      )}
      <Button
        variant={capturing ? "active" : "secondary"}
        onClick={capturing ? onCancel : onSet}
        disabled={disabled}
        aria-label={capturing ? "Cancel" : `Set ${label}`}
        className="h-7 px-3 text-[13px]"
      >
        {capturing ? "Cancel" : "Set"}
      </Button>
    </Row>
  )
}

type SliderRowProps = {
  label: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  hint?: string
}

function SliderRow({ label, value, onChange, min, max, hint }: SliderRowProps) {
  return (
    <Row label={label} hint={hint}>
      <Slider
        aria-label={label}
        className="flex-1"
        value={[value]}
        onValueChange={(v) => onChange(v[0])}
        min={min}
        max={max}
        step={1}
      />
      <span className="w-11 shrink-0 text-right text-sm tabular-nums">{value}%</span>
    </Row>
  )
}
