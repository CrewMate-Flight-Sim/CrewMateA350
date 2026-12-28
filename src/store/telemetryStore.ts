import { create } from "zustand"

import type { SIM_VARS } from "@/hooks/useSimConnection"

// Typed from SIM_VARS so a misspelt or removed key fails the build; SimConnect sends booleans as numbers too
export type Telemetry = Record<(typeof SIM_VARS)[number]["key"], number>

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error"

interface TelemetryStore {
  telemetry: Telemetry | null
  status: ConnectionStatus
  aircraftTitle: string | null

  setTelemetry: (data: Telemetry) => void
  setStatus: (status: ConnectionStatus) => void
  setAircraftTitle: (title: string | null) => void
}

export const useTelemetryStore = create<TelemetryStore>()((set) => ({
  telemetry: null,
  status: "disconnected",
  aircraftTitle: null,

  setTelemetry: (data) => set({ telemetry: data }),
  setStatus: (status) => set({ status }),
  setAircraftTitle: (title) => set({ aircraftTitle: title })
}))

const N1_IDLE_MAX = 15

export const isParked = ({ telemetry: t }: TelemetryStore) =>
  t !== null &&
  t.onGround > 0.5 &&
  t.engine1N1 < N1_IDLE_MAX &&
  t.engine2N1 < N1_IDLE_MAX &&
  t.mixture1 < 0.5 &&
  t.mixture2 < 0.5
