import { readSimvar } from "@/api/simvarApi"
import { matchesResponse } from "@/services/checklists/checklistSpeech"
import { usePerformanceStore } from "@/store/performanceStore"
import type { Check, ValidationRule } from "@/types/checklist"

function getStoreValue(storePath: string): string | undefined {
  const state = usePerformanceStore.getState() as unknown as Record<string, Record<string, string>>
  const [section, key] = storePath.split(".")
  return state[section]?.[key]
}

function resolveExpected(expected: Check["expected"]): number | null {
  if (typeof expected === "number") return expected
  if (typeof expected !== "object" || expected === null) return null

  const value = parseFloat(String(getStoreValue(expected.store)))
  return isNaN(value) ? null : value
}

async function checkSimvar(check: Check, signal: AbortSignal): Promise<boolean> {
  const value = await readSimvar(check.var!)
  console.log(`[ChecklistChecks] "${check.var}" → ${value}`)
  signal.throwIfAborted()
  if (value === null) return false

  if (typeof check.expected === "boolean") return value > 0.5 === check.expected

  const expected = resolveExpected(check.expected)
  return expected !== null && Math.abs(value - expected) < 0.5
}

async function anyGroupPasses(groups: Check[][], signal: AbortSignal): Promise<boolean> {
  for (const group of groups) {
    if (await runChecks(group, signal)) return true
  }
  return false
}

async function runCheck(check: Check, signal: AbortSignal): Promise<boolean> {
  switch (check.type) {
    case "any":
      return anyGroupPasses(check.groups ?? [], signal)
    case "simvar":
      return checkSimvar(check, signal)
    case "store":
      return getStoreValue(check.store!) === check.equals
  }
}

async function runChecks(checks: Check[], signal: AbortSignal): Promise<boolean> {
  for (const check of checks) {
    if (await runCheck(check, signal)) continue

    console.log(
      `[ChecklistChecks] check FAILED: type="${check.type}" var="${check.var ?? check.store}" expected="${check.expected ?? check.equals}"`
    )
    return false
  }

  return true
}

export async function findPassingRule(
  validations: ValidationRule[],
  spoken: string,
  signal: AbortSignal
): Promise<ValidationRule | null> {
  // Find the rule whose response token best (longest) matches spoken
  let bestMatch: ValidationRule | undefined
  let bestLen = -1

  for (const rule of validations) {
    for (const token of rule.when.responses ?? []) {
      if (matchesResponse(spoken, token) && token.length > bestLen) {
        bestLen = token.length
        bestMatch = rule
      }
    }
  }

  // If a response-based rule matched, only check that one
  if (bestMatch) {
    const ok = await runChecks(bestMatch.checks ?? [], signal)
    return ok ? bestMatch : null
  }

  // Silent mode and items without response rules land here
  for (const rule of validations) {
    const w = rule.when
    const conditionMet = (w.store && getStoreValue(w.store.path) === w.store.equals) || w.always === true
    if (!conditionMet) continue

    const ok = await runChecks(rule.checks ?? [], signal)
    if (ok) return rule
  }

  return null
}
