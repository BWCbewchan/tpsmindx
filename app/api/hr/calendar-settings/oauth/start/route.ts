import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { buildHrCalendarOAuthUrl, createOAuthStateCookieValue, getHrCalendarOAuthClient } from '@/lib/hr-google-calendar'
import { readCandidateBody, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

export const dynamic = 'force-dynamic'
export const OAUTH_STATE_COOKIE = 'tps_hr_cal_oauth_state'

function resolveOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.trim()
  if (proto && host) return `${proto}://${host}`
  return request.nextUrl.origin
}

function sanitizeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/admin/hr-new-candidates'
  const trimmed = value.trim()
  if (trimmed.startsWith('/admin/hr-new-candidates') || trimmed.startsWith('/admin/hr-candidates')) {
    return trimmed.split('#')[0]
  }
  return '/admin/hr-new-candidates'
}

export async function POST(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    if (!access.canManage) {
      return NextResponse.json({ error: 'Chỉ HR và Super Admin được kết nối Google Calendar.' }, { status: 403 })
    }
    if (!(await getHrCalendarOAuthClient())) {
      return NextResponse.json(
        { error: 'Chưa cấu hình Google Client ID & Client Secret. Vui lòng nhập và lưu ở Bước 1 trước.' },
        { status: 409 },
      )
    }
    const body = await readCandidateBody(request).catch(() => ({} as Record<string, unknown>))
    const loginHint = typeof body.email === 'string' ? body.email.trim() : ''
    const returnTo = sanitizeReturnPath(body.returnTo)
    const origin = resolveOrigin(request)
    const redirectUri = `${origin}/api/hr/calendar-settings/oauth/callback`
    const state = randomBytes(24).toString('hex')
    const cookieValue = createOAuthStateCookieValue({
      state,
      userEmail: access.sessionEmail,
      returnTo,
      exp: Date.now() + 10 * 60 * 1000,
    })
    const authUrl = await buildHrCalendarOAuthUrl({ redirectUri, state, loginHint })
    const response = NextResponse.json({ authUrl }, { headers: { 'Cache-Control': 'no-store' } })
    response.cookies.set(OAUTH_STATE_COOKIE, cookieValue, {
      httpOnly: true,
      sameSite: 'lax',
      secure: origin.startsWith('https://'),
      path: '/api/hr/calendar-settings/oauth/callback',
      maxAge: 600,
    })
    return response
  } catch (error) {
    return recruitmentError(error)
  }
}
