import { NextRequest, NextResponse } from 'next/server'
import {
  exchangeHrCalendarOAuthCode,
  fetchGoogleAccountProfile,
  saveOAuthCalendarConnection,
  verifyOAuthStateCookieValue,
} from '@/lib/hr-google-calendar'
import { OAUTH_STATE_COOKIE } from '../start/route'

export const dynamic = 'force-dynamic'

function resolveOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.trim()
  if (proto && host) return `${proto}://${host}`
  return request.nextUrl.origin
}

function redirectWithStatus(origin: string, returnTo: string, status: 'connected' | 'error', message?: string) {
  const target = new URL(returnTo || '/admin/hr-new-candidates', origin)
  target.searchParams.set('calendarStatus', status)
  if (message) target.searchParams.set('calendarMessage', message.slice(0, 200))
  const response = NextResponse.redirect(target)
  response.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: origin.startsWith('https://'),
    path: '/api/hr/calendar-settings/oauth/callback',
    maxAge: 0,
  })
  return response
}

export async function GET(request: NextRequest) {
  const origin = resolveOrigin(request)
  const rawCookie = request.cookies.get(OAUTH_STATE_COOKIE)?.value || ''
  const statePayload = verifyOAuthStateCookieValue(rawCookie)
  const returnTo = statePayload?.returnTo || '/admin/hr-new-candidates'

  const oauthError = request.nextUrl.searchParams.get('error')
  if (oauthError) {
    return redirectWithStatus(
      origin,
      returnTo,
      'error',
      oauthError === 'access_denied' ? 'Bạn đã hủy cấp quyền Google Calendar.' : `Google trả về lỗi: ${oauthError}`,
    )
  }

  const code = request.nextUrl.searchParams.get('code') || ''
  const state = request.nextUrl.searchParams.get('state') || ''
  if (!statePayload || !state || state !== statePayload.state || !code) {
    return redirectWithStatus(origin, returnTo, 'error', 'Phiên kết nối Google Calendar không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.')
  }

  try {
    const redirectUri = `${origin}/api/hr/calendar-settings/oauth/callback`
    const tokens = await exchangeHrCalendarOAuthCode(code, redirectUri)
    const profile = await fetchGoogleAccountProfile(tokens.accessToken)
    await saveOAuthCalendarConnection({
      connectedEmail: profile.email,
      refreshToken: tokens.refreshToken,
      calendarId: 'primary',
      calendarName: `${profile.email} (Lịch chính)`,
      connectedByEmail: statePayload.userEmail,
    })
    return redirectWithStatus(origin, returnTo, 'connected', `Đã kết nối Google Calendar với ${profile.email}.`)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không hoàn tất kết nối Google Calendar.'
    return redirectWithStatus(origin, returnTo, 'error', message)
  }
}
