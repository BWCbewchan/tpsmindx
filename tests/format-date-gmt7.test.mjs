import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(
  new URL('../lib/format-date.ts', import.meta.url),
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

test('TPS datetime-local values are interpreted as Vietnam wall time', () => {
  assert.equal(
    exports.dateTimeLocalGMT7ToIso('2026-12-01T04:10'),
    '2026-11-30T21:10:00.000Z',
  )
  assert.equal(
    exports.dateTimeLocalGMT7ToIso('2026-12-02T09:00'),
    '2026-12-02T02:00:00.000Z',
  )
})

test('TPS GMT+7 conversion round-trips and rejects invalid local dates', () => {
  const iso = exports.dateTimeLocalGMT7ToIso('2026-12-02T09:00')
  assert.equal(exports.toDateTimeLocalGMT7(iso), '2026-12-02T09:00')
  assert.equal(exports.dateTimeLocalGMT7ToIso('2026-02-31T09:00'), null)
  assert.equal(exports.dateTimeLocalGMT7ToIso('not-a-date'), null)
})
