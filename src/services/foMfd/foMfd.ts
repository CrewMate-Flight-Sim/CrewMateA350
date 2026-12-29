import { readSimvar } from "@/api/simvarApi"
import { delay } from "@/lib/utils"

export const FO_MFD_PAGE = "(L:INI_FMC_PAGE2)"

// The aircraft ignores clicks that don't come from the display's own page, and only the sim's debug port reaches that page
const COHERENT_URL = "ws://127.0.0.1:19999/devtools/page"
const PAGE_ID_COUNT = 200
const FO_MFD_WIDTH = 1638
const SCAN_ATTEMPTS = 2
// The webview connects one at a time, so the last page in a full scan waits about 5 s
const CONNECT_TIMEOUT_MS = 10000
const REPLY_TIMEOUT_MS = 3000
const RETRY_DELAY_MS = 500

// Clicks also worked without these waits, but at a low frame rate the display may need a few frames
const HOVER_MS = 80
const PRESS_MS = 50
export const REDRAW_MS = 150

// Does what Promise.any does, which the project's TypeScript target lacks
function firstResolved<T>(promises: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    promises.forEach((promise) => promise.then(resolve, () => {}))
    Promise.allSettled(promises).then(() => reject(new Error("none succeeded")))
  })
}

let lastFoMfdId: number | null = null
let preparing: Promise<void> | null = null

export class FoMfd {
  private guid = ""
  private nextId = 0
  private readonly ws: WebSocket

  private constructor(private readonly pageId: number) {
    this.ws = new WebSocket(`${COHERENT_URL}/${pageId}`)
  }

  static async find(): Promise<FoMfd> {
    await preparing
    return FoMfd.search()
  }

  // Finding the page can take 5 s, so look for it when the flight loads and not at the first click
  static prepare(): void {
    if (preparing) return
    preparing = FoMfd.search()
      .then((page) => {
        page.close()
        console.log("[FoMfd] Page found")
      })
      .catch((err) => console.warn("[FoMfd] Page not found yet:", err))
      .finally(() => {
        preparing = null
      })
  }

  // On any page other than expectedPage the click would hit a different button
  async click(x: number, y: number, expectedPage: number): Promise<void> {
    const position = { x, y }
    await this.mouse("WASM_MOUSE_ENTER")
    await this.mouse("WASM_MOUSE_OVER", position)
    await this.mouse("WASM_MOUSE_MOVE", position)
    await delay(HOVER_MS)

    if ((await readSimvar(FO_MFD_PAGE)) !== expectedPage) throw new Error("the FO MFD shows another page")

    await this.mouse("WASM_MOUSE_DOWN", position)
    await delay(PRESS_MS)
    await this.mouse("WASM_MOUSE_UP", position)
    await this.mouse("WASM_CLICK", position)
    await delay(REDRAW_MS)
  }

  // Page ids change every session; try the last known one before scanning them all
  private static async search(): Promise<FoMfd> {
    const allIds = Array.from({ length: PAGE_ID_COUNT }, (_, id) => id)
    const attempts = Array<number[]>(SCAN_ATTEMPTS).fill(allIds)
    // The page refuses a new connection right after one closes, so try the known id twice
    if (lastFoMfdId !== null) attempts.unshift([lastFoMfdId], [lastFoMfdId])

    for (const ids of attempts) {
      const foMfd = await FoMfd.firstFoMfd(ids)
      if (foMfd) return foMfd
      await delay(RETRY_DELAY_MS)
    }
    throw new Error("FO MFD page not found on port 19999")
  }

  private static async firstFoMfd(ids: number[]): Promise<FoMfd | null> {
    const pages = ids.map((id) => new FoMfd(id))
    const foMfd = await firstResolved(pages.map((page) => page.identify())).catch(() => null)
    pages.filter((page) => page !== foMfd).forEach((page) => page.close())
    if (foMfd) lastFoMfdId = foMfd.pageId
    return foMfd
  }

  close(): void {
    this.ws.close()
  }

  private async mouse(event: string, position?: { x: number; y: number }): Promise<void> {
    const args = position ? `,${position.x},${position.y},0` : ""
    await this.evaluate(`Coherent.call("${event}",${this.guid}${args});1`)
  }

  private async identify(): Promise<FoMfd> {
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
