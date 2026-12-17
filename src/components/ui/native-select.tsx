import * as React from "react"

import { cn } from "@/lib/utils"

const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "h-8 w-full min-w-0 rounded-md border border-input bg-card px-1.5 text-sm text-foreground enabled:hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-100",
        className
      )}
      {...props}
    />
  )
)
NativeSelect.displayName = "NativeSelect"

export { NativeSelect }
