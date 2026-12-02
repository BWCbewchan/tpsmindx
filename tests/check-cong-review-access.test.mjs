import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../lib/check-cong-review-access.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText

function harness(roleCodes, centers) {
  const exports = {}
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (name === '@/lib/app-user-access') return { resolveAppUserAccessForEmail: async () => ({ found: true, isActive: true, userRoles: roleCodes }) }
      if (name === '@/lib/center-access') return { getAccessibleCenters: async () => centers }
      throw new Error(`Unexpected import: ${name}`)
    },
  })
  return exports
}

test('TC in HCM 4 can review LBB but no unrelated centre', async () => {
  const api = harness(['TC'], [{ short_code: '414LBB', full_name: 'HCM - 414 Lũy Bán Bích' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.equal(scope.canReview, true)
  assert.equal(scope.canViewAll, false)
  assert.ok(scope.centreNames.includes('414lbb'))
  assert.ok(!scope.centreNames.includes('02sh'))
})

test('manager without TC/TE/Leader assignment has no feedback scope', async () => {
  const api = harness([], [{ short_code: '414LBB', full_name: 'HCM - 414 Lũy Bán Bích' }])
  const scope = await api.getCheckCongReviewScope('manager@example.test', 'manager')
  assert.equal(scope.canReview, false)
})

test('verified Ocean Park alias follows HN-OP centre assignment', async () => {
  const api = harness(['TC'], [{ short_code: 'HN-OP', full_name: 'Ocean Park' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('oceanpark1'))
})

test('Vinhomes Riverside payroll codes follow 25LB centre assignment', async () => {
  const api = harness(['TC'], [{ short_code: '25LB', full_name: 'Vinhomes Riverside' }])
  const scope = await api.getCheckCongReviewScope('tc@example.test', 'manager')
  assert.ok(scope.centreNames.includes('hn-vhrs'))
  assert.ok(scope.centreNames.includes('hn-vhsr'))
  assert.ok(!scope.centreNames.includes('oceanpark1'))
})
