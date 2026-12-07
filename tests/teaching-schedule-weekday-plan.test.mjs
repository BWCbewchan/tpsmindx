import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(
  new URL('../lib/teaching-schedule-weekday-plan.ts', import.meta.url),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText
const exports = {}
vm.runInNewContext(compiled, { exports })

function monthDates(year, monthNumber) {
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return Array.from({ length: lastDay }, (_, index) =>
    `${year}-${String(monthNumber).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`,
  )
}

function mondayIndex(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return day === 0 ? 6 : day - 1
}

function entry(date, pattern) {
  return {
    id: 99,
    date,
    pattern,
    centreIds: [1, 1],
    flexible: false,
    note: '',
    updatedAt: 'old',
  }
}

test('applies completed Monday and Tuesday drafts together and ignores an incomplete weekday', () => {
  const dates = monthDates(2026, 12)
  const existingWednesday = entry('2026-12-02', 'morning')
  const currentEntries = { [existingWednesday.date]: existingWednesday }
  const drafts = {
    0: { entry: entry('2026-12-07', 'morning_afternoon'), dirty: true, complete: true },
    1: { entry: entry('2026-12-01', 'afternoon_evening'), dirty: true, complete: true },
    2: { entry: existingWednesday, dirty: false, complete: true },
    3: { entry: entry('2026-12-03', 'morning_afternoon'), dirty: true, complete: false },
  }

  const plan = exports.buildWeekdayApplyPlan(
    currentEntries,
    dates,
    drafts,
    mondayIndex,
  )

  assert.deepEqual(Array.from(plan.appliedWeekdayIndexes), [0, 1])
  assert.equal(plan.replaceDates.length, 9)
  assert.ok(plan.replaceDates.includes('2026-12-25') === false)
  assert.equal(plan.nextEntries['2026-12-02'], existingWednesday)
  assert.equal(plan.nextEntries['2026-12-03'], undefined)
  assert.equal(plan.nextEntries['2026-12-07'].pattern, 'morning_afternoon')
  assert.equal(plan.nextEntries['2026-12-08'].pattern, 'afternoon_evening')
  assert.equal(plan.nextEntries['2026-12-07'].id, undefined)
  assert.equal(plan.nextEntries['2026-12-07'].updatedAt, undefined)
})

test('already saved weekday is not written again until the user changes it', () => {
  const dates = monthDates(2026, 12)
  const monday = entry('2026-12-07', 'morning_afternoon')
  const plan = exports.buildWeekdayApplyPlan(
    { [monday.date]: monday },
    dates,
    { 0: { entry: monday, dirty: false, complete: true } },
    mondayIndex,
  )

  assert.deepEqual(Array.from(plan.appliedWeekdayIndexes), [])
  assert.deepEqual(Array.from(plan.replaceDates), [])
  assert.equal(plan.nextEntries[monday.date], monday)
})
