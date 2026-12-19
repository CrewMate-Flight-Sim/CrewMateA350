import { emit } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useRef, useState } from "react"

import { PlanField } from "@/components/PlanField"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { useCloseOnEscape } from "@/hooks/useCloseOnEscape"
import { useMatchesFms } from "@/hooks/useFmsTakeoff"
import { usePerformanceStore } from "@/store/performanceStore"

const V_SPEED_MIN = 100
const V_SPEED_MAX = 200
const V_SPEEDS = ["v1", "vr", "v2"] as const

type VSpeed = (typeof V_SPEEDS)[number]

const isOutOfRange = (speed: number) => speed !== 0 && (speed < V_SPEED_MIN || speed > V_SPEED_MAX)

export function TakeoffWindow() {
  const { takeoff, setTakeoffData } = usePerformanceStore()
  const [editing, setEditing] = useState<VSpeed | null>(null)
  const vSpeedsRef = useRef<HTMLDivElement>(null)

  const matchesFms = useMatchesFms(takeoff)

  useCloseOnEscape()

  useEffect(() => {
    getCurrentWindow()
      .show()
      .catch(() => {})
  }, [])

  // React's onWheel is passive and can't stop the browser's own number input scrolling
  useEffect(() => {
    const grid = vSpeedsRef.current
    if (!grid) return
    const handler = (e: WheelEvent) => e.preventDefault()
    grid.addEventListener("wheel", handler, { passive: false })
    return () => grid.removeEventListener("wheel", handler)
  }, [])

  const handleChange = (name: string, value: string | number) => {
    setTakeoffData({ [name]: value } as Partial<typeof takeoff>)
    emit("takeoff-updated", { ...takeoff, [name]: value })
  }

  const handleNumberInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleChange(e.target.name, Number(e.target.value))
  }

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    handleChange(e.target.name, e.target.value)
  }

  const handleVSpeedWheel = (speed: VSpeed, deltaY: number) => {
    const current = takeoff[speed]
    const next = current ? current + (deltaY > 0 ? -1 : 1) : V_SPEED_MIN
    handleChange(speed, Math.max(V_SPEED_MIN, Math.min(V_SPEED_MAX, next)))
  }

  // A half-typed speed is not a mistake yet
  const isTyping = editing !== null && takeoff[editing] < V_SPEED_MIN
  const outOfRange = V_SPEEDS.filter((s) => isOutOfRange(takeoff[s]) && !(isTyping && s === editing))
  const entered = V_SPEEDS.map((s) => takeoff[s]).filter((speed) => speed !== 0)
  const wrongOrder = !isTyping && entered.some((speed, i) => i > 0 && speed < entered[i - 1])

  const getWarning = () => {
    if (outOfRange.length > 0) {
      const names = outOfRange.map((s) => s.toUpperCase()).join(", ")
      return `Check ${names}: expected ${V_SPEED_MIN} to ${V_SPEED_MAX} kt.`
    }
    return wrongOrder ? "Check the speeds: V1 ≤ VR ≤ V2." : ""
  }

  return (
    <main className="flex h-screen flex-col gap-2.5 bg-background p-3.5 text-foreground">
      <div ref={vSpeedsRef} className="grid grid-cols-3 gap-2">
        {V_SPEEDS.map((speed) => (
          <PlanField key={speed} id={speed} label={speed.toUpperCase()}>
            <Input
              type="number"
              id={speed}
              name={speed}
              min={V_SPEED_MIN}
              max={V_SPEED_MAX}
              value={takeoff[speed] || ""}
              onChange={handleNumberInput}
              onFocus={() => setEditing(speed)}
              onBlur={() => setEditing(null)}
              onWheel={(e) => handleVSpeedWheel(speed, e.deltaY)}
              aria-invalid={outOfRange.length > 0 ? outOfRange.includes(speed) : wrongOrder}
              aria-describedby="speed-warning"
              className="font-semibold tabular-nums"
              placeholder="–"
            />
          </PlanField>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-x-2 gap-y-2.5">
        <PlanField id="thrustSetting" label="Thrust">
          <NativeSelect
            id="thrustSetting"
            name="thrustSetting"
            value={takeoff.thrustSetting}
            onChange={handleSelectChange}
          >
            <option value="toga">TOGA</option>
            <option value="flex">FLEX</option>
          </NativeSelect>
        </PlanField>

        <PlanField id="packs" label="Packs">
          <NativeSelect id="packs" name="packs" value={takeoff.packs} onChange={handleSelectChange}>
            <option value="on">ON</option>
            <option value="off">OFF</option>
            <option value="apu">APU TO PACK</option>
          </NativeSelect>
        </PlanField>

        <PlanField
          id="antiIce"
          label="Anti ice"
          hint="With ENG or ENG+WING, the After Start flow leaves the flaps up. Ask for them when close to the runway."
        >
          <NativeSelect id="antiIce" name="antiIce" value={takeoff.antiIce} onChange={handleSelectChange}>
            <option value="off">OFF</option>
            <option value="oneng">ENG</option>
            <option value="onengwing">ENG+WING</option>
          </NativeSelect>
        </PlanField>

        <PlanField id="runway" label="Runway" hint="Used for the takeoff runway item of the Line Up checklist.">
          <Input
            type="text"
            id="runway"
            name="runway"
            maxLength={4}
            value={takeoff.runway ?? ""}
            onChange={(e) => handleChange("runway", e.target.value.toUpperCase().replace(/[^0-9LCR]/g, ""))}
            className="font-semibold uppercase"
            placeholder="08L"
          />
        </PlanField>

        <PlanField
          id="flaps"
          label="Flaps"
          hint="Enter the FMS takeoff flaps. The FO sets them in the After Start flow and checks them in the Taxi and Departure Change checklists."
        >
          <NativeSelect id="flaps" name="flaps" value={takeoff.flaps ?? ""} onChange={handleSelectChange}>
            <option value="">–</option>
            <option value="1">1+F</option>
            <option value="2">2</option>
            <option value="3">3</option>
          </NativeSelect>
        </PlanField>
      </div>

      <p id="speed-warning" aria-live="polite" className="h-4 text-[13px] leading-4 text-danger">
        {getWarning() ||
          (matchesFms !== null && (
            <span className="text-muted-foreground">{matchesFms ? "From FMS" : "Differs from the FMS"}</span>
          ))}
      </p>

      <Button onClick={() => getCurrentWindow().close()} className="mt-auto w-full">
        Close
      </Button>
    </main>
  )
}
