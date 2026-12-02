import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../lib/check-cong-review-access.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText

function harness(centers, access = { found: true, isActive: true }) {
  const exports = {}
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (name === '@/lib/app-user-access') return { resolveAppUserAccessForEmail: async () => access }
      if (name === '@/lib/db') return { default: { query: async () => ({ rows: centers }) } }
      throw new Error(`Unexpected import: ${name}`)
    },
  })
  return exports
}

test('TC in HCM 4 can review LBB but no unrelated centre', async () => {
  const api = harness([{ short_code: '414LBB' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.equal(scope.canReview, true)
  assert.equal(scope.canViewAll, false)
  assert.ok(scope.centreNames.includes('414lbb'))
  assert.ok(!scope.centreNames.includes('02sh'))
})

test('manager without an active reviewer assignment has no feedback scope', async () => {
  const api = harness([])
  const scope = await api.getCheckCongReviewScope('manager@example.test', 'manager')
  assert.equal(scope.canReview, false)
})

test('Ocean Park LMS code follows the assigned centre', async () => {
  const api = harness([{ short_code: 'Oceanpark1' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('oceanpark1'))
})

test('Vinhomes Riverside reviewer sees its payroll code and typo alias', async () => {
  const api = harness([{ short_code: 'HN-VHRS' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('hn-vhrs'))
  assert.ok(scope.centreNames.includes('hn-vhsr'))
  assert.ok(!scope.centreNames.includes('25lb'))
})

test('Long Bien LMS code cannot expose Vinhomes Riverside payroll feedback', async () => {
  const api = harness([{ short_code: '25LB' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('25lb'))
  assert.ok(!scope.centreNames.includes('hn-vhrs'))
  assert.ok(!scope.centreNames.includes('hn-vhsr'))
})

test('historical 3 Thang 2 payroll code follows the assigned centre', async () => {
  const api = harness([{ short_code: '6183/2' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('1564367'))
  assert.ok(!scope.centreNames.includes('hn-vhrs'))
})

test('inactive reviewer cannot access an otherwise assigned centre', async () => {
  const api = harness([{ short_code: '414LBB' }], { found: true, isActive: false })
  const scope = await api.getCheckCongReviewScope('inactive@example.test', 'manager')
  assert.equal(scope.canReview, false)
})
