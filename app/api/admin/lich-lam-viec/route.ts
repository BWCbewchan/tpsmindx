import { getAccessibleCenters } from '@/lib/center-access'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { canAccessTeacherAvailabilityManagement } from '@/lib/menu-permissions'
import { parseTeacherTracks, type TeachingTrack } from '@/lib/work-schedule-next-week'
import { NextRequest, NextResponse } from 'next/server'

const PAIRED_REGION_GROUPS = [
  ['HCM 1', 'HCM 4'],
  ['HCM 2', 'HCM 3'],
  ['HN 1', 'HN 2'],
]
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_RANGE_DAYS = 31

type Slot = {
  from: string
  to: string
}

type AccessibleCenter = {
  id: number
  full_name: string
  short_code: string | null
  region: string | null
  email?: string | null
}

type ScheduleRow = {
  ma_gv: string
  co_so_uu_tien: string[] | null
  co_so_linh_hoat: string[] | null
  khoi_giang_day: string[] | null
  linh_hoat: boolean | null
  gio_bat_dau: string
  gio_ket_thuc: string
  teacher_name: string | null
  khoi_final: string | null
  main_centre: string | null
  date_key: string
}

let adminFlexibleColumnEnsured = false
async function ensureAdminFlexibleColumn() {
  if (adminFlexibleColumnEnsured) return
  await pool.query(
    `ALTER TABLE dangky_lich_lam
       ADD COLUMN IF NOT EXISTS co_so_linh_hoat TEXT[] DEFAULT '{}',
       ADD COLUMN IF NOT EXISTS khoi_giang_day TEXT[] DEFAULT '{}'`,
  )
  adminFlexibleColumnEnsured = true
}

type Mentor = {
  ma_gv: string
  teacher_name: string
  gio_bat_dau: string
  gio_ket_thuc: string
  khoi_final: string | null
  main_centre_region: string | null
}

type CenterData = {
  short_code: string
  full_name: string
  region: string
  uu_tien: Mentor[]
  linh_hoat: Mentor[]
  total: number
}

type CenterAccumulator = Omit<CenterData, 'total'>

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
  khoi_giang_day: TeachingTrack[]
  main_centre: string | null
  main_centre_region: string | null
  days: Record<string, TeacherDaySlot[]>
  uu_tien_centers: TeacherCenterTag[]
  ho_tro_centers: TeacherCenterTag[]
}

function normalizeKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

function buildAllowedCenterKeys(centers: AccessibleCenter[]): Set<string> {
  return new Set(
    centers
      .flatMap((center) => [center.short_code ?? '', center.full_name])
      .map(normalizeKey)
      .filter(Boolean),
  )
}

function getGroupRegions(region: string): string[] {
  const group = PAIRED_REGION_GROUPS.find((regions) => regions.includes(region))
  return group ?? [region]
}

function isValidDateRange(start: string, end: string): boolean {
  if (!DATE_PATTERN.test(start) || !DATE_PATTERN.test(end)) return false
  const startMs = Date.parse(`${start}T00:00:00Z`)
  const endMs = Date.parse(`${end}T00:00:00Z`)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return false
  }
  return endMs - startMs <= MAX_RANGE_DAYS * 24 * 60 * 60 * 1000
}

function parseSlots(raw: string | null): Slot[] | null {
  if (!raw) return null
  const slots = raw.split(',').map((value) => {
    const [from, to] = value.split('-')
    return { from, to }
  })

  if (
    slots.length === 0 ||
    slots.length > 12 ||
    slots.some(
      ({ from, to }) =>
        !TIME_PATTERN.test(from) || !TIME_PATTERN.test(to) || from >= to,
    )
  ) {
    return null
  }

  return slots
}

function findMainCentreRegion(
  mainCentre: string | null,
  centers: AccessibleCenter[],
): string | null {
  const normalized = normalizeKey(mainCentre)
  if (!normalized) return null

  const exact = centers.find(
    (center) =>
      normalizeKey(center.full_name) === normalized ||
      normalizeKey(center.short_code) === normalized,
  )
  if (exact?.region) return exact.region.trim()

  const partial = centers.find((center) => {
    const fullName = normalizeKey(center.full_name)
    return fullName && (fullName.includes(normalized) || normalized.includes(fullName))
  })
  return partial?.region?.trim() || null
}

function addMentor(target: Mentor[], mentor: Mentor) {
  if (!target.some((item) => item.ma_gv === mentor.ma_gv)) {
    target.push(mentor)
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    if (auth.resolvedAccess.unavailable) {
      return NextResponse.json(
        { success: false, error: 'Tạm thời không thể kiểm tra quyền truy cập. Vui lòng thử lại.' },
        { status: 503 },
      )
    }

    if (!canAccessTeacherAvailabilityManagement(auth.resolvedAccess)) {
      return NextResponse.json(
        { success: false, error: 'Chỉ tài khoản TE, TC hoặc Super Admin mới có quyền xem lịch rảnh giáo viên.' },
        { status: 403 },
      )
    }

    const isSuperAdmin = auth.resolvedAccess.role === 'super_admin'

    const { searchParams } = new URL(request.url)
    const batchStart = searchParams.get('start')
    const batchEnd = searchParams.get('end')
    const batchSlots = parseSlots(searchParams.get('slots'))
    const singleDate = searchParams.get('date')
    const singleFrom = searchParams.get('from')
    const singleTo = searchParams.get('to')
    const isBatchRequest = Boolean(batchStart || batchEnd || searchParams.get('slots'))

    let start: string
    let end: string
    let slots: Slot[]

    if (isBatchRequest) {
      if (!batchStart || !batchEnd || !batchSlots || !isValidDateRange(batchStart, batchEnd)) {
        return NextResponse.json(
          { success: false, error: 'Invalid start, end, or slots' },
          { status: 400 },
        )
      }
      start = batchStart
      end = batchEnd
      slots = batchSlots
    } else {
      if (
        !singleDate ||
        !singleFrom ||
        !singleTo ||
        !isValidDateRange(singleDate, singleDate) ||
        !TIME_PATTERN.test(singleFrom) ||
        !TIME_PATTERN.test(singleTo) ||
        singleFrom >= singleTo
      ) {
        return NextResponse.json(
          { success: false, error: 'Invalid date, from, or to' },
          { status: 400 },
        )
      }
      start = singleDate
      end = singleDate
      slots = [{ from: singleFrom, to: singleTo }]
    }

    const accessibleCentersPromise =
      isSuperAdmin
        ? Promise.resolve<AccessibleCenter[] | null>(null)
        : getAccessibleCenters(auth.sessionEmail)

    await ensureAdminFlexibleColumn()

    const [scheduleResult, centersResult, scopedCenters] = await Promise.all([
      pool.query(
        `SELECT
           d.ma_gv,
           d.co_so_uu_tien,
           COALESCE(d.co_so_linh_hoat, '{}') AS co_so_linh_hoat,
           COALESCE(d.khoi_giang_day, '{}') AS khoi_giang_day,
           d.linh_hoat,
           d.gio_bat_dau,
           d.gio_ket_thuc,
           TO_CHAR(d.ngay, 'YYYY-MM-DD') AS date_key,
           t.full_name AS teacher_name,
           COALESCE(t.main_centre, t."Main centre", t.centers) AS main_centre,
           COALESCE(NULLIF(TRIM(t.khoi_check), ''), t.khoi_final) AS khoi_final
         FROM dangky_lich_lam d
         LEFT JOIN teachers t ON LOWER(TRIM(t.code)) = LOWER(TRIM(d.ma_gv))
         WHERE d.ngay >= $1::date
           AND d.ngay <= $2::date
         ORDER BY d.ngay, d.ma_gv`,
        [start, end],
      ),
      pool.query(
        `SELECT id, short_code, full_name, region, email
         FROM centers
         WHERE status = 'Active'
         ORDER BY region, full_name`,
      ),
      accessibleCentersPromise,
    ])

    const allCenters = centersResult.rows as AccessibleCenter[]
    const accessibleCenters =
      isSuperAdmin ? allCenters : (scopedCenters ?? [])
    const allowedCenterKeys =
      isSuperAdmin
        ? null
        : buildAllowedCenterKeys(accessibleCenters)
    const availableCenters = allCenters.filter((center) => {
      if (!center.short_code || !center.region) return false
      if (!allowedCenterKeys) return true
      return (
        allowedCenterKeys.has(normalizeKey(center.short_code)) ||
        allowedCenterKeys.has(normalizeKey(center.full_name))
      )
    })
    const centerByCode = new Map(
      availableCenters.map((center) => [normalizeKey(center.short_code), center]),
    )
    const allCenterByCode = new Map(
      allCenters
        .filter((center) => center.short_code)
        .map((center) => [normalizeKey(center.short_code), center]),
    )

    const cells = new Map<string, Map<string, CenterAccumulator>>()
    const mainCentreRegions = new Map<string, string | null>()
    const teacherMap = new Map<
      string,
      {
        ma_gv: string
        teacher_name: string
        khoi_final: string | null
        khoi_set: Set<TeachingTrack>
        main_centre: string | null
        main_centre_region: string | null
        days: Record<string, TeacherDaySlot[]>
        uu_tien_map: Map<string, TeacherCenterTag>
        ho_tro_map: Map<string, TeacherCenterTag>
      }
    >()

    const toCenterTag = (code: string): TeacherCenterTag => {
      const matched = allCenterByCode.get(normalizeKey(code))
      return {
        short_code: matched?.short_code || code,
        full_name: matched?.full_name || code,
        region: matched?.region || null,
      }
    }

    const getCellCenter = (
      cellKey: string,
      center: AccessibleCenter,
    ): CenterAccumulator => {
      let cell = cells.get(cellKey)
      if (!cell) {
        cell = new Map()
        cells.set(cellKey, cell)
      }

      const centerCode = String(center.short_code)
      let value = cell.get(centerCode)
      if (!value) {
        value = {
          short_code: centerCode,
          full_name: center.full_name,
          region: String(center.region),
          uu_tien: [],
          linh_hoat: [],
        }
        cell.set(centerCode, value)
      }
      return value
    }

    for (const row of scheduleResult.rows as ScheduleRow[]) {
      const rowStart = String(row.gio_bat_dau || '').slice(0, 5)
      const rowEnd = String(row.gio_ket_thuc || '').slice(0, 5)
      const mainCentreKey = normalizeKey(row.main_centre)
      if (!mainCentreRegions.has(mainCentreKey)) {
        mainCentreRegions.set(
          mainCentreKey,
          findMainCentreRegion(row.main_centre, allCenters),
        )
      }
      const mainCentreRegion = mainCentreRegions.get(mainCentreKey) ?? null
      const preferredCodes = row.co_so_uu_tien || []
      const preferredKeys = new Set(preferredCodes.map(normalizeKey))
      const flexibleCodes = row.co_so_linh_hoat || []
      const groupRegions = mainCentreRegion
        ? getGroupRegions(mainCentreRegion)
        : []
      const mentor: Mentor = {
        ma_gv: row.ma_gv,
        teacher_name: row.teacher_name || row.ma_gv,
        gio_bat_dau: rowStart,
        gio_ket_thuc: rowEnd,
        khoi_final: row.khoi_final || null,
        main_centre_region: mainCentreRegion,
      }

      let rowMatchesScope = isSuperAdmin

      for (const slot of slots) {
        if (!(rowStart < slot.to && rowEnd > slot.from)) continue
        const cellKey = `${row.date_key}_${slot.from}_${slot.to}`

        for (const code of preferredCodes) {
          const center = centerByCode.get(normalizeKey(code))
          if (!center) continue
          rowMatchesScope = true
          addMentor(getCellCenter(cellKey, center).uu_tien, mentor)
        }

        if (flexibleCodes.length > 0) {
          for (const code of flexibleCodes) {
            const key = normalizeKey(code)
            if (preferredKeys.has(key)) continue
            const center = centerByCode.get(key)
            if (!center) continue
            rowMatchesScope = true
            addMentor(getCellCenter(cellKey, center).linh_hoat, mentor)
          }
        } else if (row.linh_hoat) {
          for (const center of availableCenters) {
            if (
              !center.region ||
              !groupRegions.includes(center.region) ||
              preferredKeys.has(normalizeKey(center.short_code))
            ) {
              continue
            }
            rowMatchesScope = true
            addMentor(getCellCenter(cellKey, center).linh_hoat, mentor)
          }
        }
      }

      if (!rowMatchesScope && allowedCenterKeys) {
        const hasAnyScopedCenter =
          preferredCodes.some((code) => centerByCode.has(normalizeKey(code))) ||
          flexibleCodes.some((code) => centerByCode.has(normalizeKey(code)))
        if (hasAnyScopedCenter) rowMatchesScope = true
      }

      if (rowMatchesScope) {
        const teacherKey = normalizeKey(row.ma_gv)
        let entry = teacherMap.get(teacherKey)
        if (!entry) {
          entry = {
            ma_gv: row.ma_gv,
            teacher_name: row.teacher_name || row.ma_gv,
            khoi_final: row.khoi_final || null,
            khoi_set: new Set<TeachingTrack>(),
            main_centre: row.main_centre || null,
            main_centre_region: mainCentreRegion,
            days: {},
            uu_tien_map: new Map(),
            ho_tro_map: new Map(),
          }
          teacherMap.set(teacherKey, entry)
        }

        const rowTracks = parseTeacherTracks(row.khoi_giang_day)
        rowTracks.forEach((track) => entry.khoi_set.add(track))

        if (!entry.days[row.date_key]) {
          entry.days[row.date_key] = []
        }
        if (
          rowStart &&
          rowEnd &&
          !entry.days[row.date_key].some((s) => s.from === rowStart && s.to === rowEnd)
        ) {
          entry.days[row.date_key].push({ from: rowStart, to: rowEnd })
        }

        for (const code of preferredCodes) {
          const norm = normalizeKey(code)
          if (!norm) continue
          if (!entry.uu_tien_map.has(norm)) {
            entry.uu_tien_map.set(norm, toCenterTag(code))
          }
          entry.ho_tro_map.delete(norm)
        }

        for (const code of flexibleCodes) {
          const norm = normalizeKey(code)
          if (!norm || entry.uu_tien_map.has(norm)) continue
          if (!entry.ho_tro_map.has(norm)) {
            entry.ho_tro_map.set(norm, toCenterTag(code))
          }
        }
      }
    }

    const teachers: TeacherWeeklyRow[] = Array.from(teacherMap.values())
      .map((entry) => {
        const sortedDays: Record<string, TeacherDaySlot[]> = {}
        for (const [dateKey, daySlots] of Object.entries(entry.days)) {
          sortedDays[dateKey] = [...daySlots].sort((a, b) => a.from.localeCompare(b.from))
        }
        const explicitTracks = Array.from(entry.khoi_set)
        const resolvedTracks =
          explicitTracks.length > 0
            ? parseTeacherTracks(explicitTracks)
            : parseTeacherTracks(entry.khoi_final)
        return {
          ma_gv: entry.ma_gv,
          teacher_name: entry.teacher_name,
          khoi_final: entry.khoi_final,
          khoi_giang_day: resolvedTracks,
          main_centre: entry.main_centre,
          main_centre_region: entry.main_centre_region,
          days: sortedDays,
          uu_tien_centers: Array.from(entry.uu_tien_map.values()).sort((a, b) =>
            a.full_name.localeCompare(b.full_name, 'vi'),
          ),
          ho_tro_centers: Array.from(entry.ho_tro_map.values()).sort((a, b) =>
            a.full_name.localeCompare(b.full_name, 'vi'),
          ),
        }
      })
      .sort((a, b) => a.teacher_name.localeCompare(b.teacher_name, 'vi'))

    const responseCells: Record<string, CenterData[]> = {}
    for (const [cellKey, centerMap] of cells) {
      responseCells[cellKey] = Array.from(centerMap.values())
        .map((center) => ({
          ...center,
          total: center.uu_tien.length + center.linh_hoat.length,
        }))
        .sort(
          (a, b) =>
            a.region.localeCompare(b.region) ||
            a.full_name.localeCompare(b.full_name),
        )
    }

    const meta = {
      centers: accessibleCenters
        .filter((center) => center.short_code)
        .map((center) => ({
          short_code: String(center.short_code),
          full_name: center.full_name,
        })),
      areas:
        isSuperAdmin
          ? null
          : Array.from(
              new Set(
                accessibleCenters
                  .map((center) => center.region?.trim())
                  .filter((region): region is string => Boolean(region)),
              ),
            ),
      isSuperAdmin,
    }

    if (isBatchRequest) {
      return NextResponse.json({ success: true, data: responseCells, teachers, meta })
    }

    const singleKey = `${start}_${slots[0].from}_${slots[0].to}`
    return NextResponse.json({
      success: true,
      data: responseCells[singleKey] || [],
      teachers,
      meta,
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('Error in admin lich-lam-viec:', error)
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 },
    )
  }
}
