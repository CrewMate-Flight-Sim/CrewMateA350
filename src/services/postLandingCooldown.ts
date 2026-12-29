import { simvarSet } from "@/api/simvarApi"
import { playSound } from "@/services/audio/playSounds"
import { useSettingsStore } from "@/store/settingsStore"
import { useTelemetryStore } from "@/store/telemetryStore"
import type { Telemetry } from "@/store/telemetryStore"

const COOLDOWN_SECONDS = 300
const CHRONO_START_DELAY_MS = 5000
const PRESS_FO_CHRONO = "1 (>L:INI_FO_CHRONO_BUTTON)"
const TAXI_LIGHT_OFF = 2

const isEnabled = () => useSettingsStore.getState().postLandingShutdownEnabled

// The FO chrono times the 5 minute engine cool down, so it survives an app restart
class PostLandingCooldown {
  private active = false
  private expired = false
  private afterLandingDone = false
  private parkingWarningPlayed = false

  constructor() {
    useTelemetryStore.subscribe(({ telemetry }) => {
      if (!telemetry) return
      this.followChrono(telemetry.foChrono)
      this.warnWhenParkedEarly(telemetry)
    })
  }

  start(): void {
    setTimeout(() => {
      if (isEnabled()) void simvarSet(PRESS_FO_CHRONO)
    }, CHRONO_START_DELAY_MS)
  }

  isCoolingDown(): boolean {
    return isEnabled() && this.active
  }

  flowCompleted(flowId: string): void {
    this.afterLandingDone = flowId === "after_landing"
  }

  private followChrono(chrono: number): void {
    if (typeof chrono !== "number") return

    // Chrono reset to 0: re-arm for the next landing
    if (chrono <= 0) {
      this.active = false
      this.expired = false
      this.afterLandingDone = false
      this.parkingWarningPlayed = false
      return
    }

    if (this.expired) return

    this.active = chrono < COOLDOWN_SECONDS
    if (!this.active) {
      this.expired = true
      void this.announceExpiry()
    }
  }

  private async announceExpiry(): Promise<void> {
    try {
      await simvarSet(PRESS_FO_CHRONO)
    } catch (err) {
      console.error("[PostLandingCooldown] Failed to stop the FO chrono:", err)
    }
    await playSound("five_minutes.ogg")
  }

  // Parking brake set and taxi light off after landing means the engines are about to be shut down
  private warnWhenParkedEarly(t: Telemetry): void {
    if (!this.isCoolingDown() || !this.afterLandingDone || this.parkingWarningPlayed) return
    if (t.parkingBrake <= 0.5 || t.taxiLight !== TAXI_LIGHT_OFF) return
    this.parkingWarningPlayed = true
    void playSound("five_minutes_not_passed.ogg")
  }
}

export const postLandingCooldown = new PostLandingCooldown()
