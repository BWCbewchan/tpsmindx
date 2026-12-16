import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as XLSX from 'xlsx'

const require = createRequire(import.meta.url)
const source = fs.readFileSync(new URL('../lib/check-cong-service.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(`${source}\nexport { parseCheckCongCsvText };`, {
  compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

test('Approved export copies Class Site columns from the selected payroll month', async () => {
  const headers = [
    'Centre shortname', 'Class Site Centre', 'Type', 'Class name', 'Class Site',
    'Course', 'Course Line', 'Teacher name', 'Work email', 'Personal email',
    'Username', 'Class role/Office hour type', 'Status', 'Slot time',
    'Slot duration', 'Student count', 'Requested by', 'Note', 'Manager Note',
    'Confirm Status (OH only)', 'Confirm Note (OH only)',
  ]
  const classRow = [
    '414LBB', '414LBB', 'CLASS', 'LBB-KIND-01', 'Default', 'KIND', 'KIND',
    'Example Teacher', 'teacher@example.test', '', 'teacher', 'LEC', 'CHECKED',
    'Sun Nov 01 2026 09:00:00 GMT+0700 (Indochina Time)', '2', '8', '',
    'Ghi chú gốc', '', '', '',
  ]
  const officeRow = [
    '174TL', '', 'OFFICE_HOURS', '', '', '', '', 'Other Teacher',
    'other@example.test', '', 'other', 'Supply', 'UNCHECKED',
    'Mon Nov 02 2026 09:00:00 GMT+0700 (Indochina Time)', '2', '', '', '', '', '', '',
  ]
  const originalCsv = [headers, classRow, officeRow].map(row => row.join(',')).join('\r\n')
  // An unrelated, newer import has fewer columns and even a duplicate check key.
  const newerHeaders = headers.filter(header => !['Class Site Centre', 'Class Site'].includes(header))
  const newerCsv = [newerHeaders, newerHeaders.map(header => classRow[headers.indexOf(header)])]
    .map(row => row.join(',')).join('\r\n')
  const files = [
    { id: 1, period_month: '2026-12', s3_bucket: 'test', s3_key: 'newer', content_sha256: 'newer' },
    { id: 2, period_month: '2026-11', s3_bucket: 'test', s3_key: 'original', content_sha256: 'original' },
  ]
  const service = {}
  vm.runInNewContext(compiled, {
    exports: service,
    Buffer,
    console,
    global: {},
    process: { cwd: () => process.cwd(), env: {} },
    require: name => {
      if (name === 'fs') return { promises: { readFile: async () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error } } }
      if (name === '@/lib/db') return { query: async () => ({ rows: files }) }
      if (name === '@/lib/salary-rank-table') return { SALARY_RANK_TABLE: [], parseSalaryRate: () => null, salaryRankForRate: () => null }
      if (name === '@/lib/supabase-s3') return {
        createSupabaseS3Client: () => ({ send: async command => ({
          Body: (async function* () {
            yield Buffer.from(command.input.Key === 'original' ? originalCsv : newerCsv)
          })(),
        }) }),
      }
      return require(name)
    },
  })
  // The export function uses the same key derivation as the parser.
  const keys = service.parseCheckCongCsvText(originalCsv).records.map(row => row.checkKey)
  const result = await service.exportOriginalCheckCongRowsByKeys(keys, '2026-11')
  const workbook = XLSX.read(result.csv.replace(/^\uFEFF/, ''), { type: 'string', raw: true })
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: '' })
  assert.deepEqual(Array.from(rows[0]), headers)
  assert.equal(rows[1][1], '414LBB')
  assert.equal(rows[1][4], 'Default')
  assert.equal(rows[1][17], 'Ghi chú gốc')
  assert.equal(rows[2][1], '')
  assert.equal(rows[2][4], '')
  assert.equal(result.count, 2)
})
