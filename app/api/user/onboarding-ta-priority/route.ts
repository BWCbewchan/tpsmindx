import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import {
  hasTaRole,
  isNewTaAccountSinceCutoff,
  resolveTaBannerPayload,
  type OnboardingBannerVideo,
} from '@/lib/onboarding-ta-banner'
import {
  closeTheoryAttempt,
  currentTheoryAssignment,
  onboardingProgressForCodes,
} from '@/lib/onboarding-theory-exam'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response

  const email = auth.sessionEmail.trim().toLowerCase()
  if (email.endsWith('@candidate.local')) {
    return NextResponse.json(
      resolveTaBannerPayload({
        isTA: false,
        isNewAccount: false,
        lessons: [],
        unlocked: false,
        examStatus: 'not_started',
        nextVideo: null,
      }),
    )
  }

  try {
    const [teacherResult, appUserResult] = await Promise.all([
      pool.query(
        `SELECT
           t.*,
           to_char(t.created_at::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS teacher_created_at_utc
         FROM teachers t
         WHERE LOWER(TRIM(t.work_email)) = $1
            OR LOWER(TRIM(t.personal_email)) = $1
            OR LOWER(TRIM(t."Work email")) = $1
         ORDER BY CASE WHEN LOWER(TRIM(t.work_email)) = $1 THEN 0 ELSE 1 END
         LIMIT 1`,
        [email],
      ),
      pool.query(
        `SELECT
           u.id,
           u.role,
           to_char(u.created_at::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS app_user_created_at_utc,
           COALESCE(
             ARRAY_AGG(ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL),
             ARRAY[]::text[]
           ) AS role_codes
         FROM app_users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         WHERE LOWER(TRIM(u.email)) = $1 AND u.is_active = true
         GROUP BY u.id
         LIMIT 1`,
        [email],
      ),
    ])

    const teacherRow = teacherResult.rows[0] as Record<string, unknown> | undefined
    const appUserRow = appUserResult.rows[0] as
      | {
          id: number
          role: string | null
          app_user_created_at_utc: string | null
          role_codes: string[] | null
        }
      | undefined

    const teacherRoles = teacherRow
      ? Object.entries(teacherRow)
          .filter(([key]) => /role|position|chuc_vu|vi_tri/i.test(key))
          .map(([, value]) => String(value ?? ''))
      : []

    const isTA = hasTaRole([
      String(auth.resolvedAccess.role || ''),
      String(appUserRow?.role || ''),
      ...teacherRoles,
      ...(Array.isArray(appUserRow?.role_codes) ? appUserRow.role_codes : []),
    ])

    const isNewAccount = isTA
      ? isNewTaAccountSinceCutoff({
          hasTeacherRow: Boolean(teacherRow),
          teacherCreatedAtUtc: teacherRow?.teacher_created_at_utc
            ? String(teacherRow.teacher_created_at_utc)
            : null,
          hasAppUserRow: Boolean(appUserRow),
          appUserCreatedAtUtc: appUserRow?.app_user_created_at_utc ?? null,
          teacherJoinedDate: teacherRow?.joined_date
            ? String(teacherRow.joined_date)
            : null,
          cutoffIso: process.env.ONBOARDING_TA_BANNER_CUTOFF_AT,
        })
      : false

    if (!isTA || !isNewAccount) {
      return NextResponse.json(
        resolveTaBannerPayload({
          isTA,
          isNewAccount,
          lessons: [],
          unlocked: false,
          examStatus: 'not_started',
          nextVideo: null,
        }),
      )
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const teacherCode = teacherRow?.code
        ? String(teacherRow.code).trim().toLowerCase()
        : null

      let candidateId: number | null = null
      let candidateCode = ''
      if (teacherRow) {
        const linkedCandidate = await client.query(
          `SELECT id, LOWER(TRIM(candidate_code)) AS code
           FROM hr_candidates
           WHERE is_deleted = false AND (id = $1 OR LOWER(TRIM(email)) = $2)
           ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END, id DESC
           LIMIT 1`,
          [Number(teacherRow.hr_candidate_id) || 0, email],
        )
        const candidate = linkedCandidate.rows[0]
        if (candidate) {
          candidateId = Number(candidate.id)
          candidateCode = String(candidate.code || '').trim().toLowerCase()
        }
      }

      const codes = Array.from(
        new Set(
          [
            teacherCode || '',
            String(teacherRow?.user_name || '').trim().toLowerCase(),
            String(teacherRow?.work_email || email).split('@')[0].trim().toLowerCase(),
            candidateCode,
            candidateId ? `candidate-${candidateId}` : '',
          ].filter(Boolean),
        ),
      )

      const [progress, assignment] = await Promise.all([
        onboardingProgressForCodes(client, codes, 'teacher_onboarding'),
        currentTheoryAssignment(client),
      ])

      let attempt: Record<string, unknown> | null = null
      if (assignment && teacherCode) {
        const attemptRes = await client.query(
          `SELECT * FROM onboarding_theory_attempts
           WHERE teacher_code = $1 AND assignment_id = $2
           LIMIT 1`,
          [teacherCode, assignment.id],
        )
        attempt = (attemptRes.rows[0] as Record<string, unknown>) || null
        if (
          attempt?.status === 'in_progress' &&
          new Date(String(attempt.deadline_at)).getTime() <= Date.now()
        ) {
          attempt = await closeTheoryAttempt(client, Number(attempt.id))
        }
      }

      const examStatus: 'not_started' | 'in_progress' | 'graded' =
        attempt?.status === 'graded'
          ? 'graded'
          : attempt?.status === 'in_progress'
            ? 'in_progress'
            : 'not_started'

      let nextVideo: OnboardingBannerVideo | null = null
      if (!progress.unlocked) {
        const nextLesson =
          progress.lessons.find((lesson) => !lesson.complete && lesson.accessible) ||
          progress.lessons.find((lesson) => !lesson.complete) ||
          null
        if (nextLesson) {
          const videoRes = await client.query(
            `SELECT id, title, video_link, lesson_number, duration_minutes, duration_seconds
             FROM training_videos
             WHERE id = $1
               AND video_category = 'onboarding'
               AND onboarding_stage = 'teacher_onboarding'
               AND status = 'active'
             LIMIT 1`,
            [nextLesson.id],
          )
          const row = videoRes.rows[0]
          if (row?.video_link) {
            nextVideo = {
              id: Number(row.id),
              title: String(row.title || nextLesson.title),
              video_link: String(row.video_link),
              lesson_number: row.lesson_number != null ? Number(row.lesson_number) : nextLesson.lessonNumber,
              duration_minutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
              duration_seconds: row.duration_seconds != null ? Number(row.duration_seconds) : null,
            }
          }
        }
      }

      await client.query('COMMIT')

      return NextResponse.json(
        resolveTaBannerPayload({
          isTA: true,
          isNewAccount: true,
          lessons: progress.lessons,
          unlocked: progress.unlocked,
          examStatus,
          nextVideo,
          examTitle: assignment?.assignment_title || null,
        }),
      )
    } catch (innerError) {
      await client.query('ROLLBACK')
      throw innerError
    } finally {
      client.release()
    }
  } catch (error) {
    console.error('[Onboarding TA priority]', error)
    return NextResponse.json(
      { success: false, error: 'Không thể kiểm tra tiến độ đào tạo đầu vào.' },
      { status: 500 },
    )
  }
}
