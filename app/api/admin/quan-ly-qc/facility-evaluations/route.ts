import {
  FACILITY_EVALUATION_ALLOWED_ROLE_CODES,
  FACILITY_EVALUATION_CRITERIA,
  FACILITY_EVALUATION_RECIPIENT_ROLE_CODES,
  convertFacilityScoreToTen,
  getVietnamMonthKey,
} from '@/lib/facility-evaluation'
import {
  queryFacilityEvaluationLeaders,
} from '@/lib/facility-evaluation-options'
import {
  requireBearerDbRoles,
  requireBearerDbRolesMutation,
} from '@/lib/auth-server'
import { getAccessibleCenters, getAllActiveCenters } from '@/lib/center-access'
import pool from '@/lib/db'
import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

type CenterRow = {
  id: number
  full_name: string
  short_code: string | null
  display_name?: string | null
  region: string | null
  email?: string | null
}

type FacilityEvaluationAccess = {
  allowed: boolean
  canViewAll: boolean
  roleCodes: string[]
  userRole: string
}

type PublicFacilityEvaluationFormRow = {
  id: number
  form_month: string
  public_token: string
  created_by_email: string
  created_at: string
  is_active: boolean
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim()
}

function normalizeKey(value: unknown): string {
  return normalizeText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function isMonthKey(value: string): boolean {
  return /^\d{4}-\d{2}$/.test(value)
}

function centerTokens(center: CenterRow): string[] {
  return [center.id, center.full_name, center.short_code, center.display_name]
    .map(normalizeKey)
    .filter(Boolean)
}

function centerIsAccessible(centerId: number, centers: CenterRow[]): boolean {
  return centers.some((center) => Number(center.id) === centerId)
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
  const key = normalizeKey([
    row.full_name,
    row.display_name,
    row.short_code,
    row.email,
  ].join(' '))
  return !key.includes('testmail')
}

function filterFacilityEvaluationCenters(centers: CenterRow[]): CenterRow[] {
  return centers.filter(isFacilityEvaluationCenter)
}

function mapRecord(row: any) {
  const scores = [
    Number(row.criterion_1_score) || 0,
    Number(row.criterion_2_score) || 0,
    Number(row.criterion_3_score) || 0,
    Number(row.criterion_4_score) || 0,
    Number(row.criterion_5_score) || 0,
  ]
  const rawScores = [
    Number(row.criterion_1_raw) || 0,
    Number(row.criterion_2_raw) || 0,
    Number(row.criterion_3_raw) || 0,
    Number(row.criterion_4_raw) || 0,
    Number(row.criterion_5_raw) || 0,
  ]

  return {
    id: Number(row.id),
    formMonth: row.form_month,
    centerId: row.center_id ? Number(row.center_id) : null,
    centerName: row.center_name,
    centerShortCode: row.center_short_code,
    centerRegion: row.center_region,
    recipientName: row.recipient_name,
    recipientEmail: row.recipient_email,
    recipientRoleCode: row.recipient_role_code,
    recipientRoleName: row.recipient_role_name,
    leaderCode: row.leader_code,
    leaderName: row.leader_name,
    leaderEmail: row.leader_email,
    leaderRoleCode: row.leader_role_code,
    leaderRoleName: row.leader_role_name,
    scores,
    rawScores,
    totalScore: Number(row.total_score) || 0,
    improvementNote: row.improvement_note || '',
    createdByEmail: row.created_by_email,
    createdByName: row.created_by_name || row.created_by_email,
    createdAt: row.created_at,
  }
}

function createPublicFormToken(): string {
  return randomBytes(24).toString('base64url')
}

function publicFormUrl(request: NextRequest, token: string): string {
  return `${request.nextUrl.origin}/public/quan-ly-qc/danh-gia-co-so/${encodeURIComponent(token)}`
}

function mapPublicForm(row: PublicFacilityEvaluationFormRow, request: NextRequest) {
  return {
    id: Number(row.id),
    formMonth: row.form_month,
    publicToken: row.public_token,
    publicUrl: publicFormUrl(request, row.public_token),
    createdByEmail: row.created_by_email,
    createdAt: row.created_at,
    isActive: Boolean(row.is_active),
  }
}

async function queryPublicForms(month?: string): Promise<PublicFacilityEvaluationFormRow[]> {
  const tableExists = await pool.query(
    `SELECT to_regclass('public.facility_evaluation_forms') AS table_name`,
  )
  if (!tableExists.rows[0]?.table_name) return []

  if (month) {
    const result = await pool.query(
      `SELECT id, form_month, public_token, created_by_email, created_at, is_active
       FROM facility_evaluation_forms
       WHERE form_month = $1
       ORDER BY created_at DESC`,
      [month],
    )
    return result.rows as PublicFacilityEvaluationFormRow[]
  }

  const result = await pool.query(
    `SELECT id, form_month, public_token, created_by_email, created_at, is_active
     FROM facility_evaluation_forms
     ORDER BY form_month DESC, created_at DESC
     LIMIT 100`,
  )
  return result.rows as PublicFacilityEvaluationFormRow[]
}

async function queryActivePublicForm(
  month: string,
): Promise<PublicFacilityEvaluationFormRow | null> {
  const result = await pool.query(
    `SELECT id, form_month, public_token, created_by_email, created_at, is_active
     FROM facility_evaluation_forms
     WHERE form_month = $1 AND is_active = true
     ORDER BY created_at DESC
     LIMIT 1`,
    [month],
  )
  return (result.rows[0] as PublicFacilityEvaluationFormRow | undefined) ?? null
}

async function getOrCreatePublicForm(
  month: string,
  createdByEmail: string,
): Promise<PublicFacilityEvaluationFormRow> {
  const existing = await queryActivePublicForm(month)
  if (existing) return existing

  try {
    const result = await pool.query(
      `INSERT INTO facility_evaluation_forms (
         form_month,
         public_token,
         created_by_email
       )
       VALUES ($1, $2, $3)
       RETURNING id, form_month, public_token, created_by_email, created_at, is_active`,
      [month, createPublicFormToken(), createdByEmail],
    )
    return result.rows[0] as PublicFacilityEvaluationFormRow
  } catch (error: any) {
    if (error?.code === '23505') {
      const afterConflict = await queryActivePublicForm(month)
      if (afterConflict) return afterConflict
    }
    throw error
  }
}

async function resolveFacilityEvaluationAccess(
  email: string,
  userRole: string,
): Promise<FacilityEvaluationAccess> {
  const normalized = email.trim().toLowerCase()
  const roleCodes = new Set<string>()

  const appUserResult = await pool.query(
    `SELECT id, role
     FROM app_users
     WHERE LOWER(email) = $1 AND is_active = true
     LIMIT 1`,
    [normalized],
  )
  const appUser = appUserResult.rows[0] as { id: number; role: string } | undefined

  if (appUser) {
    const appRoles = await pool.query(
      `SELECT UPPER(role_code::text) AS role_code
       FROM user_roles
       WHERE user_id = $1`,
      [appUser.id],
    )
    appRoles.rows.forEach((row: { role_code: string }) => {
      if (row.role_code) roleCodes.add(row.role_code)
    })
  }

  const allowedRoleCodes = new Set(FACILITY_EVALUATION_ALLOWED_ROLE_CODES)
  const canUseByRole = Array.from(roleCodes).some((roleCode) =>
    allowedRoleCodes.has(roleCode as (typeof FACILITY_EVALUATION_ALLOWED_ROLE_CODES)[number]),
  )
  const canViewAll =
    userRole === 'super_admin' ||
    userRole === 'admin' ||
    roleCodes.has('TM') ||
    roleCodes.has('TEGL+') ||
    roleCodes.has('AD') ||
    roleCodes.has('K12')

  return {
    allowed:
      userRole === 'super_admin' ||
      userRole === 'admin' ||
      canUseByRole,
    canViewAll,
    roleCodes: Array.from(roleCodes).sort(),
    userRole,
  }
}

async function getCentersForAccess(
  email: string,
  access: FacilityEvaluationAccess,
): Promise<CenterRow[]> {
  if (access.canViewAll) {
    return filterFacilityEvaluationCenters((await getAllActiveCenters()) as CenterRow[])
  }
  return filterFacilityEvaluationCenters((await getAccessibleCenters(email)) as CenterRow[])
}

async function queryRecords(
  month: string,
  centers: CenterRow[],
  access: FacilityEvaluationAccess,
  sessionEmail: string,
) {
  const params: unknown[] = [month]
  let where = 'WHERE fe.form_month = $1'

  if (!access.canViewAll) {
    const centerIds = centers.map((center) => Number(center.id)).filter(Number.isFinite)
    params.push(centerIds, sessionEmail)
    where += ` AND (fe.center_id = ANY($2::int[]) OR LOWER(fe.created_by_email) = LOWER($3))`
  }

  const result = await pool.query(
    `
    SELECT
      fe.*,
      COALESCE(u.display_name, fe.created_by_email) AS created_by_name
    FROM facility_evaluations fe
    LEFT JOIN app_users u ON LOWER(u.email) = LOWER(fe.created_by_email)
    ${where}
    ORDER BY fe.created_at DESC
    LIMIT 300
    `,
    params,
  )

  return result.rows.map(mapRecord)
}

export async function GET(request: NextRequest) {
  try {
    const gate = await requireBearerDbRoles(request, [
      'super_admin',
      'admin',
      'manager',
    ])
    if (!gate.ok) return gate.response

    const access = await resolveFacilityEvaluationAccess(
      gate.sessionEmail,
      gate.role,
    )
    if (!access.allowed) {
      return NextResponse.json(
        { success: false, error: 'Bạn không có quyền quản lý điểm đánh giá cơ sở' },
        { status: 403 },
      )
    }

    const requestedMonth = normalizeText(request.nextUrl.searchParams.get('month'))
    const formMonth = isMonthKey(requestedMonth)
      ? requestedMonth
      : getVietnamMonthKey()
    const centers = await getCentersForAccess(gate.sessionEmail, access)
    const [leaders, records, publicForms] = await Promise.all([
      queryFacilityEvaluationLeaders(centers),
      queryRecords(formMonth, centers, access, gate.sessionEmail),
      queryPublicForms(),
    ])

    return NextResponse.json({
      success: true,
      formMonth,
      access,
      centers: centers.map(mapCenter),
      leaders,
      records,
      publicForms: publicForms.map((form) => mapPublicForm(form, request)),
      criteria: FACILITY_EVALUATION_CRITERIA,
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Không thể tải dữ liệu đánh giá cơ sở'
    console.error('[facility-evaluations] GET error:', error)
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const gate = await requireBearerDbRolesMutation(request, [
      'super_admin',
      'admin',
      'manager',
    ])
    if (!gate.ok) return gate.response

    const access = await resolveFacilityEvaluationAccess(
      gate.sessionEmail,
      gate.role,
    )
    if (!access.allowed) {
      return NextResponse.json(
        { success: false, error: 'Bạn không có quyền gửi điểm đánh giá cơ sở' },
        { status: 403 },
      )
    }

    const body = await request.json().catch(() => ({}))
    const formMonthRaw = normalizeText(body?.formMonth)
    const action = normalizeText(body?.action)

    if (action === 'create_public_form') {
      if (!isMonthKey(formMonthRaw)) {
        return NextResponse.json(
          { success: false, error: 'Vui lòng chọn tháng trước khi tạo form' },
          { status: 400 },
        )
      }
      const formMonth = formMonthRaw
      const publicForm = await getOrCreatePublicForm(formMonth, gate.sessionEmail)
      return NextResponse.json({
        success: true,
        publicForm: mapPublicForm(publicForm, request),
      })
    }

    if (action === 'set_public_form_status') {
      const formId = Number(body?.formId)
      const isActive = body?.isActive === true
      if (!Number.isInteger(formId) || formId <= 0) {
        return NextResponse.json(
          { success: false, error: 'Form không hợp lệ' },
          { status: 400 },
        )
      }

      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const currentResult = await client.query(
          `SELECT id, form_month, public_token, created_by_email, created_at, is_active
           FROM facility_evaluation_forms
           WHERE id = $1
           FOR UPDATE`,
          [formId],
        )
        const current = currentResult.rows[0] as
          | PublicFacilityEvaluationFormRow
          | undefined
        if (!current) {
          await client.query('ROLLBACK')
          return NextResponse.json(
            { success: false, error: 'Không tìm thấy form cần cập nhật' },
            { status: 404 },
          )
        }

        if (isActive) {
          await client.query(
            `UPDATE facility_evaluation_forms
             SET is_active = false, updated_at = CURRENT_TIMESTAMP
             WHERE form_month = $1 AND id <> $2 AND is_active = true`,
            [current.form_month, formId],
          )
        }

        const updatedResult = await client.query(
          `UPDATE facility_evaluation_forms
           SET is_active = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING id, form_month, public_token, created_by_email, created_at, is_active`,
          [formId, isActive],
        )
        await client.query('COMMIT')

        return NextResponse.json({
          success: true,
          publicForm: mapPublicForm(
            updatedResult.rows[0] as PublicFacilityEvaluationFormRow,
            request,
          ),
        })
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    }

    const formMonth = isMonthKey(formMonthRaw) ? formMonthRaw : getVietnamMonthKey()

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

    const centers = await getCentersForAccess(gate.sessionEmail, access)
    if (!centerIsAccessible(centerId, centers)) {
      return NextResponse.json(
        { success: false, error: 'Bạn không có quyền đánh giá cơ sở này' },
        { status: 403 },
      )
    }

    const selectedCenter = centers.find((center) => Number(center.id) === centerId)!
    const centerKeySet = new Set(centerTokens(selectedCenter))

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
        { success: false, error: 'Vui lòng chọn một leader thuộc khu vực của cơ sở' },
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
      RETURNING *
      `,
      [
        formMonth,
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
          criteria: answers,
          criterion6: improvementNote,
          centerTokens: Array.from(centerKeySet),
          recipientSource: 'role_selection',
        }),
        gate.sessionEmail,
      ],
    )

    return NextResponse.json({
      success: true,
      record: mapRecord(result.rows[0]),
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Không thể lưu điểm đánh giá cơ sở'
    console.error('[facility-evaluations] POST error:', error)
    return NextResponse.json({ success: false, error: message }, { status: 400 })
  }
}
