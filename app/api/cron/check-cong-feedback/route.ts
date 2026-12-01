import { NextResponse } from 'next/server'

import { processCheckCongFeedbackSchedule } from '@/lib/check-cong-feedback'

export const dynamic = 'force-dynamic'

function isAuthorized(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return process.env.NODE_ENV !== 'production'
  return request.headers.get('authorization') === `Bearer ${cronSecret}`
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processCheckCongFeedbackSchedule()
    return NextResponse.json({
      success: true,
      opened: result.opened,
      closed: result.closed,
      ranAt: new Date().toISOString(),
    })
  } catch (error: unknown) {
    console.error('[Check Cong Feedback Cron] Failed to process schedule:', error)
    return NextResponse.json(
      { success: false, error: 'Failed to process check-cong feedback schedule' },
      { status: 500 },
    )
  }
}
