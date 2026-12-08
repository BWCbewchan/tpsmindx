import { requireBearerAdminOrSuperMutation } from '@/lib/auth-server'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { validateHrOnboardingAccess } from '@/lib/hr-onboarding-access'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const examSql = `
  SELECT a.id, a.assignment_title, a.description, a.assignment_type,
         COUNT(q.id)::int AS question_count
  FROM training_video_assignments a
  LEFT JOIN training_assignment_questions q ON q.assignment_id = a.id
  WHERE a.assignment_context = 'input_training' AND a.target_ref = 'final_exam'
  GROUP BY a.id
  LIMIT 1
`

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response
  if (!(auth.resolvedAccess.isAdmin || await validateHrOnboardingAccess(auth.sessionEmail))) {
    return NextResponse.json({ success: false, error: 'Không có quyền xem thư viện đề.' }, { status: 403 })
  }
  try {
    const exam = (await pool.query(examSql)).rows[0] || null
    const stats = exam ? (await pool.query(
      `SELECT COUNT(*)::int AS started,
         COUNT(*) FILTER (WHERE status = 'graded')::int AS graded,
         ROUND(AVG(score) FILTER (WHERE status = 'graded'), 2) AS average_score
       FROM onboarding_theory_attempts WHERE assignment_id = $1`,
      [exam.id],
    )).rows[0] : { started: 0, graded: 0, average_score: null }
    return NextResponse.json({ success: true, exam, stats })
  } catch (error) {
    console.error('[Onboarding final exam GET]', error)
    return NextResponse.json({ success: false, error: 'Không thể tải thư viện đề.' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireBearerAdminOrSuperMutation(request)
  if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({}))
  const title = String(body.title || 'Kiểm tra lý thuyết sư phạm').trim()
  if (!title || title.length > 200) {
    return NextResponse.json({ success: false, error: 'Tên đề phải có từ 1 đến 200 ký tự.' }, { status: 400 })
  }
  try {
    const result = await pool.query(
      `INSERT INTO training_video_assignments
        (video_id, assignment_title, assignment_type, description, assignment_context, training_stage, target_ref)
       VALUES (NULL, $1, 'exam', $2, 'input_training', 'pedagogy_training', 'final_exam')
       RETURNING id, assignment_title, description`,
      [title, String(body.description || '').trim() || null],
    )
    return NextResponse.json({ success: true, exam: result.rows[0] }, { status: 201 })
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ success: false, error: 'Thư viện đã có đề kiểm tra cuối lộ trình.' }, { status: 409 })
    }
    console.error('[Onboarding final exam POST]', error)
    return NextResponse.json({ success: false, error: 'Không thể tạo đề.' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireBearerAdminOrSuperMutation(request)
  if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({}))
  const title = String(body.title || '').trim()
  if (!title || title.length > 200) {
    return NextResponse.json({ success: false, error: 'Tên đề phải có từ 1 đến 200 ký tự.' }, { status: 400 })
  }
  try {
    const result = await pool.query(
      `UPDATE training_video_assignments
       SET assignment_title = $1, description = $2
       WHERE assignment_context = 'input_training' AND target_ref = 'final_exam'
       RETURNING id, assignment_title, description`,
      [title, String(body.description || '').trim() || null],
    )
    if (!result.rowCount) return NextResponse.json({ success: false, error: 'Chưa có đề kiểm tra.' }, { status: 404 })
    return NextResponse.json({ success: true, exam: result.rows[0] })
  } catch (error) {
    console.error('[Onboarding final exam PATCH]', error)
    return NextResponse.json({ success: false, error: 'Không thể lưu đề.' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireBearerAdminOrSuperMutation(request)
  if (!auth.ok) return auth.response
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query(
      `SELECT id FROM training_video_assignments
       WHERE assignment_context = 'input_training' AND target_ref = 'final_exam'
       FOR UPDATE`,
    )
    const exam = result.rows[0]
    if (!exam) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Chưa có đề kiểm tra.' }, { status: 404 })
    }
    const active = await client.query(
      `SELECT 1 FROM onboarding_theory_attempts
       WHERE assignment_id = $1 AND status = 'in_progress' LIMIT 1`,
      [exam.id],
    )
    if (active.rowCount) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Chưa thể xóa đề khi có bài đang làm.' }, { status: 409 })
    }
    await client.query(
      `UPDATE training_video_assignments
       SET target_ref = NULL, assignment_context = 'archived_input_training'
       WHERE id = $1`,
      [exam.id],
    )
    await client.query('COMMIT')
    return NextResponse.json({ success: true })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[Onboarding final exam DELETE]', error)
    return NextResponse.json({ success: false, error: 'Không thể xóa đề.' }, { status: 500 })
  } finally {
    client.release()
  }
}
