'use client'

import { PageContainer } from '@/components/PageContainer'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import { canAccessTeacherAvailabilityManagement } from '@/lib/menu-permissions'
import {
  SHIFT_OPTIONS,
  TEACHING_TRACK_OPTIONS,
  getNextWeekRange,
  getVietnamTodayKey,
  parseTeacherTracks,
  type TeachingTrack,
} from '@/lib/work-schedule-next-week'
import {
  ArrowLeftRight,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const
const WEEKDAY_FULL = [
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
  'Chủ nhật',
] as const

type KhungGio = {
  key: string
  name: string
  shortCode: string
  label: string
  from: string
  to: string
}

const KHUNG_GIO: KhungGio[] = SHIFT_OPTIONS.map((opt) => ({
  key: opt.key,
  name: opt.label,
  shortCode: opt.key === 'morning' ? 'S' : opt.key === 'afternoon' ? 'C' : 'T',
  label: `${opt.from} – ${opt.to}`,
  from: opt.from,
  to: opt.to,
}))

const SLOTS_QUERY = KHUNG_GIO.map((k) => `${k.from}-${k.to}`).join(',')

const KHOI_OPTIONS = TEACHING_TRACK_OPTIONS
type KhoiFilter = TeachingTrack | null
type TypeFilter = 'all' | 'uu_tien' | 'ho_tro'

type TeacherCenterTag = {
  short_code: string
  full_name: string
  region: string | null
}

type TeacherDaySlot = {
  from: string
  to: string
}

type TeacherWeeklyRow = {
  ma_gv: string
  teacher_name: string
  khoi_final: string | null
  khoi_giang_day?: TeachingTrack[]
  main_centre: string | null
  main_centre_region: string | null
  days: Record<string, TeacherDaySlot[]>
  uu_tien_centers: TeacherCenterTag[]
  ho_tro_centers: TeacherCenterTag[]
}

type MetaCenter = {
  short_code: string
  full_name: string
}

type FilterState = {
  khungGio: string | null
  coSo: string | null
  khoi: KhoiFilter
  loai: TypeFilter
  search: string
}

type DisplayShiftBadge = {
  key: string
  label: string
  shortLabel: string
  timeRange: string
  isFullDay: boolean
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function getWeekStartMonday(date: Date): Date {
  const d = startOfDay(date)
  const day = d.getDay()
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day))
  return d
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function toMinutes(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

function getTeacherTracks(teacher: Pick<TeacherWeeklyRow, 'khoi_giang_day' | 'khoi_final'>): TeachingTrack[] {
  if (Array.isArray(teacher.khoi_giang_day) && teacher.khoi_giang_day.length > 0) {
    return parseTeacherTracks(teacher.khoi_giang_day)
  }
  return parseTeacherTracks(teacher.khoi_final)
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'GV'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function slotsToDisplayBadges(
  daySlots: TeacherDaySlot[],
  shiftFromFilter?: string | null,
): DisplayShiftBadge[] {
  if (!daySlots || daySlots.length === 0) return []

  const badges: DisplayShiftBadge[] = []
  const seenKeys = new Set<string>()
  const targetShifts = shiftFromFilter
    ? KHUNG_GIO.filter((k) => k.from === shiftFromFilter)
    : KHUNG_GIO

  for (const slot of daySlots) {
    const sStart = toMinutes(slot.from)
    const sEnd = toMinutes(slot.to)
    const overlapped = targetShifts.filter(
      (k) => sStart < toMinutes(k.to) && sEnd > toMinutes(k.from),
    )

    if (overlapped.length > 0) {
      for (const shift of overlapped) {
        if (!seenKeys.has(shift.key)) {
          seenKeys.add(shift.key)
          badges.push({
            key: shift.key,
            label: shift.name,
            shortLabel: shift.shortCode,
            timeRange: shift.label,
            isFullDay: false,
          })
        }
      }
    } else if (!shiftFromFilter) {
      const customKey = `${slot.from}-${slot.to}`
      if (!seenKeys.has(customKey)) {
        seenKeys.add(customKey)
        badges.push({
          key: customKey,
          label: `${slot.from}–${slot.to}`,
          shortLabel: `${slot.from}`,
          timeRange: `${slot.from} – ${slot.to}`,
          isFullDay: false,
        })
      }
    }
  }

  const order = ['morning', 'afternoon', 'evening']
  return badges.sort((a, b) => {
    const ai = order.indexOf(a.key)
    const bi = order.indexOf(b.key)
    if (ai !== -1 && bi !== -1) return ai - bi
    if (ai !== -1) return -1
    if (bi !== -1) return 1
    return a.timeRange.localeCompare(b.timeRange)
  })
}

function slotMatchesShiftFilter(slot: TeacherDaySlot, shiftFrom: string): boolean {
  const target = KHUNG_GIO.find((k) => k.from === shiftFrom)
  if (!target) return true
  return toMinutes(slot.from) < toMinutes(target.to) && toMinutes(slot.to) > toMinutes(target.from)
}

function getTrackPillClass(track: TeachingTrack): string {
  if (track === 'Robotics') return 'bg-amber-50 text-amber-700 ring-amber-200/80'
  if (track === 'Coding') return 'bg-sky-50 text-sky-700 ring-sky-200/80'
  return 'bg-rose-50 text-rose-700 ring-rose-200/80'
}

function KhoiPills({
  tracks,
  compact = false,
}: {
  tracks: TeachingTrack[]
  compact?: boolean
}) {
  if (tracks.length === 0) return null

  if (compact) {
    const first = tracks[0]
    const extraCount = tracks.length - 1
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1"
        title={tracks.join(', ')}
      >
        <span
          className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${getTrackPillClass(first)}`}
        >
          {first}
        </span>
        {extraCount > 0 && (
          <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-1 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200/80">
            +{extraCount}
          </span>
        )}
      </span>
    )
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {tracks.map((track) => (
        <span
          key={track}
          className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${getTrackPillClass(track)}`}
        >
          {track}
        </span>
      ))}
    </span>
  )
}

function getShiftBadgeClass(shiftKey: string): string {
  if (shiftKey === 'morning') {
    return 'border border-amber-300 bg-amber-50 text-amber-800'
  }
  if (shiftKey === 'afternoon') {
    return 'border border-emerald-300 bg-emerald-50 text-emerald-800'
  }
  if (shiftKey === 'evening') {
    return 'border border-purple-300 bg-purple-50 text-purple-800'
  }
  return 'border border-slate-300 bg-slate-100 text-slate-700'
}

function SingleLineCenterCell({
  centers,
  tone,
  heading,
}: {
  centers: TeacherCenterTag[]
  tone: 'crimson' | 'sky'
  heading: string
}) {
  const [popover, setPopover] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null,
  )

  if (centers.length === 0) {
    return <span className="text-xs text-slate-300">—</span>
  }

  const first = centers[0]
  const extraCount = centers.length - 1
  const fullListTitle = centers.map((c) => c.full_name).join(', ')

  const primaryCls =
    tone === 'crimson'
      ? 'border-rose-200/90 bg-rose-50/85 text-[#a1001f] font-semibold'
      : 'border-sky-200/90 bg-sky-50/85 text-sky-800 font-medium'

  const countCls =
    tone === 'crimson'
      ? 'bg-[#a1001f] text-white'
      : 'bg-sky-700 text-white'

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    if (extraCount <= 0 || typeof window === 'undefined') return
    const rect = e.currentTarget.getBoundingClientRect()
    const popoverWidth = 264
    const placeAbove = window.innerHeight - rect.bottom < 220
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - popoverWidth - 12),
    )
    const top = placeAbove ? rect.top - 6 : rect.bottom + 6
    setPopover({ top, left, placeAbove })
  }

  return (
    <div
      className="flex min-w-0 items-center gap-1.5 flex-nowrap"
      title={fullListTitle}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={() => setPopover(null)}
    >
      <span
        className={`inline-flex min-w-0 flex-1 items-center rounded-md border px-2 py-0.5 text-[11px] leading-5 ${primaryCls}`}
      >
        <span className="truncate">{first.full_name}</span>
      </span>
      {extraCount > 0 && (
        <span
          className={`inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-4 ${countCls}`}
        >
          +{extraCount}
        </span>
      )}
      {popover &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              left: `${popover.left}px`,
              top: `${popover.top}px`,
              transform: popover.placeAbove ? 'translateY(-100%)' : 'none',
            }}
            className="pointer-events-none z-popover w-[264px] rounded-xl border border-slate-200 bg-white p-3 shadow-xl ring-1 ring-slate-900/5"
          >
            <p
              className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${
                tone === 'crimson' ? 'text-[#a1001f]' : 'text-sky-700'
              }`}
            >
              {heading} ({centers.length})
            </p>
            <ul className="space-y-1">
              {centers.map((c) => (
                <li
                  key={c.short_code}
                  className="flex items-center justify-between gap-2 text-xs text-slate-700"
                >
                  <span className="truncate font-medium">{c.full_name}</span>
                  {c.region && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                      {c.region}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  )
}

function TeacherDetailModal({
  teacher,
  weekDays,
  todayKey,
  onClose,
}: {
  teacher: TeacherWeeklyRow
  weekDays: Date[]
  todayKey: string
  onClose: () => void
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      className="fixed inset-0 z-modal-backdrop-custom flex items-end sm:items-center justify-center overflow-hidden bg-slate-900/50 backdrop-blur-[3px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[min(88dvh,780px)] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 animate-tab-enter"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="teacher-schedule-detail-title"
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-200" aria-hidden="true" />
        </div>

        {/* Clean Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 pt-2 pb-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#a1001f]/10 text-sm font-bold text-[#a1001f]">
              {getInitials(teacher.teacher_name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="teacher-schedule-detail-title"
                  className="text-base sm:text-[17px] font-bold tracking-tight text-slate-900 leading-snug"
                >
                  {teacher.teacher_name}
                </h3>
                <KhoiPills tracks={getTeacherTracks(teacher)} />
              </div>
              <p className="mt-0.5 text-xs font-medium text-slate-500">
                Mã GV: <strong className="font-semibold text-slate-700">{teacher.ma_gv}</strong>
                {teacher.main_centre_region && (
                  <>
                    <span> · </span>
                    <span>Khu vực: {teacher.main_centre_region}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {/* 7 Days Detail */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#a1001f]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Lịch rảnh theo ngày trong tuần
              </h4>
            </div>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
              {weekDays.map((date, idx) => {
                const dateKey = formatDateKey(date)
                const isToday = dateKey === todayKey
                const daySlots = teacher.days[dateKey] || []
                const badges = slotsToDisplayBadges(daySlots)
                return (
                  <div
                    key={dateKey}
                    className={`flex flex-col gap-1.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                      isToday ? 'bg-rose-50/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`inline-flex h-6 w-7 items-center justify-center rounded-md font-bold ${
                          idx >= 5
                            ? 'bg-[#a1001f]/10 text-[#a1001f]'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {WEEKDAY_LABELS[idx]}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {WEEKDAY_FULL[idx]},{' '}
                        {String(date.getDate()).padStart(2, '0')}/
                        {String(date.getMonth() + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {badges.length === 0 ? (
                        <span className="text-xs italic text-slate-400">Bận / Chưa đăng ký</span>
                      ) : (
                        badges.map((b) => (
                          <span
                            key={b.key}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${getShiftBadgeClass(b.key)}`}
                          >
                            <span>{b.label}</span>
                            <span className="text-[10px] opacity-80 tabular-nums">({b.timeRange})</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* 2 Center Groups */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <section className="rounded-xl border border-rose-200/80 bg-rose-50/35 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#a1001f]">
                <MapPin className="h-3.5 w-3.5" />
                <span>Cơ sở ưu tiên ({teacher.uu_tien_centers.length})</span>
              </div>
              {teacher.uu_tien_centers.length === 0 ? (
                <p className="text-xs italic text-slate-400">Không có cơ sở ưu tiên.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {teacher.uu_tien_centers.map((c) => (
                    <span
                      key={c.short_code}
                      className="inline-flex items-center rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#a1001f]"
                    >
                      {c.full_name}
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-sky-200/80 bg-sky-50/45 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-700">
                <ArrowLeftRight className="h-3.5 w-3.5 text-sky-600" />
                <span>Cơ sở hỗ trợ ({teacher.ho_tro_centers.length})</span>
              </div>
              {teacher.ho_tro_centers.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {teacher.ho_tro_centers.map((c) => (
                    <span
                      key={c.short_code}
                      className="inline-flex items-center rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-800"
                    >
                      {c.full_name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs italic text-slate-400">Không đăng ký cơ sở hỗ trợ.</p>
              )}
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end border-t border-slate-100 bg-slate-50/80 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] sm:min-h-[38px] w-full sm:w-auto items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function MobileFilterSheet({
  filter,
  setFilter,
  centers,
  onClose,
}: {
  filter: FilterState
  setFilter: React.Dispatch<React.SetStateAction<FilterState>>
  centers: MetaCenter[]
  onClose: () => void
}) {
  if (typeof document === 'undefined') return null

  const resetAll = () =>
    setFilter((prev) => ({
      ...prev,
      khungGio: null,
      coSo: null,
      khoi: null,
      loai: 'all',
    }))

  return createPortal(
    <div
      className="fixed inset-0 z-modal-backdrop-custom flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[3px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full sm:max-w-md max-h-[88dvh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl animate-tab-enter"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-200" aria-hidden="true" />
        </div>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#a1001f]" />
            <h3 className="text-sm font-bold text-slate-900">Bộ lọc lịch rảnh</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
              Cơ sở
            </label>
            <select
              value={filter.coSo ?? ''}
              onChange={(e) => setFilter((f) => ({ ...f, coSo: e.target.value || null }))}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-[#a1001f] focus:outline-none"
            >
              <option value="">Tất cả cơ sở</option>
              {centers.map((c) => (
                <option key={c.short_code} value={c.short_code}>
                  {c.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
              Khung giờ
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setFilter((f) => ({ ...f, khungGio: null }))}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  filter.khungGio === null
                    ? 'border-[#a1001f] bg-[#a1001f]/10 text-[#a1001f]'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Tất cả ca
              </button>
              {KHUNG_GIO.map((k) => (
                <button
                  key={k.from}
                  type="button"
                  onClick={() => setFilter((f) => ({ ...f, khungGio: k.from }))}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    filter.khungGio === k.from
                      ? 'border-[#a1001f] bg-[#a1001f]/10 text-[#a1001f]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {k.name} ({k.from}–{k.to})
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
              Khối giảng dạy
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {([null, ...KHOI_OPTIONS] as KhoiFilter[]).map((k) => (
                <button
                  key={k ?? 'all'}
                  type="button"
                  onClick={() => setFilter((f) => ({ ...f, khoi: k }))}
                  className={`min-h-[38px] rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    filter.khoi === k
                      ? 'border-[#a1001f] bg-[#a1001f]/10 text-[#a1001f]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {k ?? 'Tất cả'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
              Loại cơ sở đăng ký
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['all', 'Tất cả'],
                  ['uu_tien', 'Ưu tiên'],
                  ['ho_tro', 'Hỗ trợ'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFilter((f) => ({ ...f, loai: val }))}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    filter.loai === val
                      ? 'border-[#a1001f] bg-[#a1001f]/10 text-[#a1001f]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3">
          <button
            type="button"
            onClick={resetAll}
            className="min-h-[40px] px-2 text-xs font-semibold text-slate-500 hover:text-[#a1001f] cursor-pointer"
          >
            Xóa bộ lọc
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-[#a1001f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#870019] cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default function QuanLyLichLamViecPage() {
  const { user, token } = useAuth()
  const nextWeekRange = useMemo(() => getNextWeekRange(), [])
  const todayKey = useMemo(() => getVietnamTodayKey(), [])

  // Mặc định mở sẵn ở TUẦN SAU
  const [focusDate, setFocusDate] = useState<Date>(() => parseDateKey(nextWeekRange.startKey))
  const [teachers, setTeachers] = useState<TeacherWeeklyRow[]>([])
  const [metaCenters, setMetaCenters] = useState<MetaCenter[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [selectedTeacher, setSelectedTeacher] = useState<TeacherWeeklyRow | null>(null)
  const [showMobileFilter, setShowMobileFilter] = useState(false)
  const [filter, setFilter] = useState<FilterState>({
    khungGio: null,
    coSo: null,
    khoi: null,
    loai: 'all',
    search: '',
  })

  const canAccess = useMemo(() => canAccessTeacherAvailabilityManagement(user), [user])

  const weekStart = useMemo(() => getWeekStartMonday(focusDate), [focusDate])
  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart)
        d.setDate(weekStart.getDate() + i)
        return d
      }),
    [weekStart],
  )

  const startKey = formatDateKey(weekDays[0])
  const endKey = formatDateKey(weekDays[6])
  const isViewingNextWeek = startKey === nextWeekRange.startKey
  const currentWeekMondayKey = useMemo(
    () => formatDateKey(getWeekStartMonday(parseDateKey(todayKey))),
    [todayKey],
  )
  const isViewingCurrentWeek = startKey === currentWeekMondayKey

  const periodLabel = useMemo(() => {
    const startStr = weekDays[0].toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
    })
    const endStr = weekDays[6].toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    return `${startStr} – ${endStr}`
  }, [weekDays])

  const fetchWeekData = useCallback(async () => {
    if (!canAccess) return
    setLoading(true)
    setErrorMsg('')
    try {
      const url = `/api/admin/lich-lam-viec?start=${startKey}&end=${endKey}&slots=${encodeURIComponent(SLOTS_QUERY)}`
      const res = await fetch(url, { headers: authHeaders(token) })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Không tải được dữ liệu lịch rảnh.')
      }
      setTeachers(Array.isArray(json.teachers) ? json.teachers : [])
      if (Array.isArray(json.meta?.centers)) {
        setMetaCenters(json.meta.centers)
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi kết nối máy chủ.')
      setTeachers([])
    } finally {
      setLoading(false)
    }
  }, [canAccess, startKey, endKey, token])

  useEffect(() => {
    fetchWeekData()
  }, [fetchWeekData])

  const stepWeek = (delta: number) => {
    setFocusDate((prev) => {
      const next = new Date(prev)
      next.setDate(next.getDate() + delta * 7)
      return next
    })
  }

  const jumpToCurrentWeek = () => {
    setFocusDate(parseDateKey(todayKey))
  }

  const jumpToNextWeek = () => {
    setFocusDate(parseDateKey(nextWeekRange.startKey))
  }

  const normalizedSearch = useMemo(() => normalizeSearch(filter.search), [filter.search])

  const filteredTeachers = useMemo(() => {
    return teachers.filter((teacher) => {
      const teacherTracks = getTeacherTracks(teacher)
      if (filter.khoi && !teacherTracks.includes(filter.khoi)) {
        return false
      }

      if (filter.coSo) {
        const targetCode = filter.coSo.toLowerCase()
        const inUuTien = teacher.uu_tien_centers.some(
          (c) => c.short_code.toLowerCase() === targetCode,
        )
        const inHoTro = teacher.ho_tro_centers.some(
          (c) => c.short_code.toLowerCase() === targetCode,
        )
        if (filter.loai === 'uu_tien' && !inUuTien) return false
        if (filter.loai === 'ho_tro' && !inHoTro) return false
        if (filter.loai === 'all' && !inUuTien && !inHoTro) {
          return false
        }
      } else {
        if (filter.loai === 'uu_tien' && teacher.uu_tien_centers.length === 0) return false
        if (filter.loai === 'ho_tro' && teacher.ho_tro_centers.length === 0) {
          return false
        }
      }

      if (filter.khungGio) {
        const hasShift = weekDays.some((date) => {
          const daySlots = teacher.days[formatDateKey(date)] || []
          return daySlots.some((s) => slotMatchesShiftFilter(s, filter.khungGio!))
        })
        if (!hasShift) return false
      }

      if (normalizedSearch) {
        const searchBlob = normalizeSearch(
          [
            teacher.teacher_name,
            teacher.ma_gv,
            teacher.main_centre_region || '',
            ...teacherTracks,
            ...teacher.uu_tien_centers.map((c) => `${c.full_name} ${c.short_code}`),
            ...teacher.ho_tro_centers.map((c) => `${c.full_name} ${c.short_code}`),
          ].join(' '),
        )
        if (!searchBlob.includes(normalizedSearch)) return false
      }

      return true
    })
  }, [teachers, filter, weekDays, normalizedSearch])

  const weeklyStats = useMemo(() => {
    const centerCodes = new Set<string>()
    let totalDaysRegistered = 0

    for (const t of filteredTeachers) {
      t.uu_tien_centers.forEach((c) => centerCodes.add(c.short_code))
      t.ho_tro_centers.forEach((c) => centerCodes.add(c.short_code))
      for (const date of weekDays) {
        const daySlots = t.days[formatDateKey(date)] || []
        const matched = filter.khungGio
          ? daySlots.filter((s) => slotMatchesShiftFilter(s, filter.khungGio!))
          : daySlots
        if (matched.length > 0) totalDaysRegistered += 1
      }
    }

    return {
      uniqueTeachers: filteredTeachers.length,
      activeCenters: centerCodes.size,
      totalDaysRegistered,
    }
  }, [filteredTeachers, weekDays, filter.khungGio])

  const activeFilterCount = [
    filter.khungGio,
    filter.coSo,
    filter.khoi,
    filter.loai !== 'all' ? filter.loai : null,
    filter.search.trim() ? filter.search : null,
  ].filter(Boolean).length

  const resetFilters = () =>
    setFilter({
      khungGio: null,
      coSo: null,
      khoi: null,
      loai: 'all',
      search: '',
    })

  if (user && !canAccess) {
    return (
      <PageContainer
        title="Quản lý lịch rảnh giáo viên"
        description="Theo dõi lịch rảnh giáo viên theo cơ sở ưu tiên và cơ sở hỗ trợ."
        padding="md"
      >
        <div className="mx-auto mt-8 max-w-md rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#a1001f]/10 text-[#a1001f]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">Không có quyền truy cập</h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Trang này chỉ dành riêng cho tài khoản <strong>TE</strong>, <strong>TC</strong> hoặc{' '}
            <strong>Super Admin</strong>.
          </p>
        </div>
      </PageContainer>
    )
  }

  return (
    <PageContainer
      title="Quản lý lịch rảnh giáo viên"
      description="Theo dõi danh sách giáo viên đã đăng ký lịch làm việc theo từng ngày, cơ sở ưu tiên và cơ sở hỗ trợ."
      padding="md"
    >
      <div className="space-y-4">
        {/* Top Controls & Filter Bar */}
        <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 bg-gradient-to-r from-white to-slate-50/70 px-3.5 py-3 sm:px-5 sm:py-3.5 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="inline-flex w-full sm:w-auto items-center justify-between sm:justify-start rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => stepWeek(-1)}
                  className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  aria-label="Tuần trước"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-1.5 px-2.5 text-xs sm:text-sm font-bold text-slate-800 tabular-nums">
                  <CalendarDays className="h-4 w-4 text-[#a1001f] shrink-0" />
                  <span className="truncate">{periodLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => stepWeek(1)}
                  className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  aria-label="Tuần kế tiếp"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center justify-between sm:justify-start gap-2">
                <div className="inline-flex flex-1 sm:flex-none items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={jumpToCurrentWeek}
                    className={`flex-1 sm:flex-none rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-semibold transition cursor-pointer ${
                      isViewingCurrentWeek
                        ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Tuần này
                  </button>
                  <button
                    type="button"
                    onClick={jumpToNextWeek}
                    className={`flex-1 sm:flex-none rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-semibold transition cursor-pointer ${
                      isViewingNextWeek
                        ? 'bg-[#a1001f] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-[#a1001f]'
                    }`}
                  >
                    Tuần sau
                  </button>
                </div>

                <button
                  type="button"
                  onClick={fetchWeekData}
                  disabled={loading}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                  title="Làm mới dữ liệu"
                  aria-label="Làm mới dữ liệu"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2 text-[11px] sm:text-xs">
              <div className="inline-flex items-center justify-center sm:justify-start gap-1.5 rounded-xl border border-rose-200/80 bg-rose-50/70 px-2 sm:px-3 py-1.5 font-semibold text-[#a1001f]">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{weeklyStats.uniqueTeachers} GV</span>
              </div>
              <div className="inline-flex items-center justify-center sm:justify-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 sm:px-3 py-1.5 font-semibold text-slate-700">
                <Building2 className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="truncate">{weeklyStats.activeCenters} cơ sở</span>
              </div>
              <div className="inline-flex items-center justify-center sm:justify-start gap-1.5 rounded-xl border border-rose-200/60 bg-white px-2 sm:px-3 py-1.5 font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-[#a1001f] shrink-0" />
                <span className="truncate">{weeklyStats.totalDaysRegistered} ngày rảnh</span>
              </div>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col gap-2.5 px-3.5 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 lg:max-w-xs xl:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={filter.search}
                  onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))}
                  placeholder="Tìm tên GV, mã GV hoặc tên cơ sở..."
                  className="h-9.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-8 text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-[#a1001f] focus:bg-white focus:ring-2 focus:ring-[#a1001f]/15 focus:outline-none"
                />
                {filter.search && (
                  <button
                    type="button"
                    onClick={() => setFilter((f) => ({ ...f, search: '' }))}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 cursor-pointer"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowMobileFilter(true)}
                className={`lg:hidden relative inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition cursor-pointer ${
                  activeFilterCount > 0
                    ? 'border-[#a1001f] bg-[#a1001f]/5 text-[#a1001f]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                <span>Bộ lọc</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#a1001f] px-1 text-[10px] font-bold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            <div className="hidden lg:flex flex-wrap items-center gap-2">
              <select
                value={filter.coSo ?? ''}
                onChange={(e) => setFilter((f) => ({ ...f, coSo: e.target.value || null }))}
                className="h-9.5 max-w-[210px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-[#a1001f] focus:outline-none cursor-pointer"
              >
                <option value="">Tất cả cơ sở</option>
                {metaCenters.map((c) => (
                  <option key={c.short_code} value={c.short_code}>
                    {c.full_name}
                  </option>
                ))}
              </select>

              <select
                value={filter.khungGio ?? ''}
                onChange={(e) => setFilter((f) => ({ ...f, khungGio: e.target.value || null }))}
                className="h-9.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-[#a1001f] focus:outline-none cursor-pointer"
              >
                <option value="">Tất cả khung giờ</option>
                {KHUNG_GIO.map((k) => (
                  <option key={k.from} value={k.from}>
                    {k.name} ({k.from}–{k.to})
                  </option>
                ))}
              </select>

              <select
                value={filter.khoi ?? ''}
                onChange={(e) =>
                  setFilter((f) => ({
                    ...f,
                    khoi: (e.target.value || null) as KhoiFilter,
                  }))
                }
                className="h-9.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-[#a1001f] focus:outline-none cursor-pointer"
              >
                <option value="">Tất cả khối</option>
                {KHOI_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    Khối {k}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                {(
                  [
                    ['all', 'Tất cả'],
                    ['uu_tien', 'Ưu tiên'],
                    ['ho_tro', 'Hỗ trợ'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFilter((f) => ({ ...f, loai: val }))}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      filter.loai === val
                        ? 'bg-[#a1001f] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9.5 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#a1001f] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Xóa lọc
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {errorMsg}
          </div>
        )}

        {/* Mobile & Tablet Teacher Cards (< lg: 1 col mobile, 2 cols tablet) */}
        <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
          {loading ? (
            Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
              />
            ))
          ) : filteredTeachers.length === 0 ? (
            <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-200 bg-white px-5 py-10 text-center">
              <Users className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                Chưa có giáo viên đăng ký lịch trong tuần này
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Thử chuyển tuần hoặc điều chỉnh lại bộ lọc tìm kiếm.
              </p>
            </div>
          ) : (
            filteredTeachers.map((teacher) => (
              <button
                key={teacher.ma_gv}
                type="button"
                onClick={() => setSelectedTeacher(teacher)}
                className="flex h-full w-full flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left shadow-2xs transition hover:border-[#a1001f]/35 hover:shadow-sm active:scale-[0.99] cursor-pointer space-y-3"
              >
                <div className="space-y-3">
                  {/* Teacher Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#a1001f]/10 text-xs font-bold text-[#a1001f]">
                        {getInitials(teacher.teacher_name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {teacher.teacher_name}
                          </p>
                          <KhoiPills tracks={getTeacherTracks(teacher)} />
                        </div>
                        <p className="text-[11px] font-medium text-slate-400">
                          {teacher.ma_gv}
                          {teacher.main_centre_region ? ` · ${teacher.main_centre_region}` : ''}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 mt-1" />
                  </div>

                  {/* 7-Day Full-Label Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {weekDays.map((date, idx) => {
                      const dateKey = formatDateKey(date)
                      const daySlots = teacher.days[dateKey] || []
                      const matchedSlots = filter.khungGio
                        ? daySlots.filter((s) => slotMatchesShiftFilter(s, filter.khungGio!))
                        : daySlots
                      const badges = slotsToDisplayBadges(matchedSlots, filter.khungGio)
                      if (badges.length === 0) return null

                      return (
                        <div
                          key={dateKey}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2 py-1"
                        >
                          <span className="text-[10px] font-bold text-slate-600">
                            {WEEKDAY_LABELS[idx]}
                          </span>
                          {badges.map((b) => (
                            <span
                              key={b.key}
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-tight ${getShiftBadgeClass(b.key)}`}
                            >
                              {b.label}
                            </span>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* 2 Center Rows (Single-Line Compact) */}
                <div className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-2.5 sm:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#a1001f] mb-1">
                      Cơ sở ưu tiên
                    </p>
                    <SingleLineCenterCell
                      centers={teacher.uu_tien_centers}
                      tone="crimson"
                      heading="Cơ sở ưu tiên"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700 mb-1">
                      Cơ sở hỗ trợ
                    </p>
                    <SingleLineCenterCell
                      centers={teacher.ho_tro_centers}
                      tone="sky"
                      heading="Cơ sở hỗ trợ"
                    />
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Desktop Matrix Table: Giáo viên | T2 → CN | Cơ sở ưu tiên | Cơ sở hỗ trợ */}
        <div className="hidden lg:block overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1510px] border-collapse table-fixed text-sm">
              <colgroup>
                <col className="w-[238px]" />
                {weekDays.map((_, idx) => (
                  <col key={idx} className="w-[132px]" />
                ))}
                <col className="w-[174px]" />
                <col className="w-[174px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50 px-3.5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]">
                    Giáo viên
                  </th>
                  {weekDays.map((date, idx) => {
                    const key = formatDateKey(date)
                    const isToday = key === todayKey
                    const isWeekend = idx >= 5
                    return (
                      <th
                        key={key}
                        className={`border-r border-slate-200 px-1.5 py-2.5 text-center ${
                          isToday
                            ? 'bg-rose-50 text-[#a1001f]'
                            : isWeekend
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 text-[11px] font-bold uppercase tracking-wide">
                          <span>{WEEKDAY_LABELS[idx]}</span>
                          {isToday && (
                            <span className="rounded-full bg-[#a1001f] px-1.5 text-[9px] font-bold text-white">
                              Nay
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                          {String(date.getDate()).padStart(2, '0')}/
                          {String(date.getMonth() + 1).padStart(2, '0')}
                        </div>
                      </th>
                    )
                  })}
                  <th className="border-r border-slate-200 bg-rose-50 px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#a1001f]">
                    Cơ sở ưu tiên
                  </th>
                  <th className="bg-sky-50 px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-sky-700">
                    Cơ sở hỗ trợ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  Array.from({ length: 6 }).map((_, rowIdx) => (
                    <tr key={rowIdx}>
                      <td className="sticky left-0 z-10 border-r border-slate-100 bg-white px-3.5 py-3.5 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)]">
                        <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
                      </td>
                      {weekDays.map((d) => (
                        <td key={formatDateKey(d)} className="border-r border-slate-100 px-2 py-3.5">
                          <div className="h-7 animate-pulse rounded-lg bg-slate-100/80" />
                        </td>
                      ))}
                      <td className="border-r border-slate-100 px-3 py-3.5">
                        <div className="h-7 animate-pulse rounded-lg bg-slate-100/80" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="h-7 animate-pulse rounded-lg bg-slate-100/80" />
                      </td>
                    </tr>
                  ))
                ) : filteredTeachers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-6 py-14 text-center">
                      <Users className="mx-auto h-8 w-8 text-slate-300" />
                      <p className="mt-2.5 text-sm font-semibold text-slate-700">
                        Chưa có giáo viên nào đăng ký lịch làm việc phù hợp trong tuần này
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Thử chuyển sang tuần khác hoặc xóa bộ lọc đang áp dụng.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredTeachers.map((teacher, rowIdx) => (
                    <tr
                      key={teacher.ma_gv}
                      onClick={() => setSelectedTeacher(teacher)}
                      className="group h-12 bg-white transition-colors hover:bg-[#fff5f6] cursor-pointer"
                    >
                      {/* Col 1: Giáo viên (Sticky Left — Solid Opaque Background, Single Line) */}
                      <td
                        className="sticky left-0 z-10 border-r border-slate-200/90 bg-white px-3.5 py-2 align-middle whitespace-nowrap transition-colors group-hover:bg-[#fff5f6] shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)]"
                        title={`${teacher.teacher_name} (${teacher.ma_gv})${getTeacherTracks(teacher).length > 0 ? ` · Khối: ${getTeacherTracks(teacher).join(', ')}` : ''}${teacher.main_centre_region ? ` · ${teacher.main_centre_region}` : ''}`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#a1001f]/10 text-[11px] font-bold text-[#a1001f]">
                            {rowIdx + 1}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900 group-hover:text-[#a1001f] transition-colors">
                            {teacher.teacher_name}
                          </span>
                          <KhoiPills tracks={getTeacherTracks(teacher)} compact />
                        </div>
                      </td>

                      {/* Cols 2..8: T2 → CN (Single Line, Full Labels, Distinct Colors) */}
                      {weekDays.map((date) => {
                        const dateKey = formatDateKey(date)
                        const isToday = dateKey === todayKey
                        const daySlots = teacher.days[dateKey] || []
                        const matchedSlots = filter.khungGio
                          ? daySlots.filter((s) => slotMatchesShiftFilter(s, filter.khungGio!))
                          : daySlots
                        const badges = slotsToDisplayBadges(matchedSlots, filter.khungGio)
                        const dayTooltip = badges
                          .map((b) => `${b.label} (${b.timeRange})`)
                          .join(', ')

                        return (
                          <td
                            key={dateKey}
                            title={dayTooltip || undefined}
                            className={`border-r border-slate-100 px-1 py-2 align-middle text-center whitespace-nowrap ${
                              isToday ? 'bg-[#fffafb] group-hover:bg-[#fff1f3]' : ''
                            }`}
                          >
                            {badges.length === 0 ? (
                              <span className="text-xs text-slate-300">—</span>
                            ) : (
                              <div className="flex items-center justify-center gap-1 flex-nowrap">
                                {badges.map((b) => (
                                  <span
                                    key={b.key}
                                    className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold leading-4.5 ${getShiftBadgeClass(b.key)}`}
                                  >
                                    {b.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        )
                      })}

                      {/* Col 9: Cơ sở ưu tiên (Single Line + +N popover) */}
                      <td className="border-r border-slate-100 px-2.5 py-2 align-middle whitespace-nowrap">
                        <SingleLineCenterCell
                          centers={teacher.uu_tien_centers}
                          tone="crimson"
                          heading="Cơ sở ưu tiên"
                        />
                      </td>

                      {/* Col 10: Cơ sở hỗ trợ (Single Line + +N popover) */}
                      <td className="px-2.5 py-2 align-middle whitespace-nowrap">
                        <SingleLineCenterCell
                          centers={teacher.ho_tro_centers}
                          tone="sky"
                          heading="Cơ sở hỗ trợ"
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Footer Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  Sáng
                </span>
                <span>08:00–12:00</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                  Chiều
                </span>
                <span>13:00–17:00</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="rounded-md border border-purple-300 bg-purple-50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                  Tối
                </span>
                <span>18:00–21:00</span>
              </span>
            </div>
            <span>Di chuột vào +N để xem đủ cơ sở, hoặc bấm vào dòng để xem chi tiết giáo viên.</span>
          </div>
        </div>
      </div>

      {showMobileFilter && (
        <MobileFilterSheet
          filter={filter}
          setFilter={setFilter}
          centers={metaCenters}
          onClose={() => setShowMobileFilter(false)}
        />
      )}

      {selectedTeacher && (
        <TeacherDetailModal
          teacher={selectedTeacher}
          weekDays={weekDays}
          todayKey={todayKey}
          onClose={() => setSelectedTeacher(null)}
        />
      )}
    </PageContainer>
  )
}
