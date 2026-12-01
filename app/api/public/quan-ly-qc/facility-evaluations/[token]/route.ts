import {
  FACILITY_EVALUATION_CRITERIA,
  FACILITY_EVALUATION_RECIPIENT_ROLE_CODES,
  convertFacilityScoreToTen,
} from '@/lib/facility-evaluation'
import {
  queryFacilityEvaluationLeaders,
} from '@/lib/facility-evaluation-options'
import { getAllActiveCenters } from '@/lib/center-access'
import pool from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ token: string }>
}

type CenterRow = {
  id: number
  full_name: string
  short_code: string | null
  display_name?: string | null
  region: string | null
}

type PublicFormRow = {
  id: number
  form_month: string
  public_token: string
  created_by_email: string
  is_active: boolean
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim()
}

function mapCenter(row: CenterRow) {
  return {
    id: Number(row.id),
    fullName: normalizeText(row.full_name),
    displayName: normalizeText(row.display_name || row.full_name),
    shortCode: normalizeText(row.short_code) || null,
    region: normalizeText(row.region) || null,
  }
}

function isFacilityEvaluationCenter(row: CenterRow): boolean {
  const key = [row.full_name, row.display_name, row.short_code]
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
  return !key.includes('testmail')
}

function filterFacilityEvaluationCenters(centers: CenterRow[]): CenterRow[] {
  return centers.filter(isFacilityEvaluationCenter)
}

async function getPublicForm(token: string): Promise<PublicFormRow | null> {
  const result = await pool.query(
    `SELECT id, form_month, public_token, created_by_email, is_active
     FROM facility_evaluation_forms
     WHERE public_token = $1
     LIMIT 1`,
    [token],
  )
  return (result.rows[0] as PublicFormRow | undefined) ?? null
}

function publicFormUnavailableResponse(publicForm: PublicFormRow | null) {
  if (!publicForm) {
    return NextResponse.json(
      {
        success: false,
        code: 'FORM_NOT_FOUND',
        error: 'Không tìm thấy phiếu đánh giá từ đường link này.',
      },
      { status: 404 },
    )
  }

  if (!publicForm.is_active) {
    return NextResponse.json(
      {
        success: false,
        code: 'FORM_DISABLED',
        error: 'Phiếu đánh giá này đã tạm ngừng hoạt động.',
      },
      { status: 410 },
    )
  }

  return null
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { token } = await context.params
    const publicForm = await getPublicForm(normalizeText(token))
    if (!publicForm || !publicForm.is_active) {
      return publicFormUnavailableResponse(publicForm)!
    }

    const centers = filterFacilityEvaluationCenters(
      (await getAllActiveCenters()) as CenterRow[],
    )
    const leaders = await queryFacilityEvaluationLeaders(centers)

    return NextResponse.json({
      success: true,
      formMonth: publicForm.form_month,
      centers: centers.map(mapCenter),
      leaders,
      criteria: FACILITY_EVALUATION_CRITERIA,
    })
  } catch (error) {
    console.error('[public facility-evaluations] GET error:', error)
    return NextResponse.json(
      { success: false, error: 'Không thể tải form đánh giá cơ sở' },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { token } = await context.params
    const publicForm = await getPublicForm(normalizeText(token))
    if (!publicForm || !publicForm.is_active) {
      return publicFormUnavailableResponse(publicForm)!
    }

    const body = await request.json().catch(() => ({}))
    const centerId = Number(body?.centerId)
    const leaderId = normalizeText(body?.leaderId)
    const improvementNote = normalizeText(body?.improvementNote).slice(0, 10000)
    const recipientRole = normalizeText(body?.recipientRole || body?.manualRecipientRole)
      .toUpperCase()
      .slice(0, 20)

    if (!Number.isInteger(centerId) || centerId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Vui lòng chọn cơ sở' },
        { status: 400 },
      )
    }

    const centers = filterFacilityEvaluationCenters(
      (await getAllActiveCenters()) as CenterRow[],
    )
    const selectedCenter = centers.find((center) => Number(center.id) === centerId)
    if (!selectedCenter) {
      return NextResponse.json(
        { success: false, error: 'Cơ sở không hợp lệ' },
        { status: 400 },
      )
    }

    const allowedRecipientRole = FACILITY_EVALUATION_RECIPIENT_ROLE_CODES.includes(
      recipientRole as (typeof FACILITY_EVALUATION_RECIPIENT_ROLE_CODES)[number],
    )
    if (!allowedRecipientRole) {
      return NextResponse.json(
        { success: false, error: 'Vui lòng chọn vai trò CM hoặc CSL' },
        { status: 400 },
      )
    }

    const leaders = await queryFacilityEvaluationLeaders(centers)

    const leader = leaders.find(
      (item) => item.id === leaderId && item.centerId === centerId,
    )
    if (!leader) {
      return NextResponse.json(
        { success: false, error: 'Vui lòng chọn leader thuộc khu vực của cơ sở' },
        { status: 400 },
      )
    }

    const rawScores = FACILITY_EVALUATION_CRITERIA.map((criterion) => {
      const rawValue = Number(body?.scores?.[criterion.key])
      if (!Number.isInteger(rawValue) || rawValue < 1 || rawValue > 5) {
        throw new Error(`Vui lòng chọn điểm cho tiêu chí: ${criterion.label}`)
      }
      return rawValue
    })

    if (!improvementNote) {
      return NextResponse.json(
        { success: false, error: 'Vui lòng nhập nội dung góp ý ở tiêu chí 6' },
        { status: 400 },
      )
    }

    const convertedScores = rawScores.map(convertFacilityScoreToTen)
    const totalScore =
      convertedScores.reduce((sum, score) => sum + score, 0) /
      convertedScores.length
    const answers = FACILITY_EVALUATION_CRITERIA.map((criterion, index) => ({
      criterionKey: criterion.key,
      criterion: criterion.label,
      rawScore: rawScores[index],
      score: convertedScores[index],
    }))

    const result = await pool.query(
      `
      INSERT INTO facility_evaluations (
        form_month,
        center_id,
        center_name,
        center_short_code,
        center_region,
        recipient_id,
        recipient_name,
        recipient_email,
        recipient_role_code,
        recipient_role_name,
        leader_code,
        leader_name,
        leader_email,
        leader_role_code,
        leader_role_name,
        criterion_1_raw,
        criterion_1_score,
        criterion_2_raw,
        criterion_2_score,
        criterion_3_raw,
        criterion_3_score,
        criterion_4_raw,
        criterion_4_score,
        criterion_5_raw,
        criterion_5_score,
        total_score,
        improvement_note,
        answers,
        created_by_email
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25,
        $26, $27, $28::jsonb, $29
      )
      RETURNING id
      `,
      [
        publicForm.form_month,
        centerId,
        selectedCenter.full_name,
        selectedCenter.short_code || null,
        selectedCenter.region || null,
        `role:${recipientRole}:${centerId}`,
        recipientRole,
        null,
        recipientRole,
        recipientRole,
        leader.code,
        leader.fullName,
        leader.email,
        leader.roleCode,
        leader.roleName,
        rawScores[0],
        convertedScores[0],
        rawScores[1],
        convertedScores[1],
        rawScores[2],
        convertedScores[2],
        rawScores[3],
        convertedScores[3],
        rawScores[4],
        convertedScores[4],
        totalScore,
        improvementNote,
        JSON.stringify({
          source: 'public_facility_evaluation_form',
          formId: publicForm.id,
          publicToken: publicForm.public_token,
          criteria: answers,
          criterion6: improvementNote,
          recipientSource: 'role_selection',
        }),
        `public-form:${publicForm.id}`,
      ],
    )

    return NextResponse.json({
      success: true,
      recordId: Number(result.rows[0]?.id),
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Không thể gửi form đánh giá cơ sở'
    console.error('[public facility-evaluations] POST error:', error)
    return NextResponse.json({ success: false, error: message }, { status: 400 })
  }
}
