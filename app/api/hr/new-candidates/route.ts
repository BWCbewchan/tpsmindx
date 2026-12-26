import { NextRequest, NextResponse } from 'next/server'
import DOMPurify from 'isomorphic-dompurify'
import pool from '@/lib/db'
import { CANDIDATE_EDIT_FIELDS, CANDIDATE_LEADER_FIELDS, INITIAL_CANDIDATE_PROGRESS, CandidateValidationError, emptyCandidate, RICH_CANDIDATE_NOTE, requiresInterviewNote, validateCandidate } from '@/lib/new-candidates'
import { CANDIDATE_SELECT, canAccessCandidate, readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'
import { isHrCalendarConfigured, syncInterviewCalendar } from '@/lib/hr-google-calendar'
import { getRecruitmentReferences } from '@/lib/recruitment-references'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    const query = request.nextUrl.searchParams
    const page = Math.min(100000, Math.max(1, Number.parseInt(query.get('page') || '1', 10) || 1))
    const size = 25
    const search = (query.get('search') || '').trim().slice(0, 120)
    const subject = query.get('subject') || ''
    const params = [access.canManage, access.sessionEmail.toLowerCase(), access.accessibleCenters.map(c => c.id), `%${search.replace(/[\\%_]/g, '\\$&')}%`, subject]
    const where = `WHERE ($1::boolean OR LOWER(n.interviewer_email) = $2 OR n.center_id = ANY($3::int[]))
      AND (n.full_name ILIKE $4 OR n.email ILIKE $4 OR n.phone ILIKE $4) AND ($5 = '' OR n.subject = $5)`
    const [rows, count, calendarConfigured] = await Promise.all([
      pool.query(`${CANDIDATE_SELECT} ${where} ORDER BY n.created_at DESC, n.id DESC LIMIT $6 OFFSET $7`, [...params, size, (page - 1) * size]),
      pool.query(`SELECT COUNT(*)::int AS total FROM hr_new_candidates n ${where}`, params),
      isHrCalendarConfigured(),
    ])
    return NextResponse.json({ data: rows.rows, calendarConfigured, total: count.rows[0].total, page, pageSize: size, canManage: access.canManage }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return recruitmentError(error) }
}

export async function POST(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    if (!access.canManage) return NextResponse.json({ error: 'Chỉ HR và Super Admin được tạo phiếu.' }, { status: 403 })
    const body = await readCandidateBody(request)
    if (Object.keys(body).some(key => !CANDIDATE_EDIT_FIELDS.includes(key as never))) throw new CandidateValidationError('Phiếu chứa trường không được hỗ trợ.')
    const candidate = validateCandidate({ ...emptyCandidate(), ...body, ...INITIAL_CANDIDATE_PROGRESS })
    candidate.note = cleanNote(candidate.note)
    const refs = await getRecruitmentReferences()
    if (!refs.centers.some(center => center.id === candidate.center_id)) throw new CandidateValidationError('Cơ sở không còn hợp lệ. Vui lòng chọn lại.')
    const interviewer = refs.leaders.find(leader => leader.code === candidate.interviewer_code)
    if (candidate.interviewer_code && !interviewer) throw new CandidateValidationError('Người phỏng vấn phải có vai trò TE/CL/AL/RL đang hoạt động.')
    const fields = [...CANDIDATE_EDIT_FIELDS, 'interviewer_name', 'interviewer_email', 'created_by_email', 'updated_by_email']
    const values = [...CANDIDATE_EDIT_FIELDS.map(key => (key === 'interview_date' || key === 'interview_time') ? candidate[key] || null : candidate[key]), interviewer?.full_name || '', interviewer?.email?.trim().toLowerCase() || '', access.sessionEmail, access.sessionEmail]
    const inserted = await pool.query(`INSERT INTO hr_new_candidates (${fields.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, values)
    const id = inserted.rows[0].id as number
    const calendar = candidate.interview_date && candidate.interview_time ? await syncInterviewCalendar(id) : null
    const row = await pool.query(`${CANDIDATE_SELECT} WHERE n.id = $1`, [id])
    return NextResponse.json({ data: row.rows[0], calendar }, { status: 201 })
  } catch (error) { return recruitmentError(error) }
}

function cleanNote(note: string): string {
  if (!note.startsWith(RICH_CANDIDATE_NOTE)) return note
  const fragment = DOMPurify.sanitize(note.slice(RICH_CANDIDATE_NOTE.length), {
    ALLOWED_TAGS: ['p', 'br', 'span', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'h2', 'blockquote', 'a', 'pre', 'code', 'hr'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'style'],
    RETURN_DOM_FRAGMENT: true,
  })
  if (!fragment.textContent?.replace(/[\s\u200b-\u200d\ufeff]/g, '')) return ''
  for (const node of fragment.querySelectorAll<HTMLElement>('[style]')) {
    const color = node.style.color
    const alignment = node.style.textAlign
    node.removeAttribute('style')
    if (/^(?:#[\da-f]{3,8}|rgb\([\d.,%\s]+\)|[a-z]+)$/i.test(color)) node.style.color = color
    if (/^(left|center|right|justify)$/.test(alignment)) node.style.textAlign = alignment
  }
  const wrapper = fragment.ownerDocument.createElement('div')
  wrapper.append(fragment)
  return RICH_CANDIDATE_NOTE + wrapper.innerHTML
}

export async function PATCH(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    const { id, version, ...patch } = await readCandidateBody(request)
    if (!Number.isSafeInteger(id) || Number(id) < 1 || !Number.isSafeInteger(version) || Number(version) < 1) throw new CandidateValidationError('Mã hoặc phiên bản phiếu không hợp lệ.')
    const allowed = access.canManage ? CANDIDATE_EDIT_FIELDS : CANDIDATE_LEADER_FIELDS
    if (Object.keys(patch).some(key => !(allowed as readonly string[]).includes(key))) return NextResponse.json({ error: 'Bạn không có quyền chỉnh sửa các trường này.' }, { status: 403 })
    if (!Object.keys(patch).length) throw new CandidateValidationError('Chưa có thay đổi để lưu.')
    const existing = await pool.query(`${CANDIDATE_SELECT} WHERE n.id = $1`, [id])
    const current = existing.rows[0]
    if (!current || !canAccessCandidate(current, access)) return NextResponse.json({ error: 'Không tìm thấy hồ sơ trong phạm vi phụ trách.' }, { status: 404 })
    if (current.version !== version) return NextResponse.json({ error: 'Hồ sơ vừa được người khác cập nhật. Hãy mở lại phiếu để xem dữ liệu mới.' }, { status: 409 })
    const candidate = validateCandidate({ ...current, ...patch })
    if ('note' in patch) candidate.note = cleanNote(candidate.note)
    if (requiresInterviewNote(candidate, current)) throw new CandidateValidationError('Vui lòng nhập ghi chú phỏng vấn trước khi lưu Pass hoặc Fail.')
    const changes: Record<string, unknown> = Object.fromEntries(Object.keys(patch).map(key => [key, candidate[key as keyof typeof candidate]]))
    if ('center_id' in patch || 'interviewer_code' in patch) {
      const refs = await getRecruitmentReferences()
      if ('center_id' in patch && !refs.centers.some(center => center.id === candidate.center_id)) throw new CandidateValidationError('Cơ sở không còn hợp lệ. Vui lòng chọn lại.')
      if ('interviewer_code' in patch) {
        const interviewer = refs.leaders.find(leader => leader.code === candidate.interviewer_code)
        if (candidate.interviewer_code && !interviewer) throw new CandidateValidationError('Người phỏng vấn không còn hoạt động hoặc không thuộc TE/CL/AL/RL.')
        changes.interviewer_name = interviewer?.full_name || ''
        changes.interviewer_email = interviewer?.email?.trim().toLowerCase() || ''
      }
    }
    changes.updated_by_email = access.sessionEmail
    const keys = Object.keys(changes)
    const values = keys.map(key => (key === 'interview_date' || key === 'interview_time') ? changes[key] || null : changes[key])
    const result = await pool.query(`UPDATE hr_new_candidates SET ${keys.map((key, i) => `${key} = $${i + 1}`).join(', ')}, version = version + 1, updated_at = NOW() WHERE id = $${values.length + 1} AND version = $${values.length + 2} RETURNING id`, [...values, id, version])
    if (!result.rowCount) return NextResponse.json({ error: 'Hồ sơ vừa thay đổi. Hãy tải lại trước khi lưu.' }, { status: 409 })
    const calendarFields = ['full_name', 'email', 'subject', 'center_id', 'interviewer_code', 'interview_date', 'interview_time', 'meet_url', 'interview_scheduled']
    const calendar = calendarFields.some(key => Object.hasOwn(patch, key) && (patch[key] !== current[key] || key === 'meet_url'))
      ? await syncInterviewCalendar(Number(id))
      : null
    const updated = await pool.query(`${CANDIDATE_SELECT} WHERE n.id = $1`, [id])
    return NextResponse.json({ data: updated.rows[0], calendar })
  } catch (error) { return recruitmentError(error) }
}
