export const LECTURE_REVIEW_HC_EMAIL_TYPE = 'lecture_review_hc_invitation'

type RetryLog = {
  email_type: string
  status: string
  error_code?: string | null
  metadata?: Record<string, unknown> | null
}

/** Only retry attempts that certainly stopped before SMTP accepted the mail. */
export function canRetryLectureReviewHcEmail(log: RetryLog): boolean {
  if (log.email_type !== LECTURE_REVIEW_HC_EMAIL_TYPE) return false
  if (log.metadata?.recoveredAt || log.metadata?.recoveryClaimedAt) return false
  return log.status === 'skipped' || (log.status === 'failed' && log.error_code === 'EAUTH')
}
