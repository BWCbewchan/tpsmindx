import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { sendMail, type MailSendResult } from '@/app/api/emails/transporter'
import { getActiveEmailSenderAccountByEmail } from '@/lib/email-accounts'
import { canSafelyFailoverEmail } from '@/lib/email-delivery-policy'
import { CANDIDATE_EMAIL_TYPES, candidateEmailRecipients, CandidateValidationError, isDateOnly, isWebUrl, type CandidateEmailType, type NewCandidate } from '@/lib/new-candidates'
import { CANDIDATE_EMAIL_SENDER, CANDIDATE_EMAIL_TEMPLATES, candidateEmailPreviewHtml } from '@/lib/new-candidate-email-templates'
import { CANDIDATE_SELECT, readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

export const dynamic = 'force-dynamic'
type Context = { params: Promise<{ id: string }> }

async function emailContext(request: NextRequest, context: Context) {
  const access = await requireRecruitmentAccess(request)
  if (!access.ok) return access
  if (!access.canManage) return { ok: false as const, response: NextResponse.json({ error: 'Chỉ HR và Super Admin được gửi email.' }, { status: 403 }) }
  const { id } = await context.params
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) throw new CandidateValidationError('Mã hồ sơ không hợp lệ.')
  const result = await pool.query(`${CANDIDATE_SELECT} WHERE n.id = $1`, [id])
  if (!result.rows[0]) return { ok: false as const, response: NextResponse.json({ error: 'Không tìm thấy ứng viên.' }, { status: 404 }) }
  return { ...access, candidate: result.rows[0] as NewCandidate }
}

async function prepare(candidate: NewCandidate, type: CandidateEmailType) {
  if (!CANDIDATE_EMAIL_TYPES.some(item => item.value === type)) throw new CandidateValidationError('Loại email không hợp lệ.')
  let error = ''
  let recipients: string[] = []
  try { recipients = candidateEmailRecipients(candidate, type) } catch (e) { error = (e as Error).message }
  if (type === 'interview' && (!candidate.interview_scheduled || !isDateOnly(candidate.interview_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.interview_time) || !isWebUrl(candidate.meet_url))) error = 'Vui lòng chọn Hẹn PV và bổ sung ngày, giờ, link Meet hợp lệ trước khi gửi.'
  if (type === 'pass' && !candidate.passed) error = 'Vui lòng đánh dấu Pass trước khi gửi kết quả.'
  if (type === 'fail' && !candidate.failed) error = 'Vui lòng đánh dấu Fail trước khi gửi kết quả.'
  const template = CANDIDATE_EMAIL_TEMPLATES[type]
  const content = template?.(candidate)
  const templateReady = Boolean(content?.subject.trim() && content?.html.trim())
  return { recipients, error, templateReady, content, ready: !error && templateReady }
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const access = await emailContext(request, context)
    if (!access.ok) return access.response
    const type = (request.nextUrl.searchParams.get('type') || 'interview') as CandidateEmailType
    const prepared = await prepare(access.candidate, type)
    return NextResponse.json({ ...prepared,
      content: prepared.content ? { ...prepared.content, html: candidateEmailPreviewHtml(prepared.content.html) } : undefined,
      type, sender: CANDIDATE_EMAIL_SENDER, version: access.candidate.version,
      message: prepared.templateReady ? '' : 'Nội dung email đang chờ cập nhật.',
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return recruitmentError(error) }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const access = await emailContext(request, context)
    if (!access.ok) return access.response
    const body = await readCandidateBody(request)
    if (Object.keys(body).some(key => !['type', 'version', 'requestId'].includes(key))) throw new CandidateValidationError('Không được thay đổi người nhận hoặc nội dung từ trình duyệt.')
    const type = body.type as CandidateEmailType
    if (body.version !== access.candidate.version) return NextResponse.json({ error: 'Hồ sơ đã thay đổi. Vui lòng mở lại hộp gửi email.' }, { status: 409 })
    if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) throw new CandidateValidationError('Mã yêu cầu gửi không hợp lệ.')
    const prepared = await prepare(access.candidate, type)
    if (!prepared.ready || !prepared.content) return NextResponse.json({ error: prepared.error || 'Nội dung email đang chờ cập nhật.' }, { status: 409 })
    // Resolve credentials before claiming a send, so configuration failures remain retryable.
    try {
      const account = await getActiveEmailSenderAccountByEmail(CANDIDATE_EMAIL_SENDER.email)
      if (!account) return NextResponse.json({ error: 'Vui lòng bật và cấu hình tài khoản TPS HR Teaching — hr-teaching@mindx.edu.vn trong Giám sát Email.' }, { status: 409 })
    } catch {
      return NextResponse.json({ error: 'Chưa đọc được cấu hình tài khoản hr-teaching@mindx.edu.vn. Vui lòng kiểm tra mật khẩu và cấu hình gửi mail trong Giám sát Email.' }, { status: 409 })
    }
    const claim = await pool.query(`INSERT INTO hr_candidate_email_sends (id, candidate_id, email_type, candidate_version, requested_by_email)
      SELECT $1, id, $3, version, $5 FROM hr_new_candidates WHERE id = $2 AND version = $4
      ON CONFLICT DO NOTHING RETURNING id`, [body.requestId, access.candidate.id, type, body.version, access.sessionEmail])
    if (!claim.rowCount) return NextResponse.json({ error: 'Email đã được gửi/đang xử lý cho phiên bản này, hoặc hồ sơ vừa thay đổi. Hãy tải lại và kiểm tra lịch sử email.' }, { status: 409 })
    let result: MailSendResult
    try {
      result = await sendMail({ to: prepared.recipients, ...prepared.content,
        senderAccountEmail: CANDIDATE_EMAIL_SENDER.email, logoVariant: 'tech-ai',
        emailType: `candidate_${type}`, source: '/api/hr/new-candidates',
        metadata: { candidateId: access.candidate.id, candidateVersion: body.version, requestId: body.requestId, requestedBy: access.sessionEmail },
      })
    } catch (error) {
      // Only release a claim when SMTP definitely did not accept the message.
      // Unknown delivery outcomes stay locked; the shared transport logs provider details.
      const safeToRetry = canSafelyFailoverEmail(error)
      if (safeToRetry) await pool.query("UPDATE hr_candidate_email_sends SET status = 'failed', completed_at = NOW() WHERE id = $1", [body.requestId])
      return NextResponse.json({ error: safeToRetry
        ? 'Chưa gửi được email từ hr-teaching@mindx.edu.vn. Vui lòng kiểm tra Giám sát Email rồi thử lại.'
        : 'Chưa xác định được kết quả gửi. Vui lòng kiểm tra Giám sát Email trước khi gửi lại để tránh trùng thư.' }, { status: 502 })
    }
    await pool.query(`UPDATE hr_candidate_email_sends SET status = $2, message_id = $3, completed_at = NOW() WHERE id = $1`, [body.requestId, result.sent ? 'sent' : 'failed', result.messageId || null])
    if (!result.sent) return NextResponse.json({ error: 'Chưa gửi được email từ hr-teaching@mindx.edu.vn. Vui lòng kiểm tra cấu hình trong Giám sát Email.' }, { status: 502 })
    return NextResponse.json({ sent: true })
  } catch (error) { return recruitmentError(error) }
}
