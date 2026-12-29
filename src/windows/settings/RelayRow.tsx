import { InfoHint } from "@/components/InfoHint"
import { Button } from "@/components/ui/button"
import { useFmsRelay, type RelayStatus } from "@/hooks/useFmsRelay"

const STATUS_TEXT: Record<RelayStatus, string> = {
  "no-sim": "MSFS 2024 not found",
  missing: "Not installed",
  outdated: "Update available",
  installed: "Installed",
  restart: "Restart MSFS",
  failed: "Install failed"
}

const INSTALL_LABEL: Partial<Record<RelayStatus, string>> = {
  missing: "Install",
  outdated: "Update",
  failed: "Retry"
}

export function RelayRow() {
  const { status, isInstalling, install } = useFmsRelay()
  const installLabel = status && INSTALL_LABEL[status]

  return (
    <div className="flex h-8 items-center gap-2">
      <div className="flex w-[154px] shrink-0 items-center gap-0.5 text-sm text-muted-foreground">
        FMS Relay
        <InfoHint
          label="FMS Relay"
          text="An MSFS 2024 add-on that fills the Takeoff Plan from the FMS. Installing copies it to your Community folder."
        />
      </div>
      <span aria-live="polite" className="min-w-0 flex-1 truncate text-sm">
        {status && STATUS_TEXT[status]}
      </span>
      {installLabel && (
        <Button
          variant="secondary"
          onClick={install}
          disabled={isInstalling}
          aria-label={`${installLabel} FMS Relay`}
          className="h-7 px-3 text-[13px]"
        >
          {installLabel}
        </Button>
      )}
    </div>
  )
}
