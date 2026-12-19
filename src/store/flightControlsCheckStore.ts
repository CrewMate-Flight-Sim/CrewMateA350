import { create } from "zustand"

// The movement the FO is waiting for during the flight controls check, or null when no check is running
interface FlightControlsCheckStep {
  label: string
  index: number
  total: number
}

interface FlightControlsCheckStore {
  step: FlightControlsCheckStep | null
  setStep: (step: FlightControlsCheckStep | null) => void
}

export const useFlightControlsCheckStore = create<FlightControlsCheckStore>()((set) => ({
  step: null,
  setStep: (step) => set({ step })
}))
