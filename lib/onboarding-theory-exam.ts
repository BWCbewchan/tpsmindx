import type { PoolClient } from 'pg'
import { gradeTrainingAssignment } from '@/lib/training-assignment-grading'

export const ONBOARDING_THEORY_MINUTES = 60

export type TheoryQuestion = {
  id: number
  question_text: string
  question_type: string
  options: string[] | string | null
  image_url?: string | null
  correct_answer: string | null
  points: number
}

export async function candidateCodeForExam(client: PoolClient, candidateId: number) {
  const result = await client.query(
    `SELECT LOWER(TRIM(candidate_code)) AS code
     FROM hr_candidates WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [candidateId],
  )
  return String(result.rows[0]?.code || `candidate-${candidateId}`)
}

export async function onboardingLessonProgress(client: PoolClient, candidateId: number) {
  const code = await candidateCodeForExam(client, candidateId)
  return onboardingProgressForCodes(client, [code, `candidate-${candidateId}`], 'pedagogy_training')
}

export function applySequentialOnboardingProgress<
  T extends { id: number; lessonNumber: number; title: string; completedAt: string | null; watchedComplete: boolean },
>(rawLessons: T[], recordedTotalLesson: number, autoCompleted = false) {
  const creditedLessons = autoCompleted
    ? 4
    : Math.max(0, Math.min(4, Math.floor(Number(recordedTotalLesson) || 0)))
  const baseLessons = rawLessons.map((lesson) => ({
    id: lesson.id,
    lessonNumber: lesson.lessonNumber,
    title: lesson.title,
    completedAt: lesson.completedAt,
    complete: autoCompleted || lesson.watchedComplete || lesson.lessonNumber <= creditedLessons,
  }))

  const completedCount = baseLessons.filter((lesson) => lesson.complete).length
  const allUnlocked = autoCompleted || completedCount >= 4 || creditedLessons >= 4
  const maxUnlockedLesson = allUnlocked ? 4 : Math.min(4, completedCount + 1)

  const lessons = baseLessons.map((lesson) => ({
    ...lesson,
    accessible: allUnlocked || lesson.complete || lesson.lessonNumber <= maxUnlockedLesson,
  }))

  return {
    lessons,
    unlocked: autoCompleted || (lessons.length === 4 && lessons.every((lesson) => lesson.complete)),
    recordedTotalLesson: creditedLessons,
  }
}

export async function onboardingProgressForCodes(
  client: PoolClient,
  codes: string[],
  stage: 'pedagogy_training' | 'teacher_onboarding',
) {
  const normalizedCodes = codes.map((code) => code.trim().toLowerCase()).filter(Boolean)
  const [result, reviewResult, exemption] = await Promise.all([
    client.query(
      `WITH current_videos AS (
         SELECT DISTINCT ON (lesson_number)
           id, lesson_number, title,
           COALESCE(NULLIF(duration_seconds, 0), duration_minutes * 60, 0) AS duration_seconds
         FROM training_videos
         WHERE video_category = 'onboarding' AND status = 'active'
           AND onboarding_stage = $2
           AND lesson_number BETWEEN 1 AND 4
         ORDER BY lesson_number, created_at DESC, id DESC
       )
       SELECT v.id, v.lesson_number, v.title, v.duration_seconds,
         COALESCE(s.completion_status, 'not_started') AS completion_status,
         COALESCE(s.server_time_seconds, 0) AS server_time_seconds,
         s.completed_at
       FROM current_videos v
       LEFT JOIN LATERAL (
         SELECT completion_status, server_time_seconds, completed_at
         FROM training_teacher_video_scores
         WHERE video_id = v.id AND LOWER(TRIM(teacher_code)) = ANY($1::text[])
         ORDER BY COALESCE(server_time_seconds, 0) DESC LIMIT 1
       ) s ON TRUE
       ORDER BY v.lesson_number`,
      [normalizedCodes, stage],
    ),
    normalizedCodes.length > 0
      ? client
          .query<{ max_total_lesson: number | null }>(
            `SELECT MAX(COALESCE(total_lesson, 0))::int AS max_total_lesson
             FROM lecture_review_applications
             WHERE LOWER(TRIM(lms_code)) = ANY($1::text[])`,
            [normalizedCodes],
          )
          .catch(() => ({ rows: [{ max_total_lesson: 0 }] }))
      : Promise.resolve({ rows: [{ max_total_lesson: 0 }] }),
    normalizedCodes.length > 0
      ? client.query<{ completed: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM lecture_review_applications app
             WHERE app.teaching_block = 'age_4_plus'
               AND (
                 LOWER(TRIM(app.lms_code)) = ANY($1::text[])
                 OR EXISTS (
                   SELECT 1 FROM teachers teacher
                   JOIN hr_candidates candidate ON candidate.is_deleted = false
                     AND (teacher.hr_candidate_id = candidate.id OR (
                       TRIM(COALESCE(candidate.email, '')) <> '' AND
                       LOWER(TRIM(candidate.email)) IN (
                         LOWER(TRIM(COALESCE(teacher.work_email, ''))),
                         LOWER(TRIM(COALESCE(teacher.personal_email, '')))
                     )))
                   WHERE LOWER(TRIM(teacher.code)) = LOWER(TRIM(app.lms_code))
                     AND (LOWER(TRIM(candidate.candidate_code)) = ANY($1::text[])
                       OR 'candidate-' || candidate.id = ANY($1::text[]))
                 )
               )
           ) AS completed`,
          [normalizedCodes],
        )
      : Promise.resolve({ rows: [{ completed: false }] }),
  ])

  const recordedTotalLesson = Number(reviewResult.rows[0]?.max_total_lesson || 0)
  const autoCompleted = exemption.rows[0]?.completed === true
  const rawLessons = result.rows.map((row) => ({
    id: Number(row.id),
    lessonNumber: Number(row.lesson_number),
    title: String(row.title),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    watchedComplete:
      ['watched', 'completed'].includes(String(row.completion_status)) &&
      Number(row.duration_seconds) > 0 &&
      Number(row.server_time_seconds) >= Number(row.duration_seconds) * 0.95,
  }))

  return applySequentialOnboardingProgress(rawLessons, recordedTotalLesson, autoCompleted)
}

export async function currentTheoryAssignment(client: PoolClient) {
  const result = await client.query(
    `SELECT id, assignment_title FROM training_video_assignments
     WHERE assignment_context = 'input_training' AND target_ref = 'final_exam'
     ORDER BY id DESC LIMIT 1 FOR SHARE`,
  )
  return result.rows[0] as { id: number; assignment_title: string } | undefined
}

export async function theoryQuestions(client: PoolClient, assignmentId: number): Promise<TheoryQuestion[]> {
  const result = await client.query(
    `SELECT id, question_text, question_type, options, image_url, correct_answer, points
     FROM training_assignment_questions WHERE assignment_id = $1
     ORDER BY order_number ASC NULLS LAST, id ASC`,
    [assignmentId],
  )
  return result.rows.map((row) => ({ ...row, id: Number(row.id), points: Number(row.points) }))
}

function validAnswers(value: unknown, questions: TheoryQuestion[]) {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
  const validIds = new Set(questions.map((question) => String(question.id)))
  return Object.fromEntries(Object.entries(source)
    .filter(([id, answer]) => validIds.has(id) && typeof answer === 'string')
    .map(([id, answer]) => [id, String(answer).slice(0, 1000)]))
}

export async function closeTheoryAttempt(
  client: PoolClient,
  attemptId: number,
  submittedAnswers?: unknown,
) {
  const result = await client.query(
    `SELECT * FROM onboarding_theory_attempts WHERE id = $1 FOR UPDATE`,
    [attemptId],
  )
  const attempt = result.rows[0]
  if (!attempt || attempt.status !== 'in_progress') return attempt
  const questions = attempt.questions_snapshot as TheoryQuestion[]
  const answers = submittedAnswers === undefined
    ? validAnswers(attempt.answers, questions)
    : validAnswers(submittedAnswers, questions)
  const grading = gradeTrainingAssignment(
    questions,
    Object.entries(answers).map(([question_id, answer_text]) => ({ question_id, answer_text })),
  )
  const closed = await client.query(
    `UPDATE onboarding_theory_attempts
     SET answers = $2::jsonb, status = 'graded', score = $3,
       closed_at = CASE WHEN deadline_at <= NOW() THEN deadline_at ELSE NOW() END
     WHERE id = $1 AND status = 'in_progress' RETURNING *`,
    [attemptId, JSON.stringify(answers), grading.normalizedScore],
  )
  if (attempt.candidate_id != null) {
    const candidateCode = await candidateCodeForExam(client, Number(attempt.candidate_id))
    const progress = await onboardingProgressForCodes(
      client, [candidateCode, `candidate-${attempt.candidate_id}`], 'pedagogy_training',
    )
    const completedLessons = progress.unlocked ? 4 : progress.lessons.filter((lesson) => lesson.complete).length
    await client.query(
    `UPDATE lecture_review_applications
     SET theory_score = $2, total_lesson = NULLIF($4, 0),
       training_status = CASE WHEN $4 >= 4 AND evaluation_score > 0
         THEN 'Đã hoàn thành tập huấn' ELSE 'Chưa hoàn thành tập huấn' END,
       updated_at = NOW()
     WHERE LOWER(TRIM(lms_code)) = $1
        OR LOWER(TRIM(lms_code)) IN (
          SELECT LOWER(TRIM(t.code)) FROM teachers t
          JOIN hr_candidates c ON c.id = $3
          WHERE t.hr_candidate_id = c.id
             OR (TRIM(COALESCE(c.email, '')) <> '' AND
                 LOWER(TRIM(c.email)) IN (
                   LOWER(TRIM(COALESCE(t.work_email, ''))),
                   LOWER(TRIM(COALESCE(t.personal_email, '')))
                 ))
        )`,
      [candidateCode, grading.normalizedScore, attempt.candidate_id, completedLessons],
    )
  } else if (attempt.teacher_code) {
    const teacherCode = String(attempt.teacher_code).trim().toLowerCase()
    const progress = await onboardingProgressForCodes(client, [teacherCode], 'teacher_onboarding')
    const completedLessons = progress.unlocked ? 4 : progress.lessons.filter((lesson) => lesson.complete).length
    await client.query(
      `UPDATE lecture_review_applications
       SET theory_score = $2, total_lesson = NULLIF($3, 0),
         training_status = CASE WHEN $3 >= 4 AND evaluation_score > 0
           THEN 'Đã hoàn thành tập huấn' ELSE 'Chưa hoàn thành tập huấn' END,
         updated_at = NOW()
       WHERE LOWER(TRIM(lms_code)) = $1`,
      [teacherCode, grading.normalizedScore, completedLessons],
    )
  }
  return closed.rows[0]
}

export function publicTheoryAttempt(attempt: Record<string, unknown> | null | undefined) {
  if (!attempt) return null
  const questions = attempt.questions_snapshot as TheoryQuestion[]
  const answers = validAnswers(attempt.answers, questions)
  return {
    id: Number(attempt.id), status: String(attempt.status),
    deadlineAt: attempt.deadline_at, startedAt: attempt.started_at,
    closedAt: attempt.closed_at, score: attempt.score == null ? null : Number(attempt.score),
    expired: attempt.status === 'graded' && attempt.closed_at != null &&
      new Date(String(attempt.closed_at)).getTime() >= new Date(String(attempt.deadline_at)).getTime(),
    questionCount: questions.length,
    answeredCount: questions.filter((question) => {
      const answer = answers[String(question.id)]
      if (question.question_type !== 'multiple_select') return Boolean(answer?.trim())
      try { return Array.isArray(JSON.parse(answer || '[]')) && JSON.parse(answer || '[]').length > 0 }
      catch { return false }
    }).length,
    answers,
    questions: attempt.status === 'in_progress'
      ? questions.map(({ correct_answer: _answer, ...question }) => question)
      : [],
  }
}
