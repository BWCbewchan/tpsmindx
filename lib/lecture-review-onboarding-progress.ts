import type { PoolClient } from 'pg'
import { onboardingProgressForCodes } from '@/lib/onboarding-theory-exam'
import { resolveTrainingTeacherCode } from '@/lib/training-teacher-code'

type LectureReviewVideoStage = 'teacher_onboarding'

/** Keep the lecture review columns in sync with the four currently assigned teacher_onboarding videos. */
export async function syncLectureReviewVideoProgress(
  client: PoolClient,
  teacherCode: string,
  aliases: string[],
  stage: LectureReviewVideoStage = 'teacher_onboarding',
): Promise<number> {
  const code = teacherCode.trim().toLowerCase()
  if (!code) return 0

  const matchCodes = Array.from(
    new Set([code, ...aliases.map((item) => item.trim().toLowerCase())].filter(Boolean)),
  )

  const progress = await onboardingProgressForCodes(client, matchCodes, stage)
  const completed = progress.unlocked ? 4 : progress.lessons.filter((lesson) => lesson.complete).length
  await client.query(
    `UPDATE lecture_review_applications
     SET total_lesson = NULLIF(GREATEST(COALESCE(total_lesson, 0), $2), 0),
         training_status = CASE WHEN GREATEST(COALESCE(total_lesson, 0), $2) >= 4
           AND theory_score IS NOT NULL AND evaluation_score > 0
           THEN 'Đã hoàn thành tập huấn' ELSE 'Chưa hoàn thành tập huấn' END,
         updated_at = NOW()
     WHERE LOWER(TRIM(lms_code)) = ANY($1::text[])`,
    [matchCodes, completed],
  )
  return completed
}

/** Reconcile a newly registered review with teacher_onboarding video progress recorded before registration. */
export async function syncLectureReviewVideoProgressForTeacher(
  client: PoolClient,
  teacherCode: string,
): Promise<number> {
  const { canonicalCode, aliases } = await resolveTrainingTeacherCode(client, teacherCode)
  return syncLectureReviewVideoProgress(client, canonicalCode, aliases, 'teacher_onboarding')
}
