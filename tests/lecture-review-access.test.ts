import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canAccessLectureReviewApplication,
  canDeleteLectureReviewApplication,
  getLectureReviewVisibilityScope,
  type LectureReviewVisibilitySubject,
} from '../lib/lecture-review-visibility.ts'

function makeAccess(
  overrides: Partial<LectureReviewVisibilitySubject> = {},
): LectureReviewVisibilitySubject {
  return {
    appUserId: 100,
    email: 'user@mindx.com.vn',
    leaderCode: null,
    isSuperAdmin: false,
    assignedReviewer: null,
    ...overrides,
  }
}

test('Super Admin sees all lecture review applications even if reviewer or leader fields match', () => {
  const superAdmin = makeAccess({
    isSuperAdmin: true,
    isSystemAdmin: true,
    assignedReviewer: 'Thầy Hoàng Việt Hùng',
    leaderCode: 'LDR01',
    canDelete: true,
  })

  assert.equal(getLectureReviewVisibilityScope(superAdmin), 'all')
  assert.equal(
    canAccessLectureReviewApplication(superAdmin, {
      reviewer_name: 'Thầy Cao Quang Sơn',
      manager_leader_code: 'LDR99',
      registered_by_email: 'other@mindx.com.vn',
      registered_by_user_id: 999,
    }),
    true,
  )
})

test('Examiner (Ban giám khảo) only sees applications assigned to their reviewer account', () => {
  const reviewer = makeAccess({
    email: 'hunghv@mindx.com.vn',
    displayName: 'Thầy Hoàng Việt Hùng',
    assignedReviewer: 'Thầy Hoàng Việt Hùng',
    leaderCode: 'LDR01',
  })

  assert.equal(getLectureReviewVisibilityScope(reviewer), 'reviewer')
  assert.equal(
    canAccessLectureReviewApplication(reviewer, {
      reviewer_name: 'Thầy Hoàng Việt Hùng',
      manager_leader_code: 'LDR99',
      registered_by_email: 'other@mindx.com.vn',
    }),
    true,
  )
  assert.equal(
    canAccessLectureReviewApplication(reviewer, {
      reviewer_name: 'Thầy Cao Quang Sơn',
      manager_leader_code: 'LDR01',
      registered_by_email: 'hunghv@mindx.com.vn',
    }),
    false,
  )
})

test('Leader/TE only sees applications where manager_leader_code matches their leaderCode', () => {
  const leader = makeAccess({
    appUserId: 42,
    email: 'leader.a@mindx.com.vn',
    displayName: 'Leader A',
    leaderCode: 'LDR_A',
  })

  assert.equal(getLectureReviewVisibilityScope(leader), 'leader')

  // Matches manager_leader_code
  assert.equal(
    canAccessLectureReviewApplication(leader, {
      reviewer_name: 'Thầy Hoàng Việt Hùng',
      manager_leader_code: 'ldr_a',
      registered_by_email: 'someone@mindx.com.vn',
      registered_by_user_id: 999,
    }),
    true,
  )

  // Different manager_leader_code even if registered_by_email / user_id matches
  assert.equal(
    canAccessLectureReviewApplication(leader, {
      reviewer_name: 'Thầy Cao Quang Sơn',
      manager_leader_code: 'LDR_B',
      registered_by_email: 'leader.a@mindx.com.vn',
      registered_by_user_id: 42,
    }),
    false,
  )

  // Belongs to another Leader/TE
  assert.equal(
    canAccessLectureReviewApplication(leader, {
      reviewer_name: 'Thầy Hoàng Việt Hùng',
      manager_leader_code: 'LDR_B',
      registered_by_email: 'leader.b@mindx.com.vn',
      registered_by_user_id: 77,
    }),
    false,
  )
})

test('Only creator or Super Admin can delete a lecture review application', () => {
  const superAdmin = makeAccess({
    appUserId: 1,
    email: 'super@mindx.com.vn',
    isSuperAdmin: true,
  })
  const creator = makeAccess({
    appUserId: 42,
    email: 'creator@mindx.com.vn',
    leaderCode: 'LDR_A',
  })
  const otherLeader = makeAccess({
    appUserId: 99,
    email: 'other@mindx.com.vn',
    leaderCode: 'LDR_A',
  })

  const row = {
    reviewer_name: 'Thầy Hoàng Việt Hùng',
    manager_leader_code: 'LDR_A',
    registered_by_email: 'creator@mindx.com.vn',
    registered_by_user_id: 42,
  }

  assert.equal(canDeleteLectureReviewApplication(superAdmin, row), true)
  assert.equal(canDeleteLectureReviewApplication(creator, row), true)
  assert.equal(
    canDeleteLectureReviewApplication(
      makeAccess({ appUserId: 42, email: 'changed@mindx.com.vn' }),
      row,
    ),
    true,
  )
  assert.equal(canDeleteLectureReviewApplication(otherLeader, row), false)
})
