import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../lib/lecture-review-export.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const exports = {}
vm.runInNewContext(compiled, {
  exports,
  require(name) {
    assert.ok(['xlsx', 'jszip', '@/lib/format-date'].includes(name), name)
    return {}
  },
})

const { computeTrainingStatus, formatTheoryScore10 } = exports

test('lecture review stays incomplete until four videos, theory and review scores exist', () => {
  const review = { evaluation_score: 110, total_lesson: 4 }
  assert.equal(computeTrainingStatus(review).isCompleted, false)
  assert.ok(computeTrainingStatus(review).missing.includes('Điểm lý thuyết'))
  assert.equal(computeTrainingStatus({ ...review, theory_score: 0 }).isCompleted, true)
  assert.equal(computeTrainingStatus({ ...review, theory_score: 8, total_lesson: 3 }).isCompleted, false)
  assert.equal(computeTrainingStatus({ total_lesson: 4, theory_score: 8 }).isCompleted, false)
})

test('unattempted theory is blank while a graded zero is a real score', () => {
  assert.equal(formatTheoryScore10(null), null)
  assert.equal(formatTheoryScore10(undefined), null)
  assert.equal(formatTheoryScore10(0), 0)
})
