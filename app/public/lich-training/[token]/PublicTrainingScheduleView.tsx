'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  Monitor,
  Phone,
  Search,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react'
import type {
  PublicLeaderItem,
  PublicTrainingSchedulePayload,
  PublicTrainingSession,
} from '@/lib/hr-public-training-schedule'

type TabKey = 'schedule' | 'leaders' | 'candidates'

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN']
const WEEKDAYS_FULL = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

const SESSION_ACCENTS = [
  { badge: 'bg-[#a1001f] text-white', pill: 'border-rose-200 bg-rose-50 text-[#a1001f]', ring: 'ring-[#a1001f]/20' },
  { badge: 'bg-emerald-700 text-white', pill: 'border-emerald-200 bg-emerald-50 text-emerald-800', ring: 'ring-emerald-600/20' },
  { badge: 'bg-sky-700 text-white', pill: 'border-sky-200 bg-sky-50 text-sky-800', ring: 'ring-sky-600/20' },
  { badge: 'bg-amber-700 text-white', pill: 'border-amber-200 bg-amber-50 text-amber-800', ring: 'ring-amber-600/20' },
] as const

const ROLE_STYLES: Record<string, string> = {
  TEGL: 'border-rose-200 bg-rose-50 text-[#a1001f]',
  CL: 'border-sky-200 bg-sky-50 text-sky-800',
  RL: 'border-violet-200 bg-violet-50 text-violet-800',
  AL: 'border-amber-200 bg-amber-50 text-amber-800',
  TE: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  TC: 'border-stone-200 bg-stone-100 text-stone-700',
}

const CANDIDATE_STATUS_META: Record<string, { label: string; cls: string }> = {
  new: { label: 'Mới', cls: 'border-stone-200 bg-stone-100 text-stone-700' },
  in_training: { label: 'Đang đào tạo', cls: 'border-sky-200 bg-sky-50 text-sky-800' },
  passed: { label: 'Đạt điều kiện', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  failed: { label: 'Chưa đạt', cls: 'border-rose-200 bg-rose-50 text-rose-700' },
  dropped: { label: 'Ngừng tham gia', cls: 'border-stone-200 bg-stone-100 text-stone-500' },
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim()
}

function isSafeWebUrl(value: string | null | undefined): value is string {
  if (!value) return false
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function formatViDate(isoDate: string | null): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Chưa cập nhật'
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

function formatViDateWithWeekday(isoDate: string | null): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Chưa cập nhật'
  const weekday = WEEKDAYS_FULL[new Date(`${isoDate}T00:00:00Z`).getUTCDay()]
  return `${weekday}, ${formatViDate(isoDate)}`
}

function parseIsoDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function formatDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function buildMonthCells(focusDate: Date) {
  const startMonth = new Date(focusDate.getFullYear(), focusDate.getMonth(), 1)
  const endMonth = new Date(focusDate.getFullYear(), focusDate.getMonth() + 1, 0)
  const cells: Array<{ date: Date; isCurrentMonth: boolean }> = []
  const startOffset = (startMonth.getDay() + 6) % 7 // Monday = 0
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = new Date(startMonth)
    d.setDate(d.getDate() - i - 1)
    cells.push({ date: d, isCurrentMonth: false })
  }
  for (let i = 1; i <= endMonth.getDate(); i++) {
    cells.push({ date: new Date(focusDate.getFullYear(), focusDate.getMonth(), i), isCurrentMonth: true })
  }
  const trailing = (7 - (cells.length % 7)) % 7
  for (let i = 1; i <= trailing; i++) {
    const d = new Date(endMonth)
    d.setDate(d.getDate() + i)
    cells.push({ date: d, isCurrentMonth: false })
  }
  return cells
}

function buildAddToGoogleCalendarUrl(genLabel: string, session: PublicTrainingSession): string | null {
  if (!session.date || !/^\d{4}-\d{2}-\d{2}$/.test(session.date)) return null
  const startCompact = `${session.date.replaceAll('-', '')}T${session.startTime.replace(':', '')}00`
  const endCompact = `${session.date.replaceAll('-', '')}T${session.endTime.replace(':', '')}00`
  const location = session.trainingMode === 'online'
    ? session.location
    : [session.location, session.centerAddress].filter(Boolean).join(' - ')
  const details = [
    `Buổi đào tạo tập trung ${genLabel} - Training Day ${session.sessionNumber} tại MindX Technology & Startup School.`,
    `Hình thức: ${session.trainingMode === 'online' ? 'Online' : 'Offline'}`,
    location ? `Địa điểm / Link: ${location}` : '',
    session.mentorName ? `Người đào tạo: ${session.mentorName}${session.mentorEmail ? ` (${session.mentorEmail})` : ''}` : '',
  ].filter(Boolean).join('\n')

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[MindX] Đào tạo ${genLabel} - Training Day ${session.sessionNumber}`,
    dates: `${startCompact}/${endCompact}`,
    ctz: 'Asia/Ho_Chi_Minh',
    location,
    details,
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export default function PublicTrainingScheduleView({
  data,
}: {
  data: PublicTrainingSchedulePayload
}) {
  const [activeTab, setActiveTab] = useState<TabKey>('schedule')
  const [highlightedSession, setHighlightedSession] = useState<number | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Calendar focus month: default to first dated session
  const firstDatedSession = useMemo(
    () => data.sessions.find(s => Boolean(s.date)) ?? null,
    [data.sessions],
  )
  const [focusMonth, setFocusMonth] = useState<Date>(() =>
    firstDatedSession?.date ? parseIsoDate(firstDatedSession.date) : new Date(),
  )

  // Leader filters
  const defaultLeaderScope = data.gen.regionScope === 'all' ? 'all' : data.gen.regionScope
  const [leaderScope, setLeaderScope] = useState<'all' | 'south' | 'north' | 'online'>(defaultLeaderScope)
  const [leaderRoleFilter, setLeaderRoleFilter] = useState<string>('ALL')
  const [leaderSearch, setLeaderSearch] = useState('')

  // Candidate filters
  const [candidateSearch, setCandidateSearch] = useState('')
  const [workBlockFilter, setWorkBlockFilter] = useState<string>('ALL')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const tabParam = params.get('tab')
    if (tabParam === 'schedule' || tabParam === 'leaders' || tabParam === 'candidates') {
      setActiveTab(tabParam)
    }
  }, [])

  const switchTab = (next: TabKey) => {
    setActiveTab(next)
    const url = new URL(window.location.href)
    url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url.toString())
  }

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(current => (current === key ? null : current)), 1600)
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  }

  // Calendar grid data
  const monthCells = useMemo(() => buildMonthCells(focusMonth), [focusMonth])
  const sessionsByDate = useMemo(() => {
    const map = new Map<string, PublicTrainingSession[]>()
    for (const s of data.sessions) {
      if (!s.date) continue
      const list = map.get(s.date) ?? []
      list.push(s)
      map.set(s.date, list)
    }
    return map
  }, [data.sessions])

  const monthLabel = useMemo(
    () => focusMonth.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }),
    [focusMonth],
  )

  const moveMonth = (offset: number) => {
    setFocusMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + offset, 1))
  }

  // Filtered leaders grouped by area
  const filteredLeaders = useMemo(() => {
    const q = normalizeSearch(leaderSearch)
    return data.leaders.filter(leader => {
      if (leaderScope === 'south' && leader.regionScope !== 'south' && leader.regionScope !== 'online' && leader.regionScope !== 'all') {
        return false
      }
      if (leaderScope === 'north' && leader.regionScope !== 'north' && leader.regionScope !== 'online' && leader.regionScope !== 'all') {
        return false
      }
      if (leaderScope === 'online' && leader.regionScope !== 'online') {
        return false
      }
      if (leaderRoleFilter !== 'ALL' && leader.roleCode !== leaderRoleFilter) {
        return false
      }
      if (!q) return true
      const haystack = normalizeSearch(
        `${leader.fullName} ${leader.roleName} ${leader.roleCode} ${leader.area} ${leader.areas.join(' ')} ${leader.centers.join(' ')} ${leader.email} ${leader.phone}`,
      )
      return haystack.includes(q)
    })
  }, [data.leaders, leaderScope, leaderRoleFilter, leaderSearch])

  const leadersByArea = useMemo(() => {
    const groups = new Map<string, PublicLeaderItem[]>()
    for (const leader of filteredLeaders) {
      const groupKey = leader.area || 'Khu vực khác'
      const list = groups.get(groupKey) ?? []
      list.push(leader)
      groups.set(groupKey, list)
    }
    return Array.from(groups.entries())
  }, [filteredLeaders])

  // Candidate filters
  const workBlockOptions = useMemo(() => {
    const set = new Set<string>()
    for (const c of data.candidates) {
      if (c.workBlock) set.add(c.workBlock)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [data.candidates])

  const filteredCandidates = useMemo(() => {
    const q = normalizeSearch(candidateSearch)
    return data.candidates.filter(c => {
      if (workBlockFilter !== 'ALL' && c.workBlock !== workBlockFilter) return false
      if (!q) return true
      const haystack = normalizeSearch(
        `${c.candidateCode} ${c.fullName} ${c.desiredCampus} ${c.rawCampus} ${c.workBlock} ${c.managingLeader} ${c.email} ${c.phone}`,
      )
      return haystack.includes(q)
    })
  }, [data.candidates, candidateSearch, workBlockFilter])

  const hasAnyTrainingScores = useMemo(
    () =>
      data.candidates.some(
        c => c.attendanceScore !== null || c.avgTestScore !== null || c.sessions.some(s => s.attendance !== null || s.score !== null),
      ),
    [data.candidates],
  )

  return (
    <div className="min-h-screen bg-[#faf9f7] text-stone-900 antialiased">
      {/* Top MindX Accent Strip */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#87001a] via-[#a1001f] to-[#d0021b]" />

      {/* Editorial Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/email/mindx-logo-ai-transparent.png"
                alt="MindX Tech & AI School"
                className="h-9 w-auto shrink-0 object-contain sm:h-10"
              />
              <div className="h-8 w-px bg-stone-200" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-[#a1001f]">
                    X-Teacher Training
                  </span>
                  <span className="rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-600">
                    {data.gen.regionLabel}
                  </span>
                </div>
                <h1 className="truncate text-lg font-black tracking-tight text-stone-950 sm:text-2xl">
                  Lịch Đào Tạo · {data.gen.label}
                </h1>
              </div>
            </div>

            {/* Quick Summary Pills */}
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-stone-700">
                <CalendarDays className="h-3.5 w-3.5 text-[#a1001f]" />
                <span>{data.sessions.length} buổi</span>
              </div>
              {firstDatedSession?.date && (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-stone-700">
                  <Clock className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Khai giảng {formatViDate(firstDatedSession.date)}</span>
                </div>
              )}
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-stone-700">
                <Users className="h-3.5 w-3.5 text-sky-700" />
                <span>{data.candidates.length} ứng viên</span>
              </div>
            </div>
          </div>

          {/* 3 Switchable Tabs */}
          <nav
            role="tablist"
            aria-label="Các mục thông tin đào tạo GEN"
            className="-mb-px flex gap-1 overflow-x-auto sm:gap-2"
          >
            {[
              { key: 'schedule' as const, label: 'Lịch training', icon: CalendarDays, count: data.sessions.length },
              { key: 'leaders' as const, label: 'Thông tin leader', icon: UserCheck, count: filteredLeaders.length },
              { key: 'candidates' as const, label: 'Thông tin ứng viên', icon: Users, count: data.candidates.length },
            ].map(tab => {
              const Icon = tab.icon
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchTab(tab.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-bold transition sm:gap-2 sm:px-5 sm:py-3 sm:text-sm ${
                    active
                      ? 'border-[#a1001f] text-[#a1001f]'
                      : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums ${
                      active ? 'bg-[#a1001f]/10 text-[#a1001f]' : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* ══ TAB 1: LỊCH TRAINING ══════════════════════════════════════════ */}
        {activeTab === 'schedule' && (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.9fr)] xl:items-start">
            {/* Monthly Calendar Grid (Monday -> Sunday) */}
            <section className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 bg-stone-50/70 px-5 py-4">
                <div>
                  <p className="text-[11px] font-black uppercase tracking-widest text-stone-400">
                    Lịch training chính thức
                  </p>
                  <h2 className="mt-0.5 text-lg font-black capitalize text-stone-900">
                    {monthLabel}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => moveMonth(-1)}
                    aria-label="Tháng trước"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-600 transition hover:bg-stone-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {firstDatedSession?.date && (
                    <button
                      type="button"
                      onClick={() => setFocusMonth(parseIsoDate(firstDatedSession.date!))}
                      className="h-9 rounded-xl border border-stone-200 bg-white px-3 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                    >
                      Tháng đào tạo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => moveMonth(1)}
                    aria-label="Tháng sau"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-600 transition hover:bg-stone-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-3 sm:p-5">
                <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200">
                  {WEEKDAYS.map(day => (
                    <div key={day} className="bg-stone-50 py-2.5 text-center text-[11px] font-black uppercase tracking-wider text-stone-500">
                      {day}
                    </div>
                  ))}
                  {monthCells.map((cell, index) => {
                    const key = formatDateKey(cell.date)
                    const daySessions = sessionsByDate.get(key) ?? []
                    const isToday = formatDateKey(new Date()) === key
                    return (
                      <div
                        key={index}
                        className={`min-h-[86px] bg-white p-1.5 transition sm:min-h-[118px] sm:p-2 ${
                          !cell.isCurrentMonth ? 'bg-stone-50/70 text-stone-300' : ''
                        } ${daySessions.length > 0 ? 'bg-rose-50/20' : ''}`}
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-lg text-xs font-black tabular-nums ${
                              isToday
                                ? 'bg-[#a1001f] text-white'
                                : cell.isCurrentMonth
                                  ? 'text-stone-700'
                                  : 'text-stone-300'
                            }`}
                          >
                            {cell.date.getDate()}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {daySessions.map(session => {
                            const accent = SESSION_ACCENTS[(session.sessionNumber - 1) % SESSION_ACCENTS.length]
                            const isSelected = highlightedSession === session.sessionNumber
                            return (
                              <button
                                key={session.id}
                                type="button"
                                onClick={() => setHighlightedSession(session.sessionNumber)}
                                className={`w-full rounded-xl border p-1.5 text-left transition ${accent.pill} ${
                                  isSelected ? `ring-2 ${accent.ring} shadow-sm` : 'hover:shadow-xs'
                                }`}
                              >
                                <div className="flex items-center gap-1">
                                  <span className="text-[11px] font-black leading-tight">
                                    Day {session.sessionNumber}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[10px] font-bold leading-tight tabular-nums opacity-90">
                                  {session.startTime}–{session.endTime}
                                </p>
                                <p className="mt-0.5 hidden truncate text-[10px] font-semibold opacity-80 sm:block">
                                  {session.trainingMode === 'online' ? 'Online' : session.location || 'Offline'}
                                </p>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* Detailed Session Cards */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-black uppercase tracking-widest text-stone-400">
                    Chi tiết từng buổi
                  </p>
                  <h2 className="text-base font-black text-stone-900">
                    Lộ trình đào tạo {data.gen.label}
                  </h2>
                </div>
              </div>

              {data.sessions.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-8 text-center">
                  <CalendarDays className="mx-auto mb-3 h-8 w-8 text-stone-300" />
                  <p className="text-sm font-bold text-stone-700">Chưa có buổi training nào được xếp lịch</p>
                  <p className="mt-1 text-xs text-stone-500">
                    Lịch học chi tiết sẽ tự động hiển thị tại đây ngay khi HR cập nhật.
                  </p>
                </div>
              ) : (
                data.sessions.map(session => {
                  const accent = SESSION_ACCENTS[(session.sessionNumber - 1) % SESSION_ACCENTS.length]
                  const isHighlighted = highlightedSession === session.sessionNumber
                  const addToCalUrl = buildAddToGoogleCalendarUrl(data.gen.label, session)
                  const onlineHref = session.trainingMode === 'online' && isSafeWebUrl(session.location) ? session.location : null
                  const mapsHref = session.trainingMode === 'offline' && isSafeWebUrl(session.centerMapUrl) ? session.centerMapUrl : null

                  return (
                    <article
                      key={session.id}
                      onClick={() => setHighlightedSession(session.sessionNumber)}
                      className={`rounded-3xl border bg-white p-5 transition ${
                        isHighlighted
                          ? 'border-[#a1001f] shadow-md ring-4 ring-[#a1001f]/10'
                          : 'border-stone-200 shadow-xs hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black ${accent.badge}`}>
                            D{session.sessionNumber}
                          </span>
                          <div>
                            <h3 className="text-base font-black text-stone-950">
                              Training Day {session.sessionNumber}
                            </h3>
                            <p className="text-xs font-semibold text-stone-500">
                              {formatViDateWithWeekday(session.date)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                            session.trainingMode === 'online'
                              ? 'border-sky-200 bg-sky-50 text-sky-800'
                              : 'border-rose-200 bg-rose-50 text-[#a1001f]'
                          }`}
                        >
                          {session.trainingMode === 'online' ? <Monitor className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
                          {session.trainingMode === 'online' ? 'Online' : 'Offline'}
                        </span>
                      </div>

                      <dl className="mt-4 space-y-2.5 border-t border-stone-100 pt-3.5 text-sm">
                        <div className="flex items-start gap-2.5">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                          <div>
                            <dt className="sr-only">Thời gian</dt>
                            <dd className="font-bold tabular-nums text-stone-900">
                              {session.startTime} – {session.endTime}{' '}
                              <span className="text-xs font-medium text-stone-400">(giờ Việt Nam)</span>
                            </dd>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          {session.trainingMode === 'online' ? (
                            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                          ) : (
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <dt className="sr-only">Địa điểm</dt>
                            {onlineHref ? (
                              <a
                                href={onlineHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 font-bold text-[#a1001f] underline underline-offset-2 hover:text-[#87001a]"
                              >
                                Tham gia phòng học Online
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : (
                              <dd className="font-bold text-stone-900">
                                {session.location || 'Chưa cập nhật địa điểm'}
                              </dd>
                            )}
                            {session.trainingMode === 'offline' && session.centerAddress && (
                              <p className="mt-0.5 text-xs text-stone-500">{session.centerAddress}</p>
                            )}
                            {mapsHref && (
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"
                              >
                                Xem chỉ đường Google Maps
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>

                        {session.mentorName && (
                          <div className="flex items-start gap-2.5">
                            <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                            <div className="min-w-0">
                              <dt className="sr-only">Người đào tạo</dt>
                              <dd className="font-semibold text-stone-800">{session.mentorName}</dd>
                              {session.mentorEmail && (
                                <a
                                  href={`mailto:${session.mentorEmail}`}
                                  className="block truncate text-xs text-stone-500 hover:text-[#a1001f] hover:underline"
                                >
                                  {session.mentorEmail}
                                </a>
                              )}
                            </div>
                          </div>
                        )}
                      </dl>

                      {addToCalUrl && (
                        <div className="mt-4 flex justify-end border-t border-stone-100 pt-3">
                          <a
                            href={addToCalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 transition hover:border-[#a1001f]/30 hover:bg-rose-50 hover:text-[#a1001f]"
                          >
                            <CalendarPlus className="h-3.5 w-3.5" />
                            Thêm vào Google Calendar
                          </a>
                        </div>
                      )}
                    </article>
                  )
                })
              )}
            </section>
          </div>
        )}

        {/* ══ TAB 2: THÔNG TIN LEADER ═══════════════════════════════════════ */}
        {activeTab === 'leaders' && (
          <section className="space-y-5">
            <div className="rounded-3xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    value={leaderSearch}
                    onChange={e => setLeaderSearch(e.target.value)}
                    placeholder="Tìm tên quản lý/leader, cơ sở, chức vụ, SĐT hoặc email..."
                    className="h-11 w-full rounded-2xl border border-stone-200 bg-stone-50/70 pl-10 pr-4 text-sm outline-none transition focus:border-[#a1001f] focus:bg-white focus:ring-4 focus:ring-[#a1001f]/10"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs font-bold">
                    {[
                      { value: 'all' as const, label: 'Tất cả' },
                      { value: 'south' as const, label: 'Miền Nam' },
                      { value: 'north' as const, label: 'Miền Bắc' },
                      { value: 'online' as const, label: 'Online' },
                    ].map(opt => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLeaderScope(opt.value)}
                        className={`rounded-lg px-3 py-1.5 transition ${
                          leaderScope === opt.value
                            ? 'bg-[#a1001f] text-white shadow-xs'
                            : 'text-stone-600 hover:text-stone-950'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="Lọc vai trò leader"
                    value={leaderRoleFilter}
                    onChange={e => setLeaderRoleFilter(e.target.value)}
                    className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold text-stone-700 outline-none focus:border-[#a1001f]"
                  >
                    <option value="ALL">Tất cả chức vụ</option>
                    <option value="TEGL">TEGL / TEGL+</option>
                    <option value="CL">Coding Leader</option>
                    <option value="RL">Robotic Leader</option>
                    <option value="AL">Art Leader</option>
                    <option value="TE">Teaching Executive</option>
                    <option value="TC">Teacher Coordinator</option>
                  </select>
                </div>
              </div>
            </div>

            {leadersByArea.length === 0 ? (
              <div className="rounded-3xl border border-stone-200 bg-white p-12 text-center text-sm text-stone-500">
                Không tìm thấy thông tin Leader / TE phù hợp với bộ lọc hiện tại.
              </div>
            ) : (
              leadersByArea.map(([areaName, members]) => (
                <div key={areaName} className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xs">
                  <div className="flex items-center justify-between border-b border-stone-100 bg-stone-50/80 px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#a1001f]" />
                      <h3 className="text-sm font-black uppercase tracking-wider text-stone-900">
                        {areaName}
                      </h3>
                    </div>
                    <span className="rounded-full bg-stone-200/70 px-2.5 py-0.5 text-[11px] font-bold text-stone-600">
                      {members.length} nhân sự
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] text-left text-sm">
                      <thead className="border-b border-stone-100 bg-white text-[11px] font-black uppercase tracking-wider text-stone-400">
                        <tr>
                          <th className="px-5 py-3">Họ và tên</th>
                          <th className="px-4 py-3">Chức vụ</th>
                          <th className="px-4 py-3">Cơ sở / Khu vực phụ trách</th>
                          <th className="px-4 py-3">Số điện thoại</th>
                          <th className="px-5 py-3">Email</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {members.map(leader => {
                          const roleCls = ROLE_STYLES[leader.roleCode] || 'border-stone-200 bg-stone-100 text-stone-700'
                          return (
                            <tr key={`${areaName}-${leader.code}`} className="transition hover:bg-stone-50/70">
                              <td className="whitespace-nowrap px-5 py-3.5 font-bold text-stone-950">
                                {leader.fullName}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5">
                                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${roleCls}`}>
                                  {leader.roleName}
                                </span>
                              </td>
                              <td className="max-w-sm px-4 py-3.5">
                                {leader.centers.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {leader.centers.slice(0, 8).map(center => (
                                      <span
                                        key={center}
                                        className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700"
                                      >
                                        {center}
                                      </span>
                                    ))}
                                    {leader.centers.length > 8 && (
                                      <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-500">
                                        +{leader.centers.length - 8} cơ sở
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs font-medium text-stone-500">
                                    {leader.areas.join(', ') || areaName}
                                  </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 tabular-nums">
                                {leader.phone ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <a
                                      href={`tel:${leader.phone.replace(/[^\d+]/g, '')}`}
                                      className="inline-flex items-center gap-1 font-semibold text-stone-800 hover:text-[#a1001f] hover:underline"
                                    >
                                      <Phone className="h-3.5 w-3.5 text-stone-400" />
                                      {leader.phone}
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void copyValue(`phone-${leader.code}`, leader.phone)}
                                      className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                                      title="Sao chép SĐT"
                                      aria-label={`Sao chép SĐT của ${leader.fullName}`}
                                    >
                                      {copiedKey === `phone-${leader.code}` ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-stone-400">—</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-5 py-3.5">
                                {leader.email ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <a
                                      href={`mailto:${leader.email}`}
                                      className="inline-flex items-center gap-1 text-sky-700 hover:underline"
                                    >
                                      <Mail className="h-3.5 w-3.5 text-stone-400" />
                                      {leader.email}
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void copyValue(`mail-${leader.code}`, leader.email)}
                                      className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                                      title="Sao chép email"
                                      aria-label={`Sao chép email của ${leader.fullName}`}
                                    >
                                      {copiedKey === `mail-${leader.code}` ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-stone-400">—</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* ══ TAB 3: THÔNG TIN ỨNG VIÊN (CHỈ CỦA GEN NÀY) ═══════════════════ */}
        {activeTab === 'candidates' && (
          <section className="space-y-4">
            <div className="rounded-3xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    value={candidateSearch}
                    onChange={e => setCandidateSearch(e.target.value)}
                    placeholder={`Tìm trong ${data.candidates.length} ứng viên thuộc ${data.gen.label} (tên, mã UV, cơ sở, SĐT, email)...`}
                    className="h-11 w-full rounded-2xl border border-stone-200 bg-stone-50/70 pl-10 pr-4 text-sm outline-none transition focus:border-[#a1001f] focus:bg-white focus:ring-4 focus:ring-[#a1001f]/10"
                  />
                </div>
                {workBlockOptions.length > 0 && (
                  <select
                    aria-label="Lọc theo khối"
                    value={workBlockFilter}
                    onChange={e => setWorkBlockFilter(e.target.value)}
                    className="rounded-2xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-bold text-stone-700 outline-none focus:border-[#a1001f]"
                  >
                    <option value="ALL">Tất cả khối ({data.candidates.length})</option>
                    {workBlockOptions.map(block => (
                      <option key={block} value={block}>
                        Khối {block}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/80 px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-stone-900">
                    Danh sách ứng viên · {data.gen.label}
                  </h2>
                  <p className="text-xs text-stone-500">
                    Hiển thị {filteredCandidates.length} / {data.candidates.length} ứng viên thuộc riêng {data.gen.label}.
                  </p>
                </div>
              </div>

              {filteredCandidates.length === 0 ? (
                <div className="p-12 text-center text-sm text-stone-500">
                  {data.candidates.length === 0
                    ? `Hiện chưa có ứng viên nào được xếp vào ${data.gen.label}.`
                    : 'Không có ứng viên phù hợp với từ khóa tìm kiếm.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] text-left text-sm">
                    <thead className="border-b border-stone-200 bg-stone-50/60 text-[11px] font-black uppercase tracking-wider text-stone-500">
                      <tr>
                        <th className="w-12 px-4 py-3 text-center">STT</th>
                        <th className="whitespace-nowrap px-3 py-3">Mã UV</th>
                        <th className="whitespace-nowrap px-3 py-3">Họ và tên</th>
                        <th className="whitespace-nowrap px-3 py-3">Cơ sở</th>
                        <th className="whitespace-nowrap px-3 py-3">Khối</th>
                        <th className="whitespace-nowrap px-3 py-3">TE / Leader quản lý</th>
                        <th className="whitespace-nowrap px-3 py-3">Email</th>
                        <th className="whitespace-nowrap px-3 py-3">Số điện thoại</th>
                        <th className="whitespace-nowrap px-3 py-3">Facebook</th>
                        {hasAnyTrainingScores && data.sessions.map(session => (
                          <th key={session.id} className="whitespace-nowrap px-3 py-3 text-center">
                            Day {session.sessionNumber}
                          </th>
                        ))}
                        <th className="whitespace-nowrap px-4 py-3 text-right">Kết quả</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredCandidates.map((cand, idx) => {
                        const statusMeta = CANDIDATE_STATUS_META[cand.status] || {
                          label: cand.status || 'Mới',
                          cls: 'border-stone-200 bg-stone-100 text-stone-700',
                        }
                        const fbHref = isSafeWebUrl(cand.facebookUrl) ? cand.facebookUrl : null

                        return (
                          <tr key={cand.id} className="transition hover:bg-stone-50/70">
                            <td className="px-4 py-3 text-center text-xs font-bold tabular-nums text-stone-400">
                              {idx + 1}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              {cand.candidateCode ? (
                                <span className="inline-flex rounded-lg border border-stone-200 bg-stone-100 px-2 py-0.5 font-mono text-xs font-bold text-[#a1001f]">
                                  {cand.candidateCode}
                                </span>
                              ) : (
                                <span className="text-xs text-stone-400">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 font-bold text-stone-950">
                              {cand.fullName || 'Chưa có tên'}
                            </td>
                            <td className="max-w-[220px] px-3 py-3 text-xs font-medium text-stone-700">
                              <span className="block truncate" title={cand.rawCampus || cand.desiredCampus}>
                                {cand.desiredCampus || '—'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              {cand.workBlock ? (
                                <span className="inline-flex rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-xs font-bold text-stone-700">
                                  {cand.workBlock}
                                </span>
                              ) : (
                                <span className="text-stone-400">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-stone-800">
                              {cand.managingLeader || <span className="text-stone-400">—</span>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs text-stone-600">
                              {cand.email || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold tabular-nums text-stone-700">
                              {cand.phone ? (
                                <a href={`tel:${cand.phone.replace(/[^\d+]/g, '')}`} className="hover:text-[#a1001f] hover:underline">
                                  {cand.phone}
                                </a>
                              ) : (
                                <span className="text-stone-400">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs">
                              {fbHref ? (
                                <a
                                  href={fbHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-bold text-sky-700 hover:underline"
                                >
                                  Mở FB
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-stone-400">—</span>
                              )}
                            </td>
                            {hasAnyTrainingScores && cand.sessions.map(sessionRec => (
                              <td key={sessionRec.sessionNumber} className="whitespace-nowrap px-3 py-3 text-center text-xs tabular-nums">
                                <div className="inline-flex items-center gap-1">
                                  {sessionRec.attendance === true ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Có mặt" />
                                  ) : sessionRec.attendance === false ? (
                                    <XCircle className="h-4 w-4 text-rose-500" aria-label="Vắng" />
                                  ) : (
                                    <span className="text-stone-300">—</span>
                                  )}
                                  {sessionRec.score !== null && (
                                    <span className="font-bold text-stone-800">{sessionRec.score.toFixed(1)}</span>
                                  )}
                                </div>
                              </td>
                            ))}
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-stone-200/80 bg-white py-5 text-center text-xs text-stone-400">
        MindX Technology &amp; Startup School · Cổng lịch đào tạo X-Teacher · Cập nhật tự động theo dữ liệu {data.gen.label}
      </footer>
    </div>
  )
}
