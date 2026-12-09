import { requireBearerSession } from '@/lib/datasource-api-auth'
import { checkHrefPermission } from '@/lib/menu-permissions'
import pool from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response
  if (!checkHrefPermission('/admin/tao-deal-luong', auth.resolvedAccess)) {
    return NextResponse.json({ success: false, error: 'Bạn chưa được cấp quyền đăng ký.' }, { status: 403 })
  }

  const query = request.nextUrl.searchParams.get('q')?.trim().slice(0, 120) || ''
  if (query.length < 2) {
    return NextResponse.json({ success: true, teachers: [] })
  }

  try {
    const result = await pool.query(
      `SELECT code, full_name, work_email, center_name FROM (
         SELECT DISTINCT ON (LOWER(TRIM(code)))
           TRIM(code) AS code,
           COALESCE(NULLIF(TRIM(full_name), ''), NULLIF(TRIM("Full name"), ''), TRIM(code)) AS full_name,
           COALESCE(NULLIF(TRIM(work_email), ''), NULLIF(TRIM("Work email"), ''), '') AS work_email,
           NULLIF(TRIM(split_part(COALESCE(NULLIF(TRIM(main_centre), ''), NULLIF(TRIM("Main centre"), ''), centers, ''), ',', 1)), '') AS center_name
         FROM teachers
         WHERE NULLIF(TRIM(code), '') IS NOT NULL
           AND (
             LOWER(TRIM(code)) LIKE '%' || LOWER($1) || '%'
             OR LOWER(TRIM(COALESCE(NULLIF(full_name, ''), "Full name", ''))) LIKE '%' || LOWER($1) || '%'
             OR LOWER(TRIM(COALESCE(NULLIF(user_name, ''), "User name", ''))) LIKE '%' || LOWER($1) || '%'
           )
         ORDER BY LOWER(TRIM(code)), full_name
       ) matches
       ORDER BY
         CASE WHEN LOWER(code) = LOWER($1) THEN 0 ELSE 1 END,
         CASE WHEN LOWER(code) LIKE LOWER($1) || '%' THEN 0 ELSE 1 END,
         full_name
       LIMIT 12`,
      [query],
    )
    return NextResponse.json({ success: true, teachers: result.rows })
  } catch (error) {
    console.error('[salary-deals/teachers][GET]', error)
    return NextResponse.json({ success: false, error: 'Không thể tra cứu giáo viên.' }, { status: 500 })
  }
}
