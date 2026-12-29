import { readSimvar, setLvar } from "@/api/simvarApi"
import { delay } from "@/lib/utils"
import { FO_MFD_PAGE, FoMfd, REDRAW_MS } from "@/services/foMfd/foMfd"
import { useSettingsStore } from "@/store/settingsStore"
import type { Checklist, ChecklistItem } from "@/types/checklist"

const CL_PAGE = 89
const PAGE_OPEN_TIMEOUT_MS = 3000
const PAGE_POLL_MS = 50
const KEY_PRESS_MS = 50

const ROW_X = 1262
const FIRST_ROW_Y = 150
const ROW_HEIGHT = 45
const COMPLETE_BUTTON = { x: 1557, y: 842 }

// The aircraft hides Departure Change from the menu in flight, which moves the rows below it up
const DEPARTURE_CHANGE_ROW = 4
const LAST_PHASE_WITH_DEPARTURE_CHANGE = 6

const rowY = (row: number) => FIRST_ROW_Y + row * ROW_HEIGHT

// ---------------------------------------------------------------------------
// One checklist on the FO MFD
// ---------------------------------------------------------------------------

class EclRun {
  private queue: Promise<void> = Promise.resolve()
  private page: FoMfd | null = null
  private previousPage: number | null = null
  private stopped = false
  private finished = false

  constructor(checklist: Checklist, replaced: EclRun | null) {
    this.enqueue(async () => {
      // Wait for the replaced checklist to finish clicking
      await replaced?.queue
      await this.open(checklist, replaced)
    })
  }

  tick(item: ChecklistItem): void {
    const { eclRow } = item
    if (eclRow === undefined) return
    this.enqueue(() => this.click(ROW_X, rowY(eclRow)))
  }

  // C/L COMPLETE ticks every open box, so don't press it if an item failed
  finish(allPassed: boolean): void {
    if (this.finished) return
    this.finished = true
    this.enqueue(async () => {
      if (allPassed) await this.click(COMPLETE_BUTTON.x, COMPLETE_BUTTON.y)
      else await this.restorePage()
    })
    this.queue = this.queue.then(() => this.page?.close())
  }

  // A finished checklist still gets its last clicks if the next one starts
  stop(): void {
    if (!this.finished) this.stopped = true
  }

  // If this fails the ticking stops, but the spoken checklist carries on
  private enqueue(step: () => Promise<void>): void {
    this.queue = this.queue.then(async () => {
      if (this.stopped) return
      try {
        await step()
      } catch (err) {
        this.stopped = true
        console.warn("[EclSync] Stopped ticking the FO MFD:", err)
      }
    })
  }

  private async open(checklist: Checklist, replaced: EclRun | null): Promise<void> {
    this.page = await FoMfd.find()
    this.previousPage = await readSimvar(FO_MFD_PAGE)
    // A replaced checklist leaves the C/L page open, so go back to the page that was open before it
    if (replaced?.stopped && this.previousPage === CL_PAGE) this.previousPage = replaced.previousPage

    await setLvar(1, "INI_MCDU2_CL_MENU", "FO C/L MENU key")
    await delay(KEY_PRESS_MS)
    await setLvar(0, "INI_MCDU2_CL_MENU", "FO C/L MENU key")
    await this.waitForClPage()
    await delay(REDRAW_MS)

    await this.click(ROW_X, rowY(await this.menuRow(checklist.eclMenuRow)))
    console.log(`[EclSync] Opened "${checklist.name}" on the FO MFD`)
  }

  private async menuRow(row: number): Promise<number> {
    if (row <= DEPARTURE_CHANGE_ROW) return row
    const phase = await readSimvar("(L:INI_EWD_FLIGHT_PHASE)")
    const hidden = await readSimvar("(L:INI_HIDE_DEP)")
    if (phase === null || hidden === null) throw new Error("the flight phase could not be read")
    return phase > LAST_PHASE_WITH_DEPARTURE_CHANGE || hidden > 0 ? row - 1 : row
  }

  private async waitForClPage(): Promise<void> {
    for (let waited = 0; waited < PAGE_OPEN_TIMEOUT_MS; waited += PAGE_POLL_MS) {
      if ((await readSimvar(FO_MFD_PAGE)) === CL_PAGE) return
      await delay(PAGE_POLL_MS)
    }
    throw new Error("the C/L page did not open")
  }

  private click(x: number, y: number): Promise<void> {
    return this.page!.click(x, y, CL_PAGE)
  }

  private async restorePage(): Promise<void> {
    if (this.previousPage === null || this.previousPage === CL_PAGE) return
    if ((await readSimvar(FO_MFD_PAGE)) !== CL_PAGE) return
    await setLvar(this.previousPage, "INI_FMC_PAGE2", "FO MFD page")
  }
}

let currentRun: EclRun | null = null

export function startEclRun(checklist: Checklist): EclRun | null {
  const replaced = currentRun
  replaced?.stop()
  currentRun = useSettingsStore.getState().eclTickingEnabled ? new EclRun(checklist, replaced) : null
  return currentRun
}
