import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadBannerModule() {
  const source = fs.readFileSync(new URL('../lib/onboarding-ta-banner.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require: (name) => { throw new Error(`Unexpected dep: ${name}`) } })
  return exports
}

const {
  DEFAULT_TA_ONBOARDING_BANNER_CUTOFF_AT,
  hasTaRole,
  parseCalendarDateYmd,
  isNewTaAccountSinceCutoff,
  resolveTaBannerPayload,
} = loadBannerModule()

const CUTOFF = '2026-12-11T10:46:00+07:00'

test('hasTaRole detects TA tokens accurately without false positives', () => {
  assert.equal(hasTaRole(['TA']), true)
  assert.equal(hasTaRole(['teacher', 'TA - Coding']), true)
  assert.equal(hasTaRole(['TA/TE']), true)
  assert.equal(hasTaRole(['teacher', 'Staff', 'Data Analyst']), false)
  assert.equal(hasTaRole([]), false)
})

test('parseCalendarDateYmd parses Vietnamese and ISO calendar dates', () => {
  assert.equal(parseCalendarDateYmd('2026-12-11'), '2026-12-11')
  assert.equal(parseCalendarDateYmd('2026-12-11T04:00:00Z'), '2026-12-11')
  assert.equal(parseCalendarDateYmd('11/12/2026'), '2026-12-11')
  assert.equal(parseCalendarDateYmd('5/12/2026'), '2026-12-05')
  assert.equal(parseCalendarDateYmd('10-12-2026'), '2026-12-10')
  assert.equal(parseCalendarDateYmd(''), null)
  assert.equal(parseCalendarDateYmd('invalid'), null)
})

test('isNewTaAccountSinceCutoff excludes accounts created before cutoff and includes new accounts', () => {
  assert.equal(DEFAULT_TA_ONBOARDING_BANNER_CUTOFF_AT, CUTOFF)

  // Pre-existing teacher created before cutoff
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: '2026-12-10T08:00:00.000Z',
      hasAppUserRow: false,
      cutoffIso: CUTOFF,
    }),
    false,
  )

  // Pre-existing app_users row created earlier the same morning (09:00+07 = 02:00Z < 03:46Z)
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: false,
      hasAppUserRow: true,
      appUserCreatedAtUtc: '2026-12-11T02:00:00.000Z',
      cutoffIso: CUTOFF,
    }),
    false,
  )

  // Teacher row inserted today, but app_users row existed earlier -> pre-existing account
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: '2026-12-11T05:00:00.000Z',
      hasAppUserRow: true,
      appUserCreatedAtUtc: '2026-12-09T05:00:00.000Z',
      cutoffIso: CUTOFF,
    }),
    false,
  )

  // Old teacher lazily synced on first login after cutoff (joined_date before 2026-12-11)
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: '2026-12-12T04:00:00.000Z',
      hasAppUserRow: false,
      teacherJoinedDate: '10/12/2026',
      cutoffIso: CUTOFF,
    }),
    false,
  )

  // Newly created teacher promoted after cutoff (no joined_date yet)
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: '2026-12-11T04:00:00.000Z', // 11:00+07
      hasAppUserRow: false,
      teacherJoinedDate: null,
      cutoffIso: CUTOFF,
    }),
    true,
  )

  // Newly created teacher with joined_date on/after cutoff date
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: '2026-12-11T04:00:00.000Z',
      hasAppUserRow: true,
      appUserCreatedAtUtc: '2026-12-11T03:50:00.000Z',
      teacherJoinedDate: '11/12/2026',
      cutoffIso: CUTOFF,
    }),
    true,
  )

  // Legacy row missing created_at -> false
  assert.equal(
    isNewTaAccountSinceCutoff({
      hasTeacherRow: true,
      teacherCreatedAtUtc: null,
      hasAppUserRow: false,
      cutoffIso: CUTOFF,
    }),
    false,
  )
})

const makeLessons = (completedCount) =>
  [1, 2, 3, 4].map((n) => ({
    id: 100 + n,
    lessonNumber: n,
    title: `Bài ${n}`,
    complete: n <= completedCount,
    accessible: n <= completedCount + 1,
    completedAt: n <= completedCount ? '2026-12-11T05:00:00.000Z' : null,
  }))

test('resolveTaBannerPayload routes directly to next video, then exam, and hides once completed or ineligible', () => {
  // Non-TA new account -> hidden
  const nonTa = resolveTaBannerPayload({
    isTA: false,
    isNewAccount: true,
    lessons: makeLessons(0),
    unlocked: false,
    examStatus: 'not_started',
    nextVideo: null,
  })
  assert.equal(nonTa.showBanner, false)

  // Existing TA account -> hidden
  const oldTa = resolveTaBannerPayload({
    isTA: true,
    isNewAccount: false,
    lessons: makeLessons(0),
    unlocked: false,
    examStatus: 'not_started',
    nextVideo: null,
  })
  assert.equal(oldTa.showBanner, false)

  // New TA with 2/4 videos completed -> directs straight to Lesson 3 video
  const midVideo = resolveTaBannerPayload({
    isTA: true,
    isNewAccount: true,
    lessons: makeLessons(2),
    unlocked: false,
    examStatus: 'not_started',
    nextVideo: {
      id: 103,
      title: 'Phương thức xử lý tình huống',
      video_link: 'https://cdn.example.com/v3.mp4',
      lesson_number: 3,
      duration_minutes: 26,
      duration_seconds: 1560,
    },
  })
  assert.equal(midVideo.showBanner, true)
  assert.equal(midVideo.completedVideos, 2)
  assert.equal(midVideo.target.kind, 'video')
  assert.equal(midVideo.target.lessonNumber, 3)
  assert.equal(midVideo.target.href, '/user/dao-tao-dau-vao/lesson?id=103')
  assert.equal(midVideo.target.video.id, 103)

  // New TA watched 4/4 videos, exam not started -> directs straight to exam tab
  const examPending = resolveTaBannerPayload({
    isTA: true,
    isNewAccount: true,
    lessons: makeLessons(4),
    unlocked: true,
    examStatus: 'not_started',
    nextVideo: null,
    examTitle: 'Kiểm tra lý thuyết sư phạm',
  })
  assert.equal(examPending.showBanner, true)
  assert.equal(examPending.completedVideos, 4)
  assert.equal(examPending.videosCompleted, true)
  assert.equal(examPending.examCompleted, false)
  assert.equal(examPending.target.kind, 'exam')
  assert.equal(examPending.target.href, '/user/dao-tao-dau-vao?tab=exam')

  // New TA watched 4/4 videos, exam in progress -> still shows banner directing to exam tab
  const examInProgress = resolveTaBannerPayload({
    isTA: true,
    isNewAccount: true,
    lessons: makeLessons(4),
    unlocked: true,
    examStatus: 'in_progress',
    nextVideo: null,
  })
  assert.equal(examInProgress.showBanner, true)
  assert.equal(examInProgress.examStatus, 'in_progress')
  assert.equal(examInProgress.target.kind, 'exam')

  // New TA completed 4/4 videos AND graded theory exam -> hidden!
  const allDone = resolveTaBannerPayload({
    isTA: true,
    isNewAccount: true,
    lessons: makeLessons(4),
    unlocked: true,
    examStatus: 'graded',
    nextVideo: null,
  })
  assert.equal(allDone.showBanner, false)
  assert.equal(allDone.completed, true)
  assert.equal(allDone.target, null)
})
