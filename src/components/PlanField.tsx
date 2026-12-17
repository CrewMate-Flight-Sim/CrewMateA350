import type { ReactNode } from "react"

import { InfoHint } from "@/components/InfoHint"
import { Label } from "@/components/ui/label"

type PlanFieldProps = {
  id: string
  label: string
  hint?: string
  children: ReactNode
}

export function PlanField({ id, label, hint, children }: PlanFieldProps) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex h-[18px] items-center gap-0.5">
        <Label htmlFor={id} className="truncate text-[13px] font-normal text-muted-foreground">
          {label}
        </Label>
        {hint && <InfoHint label={label} text={hint} />}
      </div>
      {children}
    </div>
  )
}
