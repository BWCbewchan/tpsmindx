import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as XLSX from 'xlsx'

const require = createRequire(import.meta.url)
const source = fs.readFileSync(new URL('../lib/check-cong-service.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(
  `${source}\nexport { workbookBufferToCsvText, parseCheckCongCsvText, calculateSalary };`,
  { compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText

const service = {}
vm.runInNewContext(compiled, {
  exports: service,
  Buffer,
  console,
  global: {},
  process: { cwd: () => process.cwd(), env: {} },
  require: name => {
    if (name === '@/lib/db' || name === '@/lib/supabase-s3') return {}
    if (name === '@/lib/salary-rank-table') return { SALARY_RANK_TABLE: [], parseSalaryRate: () => null, salaryRankForRate: () => null }
    return require(name)
  },
})

function importedRecord(effectiveDuration, slotDuration = 2) {
  const headers = [
    'Centre shortname', 'Type', 'Class name', 'Course', 'Teacher name',
    'Work email', 'Username', 'Class role/Office hour type', 'Status',
    'Slot time', 'Slot duration', 'Student count',
  ]
  const row = [
    '99LVV', 'CLASS', 'LVV-KIND-ROB6I03', 'ROB6I', 'Example Teacher',
    'teacher@example.test', 'teacher', 'LEC', 'CHECKED',
    'Sun Nov 01 2026 09:00:00 GMT+0700 (Indochina Time)', slotDuration, 8,
  ]
  if (effectiveDuration !== undefined) {
    headers.push('Effective duration')
    row.push(effectiveDuration)
  }
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, row]), 'Check cong')
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' })
  const { csvText } = service.workbookBufferToCsvText(buffer)
  return service.parseCheckCongCsvText(csvText).records[0]
}

test('KIND class with a 2-hour slot and no effective duration is paid for 2 hours', () => {
  const record = importedRecord(undefined)
  const salary = service.calculateSalary(record, 120000)
  assert.equal(record.slotDuration, 2)
  assert.equal(record.effectiveDuration, 0)
  assert.equal(salary.payHours, 2)
  assert.equal(salary.salaryAmount, 240000)
})

test('a blank effective duration cell does not replace a 2-hour slot with a KIND fallback', () => {
  const record = importedRecord('')
  const salary = service.calculateSalary(record, 120000)
  assert.equal(record.slotDuration, 2)
  assert.equal(record.effectiveDuration, 0)
  assert.equal(salary.payHours, 2)
})

test('an explicit effective duration still controls paid hours', () => {
  const record = importedRecord(1.5)
  const salary = service.calculateSalary(record, 120000)
  assert.equal(record.slotDuration, 2)
  assert.equal(record.effectiveDuration, 1.5)
  assert.equal(salary.payHours, 1.5)
  assert.equal(salary.salaryAmount, 180000)
})
