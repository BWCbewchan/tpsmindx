import { withApiProtection } from '@/lib/api-protection'
import { requireBearerOrSessionCookie } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { getTeacherCheckCong } from '@/lib/check-cong-service'
import { parseSalaryRate } from '@/lib/salary-rank-table'
import {
  getCheckCongFeedbackSetting,
  getFeedbacksForKeys,
  submitCheckCongFeedback,
} from '@/lib/check-cong-feedback'
import { NextRequest, NextResponse } from 'next/server'

function textValue(value: unknown): string {
  return String(value ?? '').trim()
}

async function findTeacherForCheckCong(identity: string) {
  const normalized = identity.trim().toLowerCase()
  const username = normalized.includes('@')
    ? normalized.split('@')[0] || normalized
    : normalized

  const result = await pool.query(
    `
    SELECT
      code,
      COALESCE(
        NULLIF(TRIM(user_name), ''),
        NULLIF(TRIM("User name"), '')
      ) AS user_name,
      COALESCE(
        NULLIF(TRIM(work_email), ''),
        NULLIF(TRIM("Work email"), '')
      ) AS work_email,
      NULLIF(TRIM(personal_email), '') AS personal_email,
      COALESCE(
        NULLIF(TRIM(full_name), ''),
        NULLIF(TRIM("Full name"), '')
      ) AS full_name,
      rate_k12_check,
      rank_k12_check
    FROM teachers
    WHERE LOWER(TRIM(COALESCE(work_email, ''))) = $1
       OR LOWER(TRIM(COALESCE("Work email", ''))) = $1
       OR LOWER(TRIM(COALESCE(personal_email, ''))) = $1
       OR LOWER(TRIM(COALESCE(user_name, ''))) = $2
       OR LOWER(TRIM(COALESCE("User name", ''))) = $2
       OR LOWER(TRIM(COALESCE(code, ''))) = $2
       OR LOWER(TRIM(SPLIT_PART(COALESCE(work_email, ''), '@', 1))) = $2
       OR LOWER(TRIM(SPLIT_PART(COALESCE("Work email", ''), '@', 1))) = $2
       OR LOWER(TRIM(SPLIT_PART(COALESCE(personal_email, ''), '@', 1))) = $2
    LIMIT 1
    `,
    [normalized, username],
  )

  return (result.rows[0] as Record<string, unknown> | undefined) ?? null
}

function buildTeacherCheckCongInput(
  authEmail: string,
  teacher: Record<string, unknown>,
  month: string,
) {
  return {
    email: textValue(teacher.work_email) || authEmail,
    sessionEmail: authEmail,
    personalEmail: textValue(teacher.personal_email),
    username: textValue(teacher.user_name),
    code: textValue(teacher.code),
    fullName: textValue(teacher.full_name),
    month,
    hourlyRate: parseSalaryRate(teacher.rate_k12_check, teacher.rank_k12_check),
  }
}

export const GET = withApiProtection(async (request: NextRequest) => {
  try {
    const auth = await requireBearerOrSessionCookie(request)
    if (!auth.ok) return auth.response

    const month = String(request.nextUrl.searchParams.get('month') || 'latest')
    const teacher = await findTeacherForCheckCong(auth.sessionEmail)

    if (!teacher) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy hồ sơ giáo viên' },
        { status: 404 },
      )
    }

    const rate = parseSalaryRate(teacher.rate_k12_check, teacher.rank_k12_check)
    const checkCong = await getTeacherCheckCong(
      { ...buildTeacherCheckCongInput(auth.sessionEmail, teacher, month),
        previewSalaryAdjustment: request.nextUrl.searchParams.get('salaryPreview') === '1' },
    )

    const feedbacks = await getFeedbacksForKeys(
      checkCong.records.map((record) => record.checkKey),
    )
    const records = checkCong.records.map((record) => ({
      ...record,
      feedback: feedbacks.get(record.checkKey) ?? null,
    }))
    const feedbackSetting = await getCheckCongFeedbackSetting()

    return NextResponse.json({
      success: true,
      teacher: {
        code: teacher.code,
        userName: teacher.user_name,
        fullName: teacher.full_name,
        rate,
        rank: teacher.rank_k12_check,
      },
      ...checkCong,
      records,
      feedbackSetting,
      estimatedSalary: checkCong.summary.estimatedSalary,
      grossEstimatedSalary: checkCong.summary.grossEstimatedSalary,
      salaryTaxAmount: checkCong.summary.salaryTaxAmount,
    })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể tải dữ liệu check công'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
})

export const POST = withApiProtection(async (request: NextRequest) => {
  try {
    const auth = await requireBearerOrSessionCookie(request)
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => ({}))) as {
      checkKey?: string
      content?: string
      month?: string
    }
    const checkKey = String(body.checkKey || '').trim()
    const content = String(body.content || '').trim()
    if (!checkKey) {
      return NextResponse.json(
        { success: false, error: 'Thiếu mã dòng công cần phản hồi' },
        { status: 400 },
      )
    }

    const teacher = await findTeacherForCheckCong(auth.sessionEmail)

    if (!teacher) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy hồ sơ giáo viên' },
        { status: 404 },
      )
    }

    const checkCong = await getTeacherCheckCong(
      buildTeacherCheckCongInput(
        auth.sessionEmail,
        teacher,
        String(body.month || 'latest'),
      ),
    )
    const record = checkCong.records.find((item) => item.checkKey === checkKey)
    if (!record) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy dòng công thuộc tài khoản này' },
        { status: 404 },
      )
    }

    const feedback = await submitCheckCongFeedback({
      record,
      teacherEmail: record.workEmail || textValue(teacher.work_email) || auth.sessionEmail,
      content,
    })

    return NextResponse.json({ success: true, feedback })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể gửi phản hồi công'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
})
