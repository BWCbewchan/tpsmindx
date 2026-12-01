import pool from '@/lib/db'

import { syncTeacherSheets } from '@/lib/sync-teacher-sheets'

export const maxDuration = 60

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 })
  }
  try {
    await syncTeacherSheets(pool)
    return Response.json({ success: true })
  } catch (error) {
    console.error('[teacher-sheet-sync]', error instanceof Error ? error.name : 'sync failed')
    return Response.json({ error: 'Đồng bộ nguồn giáo viên thất bại' }, { status: 503 })
  }
}
