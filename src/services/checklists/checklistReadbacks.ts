import { playSoundAndWait, playSoundSequence } from "@/services/audio/playSounds"
import { usePerformanceStore } from "@/store/performanceStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { ChecklistItem } from "@/types/checklist"

async function playTakeoffConfirmation(): Promise<void> {
  const { v1, vr, v2, thrustSetting } = usePerformanceStore.getState().takeoff
  const t = useTelemetryStore.getState().telemetry
  const digits = (n: number) =>
    String(Math.round(n))
      .split("")
      .map((d) => `${d}.ogg`)

  const filenames: string[] = ["v_one.ogg", ...digits(v1), "v_r.ogg", ...digits(vr), "v_2.ogg", ...digits(v2)]

  if (thrustSetting === "flex") {
    const flexTemp = t?.iniFlexTemperature ?? 0
    filenames.push("flex.ogg", ...digits(flexTemp))
  } else {
    filenames.push("TOGA.ogg")
  }

  await playSoundSequence(filenames)
}

async function playBaroConfirmation(spoken: string): Promise<void> {
  const t = useTelemetryStore.getState().telemetry
  if (t === null) return

  const spokenMatch = spoken.match(/\b(\d{3,4})\b/)
  const spokenNum = spokenMatch ? parseInt(spokenMatch[1], 10) : null
  const isHpa = spokenNum !== null ? spokenNum >= 920 && spokenNum <= 1060 : t.cptBaro === 1
  const value = isHpa ? Math.round(t.captAltimeterSettingMB ?? 0) : Math.round((t.captAltimeterSettingHG ?? 0) * 100)
  const filenames = [
    ...String(value)
      .split("")
      .map((d) => `${d}.ogg`),
    "set.ogg"
  ]
  await playSoundSequence(filenames)
}

async function playRwyConfirmation(): Promise<void> {
  const { runway } = usePerformanceStore.getState().takeoff

  // Separate runway numbers from trailing orientation letter (e.g., "08L" -> "08" and "L")
  const match = runway
    ?.trim()
    .toUpperCase()
    .match(/^([0-9]+)([LCR])?$/)

  // No runway set, or one we can't read back - still acknowledge the item
  if (!match) {
    await playSoundAndWait("confirmed.ogg")
    return
  }

  const [, numStr, parallel] = match

  // Turn runway numbers into individual sound files (e.g. "08" -> ["0.ogg", "8.ogg"])
  const filenames: string[] = numStr.split("").map((d) => `${d}.ogg`)

  // If parallel orientation exists, add it before the confirmation phrase
  if (parallel) {
    const parallelMap: Record<string, string> = {
      L: "left.ogg",
      C: "center.ogg",
      R: "right.ogg"
    }

    if (parallelMap[parallel]) {
      filenames.push(parallelMap[parallel])
    }
  }

  // Append confirmation at the very end
  filenames.push("confirmed.ogg")

  await playSoundSequence(filenames)
}

export async function playReadback(item: ChecklistItem, spoken: string): Promise<void> {
  if (item.takeoff_confirmation) await playTakeoffConfirmation()
  if (item.rwy_confirmation) await playRwyConfirmation()
  if (item.baro_confirmation) await playBaroConfirmation(spoken)
}
