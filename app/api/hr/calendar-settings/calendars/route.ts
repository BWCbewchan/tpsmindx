import { NextRequest, NextResponse } from 'next/server'
import { listConnectedOAuthCalendars } from '@/lib/hr-google-calendar'
import { recruitmentError, requireRecruitmentAccess } from '@/lib/new-candidates-server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    if (!access.canManage) {
      return NextResponse.json({ error: 'Chỉ HR và Super Admin được xem danh sách lịch.' }, { status: 403 })
    }
    try {
      const calendars = await listConnectedOAuthCalendars()
      return NextResponse.json({ calendars }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Không tải được danh sách Google Calendar.' },
        { status: 409 },
      )
    }
  } catch (error) {
    return recruitmentError(error)
  }
}
