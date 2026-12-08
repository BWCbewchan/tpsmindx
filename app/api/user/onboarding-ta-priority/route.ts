import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response

  const email = auth.sessionEmail.trim().toLowerCase()
  if (email.endsWith('@candidate.local')) {
    return NextResponse.json({ success: true, isTA: false })
  }

  try {
    const [teacher, accountRoles] = await Promise.all([
      pool.query(
        `SELECT * FROM teachers
         WHERE LOWER(TRIM(work_email)) = $1
            OR LOWER(TRIM(personal_email)) = $1
            OR LOWER(TRIM("Work email")) = $1
         LIMIT 1`,
        [email],
      ),
      pool.query(
        `SELECT ur.role_code FROM user_roles ur
         JOIN app_users u ON u.id = ur.user_id
         WHERE LOWER(TRIM(u.email)) = $1 AND u.is_active = true`,
        [email],
      ),
    ])
    const row = teacher.rows[0] as Record<string, unknown> | undefined
    const teacherRoles = row
      ? Object.entries(row)
          .filter(([key]) => /role|position|chuc_vu|vi_tri/i.test(key))
          .map(([, value]) => String(value ?? ''))
      : []
    const roles = [String(auth.resolvedAccess.role || ''), ...teacherRoles, ...accountRoles.rows.map((item: { role_code: string }) => String(item.role_code || ''))]
    return NextResponse.json({ success: true, isTA: roles.some((role) => /(^|[^A-Za-z])TA([^A-Za-z]|$)/i.test(role)) })
  } catch (error) {
    console.error('[Onboarding TA priority]', error)
    return NextResponse.json({ success: false, error: 'Không thể kiểm tra vai trò giáo viên.' }, { status: 500 })
  }
}
