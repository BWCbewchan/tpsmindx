import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const rankSource = fs.readFileSync(new URL('../lib/salary-rank-table.ts', import.meta.url), 'utf8')
const rankExports = {}
vm.runInNewContext(ts.transpileModule(rankSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: rankExports })

const source = fs.readFileSync(new URL('../lib/check-cong-service.ts', import.meta.url), 'utf8')
const service = {}
vm.runInNewContext(ts.transpileModule(`${source}\nexport { salaryForRecord };`, {
  compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
  exports: service, Buffer, console, process: { cwd: () => process.cwd(), env: {} },
  require: name => {
    if (name === '@/lib/db' || name === '@/lib/supabase-s3') return {}
    if (name === '@/lib/salary-rank-table') return rankExports
    return require(name)
  },
})

const record = {
  checkKey: 'class-1', className: 'CLASS-01', course: 'Coding', type: 'CLASS',
  roleType: 'LEC', status: 'CHECKED', slotTime: '2026-12-16 09:00:00',
  slotDuration: 2, effectiveDuration: 0, studentCount: 8,
}
const request = (id, deal_type, overrides = {}) => ({
  id, deal_type, class_code: 'CLASS-01', payroll_month: '2026-12',
  bonus_amount: 20000, bonus_reason: 'Hỗ trợ lớp', tegl_plus_note: null,
  salary_applied_at: '2026-12-15T00:00:00+07:00', previous_rate: null,
  approved_rate: null, applied_teacher_code: 'GV001', ...overrides,
})

test('approved class reduction and bonus affect only the matching checked month and class', () => {
  const requests = [request(1, 'salary_reduction'), request(2, 'bonus')]
  const adjusted = service.salaryForRecord(record, 120000, requests)
  assert.equal(adjusted.salaryBaseAmount, 240000)
  assert.equal(adjusted.salaryAmount, 220000)
  assert.equal(adjusted.salaryAppliedRank, 'T2')
  assert.deepEqual(Array.from(adjusted.salaryAdjustments, item => item.type), ['salary_reduction', 'bonus'])
  assert.equal(service.salaryForRecord({ ...record, slotTime: '2026-11-16 09:00:00' }, 120000, requests).salaryAmount, 240000)
  assert.equal(service.salaryForRecord({ ...record, className: 'OTHER' }, 120000, requests).salaryAmount, 240000)
  assert.equal(service.salaryForRecord({ ...record, status: 'UNCHECKED' }, 120000, requests).salaryAmount, 0)
})
