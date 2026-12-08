import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { validateHrOnboardingAccess } from '@/lib/hr-onboarding-access'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response
  if (!(await validateHrOnboardingAccess(auth.sessionEmail))) {
    return NextResponse.json({ success: false, error: 'Không có quyền xem thống kê.' }, { status: 403 })
  }
  const result = await pool.query(
    `SELECT COALESCE(c.candidate_code, a.teacher_code) AS candidate_code,
       COALESCE(c.full_name, t.full_name, a.teacher_code) AS full_name,
       a.started_at, a.deadline_at, a.closed_at, a.status, a.score,
       (SELECT COUNT(*)::int FROM training_assignment_questions q
        JOIN training_video_assignments t ON t.id = q.assignment_id
        WHERE t.target_ref = 'final_exam') AS question_count
     FROM onboarding_theory_attempts a
     LEFT JOIN hr_candidates c ON c.id = a.candidate_id
     LEFT JOIN teachers t ON LOWER(TRIM(t.code)) = LOWER(TRIM(a.teacher_code))
     ORDER BY a.started_at DESC LIMIT 200`,
  )
  return NextResponse.json({ success: true, rows: result.rows })
}
