import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

const FRESH_MS = 3000

export interface TextBarProps {
  text: string | null
  isValidCommand: boolean
  isUnrecognized: boolean
  ignoredReason: string | null
  speechKey: number
}

export function TextBar({ text, isValidCommand, isUnrecognized, ignoredReason, speechKey }: TextBarProps) {
  const [isFresh, setIsFresh] = useState(false)

  // The last phrase stays readable; only its color goes back to neutral
  useEffect(() => {
    if (!text) return
    setIsFresh(true)
    const timer = setTimeout(() => setIsFresh(false), FRESH_MS)
    return () => clearTimeout(timer)
  }, [speechKey, text])

  return (
    <p
      aria-live="polite"
      title={text ?? undefined}
      className={cn(
        "flex min-w-0 flex-1 transition-colors duration-200",
        isFresh && "text-foreground",
        isFresh && isValidCommand && "text-success-text",
        isFresh && isUnrecognized && "text-danger"
      )}
    >
      <span className="truncate">
        {text ? `${isUnrecognized ? "Not understood:" : "Heard"} “${text}”` : "Nothing heard yet"}
      </span>
      {ignoredReason && <span className="shrink-0 whitespace-pre"> · {ignoredReason}</span>}
    </p>
  )
}
