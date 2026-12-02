export type LectureReviewVisibilityScope = 'all' | 'reviewer' | 'leader'

export type LectureReviewVisibilitySubject = {
  appUserId: number | null
  email: string
  leaderCode: string | null
  isSuperAdmin: boolean
  assignedReviewer: string | null
}

export type LectureReviewApplicationOwnership = {
  reviewer_name?: string | null
  manager_leader_code?: string | null
  registered_by_email?: string | null
  registered_by_user_id?: number | null
}

export function getLectureReviewVisibilityScope(
  access: LectureReviewVisibilitySubject,
): LectureReviewVisibilityScope {
  if (access.isSuperAdmin) return 'all'
  if (access.assignedReviewer) return 'reviewer'
  return 'leader'
}

export function canAccessLectureReviewApplication(
  access: LectureReviewVisibilitySubject,
  row: LectureReviewApplicationOwnership,
): boolean {
  const scope = getLectureReviewVisibilityScope(access)
  if (scope === 'all') return true
  if (scope === 'reviewer') {
    return (
      String(row.reviewer_name || '').trim() ===
      String(access.assignedReviewer || '').trim()
    )
  }

  const rowLeaderCode = String(row.manager_leader_code || '').trim().toLowerCase()
  const userLeaderCode = String(access.leaderCode || '').trim().toLowerCase()
  return Boolean(userLeaderCode && rowLeaderCode && rowLeaderCode === userLeaderCode)
}

export function canDeleteLectureReviewApplication(
  access: LectureReviewVisibilitySubject,
  row: LectureReviewApplicationOwnership,
): boolean {
  if (access.isSuperAdmin) return true

  const rowRegEmail = String(row.registered_by_email || '').trim().toLowerCase()
  if (access.email && rowRegEmail && rowRegEmail === access.email.trim().toLowerCase()) {
    return true
  }

  if (
    access.appUserId != null &&
    row.registered_by_user_id != null &&
    Number(row.registered_by_user_id) === Number(access.appUserId)
  ) {
    return true
  }

  return false
}
