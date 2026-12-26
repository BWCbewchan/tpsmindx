import pool from '@/lib/db'
import { requireSameOriginMutation } from '@/lib/api-security'
import {
  rejectIfDatasourceLookupForbidden,
  requireBearerSession,
} from '@/lib/datasource-api-auth'
import {
  FULL_DAY_SHIFT,
  SCHEDULE_RETENTION_DAYS,
  SHIFT_TIME_MAP,
  getNextWeekRange,
  isShiftKey,
  parseTeacherTracks,
  type ShiftKey,
} from '@/lib/work-schedule-next-week'
import { NextRequest, NextResponse } from 'next/server'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

let flexibleCentersColumnEnsured = false
async function ensureFlexibleCentersColumn() {
  if (flexibleCentersColumnEnsured) return
  await pool.query(
    `ALTER TABLE dangky_lich_lam
       ADD COLUMN IF NOT EXISTS co_so_linh_hoat TEXT[] DEFAULT '{}',
       ADD COLUMN IF NOT EXISTS khoi_giang_day TEXT[] DEFAULT '{}'`,
  )
  flexibleCentersColumnEnsured = true
}

// Chuyển "HH:MM" thành số phút
function toMinutes(t: string) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

// Số phút → "HH:MM"
function fromMinutes(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    const { searchParams } = new URL(request.url)
    const maGv = searchParams.get('ma_gv')?.trim()
    const thang = searchParams.get('thang')?.trim()
    const from = searchParams.get('from')?.trim()
    const to = searchParams.get('to')?.trim()
    if (!maGv) return NextResponse.json({ success: false, error: 'Thiếu ma_gv' }, { status: 400 })

    const denied = await rejectIfDatasourceLookupForbidden(auth.sessionEmail, Boolean(auth.resolvedAccess.isAdmin), '', maGv)
    if (denied) return denied

    await ensureFlexibleCentersColumn()

    let query = `SELECT id, ma_gv, TO_CHAR(ngay, 'YYYY-MM-DD') as ngay, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, COALESCE(co_so_linh_hoat, '{}') as co_so_linh_hoat, COALESCE(khoi_giang_day, '{}') as khoi_giang_day, kieu_lap, schedule_source, source_schedule_id FROM dangky_lich_lam WHERE LOWER(TRIM(ma_gv)) = LOWER(TRIM($1))`
    const values: unknown[] = [maGv]
    if (from && to && DATE_PATTERN.test(from) && DATE_PATTERN.test(to)) {
      query += ` AND ngay BETWEEN $2::date AND $3::date`
      values.push(from, to)
    } else if (thang) {
      query += ` AND TO_CHAR(ngay, 'YYYY-MM') = $2`
      values.push(thang)
    }
    query += ` ORDER BY ngay ASC, gio_bat_dau ASC`

    const result = await pool.query(query, values)
    return NextResponse.json({ success: true, data: result.rows })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Lỗi máy chủ'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}

type WeeklyDayInput = {
  ngay?: unknown
  mode?: unknown
  shifts?: unknown
}

export async function PUT(request: NextRequest) {
  const originDenied = requireSameOriginMutation(request)
  if (originDenied) return originDenied

  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response

  const body = await request.json().catch(() => ({}))
  const maGv = String(body?.ma_gv || '').trim()
  const rawDays = Array.isArray(body?.days) ? (body.days as WeeklyDayInput[]) : null
  const coSoUuTien: string[] = Array.isArray(body?.co_so_uu_tien)
    ? Array.from(
        new Set(
          body.co_so_uu_tien
            .map((item: unknown) => String(item || '').trim())
            .filter(Boolean),
        ),
      )
    : []
  const preferredSet = new Set(coSoUuTien.map((c) => c.toLowerCase()))
  const coSoLinhHoat: string[] = Array.isArray(body?.co_so_linh_hoat)
    ? Array.from(
        new Set(
          body.co_so_linh_hoat
            .map((item: unknown) => String(item || '').trim())
            .filter((item: string) => Boolean(item) && !preferredSet.has(item.toLowerCase())),
        ),
      )
    : []
  const linhHoat = coSoLinhHoat.length > 0 || Boolean(body?.linh_hoat)
  const khoiGiangDay = parseTeacherTracks(body?.khoi_giang_day)

  if (!maGv || !rawDays) {
    return NextResponse.json(
      { success: false, error: 'Thiếu thông tin mã giáo viên hoặc lịch tuần sau.' },
      { status: 400 },
    )
  }

  const denied = await rejectIfDatasourceLookupForbidden(
    auth.sessionEmail,
    Boolean(auth.resolvedAccess.isAdmin),
    '',
    maGv,
  )
  if (denied) return denied

  const { todayKey, startKey, endKey, dates } = getNextWeekRange()
  const allowedNextWeekDates = new Set(dates)
  const seenDates = new Set<string>()

  const rowsToInsert: Array<{
    ngay: string
    gio_bat_dau: string
    gio_ket_thuc: string
  }> = []

  for (const item of rawDays) {
    const ngay = String(item?.ngay || '').trim()
    if (!DATE_PATTERN.test(ngay) || !allowedNextWeekDates.has(ngay)) {
      return NextResponse.json(
        {
          success: false,
          error: `Chỉ được phép đăng ký lịch rảnh cho tuần sau (${startKey} đến ${endKey}).`,
        },
        { status: 400 },
      )
    }
    if (seenDates.has(ngay)) {
      return NextResponse.json(
        { success: false, error: `Ngày ${ngay} bị trùng trong dữ liệu gửi lên.` },
        { status: 400 },
      )
    }
    seenDates.add(ngay)

    const mode = String(item?.mode || 'none').trim()
    if (mode === 'busy' || mode === 'none') {
      // Không lưu dòng "Bận" vào DB để tối ưu dung lượng
      continue
    }

    if (mode === 'full_day') {
      rowsToInsert.push({
        ngay,
        gio_bat_dau: FULL_DAY_SHIFT.from,
        gio_ket_thuc: FULL_DAY_SHIFT.to,
      })
      continue
    }

    if (mode === 'shifts') {
      const rawShifts = Array.isArray(item?.shifts) ? item.shifts : []
      const validShifts = Array.from(new Set(rawShifts.filter(isShiftKey))) as ShiftKey[]
      for (const shiftKey of validShifts) {
        const range = SHIFT_TIME_MAP[shiftKey]
        rowsToInsert.push({
          ngay,
          gio_bat_dau: range.from,
          gio_ket_thuc: range.to,
        })
      }
      continue
    }

    return NextResponse.json(
      { success: false, error: `Trạng thái ca làm của ngày ${ngay} không hợp lệ.` },
      { status: 400 },
    )
  }

  if (rowsToInsert.length > 0 && khoiGiangDay.length === 0) {
    return NextResponse.json(
      { success: false, error: 'Vui lòng chọn ít nhất một khối giảng dạy (Coding, Robotics hoặc Art).' },
      { status: 400 },
    )
  }

  if (rowsToInsert.length > 0 && coSoUuTien.length === 0) {
    return NextResponse.json(
      { success: false, error: 'Vui lòng chọn ít nhất một cơ sở ưu tiên cho các ca rảnh.' },
      { status: 400 },
    )
  }

  await ensureFlexibleCentersColumn()

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // 1. Tự động dọn các dòng lịch rảnh thủ công cũ hơn 30 ngày (không đụng lịch Team Teaching)
    const cleanupResult = await client.query(
      `DELETE FROM dangky_lich_lam
       WHERE source_schedule_id IS NULL
         AND ngay < ($1::date - ($2::int * INTERVAL '1 day'))`,
      [todayKey, SCHEDULE_RETENTION_DAYS],
    )

    // 2. Xóa toàn bộ lịch rảnh thủ công cũ của giáo viên trong 7 ngày tuần sau
    await client.query(
      `DELETE FROM dangky_lich_lam
       WHERE LOWER(TRIM(ma_gv)) = LOWER(TRIM($1))
         AND ngay BETWEEN $2::date AND $3::date
         AND source_schedule_id IS NULL`,
      [maGv, startKey, endKey],
    )

    // 3. Batch insert duy nhất các ca rảnh (ngày bận không tạo bản ghi)
    let insertedRows: unknown[] = []
    if (rowsToInsert.length > 0) {
      const insertResult = await client.query(
        `INSERT INTO dangky_lich_lam (
           ma_gv,
           ngay,
           gio_bat_dau,
           gio_ket_thuc,
           co_so_uu_tien,
           linh_hoat,
           co_so_linh_hoat,
           khoi_giang_day,
           lap_lai_tu_ngay,
           lap_lai_den_ngay,
           kieu_lap
         )
         SELECT
           $1,
           row.ngay::date,
           row.gio_bat_dau::time,
           row.gio_ket_thuc::time,
           $2::text[],
           $3::boolean,
           $4::text[],
           $5::text[],
           NULL,
           NULL,
           NULL
         FROM jsonb_to_recordset($6::jsonb) AS row(
           ngay text,
           gio_bat_dau text,
           gio_ket_thuc text
         )
         RETURNING id, ma_gv, TO_CHAR(ngay, 'YYYY-MM-DD') as ngay, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, COALESCE(co_so_linh_hoat, '{}') as co_so_linh_hoat, COALESCE(khoi_giang_day, '{}') as khoi_giang_day`,
        [maGv, coSoUuTien, linhHoat, coSoLinhHoat, khoiGiangDay, JSON.stringify(rowsToInsert)],
      )
      insertedRows = insertResult.rows
    }

    await client.query('COMMIT')
    return NextResponse.json({
      success: true,
      data: insertedRows,
      savedCount: insertedRows.length,
      cleanedOldCount: cleanupResult.rowCount ?? 0,
      weekRange: { startKey, endKey },
    })
  } catch (error: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    const message = error instanceof Error ? error.message : 'Lỗi khi lưu lịch tuần sau'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  } finally {
    client.release()
  }
}

export async function POST(request: NextRequest) {
  const client = await pool.connect()
  try {
    const originDenied = requireSameOriginMutation(request)
    if (originDenied) return originDenied
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    const body = await request.json()
    const { ma_gv, ngay, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, co_so_linh_hoat } = body

    if (!ma_gv || !ngay || !gio_bat_dau || !gio_ket_thuc) {
      return NextResponse.json({ success: false, error: 'Thiếu thông tin bắt buộc' }, { status: 400 })
    }

    const { todayKey, startKey, endKey, dates } = getNextWeekRange()
    if (!dates.includes(String(ngay))) {
      return NextResponse.json(
        {
          success: false,
          error: `Chỉ được phép đăng ký lịch rảnh cho tuần sau (${startKey} đến ${endKey}).`,
        },
        { status: 400 },
      )
    }

    const denied = await rejectIfDatasourceLookupForbidden(auth.sessionEmail, Boolean(auth.resolvedAccess.isAdmin), '', ma_gv)
    if (denied) return denied

    const newStart = toMinutes(String(gio_bat_dau).slice(0, 5))
    const newEnd = toMinutes(String(gio_ket_thuc).slice(0, 5))
    if (!Number.isFinite(newStart) || !Number.isFinite(newEnd) || newStart >= newEnd) {
      return NextResponse.json({ success: false, error: 'Giờ kết thúc phải sau giờ bắt đầu.' }, { status: 400 })
    }

    await ensureFlexibleCentersColumn()

    await client.query('BEGIN')

    await client.query(
      `DELETE FROM dangky_lich_lam
       WHERE source_schedule_id IS NULL
         AND ngay < ($1::date - ($2::int * INTERVAL '1 day'))`,
      [todayKey, SCHEDULE_RETENTION_DAYS],
    )

    // Lấy tất cả slot hiện có của ngày này
    const existing = await client.query(
      `SELECT id, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, COALESCE(co_so_linh_hoat, '{}') as co_so_linh_hoat
       FROM dangky_lich_lam
       WHERE LOWER(TRIM(ma_gv)) = LOWER(TRIM($1))
         AND ngay = $2::date
         AND source_schedule_id IS NULL
       ORDER BY gio_bat_dau`,
      [ma_gv, ngay]
    )

    const newCoSo: string[] = co_so_uu_tien || []
    const newCoSoLinhHoat: string[] = Array.isArray(co_so_linh_hoat) ? co_so_linh_hoat : []
    const newLinhHoat: boolean = newCoSoLinhHoat.length > 0 || Boolean(linh_hoat)

    // Tìm các slot overlap với slot mới
    type ExistingScheduleRow = {
      id: number
      gio_bat_dau: string
      gio_ket_thuc: string
      co_so_uu_tien: string[] | null
      linh_hoat: boolean | null
      co_so_linh_hoat: string[] | null
    }
    const overlapping: ExistingScheduleRow[] = existing.rows.filter((row: ExistingScheduleRow) => {
      const s = toMinutes(row.gio_bat_dau.slice(0, 5))
      const e = toMinutes(row.gio_ket_thuc.slice(0, 5))
      return newStart < e && newEnd > s // overlap condition
    })

    let finalStart = newStart
    let finalEnd = newEnd
    const finalCoSo = [...newCoSo]
    const finalCoSoLinhHoat = [...newCoSoLinhHoat]
    let finalLinhHoat = newLinhHoat

    if (overlapping.length > 0) {
      for (const row of overlapping) {
        finalStart = Math.min(finalStart, toMinutes(row.gio_bat_dau.slice(0, 5)))
        finalEnd = Math.max(finalEnd, toMinutes(row.gio_ket_thuc.slice(0, 5)))
        const existingCoSo: string[] = row.co_so_uu_tien || []
        existingCoSo.forEach(cs => { if (!finalCoSo.includes(cs)) finalCoSo.push(cs) })
        const existingFlex: string[] = row.co_so_linh_hoat || []
        existingFlex.forEach(cs => { if (!finalCoSoLinhHoat.includes(cs)) finalCoSoLinhHoat.push(cs) })
        if (row.linh_hoat) finalLinhHoat = true
      }
      const idsToDelete = overlapping.map((row) => row.id)
      await client.query(`DELETE FROM dangky_lich_lam WHERE id = ANY($1)`, [idsToDelete])
    }

    const finalPreferredSet = new Set(finalCoSo.map((c) => c.toLowerCase()))
    const cleanedCoSoLinhHoat = finalCoSoLinhHoat.filter((c) => !finalPreferredSet.has(c.toLowerCase()))

    const result = await client.query(
      `INSERT INTO dangky_lich_lam (ma_gv, ngay, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, co_so_linh_hoat, lap_lai_tu_ngay, lap_lai_den_ngay, kieu_lap)
       VALUES ($1, $2::date, $3::time, $4::time, $5, $6, $7, NULL, NULL, NULL)
       RETURNING id, ma_gv, TO_CHAR(ngay, 'YYYY-MM-DD') as ngay, gio_bat_dau, gio_ket_thuc, co_so_uu_tien, linh_hoat, COALESCE(co_so_linh_hoat, '{}') as co_so_linh_hoat`,
      [ma_gv, ngay, fromMinutes(finalStart), fromMinutes(finalEnd), finalCoSo, finalLinhHoat || cleanedCoSoLinhHoat.length > 0, cleanedCoSoLinhHoat]
    )

    await client.query('COMMIT')
    return NextResponse.json({ success: true, data: result.rows[0], merged: overlapping.length > 0 })
  } catch (error: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    const message = error instanceof Error ? error.message : 'Lỗi máy chủ'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  } finally {
    client.release()
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const originDenied = requireSameOriginMutation(request)
    if (originDenied) return originDenied
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const maGv = searchParams.get('ma_gv')?.trim()
    const ngay = searchParams.get('ngay')

    if (maGv) {
      const denied = await rejectIfDatasourceLookupForbidden(auth.sessionEmail, Boolean(auth.resolvedAccess.isAdmin), '', maGv)
      if (denied) return denied
    } else if (id && !Boolean(auth.resolvedAccess.isAdmin)) {
      const owner = await pool.query(
        'SELECT ma_gv, source_schedule_id FROM dangky_lich_lam WHERE id = $1 LIMIT 1',
        [id],
      )
      if (owner.rows.length === 0) return NextResponse.json({ success: false, error: 'Không tìm thấy lịch' }, { status: 404 })
      const denied = await rejectIfDatasourceLookupForbidden(auth.sessionEmail, false, '', String(owner.rows[0].ma_gv || ''))
      if (denied) return denied
    }

    if (id) {
      const sourceResult = await pool.query(
        'SELECT source_schedule_id FROM dangky_lich_lam WHERE id = $1 LIMIT 1',
        [id],
      )
      if (sourceResult.rows[0]?.source_schedule_id) {
        return NextResponse.json(
          {
            success: false,
            error: 'Ca này thuộc lịch Team Teaching. Vui lòng chỉnh sửa tại trang Đăng ký lịch làm việc.',
          },
          { status: 409 },
        )
      }
      await pool.query(`DELETE FROM dangky_lich_lam WHERE id = $1`, [id])
    } else if (maGv && ngay) {
      await pool.query(
        `DELETE FROM dangky_lich_lam
         WHERE LOWER(TRIM(ma_gv)) = LOWER(TRIM($1))
           AND ngay = $2::date
           AND source_schedule_id IS NULL`,
        [maGv, ngay],
      )
    } else {
      return NextResponse.json({ success: false, error: 'Thiếu id hoặc ma_gv+ngay' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Lỗi máy chủ'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
