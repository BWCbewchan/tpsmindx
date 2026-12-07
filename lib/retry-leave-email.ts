import pool from '@/lib/db'
import { sendMail } from '@/app/api/emails/transporter'
import { sendLeaveRequestSubmittedEmail } from '@/lib/leave-request-emails'
import { canSafelyFailoverEmail } from '@/lib/email-delivery-policy'

const addresses = (value?: string | string[]) =>
  [value ?? []].flat().map(address => address.trim().toLowerCase()).sort().join(';')

export async function retryLeaveEmail(id: number, actor: string, senderAccountId?: number) {
  const { rows: [log] } = await pool.query(`
    SELECT * FROM email_delivery_logs WHERE id=$1 AND email_type='leave_request_submitted'
      AND (status='skipped' OR (status='failed' AND (error_code='EAUTH' OR response_code BETWEEN 400 AND 599)))
  `, [id])
  const requestId = log?.metadata?.requestId
  if (!requestId || !log.to_recipients?.length) throw new Error('Thiếu đơn gốc hoặc chưa rõ kết quả gửi.')
  const { rows: [request] } = await pool.query(
    'SELECT *, leave_date::text AS leave_date FROM leave_requests WHERE id=$1', [requestId],
  )
  if (!request || !String(request.status).startsWith('pending')) {
    throw new Error('Đơn đã xử lý hoặc không còn chờ duyệt.')
  }
  // All attempts for the same request claim the same row, including retries from other tabs.
  const { rows: [claim] } = await pool.query(`
    UPDATE email_delivery_logs SET metadata=metadata || jsonb_build_object('recoveryClaimedAt',now())
    WHERE id=(SELECT min(id) FROM email_delivery_logs
      WHERE email_type=$1 AND metadata->>'requestId'=$2)
      AND NOT (metadata ? 'recoveryClaimedAt' OR metadata ? 'recoveredAt')
      AND NOT EXISTS (SELECT 1 FROM email_delivery_logs WHERE email_type=$1 AND metadata->>'requestId'=$2
        AND (status='sent' OR metadata ? 'recoveryClaimedAt' OR metadata ? 'recoveredAt'
          OR (status='failed' AND NOT coalesce(error_code='EAUTH' OR response_code BETWEEN 400 AND 599,false))))
    RETURNING id`, [log.email_type, String(requestId)])
  if (!claim) throw new Error('Đơn đã gửi hoặc có lần gửi cần đối soát. Kiểm tra nhật ký trước khi thử lại.')

  let safeToRetry = true
  try {
    const result = await sendLeaveRequestSubmittedEmail({
      ...request, request_id: String(requestId), teacher_email: request.email,
      campus_bu_email: log.to_recipients[0], email_subject: log.subject,
    }, { retryOf: id, retriedBy: actor }, async payload => {
      if (addresses(payload.to) !== addresses(log.to_recipients) ||
          addresses(payload.cc) !== addresses(log.cc_recipients)) {
        throw new Error('Danh sách người nhận đã thay đổi.')
      }
      safeToRetry = false
      try {
        const delivery = await sendMail({ ...payload, senderAccountId })
        safeToRetry = !delivery.sent
        return delivery
      } catch (error) {
        const code = (error as { code?: string })?.code
        safeToRetry = canSafelyFailoverEmail(error) ||
          ['EMAIL_CREDENTIAL_UNAVAILABLE', 'EMAIL_NO_BACKUP', 'GMAIL_NOT_CONFIGURED'].includes(code ?? '')
        throw error
      }
    })
    if (!result.sent) throw new Error(result.warning || result.error || 'Chưa gửi được email.')
    await pool.query(`UPDATE email_delivery_logs
      SET metadata=(metadata - 'recoveryClaimedAt') || jsonb_build_object('recoveredAt',now(),
        'recoveryMessageId',$3::text,'recoveryWarning',$4::text)
      WHERE email_type=$1 AND metadata->>'requestId'=$2 AND status<>'sent'`,
    [log.email_type, String(requestId), result.messageId, result.warning ?? null])
    return result
  } finally {
    if (safeToRetry) await pool.query(
      "UPDATE email_delivery_logs SET metadata=metadata - 'recoveryClaimedAt' WHERE id=$1", [claim.id],
    )
  }
}
