import { Message, Problem } from "@/components/status/StatusParts"
import { Button } from "@/components/ui/button"
import type { useRelayPrompt } from "@/hooks/useRelayPrompt"

export function RelayPrompt({ step, isInstalling, install, dismiss }: ReturnType<typeof useRelayPrompt>) {
  if (step === "failed") {
    return (
      <Problem
        title="FMS Relay not installed"
        lines={["CrewMate couldn't copy it to your Community folder. Close MSFS and try again."]}
        action={isInstalling ? "Installing…" : "Try again"}
        onAction={install}
        onDismiss={dismiss}
      />
    )
  }

  if (step === "restart") {
    return (
      <div className="flex flex-col gap-1.5">
        <Message title="FMS Relay installed" text="If MSFS is running, restart it to load the add-on." />
        <Button variant="secondary" onClick={dismiss} className="h-7 self-start px-2.5 text-[13px] shadow-none">
          Got it
        </Button>
      </div>
    )
  }

  const isUpdate = step === "update"
  return (
    <div className="flex flex-col gap-1.5">
      <Message
        title={isUpdate ? "Update the FMS Relay?" : "Install the FMS Relay?"}
        text={
          isUpdate
            ? "CrewMate comes with a newer version of the add-on that fills your Takeoff Plan from the FMS."
            : "This optional MSFS 2024 add-on fills your Takeoff Plan from the FMS. You can also install it later in Settings."
        }
      />
      <div className="flex gap-1.5">
        <Button onClick={install} disabled={isInstalling} className="h-7 px-2.5 text-[13px] shadow-none">
          {isInstalling ? "Installing…" : isUpdate ? "Update" : "Install"}
        </Button>
        <Button variant="ghost" onClick={dismiss} disabled={isInstalling} className="h-7 px-2.5 text-[13px]">
          {isUpdate ? "Skip this version" : "No thanks"}
        </Button>
      </div>
    </div>
  )
}
