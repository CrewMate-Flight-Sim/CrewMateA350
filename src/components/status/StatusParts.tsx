import { CircleAlert, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { VoiceHintPhase } from "@/services/voiceHints/voiceHintResolver"

const MAX_PROBLEM_LINES = 3

export function Title({ children }: { children: string }) {
  return (
    <h1
      aria-live="polite"
      title={children}
      className="min-w-0 truncate text-[17px] font-semibold leading-[22px] text-card-foreground"
    >
      {children}
    </h1>
  )
}

export function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-w-0">
      <Title>{title}</Title>
      <p className="text-[13px] text-muted-foreground">{text}</p>
    </div>
  )
}

export function Progress({ title, index, total }: { title: string; index: number; total: number }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <Title>{title}</Title>
        <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
          {index + 1} of {total}
        </span>
      </div>
      <div className="h-1 shrink-0 overflow-hidden rounded-full bg-border">
        <div
          className="h-full origin-left bg-progress transition-transform duration-200 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${index / total})` }}
        />
      </div>
    </>
  )
}

export function Phrases({ phase }: { phase: VoiceHintPhase | null }) {
  if (!phase || phase.phrases.length === 0) return null

  return (
    <ul aria-label="You can say" className="flex flex-wrap gap-1">
      {phase.phrases.map((p) => (
        <li key={p} className="rounded-md bg-secondary px-1.5 text-[13px] leading-[22px]">
          {p}
        </li>
      ))}
    </ul>
  )
}

type ProblemProps = {
  title: string
  lines: string[]
  action?: string
  onAction?: () => void
  onDismiss?: () => void
}

export function Problem({ title, lines, action, onAction, onDismiss }: ProblemProps) {
  // "and n more" takes the last line
  const shown = lines.length > MAX_PROBLEM_LINES ? lines.slice(0, MAX_PROBLEM_LINES - 1) : lines
  const hiddenCount = lines.length - shown.length

  return (
    <div role="alert" className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <CircleAlert className="size-4 shrink-0 text-danger" />
        <p title={title} className="min-w-0 flex-1 truncate text-[15px] font-semibold">
          {title}
        </p>
        {onDismiss && (
          <Button variant="ghost" onClick={onDismiss} aria-label="Dismiss" className="size-6 p-0">
            <X />
          </Button>
        )}
      </div>
      <ul className="text-[13px] leading-[18px] text-danger">
        {shown.map((line, i) => (
          <li key={i} className="break-words">
            {line}
          </li>
        ))}
        {hiddenCount > 0 && <li>and {hiddenCount} more</li>}
      </ul>
      {action && (
        <Button variant="secondary" onClick={onAction} className="h-7 self-start px-2.5 text-[13px] shadow-none">
          {action}
        </Button>
      )}
    </div>
  )
}
