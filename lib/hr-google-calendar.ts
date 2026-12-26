import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { PoolClient } from 'pg'
import pool from '@/lib/db'
import { decryptEmailCredential, encryptEmailCredential } from '@/lib/email-account-crypto'
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils'
import { isEmail, isWebUrl } from '@/lib/new-candidates'
import { resolveRecruitmentHrContact } from '@/lib/new-candidate-hr-contacts'

const TIME_ZONE = 'Asia/Ho_Chi_Minh'
const API = 'https://www.googleapis.com/calendar/v3'
const OAUTH_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const OAUTH_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo'
const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ')

const APPS_SCRIPT_URL_PATTERN = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/
const APPS_SCRIPT_SECRET_PATTERN = /^[a-f0-9]{64}$/i

type OAuthCalendarConfig = {
  mode: 'oauth'
  source: 'database' | 'env'
  calendarId: string
  calendarName: string
  connectedEmail: string
  clientId: string
  clientSecret: string
  refreshToken: string
}

type AppsScriptCalendarConfig = {
  mode: 'apps-script'
  source: 'database' | 'env'
  calendarId: string
  calendarName: string
  connectedEmail: string
  url: string
  secret: string
}

type CalendarConfig = OAuthCalendarConfig | AppsScriptCalendarConfig

type DbCalendarSettingsRow = {
  mode: 'oauth' | 'apps-script' | 'disabled'
  connected_email: string
  calendar_id: string
  calendar_name: string
  encrypted_refresh_token: string | null
  apps_script_url: string
  encrypted_apps_script_secret: string | null
  oauth_client_id?: string | null
  encrypted_oauth_client_secret?: string | null
  connected_by_email: string
  connected_at: string | null
  last_verified_at: string | null
  last_verify_ok: boolean | null
  last_verify_error: string | null
  updated_at: string | null
}

export type HrCalendarStatus = {
  configured: boolean
  source: 'database' | 'env' | 'none'
  mode: 'oauth' | 'apps-script' | 'disabled'
  connectedEmail: string
  calendarId: string
  calendarName: string
  appsScriptUrl: string
  hasAppsScriptSecret: boolean
  oauthClientConfigured: boolean
  oauthClientSource: 'database' | 'env' | 'none'
  oauthClientId: string
  hasOAuthClientSecret: boolean
  envFallbackAvailable: boolean
  connectedByEmail: string
  connectedAt: string | null
  lastVerifiedAt: string | null
  lastVerifyOk: boolean | null
  lastVerifyError: string | null
  configurationError: string | null
}

export type GoogleWritableCalendar = {
  id: string
  summary: string
  primary: boolean
  accessRole: string
}

function getCalendarEncryptionSecrets(): string[] {
  const candidates = [
    process.env.HR_CALENDAR_ENCRYPTION_KEY?.trim(),
    process.env.JWT_SECRET?.trim(),
    process.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY?.trim(),
    process.env.API_SECRET?.trim(),
  ]
  return [...new Set(candidates.filter((value): value is string => Boolean(value && value.length >= 24)))]
}

function getCalendarEncryptionSecret(): string {
  const secrets = getCalendarEncryptionSecrets()
  if (secrets.length > 0) return secrets[0]
  throw new Error('Thiếu khóa mã hóa trên máy chủ (cần JWT_SECRET hoặc HR_CALENDAR_ENCRYPTION_KEY >= 24 ký tự).')
}

function decryptCalendarSecret(payload: string): string {
  const secrets = getCalendarEncryptionSecrets()
  if (!secrets.length) {
    throw new Error('Thiếu khóa mã hóa trên máy chủ.')
  }
  let lastError: unknown
  for (const secret of secrets) {
    try {
      return decryptEmailCredential(payload, secret)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Không giải mã được thông tin xác thực.')
}

function envOAuthClient(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env.HR_GOOGLE_CALENDAR_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim()
  const clientSecret = (process.env.HR_GOOGLE_CALENDAR_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim()
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

function resolveOAuthClientFromRow(row: DbCalendarSettingsRow | null): {
  client: { clientId: string; clientSecret: string } | null
  source: 'database' | 'env' | 'none'
  error: string | null
} {
  const dbClientId = (row?.oauth_client_id || '').trim()
  if (dbClientId && row?.encrypted_oauth_client_secret) {
    try {
      const clientSecret = decryptCalendarSecret(row.encrypted_oauth_client_secret).trim()
      if (clientSecret) {
        return { client: { clientId: dbClientId, clientSecret }, source: 'database', error: null }
      }
    } catch {
      return {
        client: null,
        source: 'database',
        error: 'Không giải mã được Google Client Secret đã lưu. Vui lòng nhập lại Client Secret.',
      }
    }
  }
  const fromEnv = envOAuthClient()
  if (fromEnv) return { client: fromEnv, source: 'env', error: null }
  return { client: null, source: 'none', error: null }
}

export async function getHrCalendarOAuthClient(): Promise<{ clientId: string; clientSecret: string } | null> {
  const row = await readDbSettingsRow()
  return resolveOAuthClientFromRow(row).client
}

function envCalendarConfig(): CalendarConfig | null {
  const calendarId = process.env.HR_GOOGLE_CALENDAR_ID?.trim()
  const oauthClient = envOAuthClient()
  const refreshToken = process.env.HR_GOOGLE_CALENDAR_REFRESH_TOKEN?.trim()
  if (!calendarId) return null
  if (oauthClient && refreshToken) {
    return {
      mode: 'oauth',
      source: 'env',
      calendarId,
      calendarName: calendarId === 'primary' ? 'Lịch chính (Primary)' : calendarId,
      connectedEmail: '',
      clientId: oauthClient.clientId,
      clientSecret: oauthClient.clientSecret,
      refreshToken,
    }
  }

  const url = process.env.HR_GOOGLE_CALENDAR_APPS_SCRIPT_URL?.trim()
  const secret = process.env.HR_GOOGLE_CALENDAR_APPS_SCRIPT_SECRET?.trim()
  if (url && APPS_SCRIPT_URL_PATTERN.test(url) && secret && APPS_SCRIPT_SECRET_PATTERN.test(secret)) {
    return {
      mode: 'apps-script',
      source: 'env',
      calendarId,
      calendarName: calendarId === 'primary' ? 'Lịch chính (Primary)' : calendarId,
      connectedEmail: '',
      url,
      secret,
    }
  }
  return null
}

async function readDbSettingsRow(): Promise<DbCalendarSettingsRow | null> {
  if (typeof pool?.query !== 'function') return null
  try {
    const result = await pool.query<DbCalendarSettingsRow>(
      `SELECT mode, connected_email, calendar_id, calendar_name, encrypted_refresh_token,
         apps_script_url, encrypted_apps_script_secret, oauth_client_id, encrypted_oauth_client_secret,
         connected_by_email, connected_at, last_verified_at, last_verify_ok, last_verify_error, updated_at
       FROM hr_google_calendar_settings
       WHERE id = 1
       LIMIT 1`,
    )
    return result.rows[0] ?? null
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code) : ''
    if (code === '42703') {
      try {
        const legacy = await pool.query<DbCalendarSettingsRow>(
          `SELECT mode, connected_email, calendar_id, calendar_name, encrypted_refresh_token,
             apps_script_url, encrypted_apps_script_secret, connected_by_email,
             connected_at, last_verified_at, last_verify_ok, last_verify_error, updated_at
           FROM hr_google_calendar_settings
           WHERE id = 1
           LIMIT 1`,
        )
        return legacy.rows[0] ?? null
      } catch {
        return null
      }
    }
    if (code === '42P01') return null
    return null
  }
}

function resolveDbCalendarConfig(row: DbCalendarSettingsRow): { config: CalendarConfig | null; error: string | null } {
  if (row.mode === 'disabled') return { config: null, error: null }
  const calendarId = row.calendar_id?.trim()
  if (!calendarId) return { config: null, error: 'Chưa chọn Calendar ID.' }

  if (row.mode === 'oauth') {
    const resolvedOAuth = resolveOAuthClientFromRow(row)
    if (!resolvedOAuth.client) {
      return {
        config: null,
        error: resolvedOAuth.error || 'Chưa cấu hình Google Client ID & Client Secret.',
      }
    }
    if (!row.encrypted_refresh_token) {
      return { config: null, error: 'Tài khoản Google chưa có Refresh Token. Vui lòng bấm Kết nối lại.' }
    }
    try {
      const refreshToken = decryptCalendarSecret(row.encrypted_refresh_token)
      return {
        config: {
          mode: 'oauth',
          source: 'database',
          calendarId,
          calendarName: row.calendar_name?.trim() || (calendarId === 'primary' ? 'Lịch chính (Primary)' : calendarId),
          connectedEmail: row.connected_email?.trim() || '',
          clientId: resolvedOAuth.client.clientId,
          clientSecret: resolvedOAuth.client.clientSecret,
          refreshToken,
        },
        error: null,
      }
    } catch {
      return { config: null, error: 'Không giải mã được token Google Calendar. Vui lòng kết nối lại tài khoản Google.' }
    }
  }

  if (row.mode === 'apps-script') {
    const url = row.apps_script_url?.trim() || ''
    if (!APPS_SCRIPT_URL_PATTERN.test(url)) {
      return { config: null, error: 'URL Apps Script Web App không hợp lệ.' }
    }
    if (!row.encrypted_apps_script_secret) {
      return { config: null, error: 'Thiếu Secret cho Apps Script.' }
    }
    try {
      const secret = decryptCalendarSecret(row.encrypted_apps_script_secret)
      if (!APPS_SCRIPT_SECRET_PATTERN.test(secret)) {
        return { config: null, error: 'Secret Apps Script phải gồm 64 ký tự hex.' }
      }
      return {
        config: {
          mode: 'apps-script',
          source: 'database',
          calendarId,
          calendarName: row.calendar_name?.trim() || (calendarId === 'primary' ? 'Lịch chính (Primary)' : calendarId),
          connectedEmail: row.connected_email?.trim() || '',
          url,
          secret,
        },
        error: null,
      }
    } catch {
      return { config: null, error: 'Không giải mã được Secret Apps Script. Vui lòng nhập lại Secret.' }
    }
  }

  return { config: null, error: null }
}

async function calendarConfig(): Promise<CalendarConfig | null> {
  const row = await readDbSettingsRow()
  if (row) {
    return resolveDbCalendarConfig(row).config
  }
  return envCalendarConfig()
}

export async function isHrCalendarConfigured(): Promise<boolean> {
  return (await calendarConfig()) !== null
}

export async function getHrCalendarStatus(): Promise<HrCalendarStatus> {
  const envFallback = envCalendarConfig()
  const row = await readDbSettingsRow()
  const resolvedOAuth = resolveOAuthClientFromRow(row)
  const oauthClientConfigured = resolvedOAuth.client !== null
  const oauthClientId = (row?.oauth_client_id || envOAuthClient()?.clientId || '').trim()
  const hasOAuthClientSecret = Boolean(row?.encrypted_oauth_client_secret || envOAuthClient()?.clientSecret)

  if (row) {
    const resolved = resolveDbCalendarConfig(row)
    return {
      configured: resolved.config !== null,
      source: row.mode === 'disabled' ? 'none' : 'database',
      mode: row.mode,
      connectedEmail: row.connected_email || '',
      calendarId: row.calendar_id || '',
      calendarName: row.calendar_name || '',
      appsScriptUrl: row.apps_script_url || '',
      hasAppsScriptSecret: Boolean(row.encrypted_apps_script_secret),
      oauthClientConfigured,
      oauthClientSource: resolvedOAuth.source,
      oauthClientId,
      hasOAuthClientSecret,
      envFallbackAvailable: envFallback !== null,
      connectedByEmail: row.connected_by_email || '',
      connectedAt: row.connected_at ? String(row.connected_at) : null,
      lastVerifiedAt: row.last_verified_at ? String(row.last_verified_at) : null,
      lastVerifyOk: row.last_verify_ok === null || row.last_verify_ok === undefined ? null : Boolean(row.last_verify_ok),
      lastVerifyError: row.last_verify_error || null,
      configurationError: resolved.error || resolvedOAuth.error,
    }
  }

  if (envFallback) {
    return {
      configured: true,
      source: 'env',
      mode: envFallback.mode,
      connectedEmail: envFallback.connectedEmail,
      calendarId: envFallback.calendarId,
      calendarName: envFallback.calendarName,
      appsScriptUrl: envFallback.mode === 'apps-script' ? envFallback.url : '',
      hasAppsScriptSecret: envFallback.mode === 'apps-script',
      oauthClientConfigured,
      oauthClientSource: resolvedOAuth.source,
      oauthClientId,
      hasOAuthClientSecret,
      envFallbackAvailable: true,
      connectedByEmail: 'Cấu hình môi trường (.env)',
      connectedAt: null,
      lastVerifiedAt: null,
      lastVerifyOk: null,
      lastVerifyError: null,
      configurationError: resolvedOAuth.error,
    }
  }

  return {
    configured: false,
    source: 'none',
    mode: 'disabled',
    connectedEmail: '',
    calendarId: '',
    calendarName: '',
    appsScriptUrl: '',
    hasAppsScriptSecret: false,
    oauthClientConfigured,
    oauthClientSource: resolvedOAuth.source,
    oauthClientId,
    hasOAuthClientSecret,
    envFallbackAvailable: false,
    connectedByEmail: '',
    connectedAt: null,
    lastVerifiedAt: null,
    lastVerifyOk: null,
    lastVerifyError: null,
    configurationError: resolvedOAuth.error,
  }
}

let cachedToken: { key: string; value: string; expiresAt: number } | undefined
let tokenRequest: Promise<string> | undefined

export function clearCalendarTokenCache() {
  cachedToken = undefined
  tokenRequest = undefined
}

function tokenCacheKey(config: Pick<OAuthCalendarConfig, 'clientId' | 'refreshToken'>) {
  return createHash('sha256').update(`${config.clientId}:${config.refreshToken}`).digest('hex')
}

async function calendarToken(config: OAuthCalendarConfig) {
  const key = tokenCacheKey(config)
  if (cachedToken && cachedToken.key === key && cachedToken.expiresAt > Date.now()) return cachedToken.value
  tokenRequest ??= (async () => {
    const response = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: config.clientId, client_secret: config.clientSecret,
        refresh_token: config.refreshToken, grant_type: 'refresh_token',
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error(`Google Calendar OAuth returned ${response.status}`)
    const body = await response.json()
    if (typeof body.access_token !== 'string') throw new Error('Google Calendar OAuth returned no access token')
    cachedToken = { key, value: body.access_token, expiresAt: Date.now() + Math.max(0, Number(body.expires_in || 0) - 60) * 1000 }
    return body.access_token as string
  })().finally(() => { tokenRequest = undefined })
  return tokenRequest
}

type GoogleEvent = {
  htmlLink?: string
  hangoutLink?: string
  status?: string
  conferenceData?: {
    createRequest?: { status?: { statusCode?: string } }
    entryPoints?: { entryPointType: string; uri: string }[]
  }
}

class GoogleCalendarError extends Error {
  constructor(readonly status: number) { super(`Google Calendar events API returned ${status}`) }
}

async function requestAppsScriptEvent(config: AppsScriptCalendarConfig, calendarId: string, eventId: string, method: string, body?: unknown): Promise<GoogleEvent> {
  const payload = JSON.stringify({ timestamp: Date.now(), calendarId, eventId, method, body })
  const signature = createHmac('sha256', config.secret).update(payload).digest('hex')
  const signal = AbortSignal.timeout(15_000)
  let response = await fetch(config.url, {
    method: 'POST',
    body: JSON.stringify({ payload, signature }),
    headers: { 'Content-Type': 'application/json' },
    redirect: 'manual',
    signal,
    cache: 'no-store',
  })
  if (response.status === 302 || response.status === 303) {
    const location = response.headers.get('location')
    const destination = location ? new URL(location, config.url) : null
    if (destination?.origin !== 'https://script.googleusercontent.com') {
      throw new Error('Google Apps Script did not return its web app response. Check deployment access.')
    }
    response = await fetch(destination, { redirect: 'error', signal, cache: 'no-store' })
  }
  if (!response.ok) throw new GoogleCalendarError(response.status)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Google Apps Script did not return JSON. Check deployment access.')
  }
  const result = await response.json()
  if (!Number.isInteger(result.status)) throw new Error('Invalid Google Apps Script response')
  if (result.status < 200 || result.status >= 300) throw new GoogleCalendarError(result.status)
  return result.event ?? {}
}

async function requestEvent(config: CalendarConfig, calendarId: string, eventId: string, method: string, body?: unknown): Promise<GoogleEvent> {
  if (config.mode === 'apps-script') return requestAppsScriptEvent(config, calendarId, eventId, method, body)
  const token = await calendarToken(config)
  const path = `${API}/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`
  const params = new URLSearchParams()
  if (method === 'POST' || method === 'PATCH') params.set('conferenceDataVersion', '1')
  if (method !== 'GET') params.set('sendUpdates', 'all')
  const response = await fetch(params.size ? `${path}?${params}` : path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000), cache: 'no-store',
  })
  if (!response.ok) throw new GoogleCalendarError(response.status)
  return response.status === 204 ? {} : response.json()
}

export function createOAuthStateCookieValue(payload: { state: string; userEmail: string; returnTo: string; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', getCalendarEncryptionSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyOAuthStateCookieValue(raw: string): { state: string; userEmail: string; returnTo: string; exp: number } | null {
  const parts = raw.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  try {
    const secrets = getCalendarEncryptionSecrets()
    const a = Buffer.from(sig, 'utf8')
    const matched = secrets.some(secret => {
      const expected = createHmac('sha256', secret).update(encoded).digest('base64url')
      const b = Buffer.from(expected, 'utf8')
      return a.length === b.length && timingSafeEqual(a, b)
    })
    if (!matched) return null
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      state?: unknown; userEmail?: unknown; returnTo?: unknown; exp?: unknown
    }
    if (typeof parsed.state !== 'string' || typeof parsed.userEmail !== 'string' || typeof parsed.returnTo !== 'string' || typeof parsed.exp !== 'number') {
      return null
    }
    if (Date.now() > parsed.exp) return null
    return { state: parsed.state, userEmail: parsed.userEmail, returnTo: parsed.returnTo, exp: parsed.exp }
  } catch {
    return null
  }
}

export async function saveOAuthClientCredentials(input: {
  clientId: string
  clientSecret?: string
  updatedByEmail: string
}): Promise<{ ok: boolean; error?: string }> {
  const clientId = input.clientId.trim()
  if (!clientId || clientId.length > 300 || !/\.apps\.googleusercontent\.com$/i.test(clientId)) {
    return { ok: false, error: 'Google Client ID không hợp lệ (phải kết thúc bằng .apps.googleusercontent.com).' }
  }
  const existing = await readDbSettingsRow()
  let rawSecret = (input.clientSecret || '').trim()
  if (!rawSecret && existing?.encrypted_oauth_client_secret) {
    try {
      rawSecret = decryptCalendarSecret(existing.encrypted_oauth_client_secret).trim()
    } catch {
      return { ok: false, error: 'Không đọc được Client Secret cũ. Vui lòng nhập lại Client Secret mới.' }
    }
  }
  if (!rawSecret || rawSecret.length < 10 || rawSecret.length > 300) {
    return { ok: false, error: 'Vui lòng nhập Google Client Secret hợp lệ.' }
  }
  const encryptedSecret = encryptEmailCredential(rawSecret, getCalendarEncryptionSecret())
  await pool.query(
    `INSERT INTO hr_google_calendar_settings (
       id, mode, oauth_client_id, encrypted_oauth_client_secret, connected_by_email, updated_at
     ) VALUES (1, 'disabled', $1, $2, $3, NOW())
     ON CONFLICT (id) DO UPDATE SET
       oauth_client_id = EXCLUDED.oauth_client_id,
       encrypted_oauth_client_secret = EXCLUDED.encrypted_oauth_client_secret,
       updated_at = NOW()`,
    [clientId, encryptedSecret, input.updatedByEmail],
  )
  clearCalendarTokenCache()
  return { ok: true }
}

export async function buildHrCalendarOAuthUrl(input: { redirectUri: string; state: string; loginHint?: string }): Promise<string> {
  const oauthClient = await getHrCalendarOAuthClient()
  if (!oauthClient) throw new Error('Chưa cấu hình Google Client ID và Client Secret. Vui lòng nhập ở Bước 1 trước khi kết nối.')
  const params = new URLSearchParams({
    client_id: oauthClient.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: OAUTH_SCOPES,
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent select_account',
    state: input.state,
  })
  if (input.loginHint && isEmail(input.loginHint.trim().toLowerCase())) {
    params.set('login_hint', input.loginHint.trim().toLowerCase())
  }
  return `${OAUTH_AUTHORIZE_URL}?${params.toString()}`
}

export async function exchangeHrCalendarOAuthCode(code: string, redirectUri: string): Promise<{
  accessToken: string
  refreshToken: string
}> {
  const oauthClient = await getHrCalendarOAuthClient()
  if (!oauthClient) throw new Error('Chưa cấu hình Google OAuth Client ID / Client Secret.')
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: oauthClient.clientId,
      client_secret: oauthClient.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || typeof body.access_token !== 'string') {
    throw new Error(body.error_description || body.error || `Không đổi được mã xác thực Google (${response.status}).`)
  }
  if (typeof body.refresh_token !== 'string' || !body.refresh_token.trim()) {
    throw new Error('Google không cấp Refresh Token. Vui lòng thử lại và đồng ý cấp quyền lịch.')
  }
  return { accessToken: body.access_token, refreshToken: body.refresh_token }
}

export async function fetchGoogleAccountProfile(accessToken: string): Promise<{ email: string }> {
  const response = await fetch(OAUTH_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || typeof body.email !== 'string') {
    throw new Error('Không đọc được địa chỉ Gmail của tài khoản Google.')
  }
  return { email: body.email.trim().toLowerCase() }
}

async function fetchWritableCalendarsWithToken(accessToken: string): Promise<GoogleWritableCalendar[]> {
  const response = await fetch(`${API}/users/me/calendarList?minAccessRole=writer`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`Không tải được danh sách lịch Google (${response.status}).`)
  const body = await response.json()
  const items = Array.isArray(body.items) ? body.items : []
  return items
    .filter((item: { id?: unknown }) => typeof item?.id === 'string')
    .map((item: { id: string; summary?: string; primary?: boolean; accessRole?: string }) => ({
      id: item.primary ? 'primary' : item.id,
      summary: item.primary ? `${item.summary || 'Lịch chính'} (Lịch chính)` : (item.summary || item.id),
      primary: Boolean(item.primary),
      accessRole: item.accessRole || 'writer',
    }))
}

export async function listConnectedOAuthCalendars(): Promise<GoogleWritableCalendar[]> {
  const config = await calendarConfig()
  if (!config || config.mode !== 'oauth') {
    throw new Error('Chưa kết nối Google Calendar bằng tài khoản Google (OAuth).')
  }
  const token = await calendarToken(config)
  return fetchWritableCalendarsWithToken(token)
}

export async function saveOAuthCalendarConnection(input: {
  connectedEmail: string
  refreshToken: string
  calendarId: string
  calendarName: string
  connectedByEmail: string
}) {
  const encryptedRefreshToken = encryptEmailCredential(input.refreshToken, getCalendarEncryptionSecret())
  await pool.query(
    `INSERT INTO hr_google_calendar_settings (
       id, mode, connected_email, calendar_id, calendar_name, encrypted_refresh_token,
       apps_script_url, encrypted_apps_script_secret, connected_by_email,
       connected_at, last_verified_at, last_verify_ok, last_verify_error, updated_at
     ) VALUES (1, 'oauth', $1, $2, $3, $4, '', NULL, $5, NOW(), NOW(), TRUE, NULL, NOW())
     ON CONFLICT (id) DO UPDATE SET
       mode = 'oauth',
       connected_email = EXCLUDED.connected_email,
       calendar_id = EXCLUDED.calendar_id,
       calendar_name = EXCLUDED.calendar_name,
       encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
       apps_script_url = '',
       encrypted_apps_script_secret = NULL,
       connected_by_email = EXCLUDED.connected_by_email,
       connected_at = NOW(),
       last_verified_at = NOW(),
       last_verify_ok = TRUE,
       last_verify_error = NULL,
       updated_at = NOW()`,
    [input.connectedEmail, input.calendarId, input.calendarName, encryptedRefreshToken, input.connectedByEmail],
  )
  clearCalendarTokenCache()
}

export async function selectOAuthCalendar(input: { calendarId: string; calendarName?: string; updatedByEmail: string }) {
  const config = await calendarConfig()
  if (!config || config.mode !== 'oauth' || config.source !== 'database') {
    throw new Error('Chỉ đổi lịch đích khi đang kết nối bằng tài khoản Google (OAuth).')
  }
  const calendars = await listConnectedOAuthCalendars()
  const matched = calendars.find(item => item.id === input.calendarId)
  if (!matched) throw new Error('Không tìm thấy lịch đã chọn hoặc tài khoản không có quyền ghi.')
  await pool.query(
    `UPDATE hr_google_calendar_settings
     SET calendar_id = $1, calendar_name = $2, connected_by_email = $3,
         last_verified_at = NOW(), last_verify_ok = TRUE, last_verify_error = NULL, updated_at = NOW()
     WHERE id = 1`,
    [matched.id, (input.calendarName || matched.summary).trim(), input.updatedByEmail],
  )
  return matched
}

export async function createAndSelectOAuthCalendar(input: { summary: string; updatedByEmail: string }) {
  const summary = input.summary.trim()
  if (!summary || summary.length > 120) throw new Error('Tên lịch mới cần từ 1 đến 120 ký tự.')
  const config = await calendarConfig()
  if (!config || config.mode !== 'oauth' || config.source !== 'database') {
    throw new Error('Vui lòng kết nối tài khoản Google (OAuth) trước khi tạo lịch mới.')
  }
  const token = await calendarToken(config)
  const response = await fetch(`${API}/calendars`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ summary, timeZone: TIME_ZONE }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  const created = await response.json().catch(() => ({}))
  if (!response.ok || typeof created.id !== 'string') {
    throw new Error(`Không tạo được lịch mới trên Google Calendar (${response.status}).`)
  }
  await pool.query(
    `UPDATE hr_google_calendar_settings
     SET calendar_id = $1, calendar_name = $2, connected_by_email = $3,
         last_verified_at = NOW(), last_verify_ok = TRUE, last_verify_error = NULL, updated_at = NOW()
     WHERE id = 1`,
    [created.id, created.summary || summary, input.updatedByEmail],
  )
  return { id: created.id as string, summary: (created.summary || summary) as string }
}

async function verifyCalendarConfigAccess(config: CalendarConfig): Promise<{ ok: boolean; error?: string }> {
  try {
    if (config.mode === 'oauth') {
      const token = await calendarToken(config)
      const response = await fetch(`${API}/calendars/${encodeURIComponent(config.calendarId)}/events?maxResults=1&fields=kind`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) return { ok: false, error: `Google Calendar API trả về HTTP ${response.status}. Kiểm tra lại quyền truy cập lịch.` }
      return { ok: true }
    }

    try {
      await requestAppsScriptEvent(config, config.calendarId, '', 'VERIFY')
      return { ok: true }
    } catch (error) {
      // Backward compatibility with Apps Script deployments created before VERIFY was added.
      if (error instanceof GoogleCalendarError && error.status === 400) {
        try {
          await requestAppsScriptEvent(config, config.calendarId, '00000000000000000000000000000000', 'GET')
          return { ok: true }
        } catch (probeError) {
          if (probeError instanceof GoogleCalendarError && [404, 410].includes(probeError.status)) {
            return { ok: true }
          }
          throw probeError
        }
      }
      throw error
    }
  } catch (error) {
    if (error instanceof GoogleCalendarError) {
      if (error.status === 403) return { ok: false, error: 'Xác thực thất bại (HTTP 403). Kiểm tra lại Secret hoặc Calendar ID có khớp với Apps Script không.' }
      if (error.status === 503) return { ok: false, error: 'Apps Script chưa cấu hình Script Properties (TPS_HR_CALENDAR_ID và TPS_HR_CALENDAR_SECRET).' }
      return { ok: false, error: `Google Calendar trả về HTTP ${error.status}.` }
    }
    return { ok: false, error: error instanceof Error ? error.message : 'Không thể kết nối Google Calendar.' }
  }
}

export async function saveAppsScriptCalendarConnection(input: {
  connectedEmail: string
  calendarId: string
  calendarName: string
  appsScriptUrl: string
  appsScriptSecret?: string
  connectedByEmail: string
}): Promise<{ ok: boolean; error?: string }> {
  const connectedEmail = input.connectedEmail.trim().toLowerCase()
  if (connectedEmail && !isEmail(connectedEmail)) {
    return { ok: false, error: 'Email Gmail chủ lịch không hợp lệ.' }
  }
  const calendarId = input.calendarId.trim()
  if (!calendarId || calendarId.length > 300) {
    return { ok: false, error: 'Vui lòng nhập Calendar ID (ví dụ: primary hoặc địa chỉ @group.calendar.google.com).' }
  }
  const url = input.appsScriptUrl.trim()
  if (!APPS_SCRIPT_URL_PATTERN.test(url)) {
    return { ok: false, error: 'URL Apps Script phải có dạng https://script.google.com/macros/s/.../exec.' }
  }

  let secret = (input.appsScriptSecret || '').trim()
  if (!secret) {
    const existing = await readDbSettingsRow()
    if (existing?.encrypted_apps_script_secret) {
      secret = decryptCalendarSecret(existing.encrypted_apps_script_secret)
    }
  }
  if (!APPS_SCRIPT_SECRET_PATTERN.test(secret)) {
    return { ok: false, error: 'Secret Apps Script phải gồm đúng 64 ký tự hex (0-9, a-f).' }
  }

  const testConfig: AppsScriptCalendarConfig = {
    mode: 'apps-script',
    source: 'database',
    calendarId,
    calendarName: input.calendarName.trim() || (calendarId === 'primary' ? 'Lịch chính (Primary)' : calendarId),
    connectedEmail,
    url,
    secret,
  }
  const verify = await verifyCalendarConfigAccess(testConfig)
  if (!verify.ok) return verify

  const encryptedSecret = encryptEmailCredential(secret, getCalendarEncryptionSecret())
  await pool.query(
    `INSERT INTO hr_google_calendar_settings (
       id, mode, connected_email, calendar_id, calendar_name, encrypted_refresh_token,
       apps_script_url, encrypted_apps_script_secret, connected_by_email,
       connected_at, last_verified_at, last_verify_ok, last_verify_error, updated_at
     ) VALUES (1, 'apps-script', $1, $2, $3, NULL, $4, $5, $6, NOW(), NOW(), TRUE, NULL, NOW())
     ON CONFLICT (id) DO UPDATE SET
       mode = 'apps-script',
       connected_email = EXCLUDED.connected_email,
       calendar_id = EXCLUDED.calendar_id,
       calendar_name = EXCLUDED.calendar_name,
       encrypted_refresh_token = NULL,
       apps_script_url = EXCLUDED.apps_script_url,
       encrypted_apps_script_secret = EXCLUDED.encrypted_apps_script_secret,
       connected_by_email = EXCLUDED.connected_by_email,
       connected_at = NOW(),
       last_verified_at = NOW(),
       last_verify_ok = TRUE,
       last_verify_error = NULL,
       updated_at = NOW()`,
    [connectedEmail, calendarId, testConfig.calendarName, url, encryptedSecret, input.connectedByEmail],
  )
  clearCalendarTokenCache()
  return { ok: true }
}

export async function testHrCalendarConnection(): Promise<{ ok: boolean; error?: string }> {
  const config = await calendarConfig()
  if (!config) return { ok: false, error: 'Chưa cấu hình Google Calendar.' }
  const result = await verifyCalendarConfigAccess(config)
  if (config.source === 'database') {
    await pool.query(
      `UPDATE hr_google_calendar_settings
       SET last_verified_at = NOW(), last_verify_ok = $1, last_verify_error = $2, updated_at = NOW()
       WHERE id = 1`,
      [result.ok, result.error?.slice(0, 1000) || null],
    ).catch(() => {})
  }
  return result
}

export async function disconnectHrCalendar(updatedByEmail: string) {
  await pool.query(
    `INSERT INTO hr_google_calendar_settings (
       id, mode, connected_email, calendar_id, calendar_name, encrypted_refresh_token,
       apps_script_url, encrypted_apps_script_secret, connected_by_email,
       connected_at, last_verified_at, last_verify_ok, last_verify_error, updated_at
     ) VALUES (1, 'disabled', '', '', '', NULL, '', NULL, $1, NULL, NULL, NULL, NULL, NOW())
     ON CONFLICT (id) DO UPDATE SET
       mode = 'disabled',
       connected_email = '',
       calendar_id = '',
       calendar_name = '',
       encrypted_refresh_token = NULL,
       apps_script_url = '',
       encrypted_apps_script_secret = NULL,
       connected_by_email = EXCLUDED.connected_by_email,
       connected_at = NULL,
       last_verified_at = NULL,
       last_verify_ok = NULL,
       last_verify_error = NULL,
       updated_at = NOW()`,
    [updatedByEmail],
  )
  clearCalendarTokenCache()
}

export async function resetHrCalendarToEnv() {
  await pool.query('DELETE FROM hr_google_calendar_settings WHERE id = 1')
  clearCalendarTokenCache()
}

export function generateAppsScriptSecret(): string {
  return randomBytes(32).toString('hex')
}

type CalendarSource = {
  summary: string
  description: string
  start: string
  end: string
  location: string
  guests: string[]
  createMeet: boolean
}

type CalendarMapping = {
  calendar_id: string
  event_id: string
  event_url: string
  generated_meet_url: string
  event_revision: string
}

function googleMeet(event: GoogleEvent) {
  return event.hangoutLink || event.conferenceData?.entryPoints?.find(point => point.entryPointType === 'video')?.uri || ''
}

function formatViDate(isoDate: string): string {
  return isoDate.split('-').reverse().join('/')
}

function eventBody(source: CalendarSource) {
  const uniqueGuests = [...new Set(source.guests.map(email => email.trim().toLowerCase()).filter(isEmail))]
  return {
    summary: source.summary,
    description: source.description,
    start: { dateTime: source.start, timeZone: TIME_ZONE },
    end: { dateTime: source.end, timeZone: TIME_ZONE },
    location: source.location,
    attendees: uniqueGuests.map(email => ({ email })),
    guestsCanInviteOthers: false,
    visibility: 'default',
  }
}

async function syncEvent(sourceKey: string, loadSource: (client: PoolClient) => Promise<CalendarSource | null>, force = false) {
  const config = await calendarConfig()
  if (!config) return { status: 'unconfigured' as const }

  const client = await pool.connect().catch(() => null)
  if (!client) return { status: 'failed' as const }
  let locked = false
  try {
    // Serialize updates for the same source and read the latest saved schedule after taking the lock.
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [sourceKey])
    locked = true
    const source = await loadSource(client)
    const { rows } = await client.query<CalendarMapping>(
      'SELECT calendar_id, event_id, event_url, generated_meet_url, event_revision FROM hr_google_calendar_events WHERE source_key = $1',
      [sourceKey],
    )
    let mapping = rows[0]

    if (!source) {
      if (mapping) {
        if (mapping.calendar_id === config.calendarId) {
          try {
            await requestEvent(config, mapping.calendar_id, mapping.event_id, 'DELETE')
          } catch (error) {
            if (!(error instanceof GoogleCalendarError && [404, 410].includes(error.status))) throw error
          }
        }
        await client.query('DELETE FROM hr_google_calendar_events WHERE source_key = $1', [sourceKey])
      }
      return { status: 'unscheduled' as const }
    }

    const body = eventBody(source)
    const revision = createHash('sha256').update(JSON.stringify([config.calendarId, body, source.createMeet])).digest('hex')
    if (!force && mapping?.calendar_id === config.calendarId && mapping?.event_revision === revision && mapping.event_url && (!source.createMeet || mapping.generated_meet_url)) {
      return { status: 'synced' as const }
    }

    const reserve = async () => {
      const eventId = randomUUID().replaceAll('-', '')
      const result = await client.query<CalendarMapping>(
        `INSERT INTO hr_google_calendar_events (source_key, calendar_id, event_id)
         VALUES ($1, $2, $3) ON CONFLICT (source_key) DO UPDATE
           SET calendar_id = EXCLUDED.calendar_id, event_id = EXCLUDED.event_id,
               event_url = '', generated_meet_url = '', event_revision = '', synced_at = NULL
         RETURNING *`, [sourceKey, config.calendarId, eventId],
      )
      return result.rows[0]
    }

    const insert = async (current: CalendarMapping) => {
      const conferenceData = source.createMeet ? {
        createRequest: { requestId: current.event_id, conferenceSolutionKey: { type: 'hangoutsMeet' } },
      } : undefined
      return requestEvent(config, current.calendar_id, '', 'POST', { ...body, id: current.event_id, conferenceData })
    }

    // If HR switched to a different Google Calendar / Gmail account, create a fresh event on the new calendar.
    if (!mapping || mapping.calendar_id !== config.calendarId) mapping = await reserve()
    let event: GoogleEvent
    if (!mapping.event_url) {
      try {
        event = await insert(mapping)
      } catch (error) {
        if (!(error instanceof GoogleCalendarError && error.status === 409)) throw error
        event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'GET').catch(error => {
          if (error instanceof GoogleCalendarError && [404, 410].includes(error.status)) return { status: 'cancelled' }
          throw error
        })
        if (event.status === 'cancelled') {
          mapping = await reserve()
          event = await insert(mapping)
        } else {
          event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'PATCH', body)
        }
      }
    } else {
      try {
        if (mapping.event_revision === revision) {
          event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'GET')
        } else {
          const conferenceData = source.createMeet
            ? (mapping.generated_meet_url ? undefined : {
                createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
              })
            : null
          event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'PATCH', { ...body, conferenceData })
        }
      } catch (error) {
        if (!(error instanceof GoogleCalendarError && [404, 410].includes(error.status))) throw error
        mapping = await reserve()
        event = await insert(mapping)
      }
    }

    if (event.status === 'cancelled') {
      mapping = await reserve()
      event = await insert(mapping)
    }
    if (source.createMeet && !googleMeet(event) && event.conferenceData?.createRequest?.status?.statusCode === 'failure') {
      event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'PATCH', {
        conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      })
    }
    if (source.createMeet && !googleMeet(event)) {
      for (const delay of [350, 750, 1200]) {
        if (event.conferenceData?.createRequest?.status?.statusCode === 'failure') break
        await new Promise(resolve => setTimeout(resolve, delay))
        event = await requestEvent(config, mapping.calendar_id, mapping.event_id, 'GET')
        if (googleMeet(event)) break
      }
    }

    const meetUrl = source.createMeet ? googleMeet(event) : ''
    await client.query(
      `UPDATE hr_google_calendar_events SET event_url = $2, generated_meet_url = $3,
         event_revision = $4, synced_at = NOW() WHERE source_key = $1`,
      [sourceKey, event.htmlLink || mapping.event_url, meetUrl, revision],
    )
    return { status: source.createMeet && !meetUrl ? 'meet_pending' as const : 'synced' as const }
  } catch (error) {
    console.error('[hr-calendar] synchronization failed', sourceKey, error instanceof Error ? error.message : 'unknown')
    return { status: 'failed' as const }
  } finally {
    try {
      if (locked) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [sourceKey])
      client.release()
    } catch (error) {
      client.release(error instanceof Error ? error : true)
    }
  }
}

export async function syncInterviewCalendar(id: number, force = false) {
  return syncEvent(`interview:${id}`, async client => {
    const { rows } = await client.query(
      `SELECT n.full_name, n.email, n.subject, n.interviewer_name, n.interviewer_email, n.meet_url,
         COALESCE(NULLIF(c.display_name, ''), c.full_name, '') AS center_name,
         COALESCE(c.tag, '') AS center_tag,
         COALESCE(c.region, '') AS center_region,
         COALESCE(c.short_code, '') AS center_short_code,
         to_char(n.interview_date, 'YYYY-MM-DD') AS date, to_char(n.interview_time, 'HH24:MI') AS time
       FROM hr_new_candidates n
       LEFT JOIN centers c ON c.id = n.center_id
       WHERE n.id = $1 AND n.interview_scheduled`, [id],
    )
    const interview = rows[0]
    if (!interview?.date || !interview.time) return null
    const start = `${interview.date}T${interview.time}:00+07:00`
    const hrContact = resolveRecruitmentHrContact({
      center_tag: interview.center_tag,
      center_region: interview.center_region,
      center_short_code: interview.center_short_code,
      center_name: interview.center_name,
    })
    const details = [
      `Buổi phỏng vấn tuyển dụng vị trí Giáo viên/Trợ giảng khối ${interview.subject} tại MindX Technology & Startup School.`,
      '',
      'Thông tin buổi phỏng vấn:',
      `- Ứng viên: ${interview.full_name}`,
      `- Bộ môn: ${interview.subject}`,
      interview.center_name ? `- Cơ sở: ${interview.center_name}` : '',
      `- Thời gian: ${interview.time} ngày ${formatViDate(interview.date)} (giờ Việt Nam, 30 phút)`,
      interview.interviewer_name
        ? `- Người phỏng vấn: ${interview.interviewer_name}${interview.interviewer_email ? ` (${interview.interviewer_email})` : ''}`
        : '',
      hrContact ? `- Liên hệ HR hỗ trợ: ${hrContact.name} - ${hrContact.phone}` : '',
      '',
      'Vui lòng tham gia đúng giờ qua link Google Meet đính kèm. Hẹn gặp bạn tại buổi phỏng vấn!',
    ].filter(line => line !== null && line !== undefined)
      .filter((line, index, list) => line !== '' || (index > 0 && list[index - 1] !== ''))

    return {
      summary: `[MindX] Phỏng vấn Giáo viên/Trợ giảng ${interview.subject} - ${interview.full_name}`,
      description: details.join('\n'),
      start,
      end: new Date(Date.parse(start) + 30 * 60 * 1000).toISOString(),
      location: interview.meet_url || '',
      guests: [interview.email || '', interview.interviewer_email || ''],
      createMeet: !interview.meet_url,
    }
  }, force)
}

export async function syncGenTrainingCalendar(genId: number) {
  if (!(await isHrCalendarConfigured())) return []
  const result = await pool.query<{ session_number: number }>(
    `SELECT session_number FROM hr_training_sessions WHERE gen_id = $1
     UNION
     SELECT split_part(source_key, ':', 3)::int FROM hr_google_calendar_events WHERE source_key LIKE $2
     ORDER BY 1`, [genId, `training:${genId}:%`],
  )
  const statuses = []
  for (const { session_number: number } of result.rows) {
    statuses.push(await syncEvent(`training:${genId}:${number}`, async client => {
      const { rows } = await client.query(
        `SELECT g.gen_name, to_char(s.session_date, 'YYYY-MM-DD') AS date,
           to_char(s.start_time, 'HH24:MI') AS start_time, to_char(s.end_time, 'HH24:MI') AS end_time,
           s.location, s.training_mode, s.mentor_name,
           COALESCE(NULLIF(leader.email, ''), s.mentor_email, '') AS mentor_email,
           COALESCE(c.full_address, c.address) AS center_address
         FROM hr_training_sessions s JOIN hr_gen_catalog g ON g.id = s.gen_id AND g.is_active
         LEFT JOIN centers c ON c.id = s.center_id
         LEFT JOIN LATERAL (
           SELECT email FROM teaching_leaders WHERE code = s.mentor_code AND COALESCE(status, 'Active') = 'Active'
           ORDER BY email LIMIT 1
         ) leader ON true
         WHERE s.gen_id = $1 AND s.session_number = $2 AND s.status NOT IN ('draft', 'cancelled', 'canceled')`,
        [genId, number],
      )
      const session = rows[0]
      if (!session?.date || !session.start_time || !session.end_time || session.end_time <= session.start_time) return null
      const genLabel = formatGenDisplayLabel(session.gen_name)
      const isOnline = String(session.training_mode || '').toLowerCase() === 'online'
      const locationText = isOnline
        ? (session.location || '')
        : [session.location, session.center_address].filter(Boolean).join(' · ')
      const description = [
        `Buổi đào tạo tập trung ${genLabel} - Training Day ${number} tại MindX Technology & Startup School.`,
        '',
        `- GEN: ${genLabel}`,
        `- Buổi: Training Day ${number}`,
        `- Hình thức: ${isOnline ? 'Online' : 'Offline'}`,
        `- Thời gian: ${session.start_time} - ${session.end_time}, ngày ${formatViDate(session.date)} (giờ Việt Nam)`,
        locationText ? `- ${isOnline && isWebUrl(locationText) ? 'Link học' : 'Địa điểm'}: ${locationText}` : '',
        session.mentor_name ? `- Người đào tạo: ${session.mentor_name}${session.mentor_email ? ` (${session.mentor_email})` : ''}` : '',
      ].filter(Boolean).join('\n')

      return {
        summary: `[MindX] Đào tạo ${genLabel} - Training Day ${number}`,
        description,
        start: `${session.date}T${session.start_time}:00+07:00`,
        end: `${session.date}T${session.end_time}:00+07:00`,
        location: locationText,
        guests: session.mentor_email ? [session.mentor_email] : [],
        createMeet: false,
      }
    }))
  }
  return statuses
}
