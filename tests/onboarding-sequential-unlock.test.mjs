import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadOnboardingModule() {
  const source = fs.readFileSync(new URL('../lib/onboarding-theory-exam.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      if (name === '@/lib/training-assignment-grading') return { gradeTrainingAssignment: () => ({}) }
      throw new Error(`Unexpected dep: ${name}`)
    },
  })
  return exports
}

const { applySequentialOnboardingProgress } = loadOnboardingModule()

const baseFour = [1, 2, 3, 4].map((n) => ({
  id: 100 + n,
  lessonNumber: n,
  title: `Lesson ${n}`,
  completedAt: null,
  watchedComplete: false,
}))

test('total_lesson = 0 unlocks only lesson 1 and keeps exam locked', () => {
  const res = applySequentialOnboardingProgress(baseFour, 0)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [false, false, false, false])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, false, false, false])
  assert.equal(res.unlocked, false)
})

test('total_lesson = 1 completes lesson 1 and unlocks lesson 2', () => {
  const res = applySequentialOnboardingProgress(baseFour, 1)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [true, false, false, false])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, true, false, false])
  assert.equal(res.unlocked, false)
})

test('total_lesson = 2 completes lessons 1..2 and unlocks lesson 3', () => {
  const res = applySequentialOnboardingProgress(baseFour, 2)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [true, true, false, false])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, true, true, false])
  assert.equal(res.unlocked, false)
})

test('total_lesson = 3 completes lessons 1..3 and unlocks lesson 4', () => {
  const res = applySequentialOnboardingProgress(baseFour, 3)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [true, true, true, false])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, true, true, true])
  assert.equal(res.unlocked, false)
})

test('total_lesson = 4 unlocks all 4 lessons without lock and unlocks theory exam', () => {
  const res = applySequentialOnboardingProgress(baseFour, 4)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [true, true, true, true])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, true, true, true])
  assert.equal(res.unlocked, true)
})

test('watching lesson 3 when total_lesson = 2 advances unlock to lesson 4', () => {
  const withWatched3 = baseFour.map((l) => (l.lessonNumber === 3 ? { ...l, watchedComplete: true } : l))
  const res = applySequentialOnboardingProgress(withWatched3, 2)
  assert.deepEqual(Array.from(res.lessons, (l) => l.complete), [true, true, true, false])
  assert.deepEqual(Array.from(res.lessons, (l) => l.accessible), [true, true, true, true])
  assert.equal(res.unlocked, false)
})
