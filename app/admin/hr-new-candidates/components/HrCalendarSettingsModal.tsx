'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ClipboardCopy,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Unlink,
  Wand2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal'
import { SearchSelect } from '@/components/ui/search-select'
import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'

const SETTINGS_API = '/api/hr/calendar-settings'

type CalendarStatus = {
  configured: boolean
  source: 'database' | 'env' | 'none'
  mode: 'oauth' | 'apps-script' | 'disabled'
  connectedEmail: string
  calendarId: string
  calendarName: string
  appsScriptUrl: string
  hasAppsScriptSecret: boolean
  oauthClientConfigured: boolean
  oauthClientSource?: 'database' | 'env' | 'none'
  oauthClientId?: string
  hasOAuthClientSecret?: boolean
  envFallbackAvailable: boolean
  connectedByEmail: string
  connectedAt: string | null
  lastVerifiedAt: string | null
  lastVerifyOk: boolean | null
  lastVerifyError: string | null
  configurationError: string | null
  oauthRedirectUri: string
}

type WritableCalendar = {
  id: string
  summary: string
  primary: boolean
  accessRole: string
}

export function HrCalendarSettingsModal({
  token,
  returnTo = '/admin/hr-new-candidates',
  onClose,
  onChanged,
}: {
  token: string | null
  returnTo?: string
  onClose: () => void
  onChanged?: () => void
}) {
  const [status, setStatus] = useState<CalendarStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [activeTab, setActiveTab] = useState<'oauth' | 'apps-script'>('oauth')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  // OAuth form state
  const [oauthClientId, setOAuthClientId] = useState('')
  const [oauthClientSecret, setOAuthClientSecret] = useState('')
  const [editingOAuthApp, setEditingOAuthApp] = useState(false)
  const [gmailInput, setGmailInput] = useState('')
  const [calendars, setCalendars] = useState<WritableCalendar[]>([])
  const [loadingCalendars, setLoadingCalendars] = useState(false)
  const [selectedCalendarId, setSelectedCalendarId] = useState('')
  const [newCalendarName, setNewCalendarName] = useState('')

  // Apps Script form state
  const [scriptEmail, setScriptEmail] = useState('')
  const [scriptCalendarName, setScriptCalendarName] = useState('')
  const [scriptCalendarId, setScriptCalendarId] = useState('primary')
  const [scriptUrl, setScriptUrl] = useState('')
  const [scriptSecret, setScriptSecret] = useState('')

  const syncFormsFromStatus = useCallback((next: CalendarStatus) => {
    setGmailInput(current => current || next.connectedEmail || '')
    setSelectedCalendarId(next.calendarId || 'primary')
    if (next.oauthClientId) {
      setOAuthClientId(current => current || next.oauthClientId || '')
    }
    if (!next.oauthClientConfigured) {
      setEditingOAuthApp(true)
    }
    if (next.mode === 'apps-script') {
      setScriptEmail(next.connectedEmail || '')
      setScriptCalendarName(next.calendarName || '')
      setScriptCalendarId(next.calendarId || 'primary')
      setScriptUrl(next.appsScriptUrl || '')
    }
  }, [])

  const loadCalendars = useCallback(async () => {
    setLoadingCalendars(true)
    try {
      const response = await fetch(`${SETTINGS_API}/calendars`, {
        headers: authHeaders(token),
        cache: 'no-store',
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Không tải được danh sách lịch.')
      setCalendars(Array.isArray(body.calendars) ? body.calendars : [])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Không tải được danh sách lịch.')
    } finally {
      setLoadingCalendars(false)
    }
  }, [token])

  const loadStatus = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const response = await fetch(SETTINGS_API, {
        headers: authHeaders(token),
        cache: 'no-store',
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Không tải được trạng thái Google Calendar.')
      const loaded = body as CalendarStatus
      setStatus(loaded)
      syncFormsFromStatus(loaded)
      if (loaded.configured && loaded.mode === 'oauth') {
        void loadCalendars()
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Không tải được trạng thái Google Calendar.')
    } finally {
      setLoading(false)
    }
  }, [token, syncFormsFromStatus, loadCalendars])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function startGoogleOAuth() {
    setBusy('oauth')
    setError('')
    try {
      const response = await fetch(`${SETTINGS_API}/oauth/start`, {
        method: 'POST',
        headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: gmailInput.trim(), returnTo }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Không khởi tạo được kết nối Google.')
      window.location.href = body.authUrl
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không khởi tạo được kết nối Google.')
      setBusy(null)
    }
  }

  async function runAction(action: string, payload: Record<string, unknown> = {}) {
    setBusy(action)
    setError('')
    try {
      const response = await fetch(SETTINGS_API, {
        method: 'POST',
        headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Thao tác không thành công.')
      if (body.status) {
        const next = body.status as CalendarStatus
        setStatus(next)
        syncFormsFromStatus(next)
        onChanged?.()
      }
      return body
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Thao tác không thành công.'
      setError(message)
      toast.error(message)
      return null
    } finally {
      setBusy(null)
    }
  }

  async function handleSaveOAuthClient() {
    const result = await runAction('save-oauth-client', {
      clientId: oauthClientId.trim(),
      clientSecret: oauthClientSecret.trim(),
    })
    if (result?.ok) {
      setOAuthClientSecret('')
      setEditingOAuthApp(false)
      toast.success('Đã mã hóa và lưu Google Client ID & Secret vào hệ thống.')
    }
  }

  async function handleTestConnection() {
    const result = await runAction('test')
    if (result?.ok) toast.success('Kết nối Google Calendar hoạt động bình thường.')
  }

  async function handleDisconnect() {
    const result = await runAction('disconnect')
    if (result?.ok) {
      setCalendars([])
      toast.success('Đã ngắt kết nối Google Calendar.')
    }
  }

  async function handleSelectCalendar() {
    const matched = calendars.find(item => item.id === selectedCalendarId)
    const result = await runAction('select-calendar', {
      calendarId: selectedCalendarId,
      calendarName: matched?.summary || selectedCalendarId,
    })
    if (result?.ok) toast.success('Đã cập nhật lịch đích trên Google Calendar.')
  }

  async function handleCreateCalendar() {
    if (!newCalendarName.trim()) return
    const result = await runAction('create-calendar', { summary: newCalendarName.trim() })
    if (result?.ok) {
      setNewCalendarName('')
      toast.success(`Đã tạo và chọn lịch "${result.created?.summary || newCalendarName.trim()}".`)
      void loadCalendars()
    }
  }

  async function handleGenerateSecret() {
    const result = await runAction('generate-secret')
    if (result?.secret) {
      setScriptSecret(result.secret)
      toast.success('Đã sinh mã bí mật 64 ký tự hex mới.')
    }
  }

  async function handleSaveAppsScript() {
    const result = await runAction('save-apps-script', {
      connectedEmail: scriptEmail.trim(),
      calendarName: scriptCalendarName.trim(),
      calendarId: scriptCalendarId.trim(),
      appsScriptUrl: scriptUrl.trim(),
      appsScriptSecret: scriptSecret.trim(),
    })
    if (result?.ok) {
      setScriptSecret('')
      toast.success('Đã xác minh và lưu kết nối Google Calendar.')
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`Đã sao chép ${label}.`)
    } catch {
      toast.error(`Không thể sao chép ${label}.`)
    }
  }

  const close = () => { if (!busy) onClose() }

  return (
    <Modal open onClose={close} size="3xl" disableBackdropClick={Boolean(busy)} disableEscapeKey={Boolean(busy)}
      containerClassName="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-h-[90dvh]">
      <ModalHeader>
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <CalendarDays className="size-5" />
          </span>
          <div>
            <ModalTitle>Kết nối Google Calendar</ModalTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Tự động tạo lịch phỏng vấn kèm Google Meet và đồng bộ lịch đào tạo GEN.
            </p>
          </div>
        </div>
        <ModalClose onClick={close} />
      </ModalHeader>

      <ModalBody className="min-h-0 max-h-none flex-1 space-y-5">
        {loading ? (
          <div className="py-10">
            <LoadingSpinner size="sm">Đang kiểm tra kết nối Google Calendar…</LoadingSpinner>
          </div>
        ) : loadError ? (
          <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <p>{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => void loadStatus()}>Thử lại</Button>
          </div>
        ) : status && (
          <>
            {/* Status overview */}
            <section className="rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">Trạng thái hiện tại</span>
                    {status.configured ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="size-3.5" />Đã kết nối
                      </Badge>
                    ) : (
                      <Badge variant="warning" className="gap-1">
                        <AlertCircle className="size-3.5" />Chưa kết nối
                      </Badge>
                    )}
                    {status.configured && (
                      <Badge variant="slate">
                        {status.mode === 'oauth' ? 'Google OAuth' : 'Apps Script'}
                        {status.source === 'env' ? ' · .env' : ''}
                      </Badge>
                    )}
                  </div>
                  {status.configured ? (
                    <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
                      {status.connectedEmail && (
                        <p className="break-all">Tài khoản Gmail: <strong className="text-foreground">{status.connectedEmail}</strong></p>
                      )}
                      <p className="break-all">Lịch đích: <strong className="text-foreground">{status.calendarName || status.calendarId}</strong></p>
                      {status.calendarId && status.calendarName && status.calendarId !== status.calendarName && (
                        <p className="break-all font-mono text-[11px]">{status.calendarId}</p>
                      )}
                      {status.lastVerifiedAt && (
                        <p>
                          Kiểm tra gần nhất: {new Date(status.lastVerifiedAt).toLocaleString('vi-VN')} ·{' '}
                          <span className={status.lastVerifyOk ? 'font-medium text-emerald-700' : 'font-medium text-destructive'}>
                            {status.lastVerifyOk ? 'Thành công' : (status.lastVerifyError || 'Lỗi')}
                          </span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {status.configurationError || 'Chưa kết nối tài khoản Gmail để đồng bộ Google Calendar.'}
                    </p>
                  )}
                </div>

                {status.configured && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" loading={busy === 'test'} disabled={Boolean(busy)} onClick={() => void handleTestConnection()}>
                      <ShieldCheck className="mr-1.5 size-4" />Kiểm tra
                    </Button>
                    <Button type="button" variant="outline" size="sm" loading={busy === 'disconnect'} disabled={Boolean(busy)} onClick={() => void handleDisconnect()}>
                      <Unlink className="mr-1.5 size-4" />Ngắt kết nối
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* Mode tabs */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => { setActiveTab('oauth'); setError('') }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                  activeTab === 'oauth' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Kết nối nhanh bằng Gmail (Khuyên dùng)
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab('apps-script'); setError('') }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                  activeTab === 'apps-script' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Kết nối qua Apps Script
              </button>
            </div>

            {activeTab === 'oauth' ? (
              <div className="space-y-4">
                {/* Step 1: Google OAuth Client ID & Secret (DB-stored, no Vercel access needed) */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold">Bước 1 · Google OAuth App</h3>
                      {status.oauthClientConfigured ? (
                        <Badge variant="success" className="gap-1">
                          <CheckCircle2 className="size-3" />
                          Đã cấu hình {status.oauthClientSource === 'database' ? '(Database)' : '(.env)'}
                        </Badge>
                      ) : (
                        <Badge variant="warning">Chưa cấu hình</Badge>
                      )}
                    </div>
                    {status.oauthClientConfigured && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() => setEditingOAuthApp(value => !value)}
                      >
                        {editingOAuthApp ? 'Thu gọn' : 'Chỉnh sửa'}
                      </Button>
                    )}
                  </div>

                  {!editingOAuthApp && status.oauthClientConfigured ? (
                    <p className="break-all text-xs text-muted-foreground">
                      Client ID: <code className="font-mono text-foreground">{status.oauthClientId}</code>
                    </p>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs text-muted-foreground">
                        Dán <strong>Client ID</strong> và <strong>Client Secret</strong> lấy từ Google Cloud Console vào đây (lưu mã hóa AES-256-GCM trong Database, <strong>không cần cấu hình Vercel</strong>). Đảm bảo đã thêm Authorized Redirect URI này trên Google Cloud:
                      </p>
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
                        <code className="flex-1 break-all font-mono text-[11px] text-foreground">{status.oauthRedirectUri}</code>
                        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void copyText(status.oauthRedirectUri, 'Redirect URI')}>
                          <ClipboardCopy className="mr-1 size-3.5" />Sao chép
                        </Button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField label="Google Client ID" required>
                          <Input
                            aria-label="Google Client ID"
                            placeholder="xxxxx.apps.googleusercontent.com"
                            value={oauthClientId}
                            disabled={Boolean(busy)}
                            onChange={event => setOAuthClientId(event.target.value)}
                          />
                        </FormField>
                        <FormField
                          label="Google Client Secret"
                          required={!status.hasOAuthClientSecret}
                          helperText={status.hasOAuthClientSecret ? 'Để trống nếu giữ nguyên Secret đã lưu.' : undefined}
                        >
                          <Input
                            type="password"
                            autoComplete="new-password"
                            aria-label="Google Client Secret"
                            placeholder={status.hasOAuthClientSecret ? '•••••••••••• (đã lưu)' : 'GOCSPX-...'}
                            value={oauthClientSecret}
                            disabled={Boolean(busy)}
                            onChange={event => setOAuthClientSecret(event.target.value)}
                          />
                        </FormField>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          loading={busy === 'save-oauth-client'}
                          disabled={!oauthClientId.trim() || (!oauthClientSecret.trim() && !status.hasOAuthClientSecret) || Boolean(busy)}
                          onClick={() => void handleSaveOAuthClient()}
                        >
                          <KeyRound className="mr-1.5 size-4" />Lưu Client ID &amp; Secret
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Step 2: 1-click Gmail connect / switch */}
                <div className="rounded-xl border border-border p-4 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold">
                      Bước 2 · {status.configured && status.mode === 'oauth'
                        ? 'Chuyển sang tài khoản Gmail khác'
                        : 'Kết nối tài khoản Gmail tạo lịch'}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Nhập Gmail muốn làm tài khoản tạo lịch phỏng vấn &amp; Google Meet, sau đó bấm nút bên dưới để xác nhận trên Google. Sau này muốn đổi sang Gmail khác chỉ cần nhập Gmail mới và bấm lại.
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <FormField label="Email Gmail muốn kết nối">
                        <Input
                          type="email"
                          aria-label="Email Gmail muốn kết nối"
                          placeholder="VD: hr-teaching@mindx.edu.vn hoặc tenban@gmail.com"
                          value={gmailInput}
                          disabled={Boolean(busy)}
                          onChange={event => setGmailInput(event.target.value)}
                        />
                      </FormField>
                    </div>
                    <Button
                      type="button"
                      className="min-h-10 shrink-0"
                      loading={busy === 'oauth'}
                      disabled={Boolean(busy) || !status.oauthClientConfigured}
                      onClick={() => void startGoogleOAuth()}
                    >
                      <Link2 className="mr-2 size-4" />
                      {status.configured && status.mode === 'oauth' ? 'Đổi tài khoản Google' : 'Kết nối với Google'}
                    </Button>
                  </div>
                </div>

                {status.configured && status.mode === 'oauth' && status.source === 'database' && (
                  <div className="rounded-xl border border-border p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">Chọn lịch đích trên {status.connectedEmail || 'tài khoản đã kết nối'}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Chọn lịch có sẵn hoặc tạo mới một lịch riêng (VD: Lịch Tuyển Dụng &amp; Đào Tạo MindX).
                        </p>
                      </div>
                      <Button type="button" variant="ghost" size="sm" loading={loadingCalendars} onClick={() => void loadCalendars()}>
                        <RefreshCw className="mr-1.5 size-3.5" />Tải lại
                      </Button>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <SearchSelect
                          label="Chọn lịch Google Calendar"
                          value={selectedCalendarId}
                          onChange={setSelectedCalendarId}
                          disabled={loadingCalendars || Boolean(busy)}
                          options={calendars.map(cal => ({ value: cal.id, label: cal.summary }))}
                          placeholder={loadingCalendars ? 'Đang tải danh sách lịch…' : 'Chọn lịch đích'}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        loading={busy === 'select-calendar'}
                        disabled={!selectedCalendarId || selectedCalendarId === status.calendarId || Boolean(busy)}
                        onClick={() => void handleSelectCalendar()}
                      >
                        Lưu lịch đích
                      </Button>
                    </div>

                    <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <FormField label="Hoặc tạo lịch mới ngay trên tài khoản này">
                          <Input
                            placeholder="VD: Lịch Tuyển Dụng & Đào Tạo MindX"
                            maxLength={120}
                            value={newCalendarName}
                            disabled={Boolean(busy)}
                            onChange={event => setNewCalendarName(event.target.value)}
                          />
                        </FormField>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        loading={busy === 'create-calendar'}
                        disabled={!newCalendarName.trim() || Boolean(busy)}
                        onClick={() => void handleCreateCalendar()}
                      >
                        <Plus className="mr-1.5 size-4" />Tạo &amp; dùng lịch này
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-border p-4 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold">Cấu hình Google Apps Script Bridge</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Dùng được ngay với mọi tài khoản Gmail mà không cần Google Cloud Console. Khi muốn đổi Gmail, triển khai file <code className="font-mono">Code.gs</code> trên Gmail mới rồi nhập thông tin vào đây.
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Email Gmail chủ lịch">
                      <Input
                        type="email"
                        placeholder="VD: hr-teaching@mindx.edu.vn"
                        value={scriptEmail}
                        disabled={Boolean(busy)}
                        onChange={event => setScriptEmail(event.target.value)}
                      />
                    </FormField>
                    <FormField label="Tên lịch hiển thị">
                      <Input
                        placeholder="VD: Lịch Tuyển Dụng MindX"
                        value={scriptCalendarName}
                        disabled={Boolean(busy)}
                        onChange={event => setScriptCalendarName(event.target.value)}
                      />
                    </FormField>
                  </div>

                  <FormField label="Calendar ID" required helperText='Dùng "primary" cho lịch chính của Gmail đó, hoặc dán Calendar ID của lịch phụ (@group.calendar.google.com).'>
                    <Input
                      placeholder="primary hoặc xxx@group.calendar.google.com"
                      value={scriptCalendarId}
                      disabled={Boolean(busy)}
                      onChange={event => setScriptCalendarId(event.target.value)}
                    />
                  </FormField>

                  <FormField label="Apps Script Web App URL (/exec)" required>
                    <Input
                      type="url"
                      placeholder="https://script.google.com/macros/s/.../exec"
                      value={scriptUrl}
                      disabled={Boolean(busy)}
                      onChange={event => setScriptUrl(event.target.value)}
                    />
                  </FormField>

                  <FormField
                    label="Secret 64 ký tự hex (TPS_HR_CALENDAR_SECRET)"
                    required={!status.hasAppsScriptSecret}
                    helperText={status.hasAppsScriptSecret ? 'Để trống nếu giữ nguyên Secret đã lưu.' : 'Khớp với Script Property TPS_HR_CALENDAR_SECRET trong Apps Script.'}
                  >
                    <div className="flex gap-2">
                      <Input
                        type="password"
                        autoComplete="new-password"
                        placeholder={status.hasAppsScriptSecret ? '•••••••••••••••• (đã lưu)' : '64 ký tự 0-9, a-f'}
                        value={scriptSecret}
                        disabled={Boolean(busy)}
                        onChange={event => setScriptSecret(event.target.value)}
                      />
                      <Button type="button" variant="outline" size="sm" className="shrink-0" loading={busy === 'generate-secret'} disabled={Boolean(busy)} onClick={() => void handleGenerateSecret()}>
                        <Wand2 className="mr-1.5 size-3.5" />Tạo mã
                      </Button>
                      {scriptSecret && (
                        <Button type="button" variant="ghost" size="icon" title="Sao chép Secret" onClick={() => void copyText(scriptSecret, 'Secret')}>
                          <ClipboardCopy className="size-4" />
                        </Button>
                      )}
                    </div>
                  </FormField>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {status.source === 'database' && status.envFallbackAvailable && (
                      <Button type="button" variant="ghost" size="sm" loading={busy === 'reset-env'} disabled={Boolean(busy)} onClick={() => void runAction('reset-env')}>
                        Dùng lại cấu hình .env
                      </Button>
                    )}
                    <Button
                      type="button"
                      className="ml-auto"
                      loading={busy === 'save-apps-script'}
                      disabled={!scriptCalendarId.trim() || !scriptUrl.trim() || (!scriptSecret.trim() && !status.hasAppsScriptSecret) || Boolean(busy)}
                      onClick={() => void handleSaveAppsScript()}
                    >
                      <KeyRound className="mr-2 size-4" />Lưu &amp; kiểm tra kết nối
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
            )}
          </>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="outline" disabled={Boolean(busy)} onClick={close}>Đóng</Button>
      </ModalFooter>
    </Modal>
  )
}
