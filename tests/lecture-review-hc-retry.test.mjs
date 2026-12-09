import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function load(file, dependencies) {
  const exports = {}
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(code, { exports, require: name => {
    assert.ok(name in dependencies, `Unexpected import ${name}`)
    return dependencies[name]
  } })
  return exports
}

const policy = load('lib/lecture-review-hc-retry-policy.ts', {})
const log = {
  id: 1265,
  email_type: policy.LECTURE_REVIEW_HC_EMAIL_TYPE,
  status: 'skipped',
  error_code: 'UNKNOWN',
  to_recipients: ['hc@example.test'],
  cc_recipients: [],
  subject: '[TPS] Mời tham gia duyệt giảng - Ứng viên A - Ngày duyệt 10/12/2026',
  metadata: { applicationId: '173', reviewDate: '2026-12-10', reviewTime: '19:00' },
  created_at: new Date('2026-12-09T10:06:09Z'),
}
const application = {
  id: 173, candidate_name: 'Ứng viên A', lms_code: 'candidate-a',
  review_date: '2026-12-10', review_time: '19:00', teaching_block: 'art',
  center_id: 48, center_name: 'HCM - Test', center_region: 'HCM', room_name: 'Phòng 2',
  manager_leader_name: 'Quản lý', reviewer_name: 'Giám khảo',
  registered_by_name: 'Người đăng ký', registered_by_email: 'admin@example.test',
}

function harness({ claim = true, row = log } = {}) {
  const queries = []
  const sends = []
  const db = { query: async (sql, values) => {
    queries.push({ sql, values })
    if (sql.includes('FROM email_delivery_logs WHERE id = $1')) return { rows: [row] }
    if (sql.includes('FROM lecture_review_applications app')) return { rows: [application] }
    if (sql.includes('UPDATE email_delivery_logs target')) return { rows: claim ? [{ id: 1265 }] : [] }
    if (sql.includes('UPDATE email_delivery_logs')) return { rows: [], rowCount: 1 }
    throw new Error(`Unexpected SQL: ${sql}`)
  } }
  const api = load('lib/retry-lecture-review-hc-email.ts', {
    '@/lib/db': { default: db },
    '@/lib/email-accounts': { getActiveEmailSenderAccountByDisplayName: async () => ({ id: 1 }) },
    '@/lib/lecture-review-hc-emails': {
      LECTURE_REVIEW_SENDER_DISPLAY_NAME: 'TPS Teaching | Thư Mời Duyệt Giảng',
      sendLectureReviewHcInvitation: async (...args) => {
        sends.push(args)
        return { sent: true, messageId: 'mock-id' }
      },
    },
    '@/lib/lecture-review-hc-routing': {
      resolveLectureReviewHcArea: () => 'hcm',
      getLectureReviewHcRecipient: () => ({ email: 'hc@example.test' }),
    },
    '@/lib/lecture-review-hc-retry-policy': policy,
  })
  return { api, queries, sends }
}

test('rebuilds a skipped HC invitation and records its recovery', async () => {
  const h = harness()
  const result = await h.api.retryLectureReviewHcEmail(1265, 'admin@example.test')
  assert.equal(result.sent, true)
  assert.equal(h.sends.length, 1)
  assert.equal(h.sends[0][0].applicationId, 173)
  assert.equal(h.sends[0][1].retryOf, 1265)
  assert.ok(h.queries.some(query => query.sql.includes("'recoveredAt'")))
})

test('does not send if another tab already claimed the application', async () => {
  const h = harness({ claim: false })
  await assert.rejects(h.api.retryLectureReviewHcEmail(1265, 'admin@example.test'), /cần đối soát/)
  assert.equal(h.sends.length, 0)
})

test('does not retry an uncertain SMTP failure', async () => {
  const h = harness({ row: { ...log, status: 'failed', error_code: 'ETIMEDOUT' } })
  await assert.rejects(h.api.retryLectureReviewHcEmail(1265, 'admin@example.test'), /cần đối soát/)
  assert.equal(h.sends.length, 0)
})
