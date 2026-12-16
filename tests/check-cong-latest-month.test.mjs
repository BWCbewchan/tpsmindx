import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const source = fs.readFileSync(new URL('../lib/check-cong-service.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

function serviceWithMonths(months) {
  const exports = {}
  const missingFile = Object.assign(new Error('fixture has no legacy CSV'), { code: 'ENOENT' })
  vm.runInNewContext(compiled, {
    exports,
    Buffer,
    console,
    global: {},
    process: { cwd: () => process.cwd(), env: {} },
    require: (name) => {
      if (name === 'fs') return { promises: { stat: async () => { throw missingFile } } }
      if (name === '@/lib/db') return { __esModule: true, default: {
        query: async () => ({ rows: months.map((period_month, index) => ({ id: index + 1, period_month })) }),
      } }
      if (name === '@/lib/supabase-s3') return {}
      if (name === '@/lib/salary-rank-table') return { SALARY_RANK_TABLE: [], parseSalaryRate: () => null, salaryRankForRate: () => null }
      return require(name)
    },
  })
  return exports
}

test('latest payroll month follows active imports, while explicit month and all remain selectable', async () => {
  const service = serviceWithMonths(['2026-10', '2026-11', '2026-07'])
  assert.deepEqual(Array.from(await service.getAvailableCheckCongMonths()), ['2026-11', '2026-10', '2026-07'])
  assert.equal(await service.resolveCheckCongMonth('latest'), '2026-11')
  assert.equal(await service.resolveCheckCongMonth('2026-10'), '2026-10')
  assert.equal(await service.resolveCheckCongMonth('all'), 'all')
})
