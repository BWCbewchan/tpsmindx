'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import useSWR from 'swr'
import { Eye, FileText, Mail, Plus, RefreshCw, Search, UsersRound, Video, ChevronLeft, ChevronRight, Settings2, CalendarDays } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import { newCandidatePermissions } from '@/lib/menu-permissions'
import { toast } from '@/lib/app-toast'
import { CANDIDATE_ACTIONS, CANDIDATE_SUBJECTS, NEW_CANDIDATES_API, NEW_CANDIDATES_TITLE, type CandidateFields, type CandidateReferences, type NewCandidate } from '@/lib/new-candidates'
import { PageLayout, PageLayoutContent } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchSelect } from '@/components/ui/search-select'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { CandidateProgress, CandidateStatusBadge } from './components/CandidateProgress'
import { CandidateForm } from './components/CandidateForm'
import { CandidateEmailModal } from './components/CandidateEmailModal'
import { CandidateNote } from './components/CandidateNote'

const StandaloneEmailModal = dynamic(() => import('./components/StandaloneEmailModal').then(module => module.StandaloneEmailModal), { ssr: false })
const CandidateEmailSettingsModal = dynamic(() => import('./components/CandidateEmailSettingsModal').then(module => module.CandidateEmailSettingsModal), { ssr: false })
const HrCalendarSettingsModal = dynamic(() => import('./components/HrCalendarSettingsModal').then(module => module.HrCalendarSettingsModal), { ssr: false })

type ListResult = { data: NewCandidate[]; total: number; pageSize: number; canManage: boolean; calendarConfigured?: boolean }
const TABLE_HEADERS = ['Tên ứng viên', 'Bộ môn', 'Cơ sở', 'Quy trình tuyển dụng', 'Hiện trạng', 'Hành động', 'Note', 'Người phỏng vấn', 'Ngày PV', 'Thời gian PV', 'Link CV', 'Meet', 'Thao tác']
const ACTION_OPTIONS = CANDIDATE_ACTIONS.map(value => ({ value, label: value || 'Chưa chọn' }))
const dateLabel = (value: string) => value ? value.split('-').reverse().join('/') : 'Chưa hẹn'

export function NewCandidatesClient() {
  const { user, token, isLoading: authLoading } = useAuth()
  const permission = newCandidatePermissions(user)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [subject, setSubject] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<NewCandidate | 'new' | null>(null)
  const [emailCandidate, setEmailCandidate] = useState<NewCandidate | null>(null)
  const [standaloneEmailOpen, setStandaloneEmailOpen] = useState(false)
  const [emailSettingsOpen, setEmailSettingsOpen] = useState(false)
  const [calendarSettingsOpen, setCalendarSettingsOpen] = useState(false)
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set())
  useEffect(() => { const timer = setTimeout(() => { setQuery(search); setPage(1) }, 300); return () => clearTimeout(timer) }, [search])
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const status = params.get('calendarStatus')
    if (!status) return
    const message = params.get('calendarMessage')
    if (status === 'connected') {
      toast.success(message || 'Đã kết nối Google Calendar thành công.')
      setCalendarSettingsOpen(true)
    } else if (status === 'error') {
      toast.error(message || 'Không thể kết nối Google Calendar.')
      setCalendarSettingsOpen(true)
    }
    params.delete('calendarStatus')
    params.delete('calendarMessage')
    const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`
    window.history.replaceState(null, '', nextUrl)
  }, [])
  async function read<T,>(url: string): Promise<T> {
    const response = await fetch(url, { headers: authHeaders(token), cache: 'no-store' })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Không tải được dữ liệu. Vui lòng thử lại.')
    return body
  }
  const enabled = !authLoading && permission.allowed
  const url = `${NEW_CANDIDATES_API}?page=${page}&search=${encodeURIComponent(query)}&subject=${encodeURIComponent(subject)}`
  const { data, error, isLoading, isValidating, mutate } = useSWR<ListResult>(enabled ? [url, token] : null, ([target]) => read<ListResult>(target), { revalidateOnFocus: false, shouldRetryOnError: false })
  const { data: options, error: optionsError, mutate: reloadOptions } = useSWR<{ data: CandidateReferences }>(enabled ? [`${NEW_CANDIDATES_API}/options`, token] : null, ([target]) => read<{ data: CandidateReferences }>(target), { revalidateOnFocus: false, shouldRetryOnError: false })
  const rows = data?.data || []
  const canManage = permission.canManage && data?.canManage === true
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 25)))
  useEffect(() => { if (data && page > totalPages) setPage(totalPages) }, [data, page, totalPages])

  function calendarFeedback(status?: string) {
    if (status === 'failed') toast.error('Phiếu đã lưu. Google Calendar chưa đồng bộ, vui lòng thử lại từ phiếu.')
    if (status === 'meet_pending') toast('Google Calendar đang tạo link Meet. Có thể tải lại bằng nút đồng bộ.')
  }

  async function patch(candidate: NewCandidate, fields: Partial<CandidateFields>) {
    setBusyIds(current => new Set(current).add(candidate.id))
    try {
      const response = await fetch(NEW_CANDIDATES_API, { method: 'PATCH', headers: { ...authHeaders(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: candidate.id, version: candidate.version, ...fields }) })
      const body = await response.json()
      if (!response.ok) { if (response.status === 409) void mutate(); throw new Error(body.error || 'Không thể cập nhật hồ sơ.') }
      await mutate(current => current ? { ...current, data: current.data.map(item => item.id === candidate.id ? body.data : item) } : current, { revalidate: true })
      toast.success('Đã cập nhật hồ sơ.')
      calendarFeedback(body.calendar?.status)
    } catch (e) { toast.error((e as Error).message); throw e } finally { setBusyIds(current => { const next = new Set(current); next.delete(candidate.id); return next }) }
  }
  async function save(fields: Partial<CandidateFields>) {
    if (editing && editing !== 'new') { await patch(editing, fields); return }
    const response = await fetch(NEW_CANDIDATES_API, { method: 'POST', headers: { ...authHeaders(token), 'Content-Type': 'application/json' }, body: JSON.stringify(fields) })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Không thể tạo phiếu.')
    setSearch(''); setQuery(''); setSubject(''); setPage(1)
    await mutate()
    toast.success('Đã tạo phiếu ứng viên mới.')
    calendarFeedback(body.calendar?.status)
  }
  async function syncCalendar(candidate: NewCandidate) {
    setBusyIds(current => new Set(current).add(candidate.id))
    try {
      const response = await fetch(`${NEW_CANDIDATES_API}/${candidate.id}/calendar`, { method: 'POST', headers: authHeaders(token) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Không thể đồng bộ Google Calendar.')
      await mutate(current => current ? { ...current, data: current.data.map(item => item.id === candidate.id ? body.data : item) } : current)
      if (body.calendar?.status === 'meet_pending') calendarFeedback('meet_pending')
      else toast.success(body.calendar?.status === 'unscheduled' ? 'Đã cập nhật hủy lịch phỏng vấn.' : 'Đã đồng bộ Google Calendar.')
    } catch (error) {
      toast.error((error as Error).message)
    } finally {
      setBusyIds(current => { const next = new Set(current); next.delete(candidate.id); return next })
    }
  }

  function actions(candidate: NewCandidate) {
    return <div className="flex gap-1"><Button variant="outline" className="min-h-10" aria-label={`Xem ${candidate.full_name}`} onClick={() => setEditing(candidate)} disabled={!options || busyIds.has(candidate.id)}><Eye className="mr-1 size-4" />Xem</Button>
      {canManage && <Button variant="ghost" className="min-h-10" aria-label={`Gửi Gmail — ${candidate.full_name}`} onClick={() => setEmailCandidate(candidate)} disabled={busyIds.has(candidate.id)}><Mail className="mr-1 size-4" />Gmail</Button>}</div>
  }
  function meet(candidate: NewCandidate) {
    return <div className="flex items-center gap-2">{candidate.meet_url ? <a href={candidate.meet_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap text-sm font-medium text-primary underline-offset-4 hover:underline" aria-label={`Mở Meet — ${candidate.full_name}`}><Video className="size-4" />Mở Meet</a> : <span className="text-muted-foreground">—</span>}
      {candidate.calendar_url && <a href={candidate.calendar_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap text-sm font-medium text-primary hover:underline" aria-label={`Mở Google Calendar — ${candidate.full_name}`}><CalendarDays className="size-4" />Calendar</a>}
      {canManage && data?.calendarConfigured && (candidate.interview_date && candidate.interview_time || candidate.calendar_url) &&
        <Button variant="ghost" size="icon" title="Đồng bộ Google Calendar" aria-label={`Đồng bộ Google Calendar — ${candidate.full_name}`} disabled={busyIds.has(candidate.id)} onClick={() => void syncCalendar(candidate)}><RefreshCw className="size-4" /></Button>}
    </div>
  }
  function cv(candidate: NewCandidate) {
    return candidate.cv_url ? <a href={candidate.cv_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap text-sm font-medium text-primary underline-offset-4 hover:underline" aria-label={`Mở CV — ${candidate.full_name}`}><FileText className="size-4" />Mở CV</a> : <span className="text-muted-foreground">—</span>
  }
  if (authLoading) return <LoadingSpinner>Đang kiểm tra quyền truy cập...</LoadingSpinner>
  if (!permission.allowed) return <EmptyState icon={UsersRound} title="Bạn không có quyền truy cập" description="Chức năng dành cho HR, Super Admin và Leader phụ trách." />
  return <PageLayout maxWidth="full" padding="responsive" background="none"><PageLayoutContent spacing="lg">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><p className="mb-1 text-xs font-semibold uppercase tracking-wider text-primary">Đào tạo đầu vào</p><h1 className="text-xl font-bold text-foreground sm:text-2xl">{NEW_CANDIDATES_TITLE}</h1><p className="mt-2 text-sm text-muted-foreground">Theo dõi hồ sơ, lịch phỏng vấn và kết quả tuyển dụng.</p></div>
      {permission.canManage && <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="min-h-11" onClick={() => setCalendarSettingsOpen(true)}>
          <CalendarDays className="mr-2 size-4" />Google Calendar
          <span className={`ml-2 size-2 rounded-full ${data?.calendarConfigured ? 'bg-emerald-500' : 'bg-amber-400'}`} aria-hidden="true" />
        </Button>
        <Button variant="outline" className="min-h-11" onClick={() => setEmailSettingsOpen(true)}><Settings2 className="mr-2 size-4" />Mẫu email</Button>
        <Button variant="outline" className="min-h-11" onClick={() => setStandaloneEmailOpen(true)}><Mail className="mr-2 size-4" />Gửi email ngoài luồng</Button>
        <Button className="min-h-11" onClick={() => setEditing('new')} disabled={!options || !canManage}><Plus className="mr-2 size-4" />Tạo phiếu</Button>
      </div>}
    </header>
    <div className="rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center"><div className="relative min-w-0 flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Tìm ứng viên" placeholder="Tìm theo tên, email hoặc SĐT ứng viên..." value={search} onChange={e => setSearch(e.target.value)} className="min-h-11 pl-9" /></div>
        <SearchSelect label="Lọc bộ môn" value={subject} onChange={value => { setSubject(value); setPage(1) }} options={[{ value: '', label: 'Tất cả bộ môn' }, ...CANDIDATE_SUBJECTS.map(value => ({ value, label: value }))]} searchable={false} className="lg:w-48" />
        <Button variant="outline" className="min-h-11" loading={isValidating} onClick={() => { void mutate(); void reloadOptions() }}><RefreshCw className="mr-2 size-4" />Làm mới</Button>
      </div>
      {optionsError && <p role="alert" className="p-4 text-sm text-destructive">Không tải được danh sách cơ sở/người phỏng vấn. Nhấn Làm mới để thử lại.</p>}
      {error ? <EmptyState icon={UsersRound} title="Chưa tải được hồ sơ" description={error.message} action={<Button variant="outline" onClick={() => void mutate()}>Thử lại</Button>} />
        : isLoading ? <div className="p-12"><LoadingSpinner>Đang tải ứng viên...</LoadingSpinner></div>
        : !rows.length ? <EmptyState icon={UsersRound} title={search || subject ? 'Không tìm thấy ứng viên' : 'Chưa có hồ sơ ứng viên'} description={search || subject ? 'Thử đổi từ khóa hoặc bộ môn.' : canManage ? 'Tạo phiếu đầu tiên để bắt đầu theo dõi tuyển dụng.' : 'Hồ sơ thuộc cơ sở phụ trách hoặc được giao phỏng vấn sẽ xuất hiện tại đây.'} action={canManage && options && !search && !subject ? <Button onClick={() => setEditing('new')}><Plus className="mr-2 size-4" />Tạo phiếu</Button> : undefined} />
        : <>
          <div className="hidden lg:block"><Table className="min-w-max"><TableHeader><TableRow>{TABLE_HEADERS.map(label => <TableHead key={label} className={`whitespace-nowrap px-4 py-4 text-xs font-semibold ${label === 'Thao tác' ? 'sticky right-0 z-sticky bg-muted shadow-sm' : ''}`}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>
            {rows.map(candidate => <TableRow key={candidate.id}>
              <TableCell className="max-w-64 px-4"><p className="truncate font-semibold" title={candidate.full_name}>{candidate.full_name}</p><p className="truncate text-xs text-muted-foreground" title={candidate.email}>{candidate.email}</p>{candidate.phone && <a className="text-xs text-primary hover:underline" href={`tel:${candidate.phone.replace(/[^\d+]/g, '')}`}>{candidate.phone}</a>}</TableCell>
              <TableCell className="px-4">{candidate.subject}</TableCell><TableCell className="max-w-48 px-4"><p className="truncate" title={candidate.center_name}>{candidate.center_name}</p></TableCell>
              <TableCell className="px-4 py-3"><CandidateProgress value={candidate} note={candidate.note} name={candidate.full_name} disabled={busyIds.has(candidate.id)} onChange={progress => patch(candidate, progress)} /></TableCell>
              <TableCell className="px-4"><CandidateStatusBadge value={candidate} /></TableCell>
              <TableCell className="min-w-48 px-4">{canManage ? <SearchSelect label={`Hành động — ${candidate.full_name}`} value={candidate.action} onChange={value => { void patch(candidate, { action: value }).catch(() => {}) }} options={ACTION_OPTIONS} disabled={busyIds.has(candidate.id)} searchable={false} /> : candidate.action || '—'}</TableCell>
              <TableCell className="px-2"><CandidateNote name={candidate.full_name} value={candidate.note} disabled={busyIds.has(candidate.id)} onSave={note => patch(candidate, { note })} /></TableCell>
              <TableCell className="max-w-48 px-4"><p className="truncate" title={candidate.interviewer_name}>{candidate.interviewer_name || 'Chưa phân công'}</p></TableCell>
              <TableCell className="whitespace-nowrap px-4 tabular-nums">{dateLabel(candidate.interview_date)}</TableCell><TableCell className="px-4 tabular-nums">{candidate.interview_time || '—'}</TableCell>
              <TableCell className="px-4">{cv(candidate)}</TableCell><TableCell className="px-4">{meet(candidate)}</TableCell><TableCell className="sticky right-0 z-sticky bg-card px-4 shadow-sm">{actions(candidate)}</TableCell>
            </TableRow>)}
          </TableBody></Table></div>
          <div className="divide-y divide-border lg:hidden">{rows.map(candidate => <article key={candidate.id} className="space-y-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="break-words font-semibold">{candidate.full_name}</h2><p className="break-all text-xs text-muted-foreground">{candidate.email}</p>{candidate.phone && <a className="text-xs text-primary hover:underline" href={`tel:${candidate.phone.replace(/[^\d+]/g, '')}`}>{candidate.phone}</a>}</div><CandidateStatusBadge value={candidate} /></div>
            <p className="text-sm">{candidate.subject} · {candidate.center_name}</p>
            <CandidateProgress value={candidate} note={candidate.note} name={candidate.full_name} disabled={busyIds.has(candidate.id)} onChange={progress => patch(candidate, progress)} />
            <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Người phỏng vấn</dt><dd>{candidate.interviewer_name || 'Chưa phân công'}</dd></div><div><dt className="text-xs text-muted-foreground">Lịch PV · giờ Việt Nam</dt><dd>{dateLabel(candidate.interview_date)} {candidate.interview_time}</dd></div></dl>
            {canManage ? <SearchSelect label={`Hành động — ${candidate.full_name}`} value={candidate.action} onChange={value => { void patch(candidate, { action: value }).catch(() => {}) }} options={ACTION_OPTIONS} disabled={busyIds.has(candidate.id)} searchable={false} /> : <p className="text-sm">Hành động: {candidate.action || 'Chưa chọn'}</p>}
            <CandidateNote name={candidate.full_name} value={candidate.note} disabled={busyIds.has(candidate.id)} onSave={note => patch(candidate, { note })} />
            <div className="flex flex-wrap items-center justify-between gap-2">{actions(candidate)}<div className="flex flex-wrap items-center gap-3">{cv(candidate)}{meet(candidate)}</div></div>
          </article>)}</div>
        </>}
      {Boolean(data?.total) && <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm"><p className="text-muted-foreground">{data?.total} ứng viên · Trang {page}/{totalPages}</p><div className="flex gap-2"><Button variant="outline" aria-label="Trang trước" disabled={page <= 1 || isValidating} onClick={() => setPage(value => value - 1)}><ChevronLeft className="size-4" /></Button><Button variant="outline" aria-label="Trang sau" disabled={page >= totalPages || isValidating} onClick={() => setPage(value => value + 1)}><ChevronRight className="size-4" /></Button></div></footer>}
    </div>
    {editing && options && createPortal(<CandidateForm candidate={editing === 'new' ? null : editing} references={options.data} canManage={canManage} calendarConfigured={Boolean(data?.calendarConfigured)} onClose={() => setEditing(null)} onSave={save} />, document.body)}
    {emailCandidate && createPortal(<CandidateEmailModal candidate={emailCandidate} token={token || null} onClose={() => setEmailCandidate(null)} />, document.body)}
    {permission.canManage && standaloneEmailOpen && createPortal(<StandaloneEmailModal token={token || null} onClose={() => setStandaloneEmailOpen(false)} />, document.body)}
    {permission.canManage && emailSettingsOpen && createPortal(<CandidateEmailSettingsModal token={token || null} onClose={() => setEmailSettingsOpen(false)} />, document.body)}
    {permission.canManage && calendarSettingsOpen && createPortal(<HrCalendarSettingsModal token={token || null} returnTo="/admin/hr-new-candidates" onClose={() => setCalendarSettingsOpen(false)} onChanged={() => { void mutate() }} />, document.body)}
  </PageLayoutContent></PageLayout>
}
