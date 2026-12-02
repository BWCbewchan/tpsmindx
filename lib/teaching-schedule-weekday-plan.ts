export type WeekdayPlanEntry = {
  date: string
  id?: number
  updatedAt?: string | null
}

export type WeekdayPlanDraft<TEntry extends WeekdayPlanEntry> = {
  entry: TEntry
  dirty: boolean
  complete: boolean
}

export function buildWeekdayApplyPlan<TEntry extends WeekdayPlanEntry>(
  currentEntries: Record<string, TEntry>,
  monthDates: string[],
  drafts: Record<number, WeekdayPlanDraft<TEntry>>,
  getWeekdayIndex: (date: string) => number,
) {
  const nextEntries = { ...currentEntries }
  const replaceDates: string[] = []
  const appliedWeekdayIndexes: number[] = []

  for (const [rawWeekdayIndex, draft] of Object.entries(drafts)) {
    const weekdayIndex = Number(rawWeekdayIndex)
    if (!draft.dirty || !draft.complete) continue

    const targetDates = monthDates.filter(
      (date) => getWeekdayIndex(date) === weekdayIndex,
    )
    if (targetDates.length === 0) continue

    appliedWeekdayIndexes.push(weekdayIndex)
    replaceDates.push(...targetDates)
    for (const date of targetDates) {
      nextEntries[date] = {
        ...draft.entry,
        id: undefined,
        date,
        updatedAt: undefined,
      }
    }
  }

  return {
    nextEntries,
    replaceDates,
    appliedWeekdayIndexes,
  }
}
