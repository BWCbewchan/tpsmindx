import { NextRequest, NextResponse } from 'next/server'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import { newCandidatePermissions } from '@/lib/menu-permissions'
import { CandidateValidationError, type NewCandidate } from '@/lib/new-candidates'

export async function requireRecruitmentAccess(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth
  const permissions = newCandidatePermissions(auth.resolvedAccess)
  if (!permissions.allowed) return { ok: false as const, response: NextResponse.json({ error: 'Bạn không có quyền truy cập thông tin ứng viên mới.' }, { status: 403 }) }
  return { ...auth, ...permissions }
}

export const CANDIDATE_SELECT = `SELECT n.*,
  TO_CHAR(n.application_date, 'YYYY-MM-DD') AS application_date,
  COALESCE(TO_CHAR(n.interview_date, 'YYYY-MM-DD'), '') AS interview_date,
  COALESCE(TO_CHAR(n.interview_time, 'HH24:MI'), '') AS interview_time,
  COALESCE(NULLIF(c.display_name, ''), c.full_name) AS center_name,
  COALESCE(c.region, '') AS center_region,
  COALESCE(c.tag, '') AS center_tag,
  COALESCE(c.short_code, '') AS center_short_code,
  COALESCE(NULLIF(n.meet_url, ''), NULLIF(cal.generated_meet_url, ''), '') AS meet_url,
  NULLIF(cal.event_url, '') AS calendar_url
  FROM hr_new_candidates n JOIN centers c ON c.id = n.center_id
  LEFT JOIN hr_google_calendar_events cal ON cal.source_key = 'interview:' || n.id::text`

export function canAccessCandidate(candidate: Pick<NewCandidate, 'center_id' | 'interviewer_email'>, access: { canManage: boolean; sessionEmail: string; accessibleCenters: { id: number }[] }): boolean {
  return access.canManage || candidate.interviewer_email.toLowerCase() === access.sessionEmail.toLowerCase()
    || access.accessibleCenters.some(center => center.id === candidate.center_id)
}

export function recruitmentError(error: unknown) {
  if (error instanceof CandidateValidationError || error instanceof SyntaxError) {
    return NextResponse.json({ error: error instanceof SyntaxError ? 'Dữ liệu gửi lên không hợp lệ.' : error.message }, { status: 400 })
  }
  console.error('[new-candidates]', error)
  return NextResponse.json({ error: 'Không thể xử lý hồ sơ lúc này. Vui lòng thử lại.' }, { status: 500 })
}

export async function readCandidateBody(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (text.length > 50000) throw new CandidateValidationError('Nội dung phiếu quá lớn.')
  const value = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CandidateValidationError('Dữ liệu phiếu không hợp lệ.')
  return value
}
