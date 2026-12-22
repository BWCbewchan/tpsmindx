import { NextRequest, NextResponse } from 'next/server'
import {
  createAndSelectOAuthCalendar,
  disconnectHrCalendar,
  generateAppsScriptSecret,
  getHrCalendarStatus,
  resetHrCalendarToEnv,
  saveAppsScriptCalendarConnection,
  saveOAuthClientCredentials,
  selectOAuthCalendar,
  testHrCalendarConnection,
} from '@/lib/hr-google-calendar'
import { CandidateValidationError } from '@/lib/new-candidates'
import { readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

export const dynamic = 'force-dynamic'

function resolveOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.trim()
  if (proto && host) return `${proto}://${host}`
  return request.nextUrl.origin
}

async function authorize(request: NextRequest) {
  const access = await requireRecruitmentAccess(request)
  if (!access.ok) return access
  if (!access.canManage) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Chỉ HR và Super Admin được cấu hình Google Calendar.' }, { status: 403 }),
    }
  }
  return access
}

export async function GET(request: NextRequest) {
  try {
    const access = await authorize(request)
    if (!access.ok) return access.response
    const status = await getHrCalendarStatus()
    const oauthRedirectUri = `${resolveOrigin(request)}/api/hr/calendar-settings/oauth/callback`
    return NextResponse.json({ ...status, oauthRedirectUri }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return recruitmentError(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const access = await authorize(request)
    if (!access.ok) return access.response
    const body = await readCandidateBody(request)
    const action = typeof body.action === 'string' ? body.action : ''
    const oauthRedirectUri = `${resolveOrigin(request)}/api/hr/calendar-settings/oauth/callback`

    if (action === 'generate-secret') {
      return NextResponse.json({ secret: generateAppsScriptSecret() }, { headers: { 'Cache-Control': 'no-store' } })
    }

    if (action === 'test') {
      const verify = await testHrCalendarConnection()
      const status = await getHrCalendarStatus()
      return NextResponse.json(
        { ok: verify.ok, error: verify.error, status: { ...status, oauthRedirectUri } },
        { status: verify.ok ? 200 : 422, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    if (action === 'disconnect') {
      await disconnectHrCalendar(access.sessionEmail)
      const status = await getHrCalendarStatus()
      return NextResponse.json({ ok: true, status: { ...status, oauthRedirectUri } })
    }

    if (action === 'reset-env') {
      await resetHrCalendarToEnv()
      const status = await getHrCalendarStatus()
      return NextResponse.json({ ok: true, status: { ...status, oauthRedirectUri } })
    }

    if (action === 'save-oauth-client') {
      const result = await saveOAuthClientCredentials({
        clientId: typeof body.clientId === 'string' ? body.clientId : '',
        clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : '',
        updatedByEmail: access.sessionEmail,
      })
      if (!result.ok) {
        return NextResponse.json({ error: result.error || 'Không thể lưu cấu hình Google OAuth.' }, { status: 400 })
      }
      const status = await getHrCalendarStatus()
      return NextResponse.json({ ok: true, status: { ...status, oauthRedirectUri } })
    }

    if (action === 'save-apps-script') {
      const result = await saveAppsScriptCalendarConnection({
        connectedEmail: typeof body.connectedEmail === 'string' ? body.connectedEmail : '',
        calendarId: typeof body.calendarId === 'string' ? body.calendarId : '',
        calendarName: typeof body.calendarName === 'string' ? body.calendarName : '',
        appsScriptUrl: typeof body.appsScriptUrl === 'string' ? body.appsScriptUrl : '',
        appsScriptSecret: typeof body.appsScriptSecret === 'string' ? body.appsScriptSecret : '',
        connectedByEmail: access.sessionEmail,
      })
      if (!result.ok) {
        return NextResponse.json({ error: result.error || 'Không thể lưu kết nối Apps Script.' }, { status: 400 })
      }
      const status = await getHrCalendarStatus()
      return NextResponse.json({ ok: true, status: { ...status, oauthRedirectUri } })
    }

    if (action === 'select-calendar') {
      const calendarId = typeof body.calendarId === 'string' ? body.calendarId.trim() : ''
      const calendarName = typeof body.calendarName === 'string' ? body.calendarName.trim() : ''
      if (!calendarId) throw new CandidateValidationError('Vui lòng chọn một lịch đích.')
      try {
        await selectOAuthCalendar({ calendarId, calendarName, updatedByEmail: access.sessionEmail })
      } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Không thể đổi lịch đích.' }, { status: 400 })
      }
      const status = await getHrCalendarStatus()
      return NextResponse.json({ ok: true, status: { ...status, oauthRedirectUri } })
    }

    if (action === 'create-calendar') {
      const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
      if (!summary) throw new CandidateValidationError('Vui lòng nhập tên lịch mới.')
      try {
        const created = await createAndSelectOAuthCalendar({ summary, updatedByEmail: access.sessionEmail })
        const status = await getHrCalendarStatus()
        return NextResponse.json({ ok: true, created, status: { ...status, oauthRedirectUri } })
      } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Không thể tạo lịch mới.' }, { status: 400 })
      }
    }

    throw new CandidateValidationError('Thao tác cấu hình Google Calendar không hợp lệ.')
  } catch (error) {
    return recruitmentError(error)
  }
}
