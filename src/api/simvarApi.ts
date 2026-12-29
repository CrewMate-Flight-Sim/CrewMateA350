import { invoke } from "@tauri-apps/api/core"

import { delay } from "@/lib/utils"

const READ_RETRIES = 5
const READ_RETRY_DELAY_MS = 150

export async function simvarSet(variableString: string): Promise<void> {
  return invoke<void>("simvar_set", { variableString })
}

export async function simvarGet(variableString: string): Promise<number | null> {
  return invoke<number | null>("simvar_get", { variableString })
}

// The first read of an LVar only registers it and comes back empty, so an empty read is retried
export async function readSimvar(expression: string): Promise<number | null> {
  for (let attempt = 0; attempt < READ_RETRIES; attempt++) {
    try {
      const value = await simvarGet(expression)
      if (value !== null) return value
    } catch (err) {
      console.warn(`[SimVar] Failed to read "${expression}":`, err)
      return null
    }
    await delay(READ_RETRY_DELAY_MS)
  }
  console.warn(`[SimVar] "${expression}" still empty after ${READ_RETRIES} reads`)
  return null
}

// Logs instead of throwing: a failed write only means the FO's action didn't happen; the result lets callers skip the acknowledgement
export async function setLvar(value: number, name: string, label: string): Promise<boolean> {
  try {
    await simvarSet(`${value} (>L:${name})`)
    return true
  } catch (error) {
    console.error(`[SimVar] Failed to set ${label} (L:${name}):`, error)
    return false
  }
}

export async function getAircraftTitle(): Promise<string | null> {
  return invoke<string | null>("get_aircraft_title")
}
