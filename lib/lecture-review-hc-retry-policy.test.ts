import assert from 'node:assert/strict'
import test from 'node:test'
import { canRetryLectureReviewHcEmail } from './lecture-review-hc-retry-policy.ts'

const base = { email_type: 'lecture_review_hc_invitation', status: 'skipped' }

test('allows skipped HC invitations and definite authentication failures', () => {
  assert.equal(canRetryLectureReviewHcEmail(base), true)
  assert.equal(canRetryLectureReviewHcEmail({ ...base, status: 'failed', error_code: 'EAUTH' }), true)
})

test('blocks sent, uncertain, other types, and already recovered attempts', () => {
  assert.equal(canRetryLectureReviewHcEmail({ ...base, status: 'sent' }), false)
  assert.equal(canRetryLectureReviewHcEmail({ ...base, status: 'failed', error_code: 'ETIMEDOUT' }), false)
  assert.equal(canRetryLectureReviewHcEmail({ ...base, email_type: 'leave_request_submitted' }), false)
  assert.equal(canRetryLectureReviewHcEmail({ ...base, metadata: { recoveredAt: 'now' } }), false)
  assert.equal(canRetryLectureReviewHcEmail({ ...base, metadata: { recoveryClaimedAt: 'now' } }), false)
})
