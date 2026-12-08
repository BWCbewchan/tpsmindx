import pool from '@/lib/db'
import { requireOnboardingTheoryLearner } from '@/lib/onboarding-theory-session'
import {
  closeTheoryAttempt,
  currentTheoryAssignment,
  onboardingProgressForCodes,
  ONBOARDING_THEORY_MINUTES,
  publicTheoryAttempt,
  theoryQuestions,
} from '@/lib/onboarding-theory-exam'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

function ownerFilter(candidateId: number | null, teacherCode: string | null) {
  return teacherCode
    ? { column: 'teacher_code', value: teacherCode }
    : { column: 'candidate_id', value: candidateId }
}

export async function GET(request: NextRequest) {
  const auth = await requireOnboardingTheoryLearner(request)
  if (!auth.ok) return auth.response
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const [progress, assignment] = await Promise.all([
      onboardingProgressForCodes(client, auth.codes, auth.teacherCode ? 'teacher_onboarding' : 'pedagogy_training'),
      currentTheoryAssignment(client),
    ])
    let attempt = null
    if (assignment) {
      const owner = ownerFilter(auth.candidateId, auth.teacherCode)
      const result = await client.query(
        `SELECT * FROM onboarding_theory_attempts
         WHERE ${owner.column} = $1 AND assignment_id = $2 LIMIT 1`,
        [owner.value, assignment.id],
      )
      attempt = result.rows[0] || null
      if (attempt?.status === 'in_progress' && new Date(attempt.deadline_at).getTime() <= Date.now()) {
        attempt = await closeTheoryAttempt(client, Number(attempt.id))
      }
    }
    await client.query('COMMIT')
    return NextResponse.json({
      success: true, lessons: progress.lessons, unlocked: progress.unlocked,
      assignment: assignment ? { id: assignment.id, title: assignment.assignment_title } : null,
      attempt: publicTheoryAttempt(attempt), timeLimitMinutes: ONBOARDING_THEORY_MINUTES,
    })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[Onboarding theory GET]', error)
    return NextResponse.json({ success: false, error: 'Không thể tải bài kiểm tra.' }, { status: 500 })
  } finally { client.release() }
}

export async function POST(request: NextRequest) {
  const auth = await requireOnboardingTheoryLearner(request)
  if (!auth.ok) return auth.response
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const progress = await onboardingProgressForCodes(client, auth.codes, auth.teacherCode ? 'teacher_onboarding' : 'pedagogy_training')
    if (!progress.unlocked) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Cần xem hoàn thành cả 4 video trước khi mở bài kiểm tra.' }, { status: 403 })
    }
    const assignment = await currentTheoryAssignment(client)
    if (!assignment) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Chưa có bộ câu hỏi lý thuyết.' }, { status: 409 })
    }
    const questions = await theoryQuestions(client, assignment.id)
    if (questions.length === 0 || questions.some((q) => !q.correct_answer)) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Bộ câu hỏi chưa đủ đáp án để chấm tự động.' }, { status: 409 })
    }
    await client.query(
      `INSERT INTO onboarding_theory_attempts
         (candidate_id, teacher_code, assignment_id, questions_snapshot, deadline_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW() + INTERVAL '60 minutes')
       ON CONFLICT DO NOTHING`,
      [auth.teacherCode ? null : auth.candidateId, auth.teacherCode, assignment.id, JSON.stringify(questions)],
    )
    const owner = ownerFilter(auth.candidateId, auth.teacherCode)
    const result = await client.query(
      `SELECT * FROM onboarding_theory_attempts
       WHERE ${owner.column} = $1 AND assignment_id = $2 LIMIT 1`,
      [owner.value, assignment.id],
    )
    let attempt = result.rows[0]
    if (attempt.status === 'in_progress' && new Date(attempt.deadline_at).getTime() <= Date.now()) {
      attempt = await closeTheoryAttempt(client, Number(attempt.id))
    }
    await client.query('COMMIT')
    return NextResponse.json({ success: true, attempt: publicTheoryAttempt(attempt) })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[Onboarding theory POST]', error)
    return NextResponse.json({ success: false, error: 'Không thể mở bài kiểm tra.' }, { status: 500 })
  } finally { client.release() }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireOnboardingTheoryLearner(request)
  if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({}))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const assignment = await currentTheoryAssignment(client)
    const owner = ownerFilter(auth.candidateId, auth.teacherCode)
    const result = assignment ? await client.query(
      `SELECT * FROM onboarding_theory_attempts
       WHERE ${owner.column} = $1 AND assignment_id = $2 FOR UPDATE`,
      [owner.value, assignment.id],
    ) : null
    let attempt = result?.rows[0]
    if (!attempt) {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Chưa bắt đầu bài kiểm tra.' }, { status: 404 })
    }
    if (attempt.status !== 'in_progress') {
      await client.query('COMMIT')
      return NextResponse.json({ success: true, attempt: publicTheoryAttempt(attempt) })
    }
    if (new Date(attempt.deadline_at).getTime() <= Date.now()) {
      attempt = await closeTheoryAttempt(client, Number(attempt.id))
      await client.query('COMMIT')
      return NextResponse.json({ success: true, attempt: publicTheoryAttempt(attempt) })
    }
    if (body.action === 'submit') {
      attempt = await closeTheoryAttempt(client, Number(attempt.id), body.answers)
    } else if (body.action === 'save') {
      const snapshot = attempt.questions_snapshot as Array<{ id: number }>
      const allowed = new Set(snapshot.map((question) => String(question.id)))
      const incoming = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? body.answers as Record<string, unknown> : {}
      const answers = Object.fromEntries(Object.entries(incoming)
        .filter(([id, answer]) => allowed.has(id) && typeof answer === 'string')
        .map(([id, answer]) => [id, String(answer).slice(0, 1000)]))
      const saved = await client.query(
        `UPDATE onboarding_theory_attempts SET answers = answers || $2::jsonb
         WHERE id = $1 AND status = 'in_progress' RETURNING *`,
        [attempt.id, JSON.stringify(answers)],
      )
      attempt = saved.rows[0]
    } else {
      await client.query('ROLLBACK')
      return NextResponse.json({ success: false, error: 'Hành động không hợp lệ.' }, { status: 400 })
    }
    await client.query('COMMIT')
    return NextResponse.json({ success: true, attempt: publicTheoryAttempt(attempt) })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[Onboarding theory PATCH]', error)
    return NextResponse.json({ success: false, error: 'Không thể lưu bài kiểm tra.' }, { status: 500 })
  } finally { client.release() }
}
