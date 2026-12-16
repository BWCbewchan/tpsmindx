import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function load(file, dependencies = {}) {
  const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  vm.runInNewContext(compiled, { exports, require: name => dependencies[name] })
  return exports
}

const ranks = load('lib/salary-rank-table.ts')
const application = load('lib/salary-deal-application.ts', { '@/lib/salary-rank-table': ranks })

function clientWithTeachers(rows) {
  const calls = []
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params })
      return sql.includes('SELECT code, rate_k12_check') ? { rows } : { rowCount: 1, rows: [] }
    },
  }
}

const deal = {
  id: 42, deal_type: 'salary_deal', teacher_codename: 'GV001',
  teacher_email: 'gv001@mindx.edu.vn', deal_salary_amount: 140000,
  payroll_month: null, salary_applied_at: null,
}

test('approved salary deal updates the exact teacher and records previous/new rank', async () => {
  const client = clientWithTeachers([{ code: 'GV001', rate_k12_check: '120.000', rank_k12_check: 'T3' }])
  await application.applyApprovedSalaryDeal(client, deal)
  assert.equal(client.calls.length, 3)
  assert.match(client.calls[0].sql, /FOR UPDATE/)
  assert.match(client.calls[1].sql, /UPDATE teachers SET/)
  assert.deepEqual(Array.from(client.calls[1].params), ['GV001', '140000', 'T4'])
  assert.match(client.calls[2].sql, /UPDATE salary_deals SET salary_applied_at/)
  assert.deepEqual(Array.from(client.calls[2].params), [42, 'GV001', 120000, 'T3', 140000, 'T4', null])
})

test('bonus requires a payroll month and never changes the teacher rate', async () => {
  const client = clientWithTeachers([{ code: 'GV001', rate_k12_check: 'T3', rank_k12_check: 'T3' }])
  await assert.rejects(application.applyApprovedSalaryDeal(client, { ...deal, deal_type: 'bonus' }), /tháng công/i)
  assert.equal(client.calls.length, 1)
  const second = clientWithTeachers([{ code: 'GV001', rate_k12_check: 'T3', rank_k12_check: 'T3' }])
  await application.applyApprovedSalaryDeal(second, { ...deal, deal_type: 'bonus', payroll_month: '2026-12' })
  assert.equal(second.calls.length, 2)
  assert.doesNotMatch(second.calls[1].sql, /UPDATE teachers/)
  assert.deepEqual(Array.from(second.calls[1].params), [42, 'GV001', 120000, 'T3', null, null, '2026-12'])
})

test('already applied or ambiguous teacher records cannot apply again', async () => {
  const applied = clientWithTeachers([])
  await assert.rejects(application.applyApprovedSalaryDeal(applied, { ...deal, salary_applied_at: new Date() }), /đã được áp dụng/)
  assert.equal(applied.calls.length, 0)
  const ambiguous = clientWithTeachers([{ code: 'GV001' }, { code: 'GV002' }])
  await assert.rejects(application.applyApprovedSalaryDeal(ambiguous, deal), /đúng một hồ sơ/)
  assert.equal(ambiguous.calls.length, 1)
})
