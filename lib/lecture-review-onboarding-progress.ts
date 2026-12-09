import type { PoolClient } from 'pg'
import { onboardingProgressForCodes } from '@/lib/onboarding-theory-exam'
import { resolveTrainingTeacherCode } from '@/lib/training-teacher-code'

type TrainingStage = 'teacher_onboarding' | 'pedagogy_training'

/** Keep the lecture review columns in sync with the four currently assigned videos. */
export async function syncLectureReviewVideoProgress(
  client: PoolClient,
  teacherCode: string,
  aliases: string[],
  stage: TrainingStage,
): Promise<number> {
  const code = teacherCode.trim().toLowerCase()
  if (!code) return 0

  const progress = await onboardingProgressForCodes(client, aliases, stage)
  const completed = progress.unlocked ? 4 : progress.lessons.filter((lesson) => lesson.complete).length
  await client.query(
    `UPDATE lecture_review_applications
     SET total_lesson = NULLIF(GREATEST(COALESCE(total_lesson, 0), $2), 0),
         training_status = CASE WHEN GREATEST(COALESCE(total_lesson, 0), $2) >= 4
           AND theory_score IS NOT NULL AND evaluation_score > 0
           THEN 'Đã hoàn thành tập huấn' ELSE 'Chưa hoàn thành tập huấn' END,
         updated_at = NOW()
     WHERE LOWER(TRIM(lms_code)) = $1`,
    [code, completed],
  )
  return completed
}

/** Reconcile a newly registered review with video progress recorded before registration. */
export async function syncLectureReviewVideoProgressForTeacher(
  client: PoolClient,
  teacherCode: string,
): Promise<number> {
  const { canonicalCode, aliases } = await resolveTrainingTeacherCode(client, teacherCode)
  const candidate = await client.query(
    `SELECT c.id, c.candidate_code FROM teachers t
     JOIN hr_candidates c ON c.is_deleted = false AND (
       t.hr_candidate_id = c.id OR
       (TRIM(COALESCE(c.email, '')) <> '' AND LOWER(TRIM(c.email)) IN (
         LOWER(TRIM(COALESCE(t.work_email, ''))),
         LOWER(TRIM(COALESCE(t.personal_email, '')))
       )))
     WHERE LOWER(TRIM(t.code)) = $1
     ORDER BY CASE WHEN t.hr_candidate_id = c.id THEN 0 ELSE 1 END, c.id DESC LIMIT 1`,
    [canonicalCode],
  )
  const candidateRow = candidate.rows[0]
  const allCodes = Array.from(new Set([
    ...aliases,
    candidateRow?.candidate_code ? String(candidateRow.candidate_code).trim().toLowerCase() : '',
    candidateRow?.id ? `candidate-${candidateRow.id}` : '',
  ].filter(Boolean)))
  const teacherStageProgress = await client.query(
    `SELECT 1 FROM training_teacher_video_scores score
     JOIN training_videos video ON video.id = score.video_id
     WHERE video.video_category = 'onboarding'
       AND video.onboarding_stage = 'teacher_onboarding'
       AND LOWER(TRIM(score.teacher_code)) = ANY($1::text[])
     LIMIT 1`,
    [allCodes],
  )
  const stage: TrainingStage = teacherStageProgress.rowCount ? 'teacher_onboarding' : 'pedagogy_training'
  return syncLectureReviewVideoProgress(client, canonicalCode, allCodes, stage)
}
