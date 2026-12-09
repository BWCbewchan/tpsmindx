import pool from '@/lib/db'
import { getActiveEmailSenderAccountByDisplayName } from '@/lib/email-accounts'
import {
  LECTURE_REVIEW_SENDER_DISPLAY_NAME,
  sendLectureReviewHcInvitation,
} from '@/lib/lecture-review-hc-emails'
import {
  getLectureReviewHcRecipient,
  resolveLectureReviewHcArea,
} from '@/lib/lecture-review-hc-routing'
import {
  canRetryLectureReviewHcEmail,
  LECTURE_REVIEW_HC_EMAIL_TYPE,
} from '@/lib/lecture-review-hc-retry-policy'

export async function retryLectureReviewHcEmail(logId: number, actor: string) {
  const { rows: [log] } = await pool.query(
    `SELECT id, status, email_type, error_code, to_recipients, cc_recipients,
            subject, metadata, created_at
     FROM email_delivery_logs WHERE id = $1 AND email_type = $2`,
    [logId, LECTURE_REVIEW_HC_EMAIL_TYPE],
  )
  if (!log || !canRetryLectureReviewHcEmail(log)) {
    throw new Error('Lần gửi này đã được xử lý hoặc cần đối soát trước khi gửi lại.')
  }
  const applicationId = Number(log.metadata?.applicationId)
  if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
    throw new Error('Nhật ký thiếu mã phiếu duyệt giảng.')
  }

  const { rows: [application] } = await pool.query(
    `SELECT app.id, app.candidate_name, app.lms_code,
            app.review_date::text AS review_date,
            TO_CHAR(app.review_time, 'HH24:MI') AS review_time,
            app.teaching_block, app.center_id, app.center_name,
            app.room_name, app.manager_leader_name, app.reviewer_name,
            app.registered_by_email,
            COALESCE(NULLIF(TRIM(u.display_name), ''), app.registered_by_email) AS registered_by_name,
            center.region AS center_region
     FROM lecture_review_applications app
     LEFT JOIN centers center ON center.id = app.center_id
     LEFT JOIN app_users u ON u.id = app.registered_by_user_id
     WHERE app.id = $1`,
    [applicationId],
  )
  if (!application) throw new Error('Phiếu duyệt giảng gốc không còn tồn tại.')

  const area = resolveLectureReviewHcArea({
    region: application.center_region,
    name: application.center_name,
  })
  const recipient = getLectureReviewHcRecipient(area).email.trim().toLowerCase()
  const originalRecipients = Array.isArray(log.to_recipients)
    ? log.to_recipients.map((value: string) => value.trim().toLowerCase()) : []
  if (originalRecipients.length !== 1 || originalRecipients[0] !== recipient || log.cc_recipients?.length) {
    throw new Error('Người nhận HC đã thay đổi. Kiểm tra phiếu và nhật ký trước khi gửi lại.')
  }
  const [year, month, day] = String(application.review_date).split('-')
  const expectedSubject = `[TPS] Mời tham gia duyệt giảng - ${application.candidate_name} - Ngày duyệt ${day}/${month}/${year}`
  if (log.subject !== expectedSubject ||
      (log.metadata?.reviewDate && log.metadata.reviewDate !== application.review_date) ||
      (log.metadata?.reviewTime && log.metadata.reviewTime !== application.review_time)) {
    throw new Error('Thông tin phiếu đã thay đổi từ lần gửi lỗi. Kiểm tra phiếu trước khi gửi lại.')
  }

  // Check credentials before claiming the retry, so a missing server key creates no new alert.
  const sender = await getActiveEmailSenderAccountByDisplayName(LECTURE_REVIEW_SENDER_DISPLAY_NAME)
  if (!sender) throw new Error('Tài khoản gửi thư mời duyệt giảng chưa được bật hoặc chưa được cấu hình.')

  // Claim one row shared by every attempt for this application. SMTP must never run twice
  // from two tabs, or after a newer successful/uncertain attempt.
  const { rows: [claim] } = await pool.query(
    `UPDATE email_delivery_logs target
     SET metadata = target.metadata || jsonb_build_object(
       'recoveryClaimedAt', NOW(), 'recoveryClaimedBy', $3::text)
     WHERE target.id = (
       SELECT MIN(id) FROM email_delivery_logs
       WHERE email_type = $1 AND metadata->>'applicationId' = $2
     )
       AND NOT (target.metadata ? 'recoveryClaimedAt' OR target.metadata ? 'recoveredAt')
       AND NOT EXISTS (
         SELECT 1 FROM email_delivery_logs other
         WHERE other.email_type = $1 AND other.metadata->>'applicationId' = $2
           AND (other.metadata ? 'recoveryClaimedAt'
             OR other.metadata ? 'recoveredAt'
             OR (other.created_at >= $4::timestamptz AND
               (other.status = 'sent' OR
                 (other.status = 'failed' AND COALESCE(other.error_code, '') <> 'EAUTH'))))
       )
     RETURNING target.id`,
    [LECTURE_REVIEW_HC_EMAIL_TYPE, String(applicationId), actor, log.created_at],
  )
  if (!claim) {
    throw new Error('Thư đã gửi hoặc có lần gửi cần đối soát. Kiểm tra nhật ký trước khi thử lại.')
  }

  let releaseClaim = false
  try {
    const result = await sendLectureReviewHcInvitation({
      applicationId: application.id,
      candidateName: application.candidate_name,
      lmsCode: application.lms_code,
      reviewDate: application.review_date,
      reviewTime: application.review_time,
      teachingBlock: application.teaching_block,
      centerId: Number(application.center_id),
      centerName: application.center_name,
      roomName: application.room_name,
      centerRegion: application.center_region,
      leaderName: application.manager_leader_name,
      reviewerName: application.reviewer_name,
      registeredByName: application.registered_by_name,
      registeredByEmail: application.registered_by_email,
    }, { action: 'retry', retryOf: logId, retriedBy: actor })

    if (!result.sent) {
      const { rows: [attempt] } = await pool.query(
        `SELECT email_type, status, error_code, metadata FROM email_delivery_logs
         WHERE email_type = $1 AND metadata->>'retryOf' = $2
         ORDER BY id DESC LIMIT 1`,
        [LECTURE_REVIEW_HC_EMAIL_TYPE, String(logId)],
      )
      releaseClaim = Boolean(attempt && canRetryLectureReviewHcEmail(attempt))
      throw new Error(result.warning || result.error || 'Email HC chưa được máy chủ gửi chấp nhận.')
    }

    await pool.query(
      `UPDATE email_delivery_logs
       SET metadata = (metadata - 'recoveryClaimedAt' - 'recoveryClaimedBy') || jsonb_build_object(
         'recoveredAt', NOW(), 'recoveryMessageId', $2::text)
       WHERE id = $1`,
      [logId, result.messageId || null],
    )
    await pool.query(
      `UPDATE email_delivery_logs SET metadata = metadata - 'recoveryClaimedAt' - 'recoveryClaimedBy'
       WHERE id = $1`,
      [claim.id],
    )
    return result
  } finally {
    if (releaseClaim) {
      await pool.query(
        `UPDATE email_delivery_logs SET metadata = metadata - 'recoveryClaimedAt' - 'recoveryClaimedBy'
         WHERE id = $1`,
        [claim.id],
      )
    }
  }
}
