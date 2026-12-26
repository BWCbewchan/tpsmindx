import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { canAccessTeacherAvailabilityManagement } from '@/lib/menu-permissions'
import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    if (!canAccessTeacherAvailabilityManagement(auth.resolvedAccess)) {
      return NextResponse.json(
        { success: false, error: 'Chỉ tài khoản TE, TC hoặc Super Admin mới có quyền truy cập.' },
        { status: 403 },
      )
    }

    const result = await pool.query(
      `SELECT short_code, full_name, region FROM centers WHERE status = 'Active' ORDER BY region, full_name`,
    )
    return NextResponse.json({ success: true, centers: result.rows })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Lỗi máy chủ'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
