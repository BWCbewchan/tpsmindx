import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import pool from '@/lib/db'
import { sendMail, type MailSendResult } from '@/app/api/emails/transporter'
import { getActiveEmailSenderAccountByEmail } from '@/lib/email-accounts'
import { canSafelyFailoverEmail } from '@/lib/email-delivery-policy'
import { CANDIDATE_EMAIL_TYPES, candidateEmailRecipients, CandidateValidationError, isDateOnly, isEmail, isWebUrl, type CandidateEmailType, type NewCandidate } from '@/lib/new-candidates'
import { CANDIDATE_EMAIL_SENDER, candidateEmailPreviewHtml, type CandidateEmailContent } from '@/lib/new-candidate-email-templates'
import { resolveRecruitmentHrContact } from '@/lib/new-candidate-hr-contacts'
import { readRecruitmentEmailSettings, renderRecruitmentEmail } from '@/lib/new-candidate-email-settings-server'
import { CANDIDATE_SELECT, readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'
import { getRecruitmentReferences } from '@/lib/recruitment-references'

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
  const area = resolveRecruitmentHrContact(candidate)?.area
  const settings = area ? await readRecruitmentEmailSettings(area) : null
  const contact = settings?.contact
  if (type === 'interview') {
    // Resolve the assigned leader again so a changed or deactivated account cannot receive mail.
    const references = await getRecruitmentReferences()
    const interviewer = references.leaders.find(item => item.code === candidate.interviewer_code)
    candidate = { ...candidate, interviewer_name: interviewer?.full_name || '', interviewer_email: interviewer?.email?.trim().toLowerCase() || '' }
  }
  let error = ''
  let recipients: string[] = []
  try { recipients = candidateEmailRecipients(candidate, type) } catch (e) { error = (e as Error).message }
  if (!contact) error = 'Chưa xác định được HR phụ trách khu vực của cơ sở này. Vui lòng cập nhật tag hoặc khu vực cơ sở trước khi gửi.'
  if (type === 'interview' && (!candidate.interview_scheduled || !isDateOnly(candidate.interview_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.interview_time) || !isWebUrl(candidate.meet_url))) error = 'Vui lòng chọn Hẹn PV và bổ sung ngày, giờ, link Meet hợp lệ trước khi gửi.'
  if (type === 'pass' && !candidate.passed) error = 'Vui lòng đánh dấu Pass trước khi gửi kết quả.'
  if (type === 'fail' && !candidate.failed) error = 'Vui lòng đánh dấu Fail trước khi gửi kết quả.'
  const content = settings ? renderRecruitmentEmail(type, candidate, settings) : undefined
  const interviewerContent = type === 'interview' && settings ? renderRecruitmentEmail('interview_leader', candidate, settings) : undefined
  const templateReady = Boolean(content?.subject.trim() && content?.html.trim() && (type !== 'interview' || (interviewerContent?.subject.trim() && interviewerContent.html.trim())))
  const hrCcEmail = contact?.email?.trim().toLowerCase() || ''
  const ccFor = (recipient: string) => (type === 'interview' && isEmail(hrCcEmail) && hrCcEmail !== recipient ? [hrCcEmail] : undefined)
  const cc = type === 'interview' && isEmail(hrCcEmail) ? [hrCcEmail] : []
  const deliveries: { emailType: CandidateEmailType | 'interview_leader'; recipient: string; cc?: string[]; content: CandidateEmailContent; role: 'candidate' | 'interviewer' }[] = []
  if (content && recipients[0]) deliveries.push({ emailType: type, recipient: recipients[0], cc: ccFor(recipients[0]), content, role: 'candidate' })
  if (interviewerContent && recipients[1]) deliveries.push({ emailType: 'interview_leader', recipient: recipients[1], cc: ccFor(recipients[1]), content: interviewerContent, role: 'interviewer' })
  return { recipients, cc, error, templateReady, content, interviewerContent, contact, deliveries, templateVersion: settings?.version ?? 0, ready: !error && templateReady && deliveries.length === (type === 'interview' ? 2 : 1) }
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const access = await emailContext(request, context)
    if (!access.ok) return access.response
    const type = (request.nextUrl.searchParams.get('type') || 'interview') as CandidateEmailType
    const prepared = await prepare(access.candidate, type)
    return NextResponse.json({ ...prepared,
      content: prepared.content ? { ...prepared.content, html: candidateEmailPreviewHtml(prepared.content.html) } : undefined,
      interviewerContent: prepared.interviewerContent ? { ...prepared.interviewerContent, html: candidateEmailPreviewHtml(prepared.interviewerContent.html) } : undefined,
      deliveries: undefined,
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
    if (Object.keys(body).some(key => !['type', 'version', 'requestId', 'templateVersion'].includes(key))) throw new CandidateValidationError('Không được thay đổi người nhận hoặc nội dung từ trình duyệt.')
    const type = body.type as CandidateEmailType
    if (body.version !== access.candidate.version) return NextResponse.json({ error: 'Hồ sơ đã thay đổi. Vui lòng mở lại hộp gửi email.' }, { status: 409 })
    if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) throw new CandidateValidationError('Mã yêu cầu gửi không hợp lệ.')
    const prepared = await prepare(access.candidate, type)
    if (!prepared.ready || !prepared.content) return NextResponse.json({ error: prepared.error || 'Nội dung email đang chờ cập nhật.' }, { status: 409 })
    if ((body.templateVersion ?? 0) !== prepared.templateVersion) return NextResponse.json({ error: 'Mẫu email vừa thay đổi. Vui lòng tải lại bản xem trước.' }, { status: 409 })
    // Resolve credentials before claiming a send, so configuration failures remain retryable.
    try {
      const account = await getActiveEmailSenderAccountByEmail(CANDIDATE_EMAIL_SENDER.email)
      if (!account) return NextResponse.json({ error: 'Vui lòng bật và cấu hình tài khoản TPS HR Teaching — hr-teaching@mindx.edu.vn trong Giám sát Email.' }, { status: 409 })
    } catch {
      return NextResponse.json({ error: 'Chưa đọc được cấu hình tài khoản hr-teaching@mindx.edu.vn. Vui lòng kiểm tra mật khẩu và cấu hình gửi mail trong Giám sát Email.' }, { status: 409 })
    }
    let alreadySent = 0
    let sentNow = 0
    for (const delivery of prepared.deliveries) {
      const existing = await pool.query(`SELECT status FROM hr_candidate_email_sends
        WHERE candidate_id = $1 AND email_type = $2 AND candidate_version = $3
          AND status IN ('sending', 'sent') ORDER BY created_at DESC LIMIT 1`,
      [access.candidate.id, delivery.emailType, body.version])
      if (existing.rows[0]?.status === 'sent') { alreadySent++; continue }
      if (existing.rows[0]?.status === 'sending') return NextResponse.json({ error: 'Email đang xử lý hoặc chưa rõ kết quả. Vui lòng kiểm tra Giám sát Email trước khi gửi lại.' }, { status: 409 })

      const deliveryId = sentNow || alreadySent ? randomUUID() : body.requestId
      const claim = await pool.query(`INSERT INTO hr_candidate_email_sends (id, candidate_id, email_type, candidate_version, requested_by_email)
        SELECT $1, id, $3, version, $5 FROM hr_new_candidates WHERE id = $2 AND version = $4
        ON CONFLICT DO NOTHING RETURNING id`, [deliveryId, access.candidate.id, delivery.emailType, body.version, access.sessionEmail])
      if (!claim.rowCount) return NextResponse.json({ error: 'Email đã được gửi/đang xử lý, hoặc hồ sơ vừa thay đổi. Hãy tải lại và kiểm tra Giám sát Email.' }, { status: 409 })

      let result: MailSendResult
      try {
        result = await sendMail({ to: delivery.recipient, ...(delivery.cc?.length ? { cc: delivery.cc } : {}), ...delivery.content,
          senderAccountEmail: CANDIDATE_EMAIL_SENDER.email, logoVariant: 'tech-ai',
          emailType: delivery.role === 'interviewer' ? 'interviewer_interview' : `candidate_${type}`,
          source: '/api/hr/new-candidates',
          metadata: { candidateId: access.candidate.id, candidateVersion: body.version, requestId: deliveryId, requestedBy: access.sessionEmail, recipientRole: delivery.role, hrArea: prepared.contact?.area, hrCc: delivery.cc?.[0] || null },
        })
      } catch (sendError) {
        // A clear failure is retryable for this recipient only. An uncertain one stays locked.
        const safeToRetry = canSafelyFailoverEmail(sendError)
        if (safeToRetry) await pool.query("UPDATE hr_candidate_email_sends SET status = 'failed', completed_at = NOW() WHERE id = $1", [deliveryId])
        const previousSent = sentNow + alreadySent > 0
        return NextResponse.json({ error: previousSent
          ? `Email ${delivery.role === 'interviewer' ? 'ứng viên' : 'trước đó'} đã gửi. Email ${delivery.role === 'interviewer' ? 'người phỏng vấn' : 'ứng viên'} chưa gửi được; ${safeToRetry ? 'có thể thử lại để chỉ gửi phần còn thiếu.' : 'vui lòng kiểm tra Giám sát Email trước khi thử lại.'}`
          : safeToRetry ? 'Chưa gửi được email từ hr-teaching@mindx.edu.vn. Vui lòng kiểm tra Giám sát Email rồi thử lại.'
            : 'Chưa xác định được kết quả gửi. Vui lòng kiểm tra Giám sát Email trước khi gửi lại để tránh trùng thư.' }, { status: 502 })
      }
      await pool.query(`UPDATE hr_candidate_email_sends SET status = $2, message_id = $3, completed_at = NOW() WHERE id = $1`, [deliveryId, result.sent ? 'sent' : 'failed', result.messageId || null])
      if (!result.sent) return NextResponse.json({ error: sentNow + alreadySent > 0
        ? 'Email ứng viên đã gửi; email người phỏng vấn chưa gửi. Vui lòng kiểm tra Giám sát Email rồi thử lại để chỉ gửi phần còn thiếu.'
        : 'Chưa gửi được email từ hr-teaching@mindx.edu.vn. Vui lòng kiểm tra cấu hình trong Giám sát Email.' }, { status: 502 })
      sentNow++
    }
    if (!sentNow) return NextResponse.json({ error: 'Email đã gửi cho các người nhận ở phiên bản phiếu này.' }, { status: 409 })
    return NextResponse.json({ sent: true })
  } catch (error) { return recruitmentError(error) }
}
