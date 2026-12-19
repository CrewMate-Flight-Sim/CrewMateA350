/* global Coherent, RegisterViewListener, SimVar, console, setInterval */
const PERIOD_MS = 5000
// Each runway reply makes the aircraft tablet look up its pinned charts again, so ask less often
const RUNWAY_EVERY_TICKS = 3
const REPLY_TIMEOUT_MS = 15000
const REQUEST_ID = "crewmate-relay"
const TAKEOFF_FIELDS = {
  v1: "V1",
  vr: "VR",
  v2: "V2",
  flaps: "FLAPS",
  thr: "THR",
  air_cond: "PACKS",
  anti_ice: "ANTI_ICE"
}

let replies = 0
let lastReplyAt = 0
let takeoff = {}
let runway = ""

const isConnected = () => lastReplyAt > 0 && Date.now() - lastReplyAt < REPLY_TIMEOUT_MS

const THRUST = ["TOGA", "FLEX"]
const PACKS = ["OFF/APU", "ON"]
const ANTI_ICE = ["OFF", "ENG", "ENG + WING"]

// What the tablet page shows, or null while the FMS is silent
export function getFmsData() {
  if (!isConnected()) return null
  const { v1, vr, v2, flaps, thr, flex_temp, air_cond, anti_ice } = takeoff
  const thrust = THRUST[thr]
  return [
    ["Runway", runway],
    ["V1", v1],
    ["VR", vr],
    ["V2", v2],
    ["Flaps", flaps],
    ["Thrust", thrust === "FLEX" ? `FLEX ${flex_temp}°` : thrust],
    ["Packs", PACKS[air_cond]],
    ["Anti ice", ANTI_ICE[anti_ice]]
  ]
}

const write = (name, value) => SimVar.SetSimVarValue(`L:CREWMATE_FMS_${name}`, "number", value)

const ask = (event) =>
  Coherent.call("COMM_BUS_WASM_CALLBACK", event, JSON.stringify({ requestId: REQUEST_ID })).catch((e) =>
    console.error(`[CrewMateRelay] ${event} failed:`, e)
  )

// LVars hold numbers only: 27 = 270, 27L = 271, 27C = 272, 27R = 273, none = 0
function encodeRunway(ident) {
  const match = /^(\d{1,2})([LCR]?)/.exec(ident)
  return match ? Number(match[1]) * 10 + ["", "L", "C", "R"].indexOf(match[2]) : 0
}

function onProcedures(data) {
  runway = data.dep.rwy
  write("RUNWAY", encodeRunway(runway))
}

function onTakeoffData(data) {
  takeoff = data
  for (const [key, name] of Object.entries(TAKEOFF_FIELDS)) {
    if (typeof data[key] === "number") write(name, data[key])
  }
  // Last, so a reader that sees it change knows the values are complete
  write("REPLIES", ++replies)
  lastReplyAt = Date.now()
}

// The aircraft's own tablet asks the same questions with its own ids
const ownReply = (handler) => (text) => {
  try {
    const data = JSON.parse(text)
    if (data.requestId === REQUEST_ID) handler(data)
  } catch (e) {
    console.error("[CrewMateRelay] Unreadable reply:", e)
  }
}

export function startRelay() {
  // Not RegisterCommBusListener: the tablet loads that one after its apps
  const listener = RegisterViewListener("JS_LISTENER_COMM_BUS", () => {})
  listener.on("XCheckAvionicsResponse", ownReply(onTakeoffData))
  listener.on("ResFmsProcedures", ownReply(onProcedures))

  let ticks = 0
  setInterval(() => {
    ask("XCheckAvionicsRequest")
    if (++ticks % RUNWAY_EVERY_TICKS === 0 && SimVar.GetSimVarValue("SIM ON GROUND", "bool")) ask("ReqFmsProcedures")
  }, PERIOD_MS)
}
