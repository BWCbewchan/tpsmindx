import { requireSameOriginMutation } from '@/lib/api-security'
import { requireCandidateSession } from '@/lib/candidate-session'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'

type LearnerSession = {
  ok: true
  candidateId: number | null
  teacherCode: string | null
  codes: string[]
}

type DeniedSession = { ok: false; response: NextResponse }

export async function requireOnboardingTheoryLearner(request: NextRequest): Promise<LearnerSession | DeniedSession> {
  const originDenied = requireSameOriginMutation(request)
  if (originDenied) return { ok: false, response: originDenied }

  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth
  const email = auth.sessionEmail.trim().toLowerCase()

  if (/^candidate-\d+@candidate\.local$/.test(email)) {
    const candidate = await requireCandidateSession(request)
    if (!candidate.ok) return candidate
    const row = await pool.query(
      `SELECT LOWER(TRIM(candidate_code)) AS code FROM hr_candidates
       WHERE id = $1 AND is_deleted = false LIMIT 1`,
      [candidate.candidateId],
    )
    if (!row.rows[0]) {
      return { ok: false, response: NextResponse.json({ success: false, error: 'Không tìm thấy hồ sơ ứng viên.' }, { status: 403 }) }
    }
    return {
      ok: true, candidateId: candidate.candidateId, teacherCode: null,
      codes: [String(row.rows[0].code), `candidate-${candidate.candidateId}`],
    }
  }

  const teacher = await pool.query(
    `SELECT code, user_name, work_email, personal_email, hr_candidate_id
     FROM teachers
     WHERE LOWER(TRIM(work_email)) = $1
        OR LOWER(TRIM(personal_email)) = $1
        OR LOWER(TRIM("Work email")) = $1
     ORDER BY CASE WHEN LOWER(TRIM(work_email)) = $1 THEN 0 ELSE 1 END
     LIMIT 1`,
    [email],
  )
  const row = teacher.rows[0]
  if (!row?.code) {
    return { ok: false, response: NextResponse.json({ success: false, error: 'Tài khoản chưa được liên kết với hồ sơ giáo viên.' }, { status: 403 }) }
  }

  const linkedCandidate = await pool.query(
    `SELECT id, LOWER(TRIM(candidate_code)) AS code FROM hr_candidates
     WHERE is_deleted = false AND (id = $1 OR LOWER(TRIM(email)) = $2)
     ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END, id DESC LIMIT 1`,
    [row.hr_candidate_id || 0, email],
  )
  const candidate = linkedCandidate.rows[0]
  const teacherCode = String(row.code).trim().toLowerCase()
  const candidateId = candidate ? Number(candidate.id) : null
  const codes = new Set<string>([
    teacherCode,
    String(row.user_name || '').trim().toLowerCase(),
    String(row.work_email || '').split('@')[0].trim().toLowerCase(),
    candidate ? String(candidate.code) : '',
    candidateId ? `candidate-${candidateId}` : '',
  ].filter(Boolean))
  return { ok: true, candidateId, teacherCode, codes: [...codes] }
}
