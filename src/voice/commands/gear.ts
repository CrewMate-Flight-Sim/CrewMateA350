import { simvarSet } from "@/api/simvarApi"
import { playSound } from "@/services/audio/playSounds"
import { useTelemetryStore } from "@/store/telemetryStore"

const GEAR_LOWER_SPEED_LIMIT = 255 // knots

export async function setGearHandle(position: number) {
  try {
    const { telemetry } = useTelemetryStore.getState()
    const currentSpeed = telemetry?.ias ?? 0

    if (position === 1 && currentSpeed > GEAR_LOWER_SPEED_LIMIT) {
      playSound("check_speed.ogg")
      return
    }

    const eventName = position === 1 ? "GEAR_DOWN" : "GEAR_UP"
    const commandExpression = `(>K:${eventName})`

    if (position === 1) {
      await simvarSet(commandExpression)
      playSound("gear_down.ogg")
    } else {
      await simvarSet(commandExpression)
      playSound("gear_up.ogg")
    }
  } catch (error) {
    console.error("[Gear] Failed to send gear key event:", error)
  }
}
