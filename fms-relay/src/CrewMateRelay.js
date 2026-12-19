/* global setInterval */
import { App, AppBootMode, AppSuspendMode, AppView, Efb } from "@efb/efb-api"
import { FSComponent } from "@microsoft/msfs-sdk"

import { getFmsData, startRelay } from "./relay.js"

// Started on load, so the relay does not depend on the app being opened
startRelay()

const row = ([label, value]) =>
  `<div style="display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.15)">
    <span style="opacity: 0.7">${label}</span><span>${value || "---"}</span>
  </div>`

function renderPage() {
  const data = getFmsData()
  const status = data ? "Receiving FMS data" : "Waiting for the A350 FMS"
  const note = data
    ? "Read from the FMS and sent to the CrewMate Takeoff Plan. Nothing in the FMS is changed."
    : "The takeoff data shows here once the A350 is loaded and powered."
  return `<div style="font-size: 24px">${status}</div>
    <div style="margin: 6px 0 14px; font-size: 15px; opacity: 0.7">${note}</div>
    ${data ? data.map(row).join("") : ""}`
}

class CrewMateRelayView extends AppView {
  constructor(props) {
    super(props)
    this.page = FSComponent.createRef()
  }

  onAfterRender(node) {
    super.onAfterRender(node)
    const update = () => {
      const page = this.page.getOrDefault()
      if (page) page.innerHTML = renderPage()
    }
    update()
    setInterval(update, 1000)
  }

  render() {
    return FSComponent.buildComponent("div", {
      ref: this.page,
      style: "max-width: 720px; margin: 0 auto; padding: 60px 24px 0; color: white; font-size: 18px"
    })
  }
}

class CrewMateRelay extends App {
  constructor() {
    super(...arguments)
    this.BootMode = AppBootMode.HOT
    this.SuspendMode = AppSuspendMode.SLEEP
  }

  get internalName() {
    return "CrewMateRelay"
  }

  get name() {
    return "CrewMate Relay"
  }

  get icon() {
    return "coui://html_ui/efb_ui/efb_apps/CrewMateRelay/Assets/app-icon.png"
  }

  async install() {}

  get compatibleAircraftModels() {
    return undefined
  }

  render() {
    return FSComponent.buildComponent(CrewMateRelayView, { bus: this.bus })
  }
}

// eslint-disable-next-line react-hooks/rules-of-hooks -- the tablet API, not a React hook
Efb.use(CrewMateRelay)
