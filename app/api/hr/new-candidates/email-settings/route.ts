import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { CandidateValidationError, isEmail } from '@/lib/new-candidates'
import { RECRUITMENT_HR_CONTACTS } from '@/lib/new-candidate-hr-contacts'
import { candidateEmailPreviewHtml } from '@/lib/new-candidate-email-templates'
import { RECRUITMENT_EMAIL_AREAS, RECRUITMENT_EMAIL_KINDS, type RecruitmentEmailArea, type RecruitmentEmailKind } from '@/lib/new-candidate-email-settings'
import { getRecruitmentTemplateDefaults, previewRecruitmentTemplate, readRecruitmentEmailSettings, validateRecruitmentTemplate } from '@/lib/new-candidate-email-settings-server'
import { readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

export const dynamic = 'force-dynamic'

async function authorize(request: NextRequest) {
  const access = await requireRecruitmentAccess(request)
  if (!access.ok) return access
  if (!access.canManage) return { ok: false as const, response: NextResponse.json({ error: 'Chỉ HR và Super Admin được quản lý mẫu email.' }, { status: 403 }) }
  return access
}

function getArea(request: NextRequest): RecruitmentEmailArea {
  const value = request.nextUrl.searchParams.get('area')
  if (!RECRUITMENT_EMAIL_AREAS.some(area => area.value === value)) throw new CandidateValidationError('Khu vực email không hợp lệ.')
  return value as RecruitmentEmailArea
}

function readContactField(value: unknown, maxLength: number, label: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength || /[\x00-\x1f\x7f]/.test(value)) throw new CandidateValidationError(`${label} không hợp lệ.`)
  return value.trim()
}

export async function GET(request: NextRequest) {
  try {
    const access = await authorize(request)
    if (!access.ok) return access.response
    const settings = await readRecruitmentEmailSettings(getArea(request))
    return NextResponse.json({ ...settings, defaults: getRecruitmentTemplateDefaults() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return recruitmentError(error) }
}

async function update(request: NextRequest, preview: boolean) {
  try {
    const access = await authorize(request)
    if (!access.ok) return access.response
    const area = getArea(request)
    const body = await readCandidateBody(request)
    if (!RECRUITMENT_EMAIL_KINDS.some(kind => kind.value === body.kind)) throw new CandidateValidationError('Loại mẫu email không hợp lệ.')
    const kind = body.kind as RecruitmentEmailKind
    const rawEmail = body.email === undefined ? RECRUITMENT_HR_CONTACTS[area].email : readContactField(body.email, 254, 'Email CC HR').toLowerCase()
    if (!isEmail(rawEmail)) throw new CandidateValidationError('Email CC HR không hợp lệ.')
    const contact = {
      area,
      name: readContactField(body.name, 120, 'Tên HR phụ trách'),
      email: rawEmail,
      phone: readContactField(body.phone, 50, 'Số liên hệ HR'),
      signaturePhone: readContactField(body.signaturePhone, 50, 'Số điện thoại chữ ký'),
    }
    const template = body.template === null ? null : validateRecruitmentTemplate(body.template)
    const settings = await readRecruitmentEmailSettings(area)
    const templates = { ...settings.templates }
    if (template) templates[kind] = template
    else delete templates[kind]

    if (preview) {
      const content = previewRecruitmentTemplate(kind, { ...settings, contact, templates })
      if (!content) throw new Error('Missing recruitment email preview')
      return NextResponse.json({ ...content, html: candidateEmailPreviewHtml(content.html) }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const conflict = () => NextResponse.json({ error: 'Mẫu email của khu vực này vừa được thay đổi. Hãy tải lại trước khi lưu.' }, { status: 409 })
    if (body.version !== settings.version) return conflict()
    const result = settings.version === 0
      ? await pool.query(`INSERT INTO hr_candidate_email_settings (area, version, contact, templates, updated_by_email)
          VALUES ($1, 1, $2, $3, $4) ON CONFLICT (area) DO NOTHING RETURNING version`,
        [area, contact, templates, access.sessionEmail])
      : await pool.query(`UPDATE hr_candidate_email_settings SET contact = $2, templates = $3,
          updated_by_email = $4, version = version + 1, updated_at = NOW()
          WHERE area = $1 AND version = $5 RETURNING version`,
        [area, contact, templates, access.sessionEmail, settings.version])
    if (!result.rowCount) return conflict()
    return NextResponse.json({ contact, templates, version: result.rows[0].version, defaults: getRecruitmentTemplateDefaults() })
  } catch (error) { return recruitmentError(error) }
}

export async function POST(request: NextRequest) {
  return update(request, true)
}

export async function PATCH(request: NextRequest) {
  return update(request, false)
}
