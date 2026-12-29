import { emit } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useRef, useState } from "react"

import { InfoHint } from "@/components/InfoHint"
import { PlanField } from "@/components/PlanField"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { useCloseOnEscape } from "@/hooks/useCloseOnEscape"
import { usePerformanceStore } from "@/store/performanceStore"

const MISSED_ALT_MIN = 1000
const MISSED_ALT_MAX = 20000
const MISSED_ALT_STEP = 100

export function LandingWindow() {
  const { landing, setLandingData } = usePerformanceStore()
  const [isEditingMissed, setIsEditingMissed] = useState(false)
  const missedRef = useRef<HTMLInputElement>(null)

  useCloseOnEscape()

  useEffect(() => {
    getCurrentWindow()
      .show()
      .catch(() => {})
  }, [])

  // React's onWheel is passive and can't stop the browser's own number input scrolling
  useEffect(() => {
    const input = missedRef.current
    if (!input) return
    const handler = (e: WheelEvent) => e.preventDefault()
    input.addEventListener("wheel", handler, { passive: false })
    return () => input.removeEventListener("wheel", handler)
  }, [])

  const handleChange = (name: string, value: string | number | boolean) => {
    setLandingData({ [name]: value } as Partial<typeof landing>)
    emit("landing-updated", { ...landing, [name]: value })
  }

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    handleChange(e.target.name, e.target.value)
  }

  // Rounds too, so a typed 3550 steps to 3500 or 3600
  const handleMissedWheel = (deltaY: number) => {
    const step = deltaY > 0 ? -MISSED_ALT_STEP : MISSED_ALT_STEP
    const next = Math.round((landing.missedAltitude + step) / MISSED_ALT_STEP) * MISSED_ALT_STEP
    handleChange("missedAltitude", Math.max(MISSED_ALT_MIN, Math.min(MISSED_ALT_MAX, next)))
  }

  // A half-typed altitude is not a mistake yet
  const missedInvalid =
    landing.missedAltitude > MISSED_ALT_MAX || (!isEditingMissed && landing.missedAltitude < MISSED_ALT_MIN)

  return (
    <main className="flex h-screen flex-col gap-2.5 bg-background p-3.5 text-foreground">
      <div className="grid grid-cols-2 gap-2.5">
        <PlanField id="flaps" label="Flaps">
          <NativeSelect id="flaps" name="flaps" value={landing.flaps} onChange={handleSelectChange}>
            <option value="3">3</option>
            <option value="Full">Full</option>
          </NativeSelect>
        </PlanField>

        <PlanField id="missedAltitude" label="Missed approach (ft)">
          <Input
            ref={missedRef}
            type="number"
            min={MISSED_ALT_MIN}
            max={MISSED_ALT_MAX}
            id="missedAltitude"
            name="missedAltitude"
            value={landing.missedAltitude || ""}
            onChange={(e) => handleChange("missedAltitude", Number(e.target.value))}
            onFocus={() => setIsEditingMissed(true)}
            onBlur={() => setIsEditingMissed(false)}
            onWheel={(e) => handleMissedWheel(e.deltaY)}
            aria-invalid={missedInvalid}
            aria-describedby="missed-warning"
            className="font-semibold tabular-nums"
            placeholder="–"
          />
        </PlanField>

        <PlanField id="antiIce" label="Anti ice" hint="With ENG, the After Landing flow leaves the flaps down.">
          <NativeSelect id="antiIce" name="antiIce" value={landing.antiIce} onChange={handleSelectChange}>
            <option value="off">OFF</option>
            <option value="oneng">ENG</option>
          </NativeSelect>
        </PlanField>

        <PlanField id="apuStart" label="APU" hint="With Auto, the FO starts the APU in the After Landing flow.">
          <NativeSelect id="apuStart" name="apuStart" value={landing.apuStart} onChange={handleSelectChange}>
            <option value="auto">Auto</option>
            <option value="manual">Manual</option>
          </NativeSelect>
        </PlanField>
      </div>

      <div className="flex h-6 items-center">
        <Checkbox
          id="selLs"
          checked={Boolean(landing.ls)}
          onCheckedChange={(checked) => handleChange("ls", checked === true)}
        />
        <Label htmlFor="selLs" className="cursor-pointer py-1 pl-2 pr-1 font-normal">
          Select LS
        </Label>
        <InfoHint
          label="Select LS"
          text="Whether the FO selects the LS button. Deselect it for an RNP AR approach, for example."
        />
      </div>

      <p id="missed-warning" aria-live="polite" className="h-4 text-[13px] leading-4 text-danger">
        {missedInvalid && `Missed approach: expected ${MISSED_ALT_MIN} to ${MISSED_ALT_MAX} ft.`}
      </p>

      <Button onClick={() => getCurrentWindow().close()} className="mt-auto w-full">
        Close
      </Button>
    </main>
  )
}
