import { NextRequest, NextResponse } from 'next/server'
import { loadPublicTrainingScheduleByToken } from '@/lib/hr-public-training-schedule'

export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ token: string }> }

export async function GET(_request: NextRequest, context: Context) {
  try {
    const { token } = await context.params
    const data = await loadPublicTrainingScheduleByToken(token)
    if (!data) {
      return NextResponse.json(
        { error: 'Liên kết lịch training không tồn tại hoặc đã bị tắt.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } },
      )
    }
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[public/hr-training-schedule GET]', error)
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu lịch training lúc này.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
