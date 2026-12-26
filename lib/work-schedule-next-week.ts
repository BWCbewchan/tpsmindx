export type ShiftKey = 'morning' | 'afternoon' | 'evening'
export type DaySelectionMode = 'none' | 'busy' | 'full_day' | 'shifts'

export const TEACHING_TRACK_OPTIONS = ['Coding', 'Robotics', 'Art'] as const
export type TeachingTrack = (typeof TEACHING_TRACK_OPTIONS)[number]

export function isTeachingTrack(value: unknown): value is TeachingTrack {
  return value === 'Coding' || value === 'Robotics' || value === 'Art'
}

/**
 * Chuẩn hóa danh sách khối giảng dạy (Coding, Robotics, Art) từ chuỗi/mảng DB của giáo viên.
 */
export function parseTeacherTracks(...rawValues: Array<unknown>): TeachingTrack[] {
  const matched = new Set<TeachingTrack>()

  const inspectToken = (raw: string) => {
    const normalized = raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
    if (!normalized) return

    if (
      normalized.includes('cod') ||
      normalized.includes('c4k') ||
      normalized.includes('c4t')
    ) {
      matched.add('Coding')
    }
    if (
      normalized.includes('robot') ||
      /\brob\b/.test(normalized) ||
      normalized.includes('kind')
    ) {
      matched.add('Robotics')
    }
    if (
      normalized.includes('x-art') ||
      normalized.includes('xart') ||
      /\bart\b/.test(normalized)
    ) {
      matched.add('Art')
    }
  }

  for (const raw of rawValues) {
    if (!raw) continue
    if (Array.isArray(raw)) {
      raw.forEach((item) => inspectToken(String(item || '')))
    } else {
      String(raw)
        .split(/[,;|/\n]+/g)
        .forEach(inspectToken)
    }
  }

  return TEACHING_TRACK_OPTIONS.filter((track) => matched.has(track))
}

export type DayScheduleSelection = {
  mode: DaySelectionMode
  shifts: ShiftKey[]
}

export const SCHEDULE_RETENTION_DAYS = 30

export const SHIFT_OPTIONS: ReadonlyArray<{
  key: ShiftKey
  label: string
  from: string
  to: string
  shortTime: string
}> = [
  { key: 'morning', label: 'Sáng', from: '08:00', to: '12:00', shortTime: '08:00–12:00' },
  { key: 'afternoon', label: 'Chiều', from: '13:00', to: '17:00', shortTime: '13:00–17:00' },
  { key: 'evening', label: 'Tối', from: '18:00', to: '21:00', shortTime: '18:00–21:00' },
] as const

export const FULL_DAY_SHIFT = {
  label: 'Cả ngày',
  from: '08:00',
  to: '21:00',
  shortTime: '08:00–21:00',
} as const

export const SHIFT_TIME_MAP: Record<ShiftKey, { from: string; to: string }> = {
  morning: { from: '08:00', to: '12:00' },
  afternoon: { from: '13:00', to: '17:00' },
  evening: { from: '18:00', to: '21:00' },
}

export function isShiftKey(value: unknown): value is ShiftKey {
  return value === 'morning' || value === 'afternoon' || value === 'evening'
}

function toUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Lấy ngày hôm nay theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) ở dạng YYYY-MM-DD.
 */
export function getVietnamTodayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

/**
 * Tính 7 ngày của TUẦN SAU (Thứ 2 → Chủ nhật kế tiếp) theo giờ Việt Nam.
 */
export function getNextWeekRange(now: Date = new Date()): {
  todayKey: string
  startKey: string
  endKey: string
  dates: string[]
} {
  const todayKey = getVietnamTodayKey(now)
  const [y, m, d] = todayKey.split('-').map(Number)
  const todayUtc = new Date(Date.UTC(y, m - 1, d))
  const dow = todayUtc.getUTCDay() // 0 = CN, 1 = T2 ... 6 = T7
  const diffToCurrentMonday = dow === 0 ? -6 : 1 - dow
  const nextMondayUtc = new Date(todayUtc)
  nextMondayUtc.setUTCDate(todayUtc.getUTCDate() + diffToCurrentMonday + 7)

  const dates = Array.from({ length: 7 }, (_, index) => {
    const dt = new Date(nextMondayUtc)
    dt.setUTCDate(nextMondayUtc.getUTCDate() + index)
    return toUtcDateKey(dt)
  })

  return {
    todayKey,
    startKey: dates[0],
    endKey: dates[6],
    dates,
  }
}

export function formatShortVietnameseDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-')
  return `${d}/${m}`
}

export function formatFullVietnameseDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-')
  return `${d}/${m}/${y}`
}

function toMinutes(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

/**
 * Chuyển danh sách slot thủ công trong 1 ngày từ DB sang trạng thái chọn ca (Sáng/Chiều/Tối/Cả ngày).
 */
export function slotsToDaySelection(
  slots: Array<{ batDau: string; ketThuc: string }>,
): DayScheduleSelection {
  if (slots.length === 0) {
    return { mode: 'none', shifts: [] }
  }

  const coversFullDay = slots.some(
    (s) =>
      toMinutes(s.batDau) <= toMinutes(FULL_DAY_SHIFT.from) &&
      toMinutes(s.ketThuc) >= toMinutes(FULL_DAY_SHIFT.to),
  )
  if (coversFullDay) {
    return { mode: 'full_day', shifts: [] }
  }

  const matched = new Set<ShiftKey>()
  for (const slot of slots) {
    const sStart = toMinutes(slot.batDau)
    const sEnd = toMinutes(slot.ketThuc)
    for (const opt of SHIFT_OPTIONS) {
      const oStart = toMinutes(opt.from)
      const oEnd = toMinutes(opt.to)
      if (sStart < oEnd && sEnd > oStart) {
        matched.add(opt.key)
      }
    }
  }

  const orderedShifts = SHIFT_OPTIONS.map((o) => o.key).filter((k) => matched.has(k))
  if (orderedShifts.length === 0) {
    return { mode: 'none', shifts: [] }
  }
  return { mode: 'shifts', shifts: orderedShifts }
}
