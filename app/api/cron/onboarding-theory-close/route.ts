import pool from '@/lib/db'
import { closeTheoryAttempt } from '@/lib/onboarding-theory-exam'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if ((secret && request.headers.get('authorization') !== `Bearer ${secret}`) ||
      (!secret && process.env.NODE_ENV === 'production')) {
    return NextResponse.json({ success: false }, { status: 401 })
  }
  const client = await pool.connect()
  let closed = 0
  try {
    for (let i = 0; i < 100; i++) {
      await client.query('BEGIN')
      const due = await client.query(
        `SELECT id FROM onboarding_theory_attempts
         WHERE status = 'in_progress' AND deadline_at <= NOW()
         ORDER BY deadline_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
      )
      if (!due.rows[0]) { await client.query('COMMIT'); break }
      await closeTheoryAttempt(client, Number(due.rows[0].id))
      await client.query('COMMIT')
      closed++
    }
    return NextResponse.json({ success: true, closed })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[Onboarding theory cron]', error)
    return NextResponse.json({ success: false }, { status: 500 })
  } finally { client.release() }
}
