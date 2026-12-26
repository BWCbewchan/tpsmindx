'use client'

import {
  FULL_DAY_SHIFT,
  SHIFT_OPTIONS,
  TEACHING_TRACK_OPTIONS,
  formatFullVietnameseDate,
  formatShortVietnameseDate,
  type DayScheduleSelection,
  type ShiftKey,
  type TeachingTrack,
} from '@/lib/work-schedule-next-week'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Bot,
  Building2,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Layers,
  Loader2,
  MapPin,
  Palette,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export type AvailabilityCenterOption = {
  id: number
  region: string
  short_code: string
  full_name: string
}

const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const
const WEEKDAY_FULL = [
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
  'Chủ nhật',
] as const

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

function isMainCentreMatch(center: AvailabilityCenterOption, rawMainCentre?: string | null): boolean {
  if (!rawMainCentre) return false
  const tokens = rawMainCentre
    .split(/[,;|\n]+/g)
    .map((item) => normalizeSearch(item))
    .filter(Boolean)
  if (tokens.length === 0) return false
  const fullName = normalizeSearch(center.full_name)
  const shortCode = normalizeSearch(center.short_code)
  return tokens.some(
    (token) =>
      fullName === token ||
      shortCode === token ||
      (fullName && (fullName.includes(token) || token.includes(fullName))),
  )
}

function summarizeDaySelection(sel: DayScheduleSelection): {
  label: string
  tone: 'emerald' | 'crimson' | 'slate' | 'muted'
} {
  if (sel.mode === 'busy') {
    return { label: 'Bận', tone: 'slate' }
  }
  if (sel.mode === 'full_day') {
    return { label: 'Cả ngày', tone: 'crimson' }
  }
  if (sel.mode === 'shifts' && sel.shifts.length > 0) {
    const labels = SHIFT_OPTIONS.filter((o) => sel.shifts.includes(o.key)).map((o) => o.label)
    return { label: labels.join(', '), tone: 'emerald' }
  }
  return { label: 'Chưa chọn', tone: 'muted' }
}

interface CenterMultiSelectDropdownProps {
  accent: 'crimson' | 'blue'
  placeholder: string
  multiSelectedLabel: (count: number) => string
  centers: AvailabilityCenterOption[]
  centersLoading: boolean
  centerByShortCode: Map<string, AvailabilityCenterOption>
  effectivePrimaryRegions: string[]
  userMainCentre: string | null
  selectedCodes: string[]
  disabledCodes?: Set<string>
  disabledBadgeLabel?: string
  onToggleCode: (shortCode: string) => void
}

function CenterMultiSelectDropdown({
  accent,
  placeholder,
  multiSelectedLabel,
  centers,
  centersLoading,
  centerByShortCode,
  effectivePrimaryRegions,
  userMainCentre,
  selectedCodes,
  disabledCodes,
  disabledBadgeLabel,
  onToggleCode,
}: CenterMultiSelectDropdownProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!dropdownOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    requestAnimationFrame(() => {
      containerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [dropdownOpen])

  const dropdownSections = useMemo(() => {
    const query = normalizeSearch(searchQuery)
    const filtered = query
      ? centers.filter(
          (c) =>
            normalizeSearch(c.full_name).includes(query) ||
            normalizeSearch(c.short_code).includes(query) ||
            normalizeSearch(c.region).includes(query),
        )
      : centers

    if (effectivePrimaryRegions.length === 0) {
      return {
        primaryGroups: [] as Array<{ region: string; items: AvailabilityCenterOption[] }>,
        otherItems: filtered,
        totalMatches: filtered.length,
        hasPrimaryRegions: false,
      }
    }

    const primarySet = new Set(effectivePrimaryRegions.map((r) => normalizeSearch(r)))
    const primaryGroups = effectivePrimaryRegions
      .map((region) => {
        const regionKey = normalizeSearch(region)
        const items = filtered
          .filter((c) => normalizeSearch(c.region) === regionKey)
          .sort((a, b) => {
            const aMain = isMainCentreMatch(a, userMainCentre) ? 0 : 1
            const bMain = isMainCentreMatch(b, userMainCentre) ? 0 : 1
            if (aMain !== bMain) return aMain - bMain
            return a.full_name.localeCompare(b.full_name, 'vi')
          })
        return { region, items }
      })
      .filter((g) => g.items.length > 0)

    const otherItems = filtered
      .filter((c) => !primarySet.has(normalizeSearch(c.region)))
      .sort(
        (a, b) =>
          a.region.localeCompare(b.region, 'vi') ||
          a.full_name.localeCompare(b.full_name, 'vi'),
      )

    return {
      primaryGroups,
      otherItems,
      totalMatches: filtered.length,
      hasPrimaryRegions: true,
    }
  }, [centers, searchQuery, effectivePrimaryRegions, userMainCentre])

  const selectedObjects = selectedCodes.map((code) => ({
    code,
    center: centerByShortCode.get(code) || null,
  }))

  const isBlue = accent === 'blue'
  const styles = isBlue
    ? {
        triggerOpen: 'border-blue-600 ring-2 ring-blue-600/15 shadow-xs',
        triggerIconActive: 'text-blue-600',
        chevronOpen: 'rotate-180 text-blue-600',
        chip: 'border-blue-200 bg-blue-50 text-blue-700',
        chipClose: 'text-blue-600/70 hover:bg-blue-200/60 hover:text-blue-800',
        searchFocus: 'focus:border-blue-600 focus:ring-blue-600/15',
        clearFilter: 'text-blue-600',
        primaryHeaderBg: 'bg-blue-50/95 border-blue-100/80',
        primaryHeaderTitle: 'text-blue-700',
        primaryHeaderPill: 'bg-blue-600/10 text-blue-700',
        primaryHeaderCount: 'text-blue-700/75',
        optionSelected: 'bg-blue-50/80 text-slate-900',
        checkboxSelected: 'border-blue-600 bg-blue-600 text-white',
        doneBtn: 'bg-blue-600 hover:bg-blue-700',
      }
    : {
        triggerOpen: 'border-[#a1001f] ring-2 ring-[#a1001f]/15 shadow-xs',
        triggerIconActive: 'text-[#a1001f]',
        chevronOpen: 'rotate-180 text-[#a1001f]',
        chip: 'border-[#a1001f]/20 bg-[#a1001f]/[0.06] text-[#a1001f]',
        chipClose: 'text-[#a1001f]/70 hover:bg-[#a1001f]/15 hover:text-[#a1001f]',
        searchFocus: 'focus:border-[#a1001f] focus:ring-[#a1001f]/15',
        clearFilter: 'text-[#a1001f]',
        primaryHeaderBg: 'bg-rose-50/95 border-rose-100/80',
        primaryHeaderTitle: 'text-[#a1001f]',
        primaryHeaderPill: 'bg-[#a1001f]/10 text-[#a1001f]',
        primaryHeaderCount: 'text-[#a1001f]/75',
        optionSelected: 'bg-[#a1001f]/[0.07] text-slate-900',
        checkboxSelected: 'border-[#a1001f] bg-[#a1001f] text-white',
        doneBtn: 'bg-[#a1001f] hover:bg-[#870019]',
      }

  if (centersLoading) {
    return (
      <div className="h-11 w-full animate-pulse rounded-xl border border-slate-100 bg-slate-100/80" />
    )
  }

  if (centers.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center">
        <MapPin className="h-5 w-5 text-slate-400" />
        <p className="mt-1.5 text-xs font-medium text-slate-500">
          Không có cơ sở khả dụng cho tài khoản của bạn.
        </p>
      </div>
    )
  }

  const renderOption = (center: AvailabilityCenterOption, showMainBadge: boolean, showRegionTag: boolean) => {
    const isSelected = selectedCodes.includes(center.short_code)
    const isDisabled = Boolean(disabledCodes?.has(center.short_code))
    const isMain = showMainBadge && isMainCentreMatch(center, userMainCentre)

    return (
      <button
        key={center.short_code}
        type="button"
        role="option"
        disabled={isDisabled}
        aria-selected={isSelected}
        onClick={() => {
          if (!isDisabled) onToggleCode(center.short_code)
        }}
        className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
          isDisabled
            ? 'opacity-50 cursor-not-allowed bg-slate-50/60 text-slate-400'
            : isSelected
              ? `${styles.optionSelected} cursor-pointer`
              : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
        }`}
      >
        <span
          className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors ${
            isDisabled
              ? 'border-slate-200 bg-slate-100 text-transparent'
              : isSelected
                ? styles.checkboxSelected
                : 'border-slate-300 bg-white text-transparent'
          }`}
        >
          <Check className="h-3 w-3 stroke-[3]" />
        </span>
        <span
          className={`min-w-0 flex-1 text-[13px] leading-snug break-words ${
            isDisabled
              ? 'font-medium text-slate-400'
              : isSelected
                ? 'font-semibold text-slate-900'
                : 'font-medium'
          }`}
        >
          {center.full_name}
        </span>
        {isDisabled && disabledBadgeLabel ? (
          <span className="shrink-0 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#a1001f]">
            {disabledBadgeLabel}
          </span>
        ) : isMain ? (
          <span className="shrink-0 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#a1001f] ring-1 ring-rose-200/80">
            Cơ sở chính
          </span>
        ) : showRegionTag && center.region ? (
          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
            {center.region}
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <div ref={containerRef} className="space-y-2.5">
      {/* Dropdown Trigger */}
      <button
        type="button"
        aria-expanded={dropdownOpen}
        aria-haspopup="listbox"
        onClick={() => {
          const nextOpen = !dropdownOpen
          setDropdownOpen(nextOpen)
          if (nextOpen && typeof window !== 'undefined' && window.innerWidth >= 640) {
            setTimeout(() => searchInputRef.current?.focus(), 60)
          }
        }}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl border bg-white px-3.5 py-2.5 text-left transition-all cursor-pointer ${
          dropdownOpen ? styles.triggerOpen : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Building2
            className={`h-4 w-4 shrink-0 ${
              selectedCodes.length > 0 ? styles.triggerIconActive : 'text-slate-400'
            }`}
          />
          {selectedCodes.length === 0 ? (
            <span className="truncate text-sm text-slate-400">{placeholder}</span>
          ) : selectedCodes.length === 1 ? (
            <span className="truncate text-sm font-semibold text-slate-900">
              {centerByShortCode.get(selectedCodes[0])?.full_name || selectedCodes[0]}
            </span>
          ) : (
            <span className="truncate text-sm font-semibold text-slate-900">
              {multiSelectedLabel(selectedCodes.length)}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
            dropdownOpen ? styles.chevronOpen : ''
          }`}
        />
      </button>

      {/* Selected Center Chips */}
      {selectedObjects.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedObjects.map(({ code, center }) => (
            <span
              key={code}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${styles.chip}`}
            >
              <span className="truncate">{center?.full_name || code}</span>
              <button
                type="button"
                onClick={() => onToggleCode(code)}
                className={`shrink-0 rounded-full p-0.5 transition cursor-pointer ${styles.chipClose}`}
                aria-label={`Bỏ chọn ${center?.full_name || code}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Dropdown Panel with Search + Grouped Regions */}
      {dropdownOpen && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg ring-1 ring-slate-900/5 animate-tab-enter"
        >
          {/* Search Box inside Dropdown */}
          <div className="border-b border-slate-100 bg-slate-50/70 p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên cơ sở, mã hoặc khu vực..."
                className={`h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-sm text-slate-800 placeholder:text-slate-400 transition focus:ring-2 focus:outline-none ${styles.searchFocus}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Grouped List */}
          <div className="max-h-[220px] sm:max-h-[280px] overflow-y-auto overscroll-contain">
            {dropdownSections.totalMatches === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-6 text-center">
                <p className="text-xs font-medium text-slate-500">
                  Không tìm thấy cơ sở phù hợp với &ldquo;{searchQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className={`mt-2 text-xs font-semibold hover:underline cursor-pointer ${styles.clearFilter}`}
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {/* Primary Region(s) of Teacher */}
                {dropdownSections.primaryGroups.map(({ region, items }) => (
                  <div key={region}>
                    <div
                      className={`sticky top-0 z-10 flex items-center justify-between gap-2 backdrop-blur-xs px-3.5 py-2 border-b ${styles.primaryHeaderBg}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wider ${styles.primaryHeaderTitle}`}
                        >
                          {region}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${styles.primaryHeaderPill}`}
                        >
                          Khu vực trực thuộc
                        </span>
                      </div>
                      <span className={`text-[11px] font-medium shrink-0 ${styles.primaryHeaderCount}`}>
                        {items.length} cơ sở
                      </span>
                    </div>
                    <div className="p-1.5 space-y-1">
                      {items.map((center) => renderOption(center, true, false))}
                    </div>
                  </div>
                ))}

                {/* Other Regions Group */}
                {dropdownSections.otherItems.length > 0 && (
                  <div>
                    <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-slate-100/95 backdrop-blur-xs px-3.5 py-2 border-b border-slate-200/70">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        {dropdownSections.hasPrimaryRegions ? 'Khu vực khác' : 'Danh sách cơ sở'}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 shrink-0">
                        {dropdownSections.otherItems.length} cơ sở
                      </span>
                    </div>
                    <div className="p-1.5 space-y-1">
                      {dropdownSections.otherItems.map((center) => renderOption(center, false, true))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dropdown Footer Bar */}
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-3 py-2">
            <span className="text-[11px] font-medium text-slate-500">
              {selectedCodes.length > 0
                ? `Đang chọn ${selectedCodes.length} cơ sở`
                : 'Chưa chọn cơ sở nào'}
            </span>
            <button
              type="button"
              onClick={() => setDropdownOpen(false)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold text-white transition cursor-pointer ${styles.doneBtn}`}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

interface AvailabilitySlotModalProps {
  open: boolean
  weekDates: string[]
  highlightDateKey?: string | null
  daySelections: Record<string, DayScheduleSelection>
  teamTeachingDateKeys: Set<string>
  weekLoading: boolean
  centers: AvailabilityCenterOption[]
  centersLoading: boolean
  userRegion: string | null
  userRegions?: string[]
  userMainCentre?: string | null
  defaultTracks: TeachingTrack[]
  khoiChon: TeachingTrack[]
  coSoChon: string[]
  coSoLinhHoat: string[]
  formError: string
  saving: boolean
  bodyRef?: RefObject<HTMLDivElement | null>
  onToggleShift: (dateKey: string, shift: ShiftKey) => void
  onToggleFullDay: (dateKey: string) => void
  onToggleBusy: (dateKey: string) => void
  onResetWeek: () => void
  onToggleKhoi: (track: TeachingTrack) => void
  onToggleCoSo: (shortCode: string) => void
  onClearCoSo: () => void
  onToggleCoSoLinhHoat: (shortCode: string) => void
  onClearCoSoLinhHoat: () => void
  onClose: () => void
  onSave: () => void
}

export default function AvailabilitySlotModal({
  open,
  weekDates,
  highlightDateKey,
  daySelections,
  teamTeachingDateKeys,
  weekLoading,
  centers,
  centersLoading,
  userRegion,
  userRegions = [],
  userMainCentre = null,
  defaultTracks,
  khoiChon,
  coSoChon,
  coSoLinhHoat,
  formError,
  saving,
  bodyRef,
  onToggleShift,
  onToggleFullDay,
  onToggleBusy,
  onResetWeek,
  onToggleKhoi,
  onToggleCoSo,
  onClearCoSo,
  onToggleCoSoLinhHoat,
  onClearCoSoLinhHoat,
  onClose,
  onSave,
}: AvailabilitySlotModalProps) {
  const summary = useMemo(() => {
    let availableDays = 0
    let totalSlots = 0
    let busyDays = 0
    let hasAnySelection = false

    for (const dateKey of weekDates) {
      const sel = daySelections[dateKey] || { mode: 'none', shifts: [] }
      if (sel.mode === 'busy') {
        busyDays += 1
        hasAnySelection = true
      } else if (sel.mode === 'full_day') {
        availableDays += 1
        totalSlots += 1
        hasAnySelection = true
      } else if (sel.mode === 'shifts' && sel.shifts.length > 0) {
        availableDays += 1
        totalSlots += sel.shifts.length
        hasAnySelection = true
      }
    }

    return { availableDays, totalSlots, busyDays, hasAnySelection }
  }, [weekDates, daySelections])

  const centerByShortCode = useMemo(() => {
    const map = new Map<string, AvailabilityCenterOption>()
    for (const c of centers) {
      map.set(c.short_code, c)
    }
    return map
  }, [centers])

  const effectivePrimaryRegions = useMemo(() => {
    const raw = userRegions.length > 0 ? userRegions : userRegion && userRegion !== 'ALL' ? [userRegion] : []
    return Array.from(new Set(raw.map((r) => r.trim()).filter(Boolean)))
  }, [userRegions, userRegion])

  const preferredCodeSet = useMemo(() => new Set(coSoChon), [coSoChon])

  if (typeof document === 'undefined' || !open || weekDates.length !== 7) return null

  const startLabel = formatShortVietnameseDate(weekDates[0])
  const endFullLabel = formatFullVietnameseDate(weekDates[6])
  const hasAvailableSlots = summary.totalSlots > 0

  return createPortal(
    <div
      className="fixed inset-0 z-modal-backdrop-custom flex items-end sm:items-center justify-center overflow-hidden bg-slate-900/50 backdrop-blur-[3px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full sm:max-w-[700px] max-h-[94dvh] sm:max-h-[min(90dvh,820px)] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 animate-tab-enter"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="availability-weekly-modal-title"
      >
        {/* Mobile Sheet Grabber */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-200" aria-hidden="true" />
        </div>

        {/* Clean Light Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 pt-2 pb-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#a1001f]/10 text-[#a1001f]">
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="availability-weekly-modal-title"
                className="text-base sm:text-[17px] font-bold tracking-tight text-slate-900 leading-snug"
              >
                Đăng ký lịch làm việc tuần sau
              </h3>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <CalendarDays className="h-3.5 w-3.5 text-[#a1001f]/75 shrink-0" />
                <span>
                  Tuần sau: <strong className="font-semibold text-slate-700">T2 {startLabel} – CN {endFullLabel}</strong>
                </span>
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

        {/* Scrollable Body */}
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5 space-y-5"
        >
          {/* Compact Next-Week Scope Notice */}
          <div
            role="note"
            className="flex items-center gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/90 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950"
          >
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" />
            </div>
            <p className="min-w-0 font-medium text-amber-900">
              Lưu ý: Biểu mẫu này chỉ lưu cho <strong>7 ngày tuần sau</strong> ({startLabel} – {endFullLabel}).
            </p>
          </div>

          {/* Section 1: 7-Day Next Week Shift Selector */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-4 w-4 text-[#a1001f]" />
                <h4 className="text-[13px] font-bold text-slate-900">Khung giờ rảnh theo ngày</h4>
                {summary.availableDays > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#a1001f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#a1001f] ring-1 ring-[#a1001f]/20">
                    {summary.availableDays} ngày rảnh
                  </span>
                )}
                {summary.busyDays > 0 && (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    {summary.busyDays} ngày bận
                  </span>
                )}
              </div>
              {summary.hasAnySelection && (
                <button
                  type="button"
                  onClick={onResetWeek}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-[#a1001f] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Đặt lại tuần
                </button>
              )}
            </div>

            {/* Compact Shift Time Legend */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 border border-slate-100">
              {SHIFT_OPTIONS.map((opt) => (
                <span key={opt.key} className="inline-flex items-center gap-1">
                  <strong className="font-semibold text-slate-700">{opt.label}:</strong>
                  <span className="tabular-nums">{opt.shortTime}</span>
                </span>
              ))}
              <span className="inline-flex items-center gap-1">
                <strong className="font-semibold text-[#a1001f]">{FULL_DAY_SHIFT.label}:</strong>
                <span className="tabular-nums">{FULL_DAY_SHIFT.shortTime}</span>
              </span>
            </div>

            {weekLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 animate-pulse rounded-xl border border-slate-100 bg-slate-100/80"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {weekDates.map((dateKey, idx) => {
                  const sel = daySelections[dateKey] || { mode: 'none', shifts: [] }
                  const isFullDay = sel.mode === 'full_day'
                  const isBusy = sel.mode === 'busy'
                  const isWeekend = idx >= 5
                  const isHighlighted = highlightDateKey === dateKey
                  const hasTeamTeaching = teamTeachingDateKeys.has(dateKey)
                  const status = summarizeDaySelection(sel)

                  return (
                    <div
                      key={dateKey}
                      className={`rounded-xl border p-3 transition-all ${
                        isHighlighted
                          ? 'border-[#a1001f]/40 bg-[#a1001f]/[0.02] ring-1 ring-[#a1001f]/15'
                          : isBusy
                            ? 'border-slate-200 bg-slate-50/70'
                            : isFullDay
                              ? 'border-[#a1001f]/25 bg-rose-50/25'
                              : sel.mode === 'shifts' && sel.shifts.length > 0
                                ? 'border-[#a1001f]/25 bg-rose-50/25'
                                : 'border-slate-200/90 bg-white'
                      }`}
                    >
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                        {/* Day Label */}
                        <div className="flex items-center justify-between gap-2 sm:w-[116px] sm:shrink-0 sm:flex-col sm:items-start sm:justify-center">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold ${
                                isWeekend
                                  ? 'bg-[#a1001f]/10 text-[#a1001f]'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {WEEKDAY_SHORT[idx]}
                            </span>
                            <div>
                              <p className="text-[13px] font-bold text-slate-900 leading-tight sm:hidden">
                                {WEEKDAY_FULL[idx]}
                              </p>
                              <p className="text-xs sm:text-[13px] font-semibold tabular-nums text-slate-600 sm:text-slate-900 leading-tight">
                                {formatShortVietnameseDate(dateKey)}
                              </p>
                            </div>
                          </div>

                          {/* Mobile live status pill */}
                          <span
                            className={`sm:hidden inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              status.tone === 'emerald'
                                ? 'bg-[#a1001f]/10 text-[#a1001f]'
                                : status.tone === 'crimson'
                                  ? 'bg-[#a1001f] text-white'
                                  : status.tone === 'slate'
                                    ? 'bg-slate-200/80 text-slate-700'
                                    : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            {status.label}
                          </span>

                          {hasTeamTeaching && (
                            <span className="hidden sm:inline-block mt-0.5 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#a1001f]">
                              Team Teaching
                            </span>
                          )}
                        </div>

                        {hasTeamTeaching && (
                          <p className="sm:hidden -mt-1 text-[11px] font-medium text-[#a1001f]">
                            Ngày này đang có ca Team Teaching (không bị ghi đè).
                          </p>
                        )}

                        {/* 5 Shift Buttons with Mutual Exclusion */}
                        <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-1.5">
                          {/* Group 1: Sáng / Chiều / Tối */}
                          <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-1.5">
                            {SHIFT_OPTIONS.map((shift) => {
                              const isSelected =
                                sel.mode === 'shifts' && sel.shifts.includes(shift.key)
                              const isDisabled = isFullDay || isBusy

                              return (
                                <button
                                  key={shift.key}
                                  type="button"
                                  disabled={isDisabled}
                                  aria-pressed={isSelected}
                                  title={
                                    isDisabled
                                      ? `Bỏ chọn "${isFullDay ? 'Cả ngày' : 'Bận'}" để chọn ca ${shift.label}`
                                      : `${shift.label} (${shift.shortTime})`
                                  }
                                  onClick={() => onToggleShift(dateKey, shift.key)}
                                  className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center justify-center gap-1 rounded-lg border px-1.5 sm:px-2.5 text-xs font-semibold transition-all ${
                                    isDisabled
                                      ? 'border-slate-200/80 bg-slate-100/80 text-slate-400 opacity-45 cursor-not-allowed'
                                      : isSelected
                                        ? 'border-[#a1001f] bg-[#a1001f]/[0.08] text-[#a1001f] shadow-2xs ring-1 ring-[#a1001f]/20 cursor-pointer active:scale-[0.97]'
                                        : 'border-slate-200 bg-white text-slate-700 hover:border-[#a1001f]/40 hover:bg-[#a1001f]/[0.04] cursor-pointer active:scale-[0.97]'
                                  }`}
                                >
                                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#a1001f] stroke-[2.5]" />}
                                  <span>{shift.label}</span>
                                </button>
                              )
                            })}
                          </div>

                          <span className="hidden sm:inline-block h-5 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

                          {/* Group 2: Cả ngày & Bận */}
                          <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center sm:gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-pressed={isFullDay}
                              title={
                                isBusy
                                  ? 'Bỏ chọn "Bận" để chọn Cả ngày'
                                  : `Cả ngày (${FULL_DAY_SHIFT.shortTime}) — khóa Sáng, Chiều, Tối, Bận`
                              }
                              onClick={() => onToggleFullDay(dateKey)}
                              className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center justify-center gap-1 rounded-lg border px-3 text-xs font-semibold transition-all ${
                                isBusy
                                  ? 'border-slate-200/80 bg-slate-100/80 text-slate-400 opacity-45 cursor-not-allowed'
                                  : isFullDay
                                    ? 'border-[#a1001f] bg-[#a1001f] text-white shadow-xs cursor-pointer active:scale-[0.97]'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-[#a1001f]/40 hover:bg-[#a1001f]/[0.04] hover:text-[#a1001f] cursor-pointer active:scale-[0.97]'
                              }`}
                            >
                              <Sun className="h-3.5 w-3.5 shrink-0" />
                              <span>Cả ngày</span>
                            </button>

                            <button
                              type="button"
                              disabled={isFullDay}
                              aria-pressed={isBusy}
                              title={
                                isFullDay
                                  ? 'Bỏ chọn "Cả ngày" để chọn Bận'
                                  : 'Đánh dấu bận cả ngày — khóa các khung giờ khác'
                              }
                              onClick={() => onToggleBusy(dateKey)}
                              className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center justify-center gap-1 rounded-lg border px-3 text-xs font-semibold transition-all ${
                                isFullDay
                                  ? 'border-slate-200/80 bg-slate-100/80 text-slate-400 opacity-45 cursor-not-allowed'
                                  : isBusy
                                    ? 'border-slate-800 bg-slate-800 text-white shadow-xs cursor-pointer active:scale-[0.97]'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900 cursor-pointer active:scale-[0.97]'
                              }`}
                            >
                              <Ban className="h-3.5 w-3.5 shrink-0" />
                              <span>Bận</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* Section 2: Khối giảng dạy (Coding / Robotics / Art — Multi-select) */}
          <section className={`space-y-2.5 transition-opacity ${hasAvailableSlots ? 'opacity-100' : 'opacity-70'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#a1001f]" />
                <h4 className="text-[13px] font-bold text-slate-900">Khối giảng dạy</h4>
                {khoiChon.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#a1001f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#a1001f]">
                    Đã chọn {khoiChon.length}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-slate-400">
                Có thể chọn nhiều khối
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {TEACHING_TRACK_OPTIONS.map((track) => {
                const isSelected = khoiChon.includes(track)
                const isDefault = defaultTracks.includes(track)
                const TrackIcon =
                  track === 'Coding' ? Code2 : track === 'Robotics' ? Bot : Palette

                return (
                  <button
                    key={track}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleKhoi(track)}
                    className={`group flex min-h-[48px] flex-col sm:flex-row items-center justify-center sm:justify-between gap-1.5 sm:gap-2 rounded-xl border px-2.5 py-2 sm:px-3.5 sm:py-2.5 text-center sm:text-left transition-all cursor-pointer active:scale-[0.98] ${
                      isSelected
                        ? 'border-[#a1001f] bg-[#a1001f]/[0.07] text-[#a1001f] shadow-2xs ring-1 ring-[#a1001f]/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-[#a1001f]/40 hover:bg-[#a1001f]/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                          isSelected
                            ? 'bg-[#a1001f] text-white'
                            : 'bg-slate-100 text-slate-500 group-hover:bg-[#a1001f]/10 group-hover:text-[#a1001f]'
                        }`}
                      >
                        <TrackIcon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs sm:text-[13px] font-bold leading-tight ${
                            isSelected ? 'text-[#a1001f]' : 'text-slate-800'
                          }`}
                        >
                          {track}
                        </p>
                        {isDefault && (
                          <p className="text-[10px] font-medium text-slate-400 leading-tight mt-0.5">
                            Khối chính
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`hidden sm:flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors ${
                        isSelected
                          ? 'border-[#a1001f] bg-[#a1001f] text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          {/* Section 3: Cơ sở ưu tiên */}
          <section className={`space-y-3 transition-opacity ${hasAvailableSlots ? 'opacity-100' : 'opacity-70'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#a1001f]" />
                <h4 className="text-[13px] font-bold text-slate-900">Cơ sở ưu tiên</h4>
                {coSoChon.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#a1001f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#a1001f]">
                    Đã chọn {coSoChon.length}
                  </span>
                )}
              </div>
              {coSoChon.length > 0 && (
                <button
                  type="button"
                  onClick={onClearCoSo}
                  className="text-xs font-semibold text-slate-500 transition hover:text-[#a1001f] cursor-pointer"
                >
                  Bỏ chọn tất cả
                </button>
              )}
            </div>

            <p className="text-xs leading-relaxed text-slate-500">
              {hasAvailableSlots
                ? 'Áp dụng cho tất cả các ca rảnh bạn đã chọn trong tuần sau. Ưu tiên chọn cơ sở thuận tiện di chuyển.'
                : 'Chưa có ca rảnh nào được chọn — không bắt buộc chọn cơ sở nếu bạn chỉ đánh dấu bận.'}
            </p>

            <CenterMultiSelectDropdown
              accent="crimson"
              placeholder="Chọn cơ sở ưu tiên..."
              multiSelectedLabel={(count) => `Đã chọn ${count} cơ sở ưu tiên`}
              centers={centers}
              centersLoading={centersLoading}
              centerByShortCode={centerByShortCode}
              effectivePrimaryRegions={effectivePrimaryRegions}
              userMainCentre={userMainCentre}
              selectedCodes={coSoChon}
              onToggleCode={onToggleCoSo}
            />
          </section>

          {/* Section 3: Linh hoạt cơ sở (Dropdown chọn nhiều tương tự Cơ sở ưu tiên) */}
          <section className={`space-y-3 transition-opacity ${hasAvailableSlots ? 'opacity-100' : 'opacity-65'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-[#a1001f]" />
                <h4 className="text-[13px] font-bold text-slate-900">Linh hoạt cơ sở</h4>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                  Tùy chọn
                </span>
                {coSoLinhHoat.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#a1001f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#a1001f] ring-1 ring-[#a1001f]/20">
                    Đã chọn {coSoLinhHoat.length}
                  </span>
                )}
              </div>
              {coSoLinhHoat.length > 0 && (
                <button
                  type="button"
                  onClick={onClearCoSoLinhHoat}
                  className="text-xs font-semibold text-slate-500 transition hover:text-[#a1001f] cursor-pointer"
                >
                  Bỏ chọn tất cả
                </button>
              )}
            </div>

            <p className="text-xs leading-relaxed text-slate-500">
              Chọn các cơ sở bạn có thể hỗ trợ giảng dạy thêm nếu cần (không trùng với cơ sở ưu tiên).
            </p>

            <CenterMultiSelectDropdown
              accent="crimson"
              placeholder="Chọn cơ sở có thể hỗ trợ linh hoạt..."
              multiSelectedLabel={(count) => `Đã chọn ${count} cơ sở linh hoạt`}
              centers={centers}
              centersLoading={centersLoading}
              centerByShortCode={centerByShortCode}
              effectivePrimaryRegions={effectivePrimaryRegions}
              userMainCentre={userMainCentre}
              selectedCodes={coSoLinhHoat}
              disabledCodes={preferredCodeSet}
              disabledBadgeLabel="Đã ở ưu tiên"
              onToggleCode={onToggleCoSoLinhHoat}
            />
          </section>

          {/* Inline Error Alert */}
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-[13px] font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 border-t border-slate-100 bg-slate-50/80 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* Mobile compact live summary */}
            <div className="flex sm:hidden items-center justify-between gap-2 text-[11px] text-slate-500">
              {hasAvailableSlots ? (
                <>
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#a1001f]/10 px-2 py-0.5 font-semibold text-[#a1001f]">
                    {summary.availableDays} ngày ({summary.totalSlots} ca)
                  </span>
                  <span className="truncate font-medium">
                    {khoiChon.length > 0 ? khoiChon.join(', ') : 'Chưa chọn khối'}
                    {coSoChon.length > 0 ? ` · ${coSoChon.length} cơ sở` : ''}
                  </span>
                </>
              ) : (
                <span className="font-medium text-slate-500">
                  Không lưu ca rảnh nào cho tuần sau
                </span>
              )}
            </div>

            <div className="hidden sm:flex min-w-0 items-center gap-2 text-xs text-slate-500">
              {hasAvailableSlots ? (
                <>
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#a1001f]/10 px-2 py-1 font-semibold text-[#a1001f] ring-1 ring-[#a1001f]/20">
                    {summary.availableDays} ngày ({summary.totalSlots} ca)
                  </span>
                  <span className="truncate font-medium">
                    {coSoChon.length > 0
                      ? `${coSoChon.length} ưu tiên${coSoLinhHoat.length > 0 ? ` · ${coSoLinhHoat.length} linh hoạt` : ''}`
                      : 'Chưa chọn cơ sở ưu tiên'}
                  </span>
                </>
              ) : (
                <span className="font-medium text-slate-500">
                  Không lưu ca rảnh nào cho tuần sau
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={onSave}
                disabled={saving || weekLoading}
                className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-2 rounded-xl bg-[#a1001f] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#870019] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{saving ? 'Đang lưu...' : 'Lưu lịch tuần sau'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
