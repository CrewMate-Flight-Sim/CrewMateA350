import { Play, Square } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"

type RunRowProps = {
  label: string
  value: string
  running: boolean
  disabled: boolean
  onChange: (id: string) => void
  onRun: () => void
  onStop: () => void
  children: ReactNode
}

export function RunRow({ label, value, running, disabled, onChange, onRun, onStop, children }: RunRowProps) {
  const name = label.toLowerCase()
  const actionLabel = running ? `Stop ${name}` : `Run ${name}`

  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={`select-${name}`} className="w-[62px] shrink-0 text-[13px] text-muted-foreground">
        {label}
      </label>
      <NativeSelect
        id={`select-${name}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={running}
        className="h-7 w-auto flex-1"
      >
        {children}
      </NativeSelect>
      <Button
        variant={running ? "default" : "secondary"}
        onClick={running ? onStop : onRun}
        disabled={disabled && !running}
        aria-label={actionLabel}
        title={actionLabel}
        className="h-7 w-9 shrink-0 p-0 shadow-none [&_svg]:size-3.5"
      >
        {running ? <Square className="fill-current" /> : <Play className="fill-current" />}
      </Button>
    </div>
  )
}
