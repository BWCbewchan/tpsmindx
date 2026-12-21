import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isHrCalendarConfigured, syncInterviewCalendar } from '@/lib/hr-google-calendar'
import { CANDIDATE_SELECT, recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

type Context = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, context: Context) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    if (!access.canManage) return NextResponse.json({ error: 'Chỉ HR và Super Admin được đồng bộ lịch phỏng vấn.' }, { status: 403 })
    if (!(await isHrCalendarConfigured())) return NextResponse.json({ error: 'Chưa cấu hình Google Calendar.' }, { status: 409 })
    const { id } = await context.params
    const number = Number(id)
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(number) || number <= 0) return NextResponse.json({ error: 'Mã phiếu không hợp lệ.' }, { status: 400 })
    const exists = await pool.query('SELECT id FROM hr_new_candidates WHERE id = $1', [number])
    if (!exists.rowCount) return NextResponse.json({ error: 'Không tìm thấy phiếu.' }, { status: 404 })
    const calendar = await syncInterviewCalendar(number, true)
    if (calendar.status === 'failed') return NextResponse.json({ error: 'Không thể đồng bộ. Vui lòng kiểm tra cấu hình Google Calendar.' }, { status: 502 })
    const result = await pool.query(`${CANDIDATE_SELECT} WHERE n.id = $1`, [number])
    return NextResponse.json({ data: result.rows[0], calendar })
  } catch (error) {
    return recruitmentError(error)
  }
}
