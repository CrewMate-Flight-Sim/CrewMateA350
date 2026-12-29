import { listen } from "@tauri-apps/api/event"

import { usePerformanceStore } from "@/store/performanceStore"
import type { ChecklistItem } from "@/types/checklist"

const NUMBER_WORD_PATTERN = `(?:zero|one|two|three|four|five|six|seven|eight|nine|niner|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)`
const NUMBER_WORDS_RE = new RegExp(`\\b${NUMBER_WORD_PATTERN}(?:[\\s-]+${NUMBER_WORD_PATTERN}){0,3}\\b`, "i")

async function waitForSpeechResponse(signal: AbortSignal): Promise<string | null> {
  if (signal.aborted) return null

  return new Promise<string | null>((resolve) => {
    let unlistenFn: (() => void) | null = null
    let resolved = false

    const done = (value: string | null) => {
      if (resolved) return
      resolved = true
      unlistenFn?.()
      resolve(value)
    }

    signal.addEventListener("abort", () => done(null), { once: true })

    listen<{ text?: string; type?: string }>("speech_recognized", (event) => {
      if (event.payload?.type === "speech_unrecognized") return
      const text = event.payload?.text?.trim().toLowerCase()
      if (text) done(text)
    }).then((fn) => {
      unlistenFn = fn
      if (signal.aborted) done(null)
    })
  })
}

export function matchesResponse(spoken: string, token: string): boolean {
  if (token === "*") return true
  if (token === "#2") return /\b\d{2}\b/.test(spoken)
  if (token === "#3") return /\b\d{3}\b/.test(spoken)
  if (token === "#4") return /\b\d{4}\b/.test(spoken)
  return spoken.includes(token.toLowerCase())
}

function matchesAnyResponse(spoken: string, responses: string[]): boolean {
  return responses.some((r) => matchesResponse(spoken, r))
}

// A takeoff or baro readback missing its numbers is ignored, so the PF can say it again
export async function waitForValidResponse(
  item: ChecklistItem,
  responseList: string[],
  signal: AbortSignal
): Promise<string | null> {
  while (true) {
    const spoken = await waitForSpeechResponse(signal)
    if (spoken === null) return null

    if (responseList.length === 0 || matchesAnyResponse(spoken, responseList)) {
      if (item.takeoff_confirmation && !spoken.includes("set and checked")) {
        const { thrustSetting } = usePerformanceStore.getState().takeoff
        const hasV1 = /\bv\s*1\b/.test(spoken) || /\bv\s*one\b/i.test(spoken)
        const hasVR = /\bv\s*r\b/.test(spoken) || /\bv\s*rotate\b/i.test(spoken)
        const hasV2 = /\bv\s*2\b/.test(spoken) || /\bv\s*two\b/i.test(spoken)
        const hasThrust = thrustSetting === "flex" ? /\bflex\b/i.test(spoken) : /\btoga\b/i.test(spoken)
        if (!(hasV1 && hasVR && hasV2 && hasThrust)) continue
      }

      const expectsFeet = responseList.some((r) => r.toLowerCase().includes("feet"))
      if ((item.baro_confirmation || expectsFeet) && !spoken.includes("set and checked")) {
        if (!(/\b\d{2,4}\b/.test(spoken) || NUMBER_WORDS_RE.test(spoken))) continue
      }

      return spoken
    }
  }
}
