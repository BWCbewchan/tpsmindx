import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { sendMail } from '@/app/api/emails/transporter'
import { getActiveEmailSenderAccountByEmail } from '@/lib/email-accounts'
import { canSafelyFailoverEmail } from '@/lib/email-delivery-policy'
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils'
import { CandidateValidationError, isDateOnly, isEmail, isWebUrl } from '@/lib/new-candidates'
import { CANDIDATE_EMAIL_SENDER, candidateEmailPreviewHtml } from '@/lib/new-candidate-email-templates'
import { readRecruitmentEmailSettings } from '@/lib/new-candidate-email-settings-server'
import { readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'
import { HR_STANDALONE_EMAIL_LIMIT, HR_STANDALONE_EMAIL_TYPES, parseHrEmailRecipients, trainingEmailDay } from '@/lib/hr-standalone-email'
import { renderHrStandaloneEmail, type HrTrainingEmailSession } from '@/lib/hr-standalone-email-templates'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

async function emailAccess(request: NextRequest) {
  const access = await requireRecruitmentAccess(request)
  if (!access.ok) return access
  if (!access.canManage) return { ok: false as const, response: NextResponse.json({ error: 'Chỉ HR và Super Admin được gửi email.' }, { status: 403 }) }
  return access
}

export async function GET(request: NextRequest) {
  try {
    const access = await emailAccess(request)
    if (!access.ok) return access.response
    const genIdParam = request.nextUrl.searchParams.get('genId')
    if (genIdParam !== null) {
      const genId = Number(genIdParam)
      if (!Number.isSafeInteger(genId) || genId <= 0) throw new CandidateValidationError('Mã GEN không hợp lệ.')
      const genRes = await pool.query<{ id: number; gen_name: string }>(
        'SELECT id, gen_name FROM hr_gen_catalog WHERE id = $1 AND is_active = true LIMIT 1',
        [genId],
      )
      const genRow = genRes.rows[0]
      if (!genRow) throw new CandidateValidationError('GEN đã chọn không còn hoạt động.')
      const candRes = await pool.query<{ id: number; full_name: string | null; email: string | null; status: string | null; candidate_code: string | null }>(
        `SELECT id, full_name, email, status, candidate_code
         FROM hr_candidates
         WHERE is_deleted = false
           AND (current_gen_id = $1 OR (current_gen_id IS NULL AND gen_id = $1))
         ORDER BY full_name ASC NULLS LAST, id ASC`,
        [genId],
      )
      const seen = new Set<string>()
      const candidates: { id: number; fullName: string; email: string; status: string; candidateCode: string }[] = []
      let skippedWithoutEmail = 0
      for (const row of candRes.rows) {
        const email = (row.email || '').trim().toLowerCase()
        if (!email || !isEmail(email)) {
          skippedWithoutEmail++
          continue
        }
        if (seen.has(email)) continue
        seen.add(email)
        candidates.push({
          id: row.id,
          fullName: (row.full_name || '').trim(),
          email,
          status: (row.status || '').trim(),
          candidateCode: (row.candidate_code || '').trim(),
        })
      }
      return NextResponse.json(
        { genId: genRow.id, genLabel: formatGenDisplayLabel(genRow.gen_name), candidates, skippedWithoutEmail },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const result = await pool.query<{ id: number; gen_name: string; candidate_count: number }>(
      `SELECT g.id, g.gen_name, COALESCE(c.cnt, 0)::int AS candidate_count
       FROM hr_gen_catalog g
       LEFT JOIN (
         SELECT COALESCE(current_gen_id, gen_id) AS gid, COUNT(*)::int AS cnt
         FROM hr_candidates
         WHERE is_deleted = false AND COALESCE(current_gen_id, gen_id) IS NOT NULL
         GROUP BY COALESCE(current_gen_id, gen_id)
       ) c ON c.gid = g.id
       WHERE g.is_active = true
       ORDER BY g.id DESC`,
    )
    return NextResponse.json(
      { gens: result.rows.map(row => ({ id: row.id, label: formatGenDisplayLabel(row.gen_name), candidateCount: row.candidate_count })) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return recruitmentError(error)
  }
}

async function prepare(body: Record<string, unknown>) {
  const type = HR_STANDALONE_EMAIL_TYPES.find(item => item.value === body.type)?.value
  if (!type) throw new CandidateValidationError('Vui lòng chọn mẫu email.')
  const area = body.area
  if (area !== 'north' && area !== 'south') throw new CandidateValidationError('Vui lòng chọn chữ ký HR.')
  const { recipients, invalid } = parseHrEmailRecipients(typeof body.recipients === 'string' ? body.recipients : '')
  if (invalid.length || !recipients.length || recipients.length > HR_STANDALONE_EMAIL_LIMIT) {
    throw new CandidateValidationError(`Nhập từ 1 đến ${HR_STANDALONE_EMAIL_LIMIT} địa chỉ email hợp lệ.`)
  }
  const referenceUrl = typeof body.referenceUrl === 'string' ? body.referenceUrl.trim() : ''
  if (referenceUrl.length > 2000 || (referenceUrl && !isWebUrl(referenceUrl))) throw new CandidateValidationError('Liên kết phải bắt đầu bằng http:// hoặc https://.')
  const day = trainingEmailDay(type)
  const isResult = type === 'training_result'
  if (isResult && !referenceUrl) throw new CandidateValidationError('Vui lòng nhập link kết quả training của GEN.')

  let gen: string | undefined
  let session: HrTrainingEmailSession | undefined
  if (day || isResult) {
    const genId = Number(body.genId)
    if (!Number.isSafeInteger(genId) || genId <= 0) throw new CandidateValidationError('Vui lòng chọn GEN.')
    const result = await pool.query<HrTrainingEmailSession & { genName: string; status: string }>(
      `SELECT g.gen_name AS "genName", to_char(s.session_date, 'YYYY-MM-DD') AS date,
         to_char(s.start_time, 'HH24:MI') AS "startTime", to_char(s.end_time, 'HH24:MI') AS "endTime",
         COALESCE(NULLIF(s.location, ''), NULLIF(c.display_name, ''), c.full_name) AS location,
         COALESCE(c.full_address, c.address) AS address, COALESCE(c.map_url, c.map_link) AS "mapUrl",
         s.mentor_name AS "mentorName", s.mentor_email AS "mentorEmail", s.training_mode AS mode, s.status
       FROM hr_gen_catalog g
       LEFT JOIN hr_training_sessions s ON s.gen_id = g.id AND s.session_number = $2
       LEFT JOIN centers c ON c.id = s.center_id
       WHERE g.id = $1 AND g.is_active = true`, [genId, day],
    )
    const row = result.rows[0]
    if (!row) throw new CandidateValidationError('GEN đã chọn không còn hoạt động.')
    gen = formatGenDisplayLabel(row.genName)
    if (day) {
      if (!row.date || !isDateOnly(row.date) || !row.location || !row.mentorName || !row.startTime || !row.endTime ||
        row.endTime <= row.startTime || (row.mode === 'online' && !isWebUrl(row.location)) ||
        ['draft', 'cancelled', 'canceled'].includes(row.status)) {
        throw new CandidateValidationError(`Vui lòng lưu lịch Day ${day} đầy đủ cho GEN trước khi gửi email.`)
      }
      session = row
    }
  }
  const [settings, names] = await Promise.all([
    readRecruitmentEmailSettings(area),
    pool.query<{ email: string; full_name: string }>(
      `SELECT DISTINCT ON (email) email, full_name
       FROM (
         SELECT lower(email) AS email, full_name, updated_at, 1 AS priority
         FROM hr_candidates WHERE is_deleted = false AND lower(email) = ANY($1::text[])
         UNION ALL
         SELECT lower(email), full_name, updated_at, 2
         FROM hr_new_candidates WHERE lower(email) = ANY($1::text[])
       ) contacts ORDER BY email, priority, updated_at DESC, full_name`, [recipients],
    ),
  ])
  const namesByEmail = new Map(names.rows.map(row => [row.email, row.full_name]))
  const deliveries = recipients.map(recipient => ({
    recipient,
    ...renderHrStandaloneEmail({ type, name: namesByEmail.get(recipient), contact: settings.contact, gen, session, referenceUrl }),
  }))
  const revision = createHash('sha256').update(JSON.stringify(deliveries)).digest('hex')
  return { type, deliveries, revision }
}

type DeliveryStatus = 'sent' | 'failed' | 'unknown' | 'sending'

async function deliver(delivery: Awaited<ReturnType<typeof prepare>>['deliveries'][number], senderEmail: string, requestId: string, template: string) {
  const keys = [senderEmail, requestId, delivery.recipient]
  const claim = await pool.query(
    `INSERT INTO hr_standalone_email_deliveries (requested_by_email, request_id, recipient, status)
     VALUES ($1, $2, $3, 'sending')
     ON CONFLICT (requested_by_email, request_id, recipient) DO UPDATE
       SET status = 'sending', updated_at = NOW()
       WHERE hr_standalone_email_deliveries.status = 'failed'
     RETURNING status`, keys,
  )
  let status: DeliveryStatus
  if (!claim.rowCount) {
    const existing = await pool.query<{ status: DeliveryStatus }>(
      'SELECT status FROM hr_standalone_email_deliveries WHERE requested_by_email = $1 AND request_id = $2 AND recipient = $3', keys,
    )
    status = existing.rows[0]?.status ?? 'unknown'
  } else {
    try {
      const result = await sendMail({
        to: delivery.recipient, subject: delivery.subject, html: delivery.html, logoVariant: 'tech-ai',
        senderAccountEmail: CANDIDATE_EMAIL_SENDER.email,
        source: '/api/hr/new-candidates/standalone-email',
        emailType: `hr_${template}`,
        metadata: { requestId, requestedBy: senderEmail },
      })
      status = result.sent ? 'sent' : 'failed'
    } catch (error) {
      status = canSafelyFailoverEmail(error) ? 'failed' : 'unknown'
    }
    await pool.query(
      'UPDATE hr_standalone_email_deliveries SET status = $4, updated_at = NOW() WHERE requested_by_email = $1 AND request_id = $2 AND recipient = $3',
      [...keys, status],
    )
  }
  return { recipient: delivery.recipient, status: status === 'sending' ? 'unknown' : status }
}

export async function POST(request: NextRequest) {
  try {
    const access = await emailAccess(request)
    if (!access.ok) return access.response
    const body = await readCandidateBody(request)
    if (body.action !== 'preview' && body.action !== 'send') throw new CandidateValidationError('Thao tác email không hợp lệ.')
    const { deliveries, type, revision } = await prepare(body)
    if (body.action === 'preview') {
      const { recipient, subject, html } = deliveries[0]
      return NextResponse.json({ recipient, recipientCount: deliveries.length, subject, html: candidateEmailPreviewHtml(html), revision }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (body.revision !== revision) return NextResponse.json({ error: 'Dữ liệu email đã thay đổi. Vui lòng xem lại nội dung trước khi gửi.' }, { status: 409 })
    if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) {
      throw new CandidateValidationError('Mã gửi email không hợp lệ.')
    }
    const requestId = body.requestId
    try {
      const account = await getActiveEmailSenderAccountByEmail(CANDIDATE_EMAIL_SENDER.email)
      if (!account) return NextResponse.json({ error: 'Vui lòng bật và cấu hình tài khoản TPS HR Teaching — hr-teaching@mindx.edu.vn trong Giám sát Email.' }, { status: 409 })
    } catch {
      return NextResponse.json({ error: 'Chưa đọc được cấu hình tài khoản hr-teaching@mindx.edu.vn. Vui lòng kiểm tra mật khẩu và cấu hình gửi mail trong Giám sát Email.' }, { status: 409 })
    }
    const results = []
    for (let start = 0; start < deliveries.length; start += 8) {
      const batch = deliveries.slice(start, start + 8)
      results.push(...await Promise.all(batch.map(delivery => deliver(delivery, access.sessionEmail.toLowerCase(), requestId, type))))
    }
    return NextResponse.json({ results })
  } catch (error) {
    return recruitmentError(error)
  }
}
