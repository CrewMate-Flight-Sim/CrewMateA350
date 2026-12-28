import { readSimvar, setLvar } from "@/API/simvarApi"
import { delay } from "@/lib/utils"
import { useSettingsStore } from "@/store/settingsStore"
import type { Checklist, ChecklistItem } from "@/types/checklist"

// The aircraft only takes display clicks from the display's own page, reached through the sim's debug port
const COHERENT_HOST = "http://127.0.0.1:19999"
const COHERENT_URL = "ws://127.0.0.1:19999/devtools/page"
const FO_MFD_WIDTH = 1638
const SCAN_ATTEMPTS = 2
// The webview opens connections one by one, so the last of a full scan waits about 5 s
const CONNECT_TIMEOUT_MS = 10000
const REPLY_TIMEOUT_MS = 3000
const RETRY_DELAY_MS = 500

const CL_PAGE = 89
const PAGE_OPEN_TIMEOUT_MS = 3000
const PAGE_POLL_MS = 50
const KEY_PRESS_MS = 50

const ROW_X = 1262
const FIRST_ROW_Y = 150
const ROW_HEIGHT = 45
const COMPLETE_BUTTON = { x: 1557, y: 842 }

// Live, no wait at all still worked; these leave the display a few frames at a low frame rate
const HOVER_MS = 80
const PRESS_MS = 50
const REDRAW_MS = 150

// The aircraft hides Departure Change from the menu in flight, which moves the rows below it up
const DEPARTURE_CHANGE_ROW = 4
const LAST_PHASE_WITH_DEPARTURE_CHANGE = 6

// Promise.any, which the project's TypeScript target does not have
function firstResolved<T>(promises: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    promises.forEach((promise) => promise.then(resolve, () => {}))
    Promise.allSettled(promises).then(() => reject(new Error("none succeeded")))
  })
}

const rowY = (row: number) => FIRST_ROW_Y + row * ROW_HEIGHT

// ---------------------------------------------------------------------------
// FO MFD page
// ---------------------------------------------------------------------------

let lastFoMfdId: number | null = null

class DisplayPage {
  private guid = ""
  private nextId = 0
  private readonly ws: WebSocket

  private constructor(private readonly pageId: number) {
    this.ws = new WebSocket(`${COHERENT_URL}/${pageId}`)
  }

  // Page ids change every session, so the last known one is tried before all of them
  static async findFoMfd(): Promise<DisplayPage> {
    const fetchedIds = await DisplayPage.fetchCandidateIds()
    const fallbackIds = Array.from({ length: 200 }, (_, id) => id)
    const idsToScan = fetchedIds.length > 0 ? fetchedIds : fallbackIds

    const attempts = Array<number[]>(SCAN_ATTEMPTS).fill(idsToScan)
    if (lastFoMfdId !== null) attempts.unshift([lastFoMfdId], [lastFoMfdId])

    for (const ids of attempts) {
      const foMfd = await DisplayPage.firstFoMfd(ids)
      if (foMfd) return foMfd
      await delay(RETRY_DELAY_MS)
    }
    throw new Error("FO MFD page not found on port 19999")
  }

  private static async fetchCandidateIds(): Promise<number[]> {
    try {
      const res = await fetch(`${COHERENT_HOST}/json`)
      const pages: Array<{ id?: string; title?: string; webSocketDebuggerUrl?: string }> = await res.json()
      return pages
        .filter((p) => p.title?.includes("WasmInstrument"))
        .map((p) => Number(p.id ?? p.webSocketDebuggerUrl?.split("/").pop()))
        .filter((id) => Number.isFinite(id))
    } catch {
      return []
    }
  }

  private static async firstFoMfd(ids: number[]): Promise<DisplayPage | null> {
    const pages = ids.map((id) => new DisplayPage(id))
    const foMfd = await firstResolved(pages.map((page) => page.identify())).catch(() => null)
    pages.filter((page) => page !== foMfd).forEach((page) => page.close())
    if (foMfd) lastFoMfdId = foMfd.pageId
    return foMfd
  }

  close(): void {
    this.ws.close()
  }

  async mouse(event: string, position?: { x: number; y: number }): Promise<void> {
    const args = position ? `,${position.x},${position.y},0` : ""
    await this.evaluate(`Coherent.call("${event}",${this.guid}${args});1`)
  }

  private async identify(): Promise<DisplayPage> {
    await this.opened()
    const guid = await this.evaluate(
      `(()=>{const e=[...document.querySelectorAll("wasm-instrument")].find(e=>e.clientWidth===${FO_MFD_WIDTH});return e?e.getAttribute("guid"):""})()`
    )
    if (!guid) throw new Error("not the FO MFD")
    this.guid = String(guid)
    return this
  }

  private opened(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("connection timed out")), CONNECT_TIMEOUT_MS)
      this.ws.addEventListener("open", () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.addEventListener("close", () => {
        clearTimeout(timer)
        reject(new Error("connection closed"))
      })
    })
  }

  private evaluate(expression: string): Promise<unknown> {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const listening = new AbortController()
      const settle = (finish: () => void) => {
        clearTimeout(timer)
        listening.abort()
        finish()
      }
      const timer = setTimeout(() => settle(() => reject(new Error("no reply from the FO MFD"))), REPLY_TIMEOUT_MS)

      this.ws.addEventListener("close", () => settle(() => reject(new Error("connection closed"))), {
        signal: listening.signal
      })
      this.ws.addEventListener(
        "message",
        (event) => {
          const reply = JSON.parse(event.data as string)
          if (reply.id !== id) return
          const failed = reply.error || reply.result?.wasThrown
          settle(() =>
            failed ? reject(new Error("the FO MFD refused the call")) : resolve(reply.result?.result?.value)
          )
        },
        { signal: listening.signal }
      )
      this.ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { returnByValue: true, expression } }))
    })
  }
}

// ---------------------------------------------------------------------------
// One checklist on the FO MFD
// ---------------------------------------------------------------------------

class EclRun {
  private queue: Promise<void> = Promise.resolve()
  private page: DisplayPage | null = null
  private previousPage: number | null = null
  private stopped = false
  private finished = false

  constructor(checklist: Checklist, replaced: EclRun | null) {
    this.enqueue(async () => {
      // The clicks of a replaced checklist must be over before this one starts
      await replaced?.queue
      await this.open(checklist)
    })
  }

  tick(item: ChecklistItem): void {
    const { eclRow } = item
    if (eclRow === undefined) return
    this.enqueue(() => this.click(ROW_X, rowY(eclRow)))
  }

  // C/L COMPLETE ticks every open box, so it is only for a checklist with no failed item
  finish(allPassed: boolean): void {
    if (this.finished) return
    this.finished = true
    this.enqueue(async () => {
      if (allPassed) await this.click(COMPLETE_BUTTON.x, COMPLETE_BUTTON.y)
      else await this.restorePage()
    })
    this.queue = this.queue.then(() => this.page?.close())
  }

  // A finished checklist still gets its last clicks when the next one starts
  stop(): void {
    if (!this.finished) this.stopped = true
  }

  // Failures only end the ticking; the spoken checklist never waits on this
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

  private async open(checklist: Checklist): Promise<void> {
    await preparing
    this.page = await DisplayPage.findFoMfd()
    this.previousPage = await readSimvar("(L:INI_FMC_PAGE2)")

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
      if ((await readSimvar("(L:INI_FMC_PAGE2)")) === CL_PAGE) return
      await delay(PAGE_POLL_MS)
    }
    throw new Error("the C/L page did not open")
  }

  private async click(x: number, y: number): Promise<void> {
    const position = { x, y }
    const page = this.page!
    await page.mouse("WASM_MOUSE_ENTER")
    await page.mouse("WASM_MOUSE_OVER", position)
    await page.mouse("WASM_MOUSE_MOVE", position)
    await delay(HOVER_MS)

    // On any other page this click would land on the FMS
    if ((await readSimvar("(L:INI_FMC_PAGE2)")) !== CL_PAGE) throw new Error("the FO MFD left the C/L page")

    await page.mouse("WASM_MOUSE_DOWN", position)
    await delay(PRESS_MS)
    await page.mouse("WASM_MOUSE_UP", position)
    await page.mouse("WASM_CLICK", position)
    await delay(REDRAW_MS)
  }

  private async restorePage(): Promise<void> {
    if (this.previousPage === null || this.previousPage === CL_PAGE) return
    if ((await readSimvar("(L:INI_FMC_PAGE2)")) !== CL_PAGE) return
    await setLvar(this.previousPage, "INI_FMC_PAGE2", "FO MFD page")
  }
}

let currentRun: EclRun | null = null
let preparing: Promise<void> | null = null

// Finding the page can take 5 s, so it is done once the flight is loaded instead of at the first checklist
export function prepareEclRuns(): void {
  if (preparing || !useSettingsStore.getState().eclTickingEnabled) return
  preparing = DisplayPage.findFoMfd()
    .then((page) => {
      page.close()
      console.log("[EclSync] FO MFD found")
    })
    .catch((err) => console.warn("[EclSync] FO MFD not found yet:", err))
    .finally(() => {
      preparing = null
    })
}

export function startEclRun(checklist: Checklist): EclRun | null {
  const replaced = currentRun
  replaced?.stop()
  currentRun = useSettingsStore.getState().eclTickingEnabled ? new EclRun(checklist, replaced) : null
  return currentRun
}
