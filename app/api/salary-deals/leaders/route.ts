import { requireBearerSession } from '@/lib/datasource-api-auth'
import { checkHrefPermission } from '@/lib/menu-permissions'
import pool from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'

const LEADER_ROLES = ['CL', 'AL', 'RL', 'TC', 'TE']

export async function GET(request: NextRequest) {
  const auth = await requireBearerSession(request)
  if (!auth.ok) return auth.response
  if (!checkHrefPermission('/admin/tao-deal-luong', auth.resolvedAccess)) {
    return NextResponse.json({ success: false, error: 'Bạn chưa được cấp quyền đăng ký.' }, { status: 403 })
  }

  try {
    const [leadersResult, appUsersResult] = await Promise.all([
      pool.query(
        `SELECT DISTINCT ON (LOWER(TRIM(email)))
           LOWER(TRIM(email)) AS email, full_name, role_code, area
         FROM teaching_leaders
         WHERE role_code = ANY($1::text[])
           AND status = 'Active' AND NULLIF(TRIM(email), '') IS NOT NULL
         ORDER BY LOWER(TRIM(email)), full_name`,
        [LEADER_ROLES],
      ),
      pool.query(
        `SELECT DISTINCT ON (LOWER(TRIM(u.email)))
           LOWER(TRIM(u.email)) AS email,
           COALESCE(NULLIF(TRIM(u.display_name), ''), TRIM(u.email)) AS full_name,
           UPPER(TRIM(ur.role_code)) AS role_code,
           (
             SELECT c.region
             FROM manager_centers mc
             JOIN centers c ON c.id = mc.center_id
             WHERE mc.user_id = u.id AND NULLIF(TRIM(c.region), '') IS NOT NULL
             ORDER BY c.full_name
             LIMIT 1
           ) AS area
         FROM app_users u
         JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.is_active = true
           AND UPPER(TRIM(ur.role_code)) = ANY($1::text[])
           AND NULLIF(TRIM(u.email), '') IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM teaching_leaders tl
             WHERE LOWER(TRIM(tl.email)) = LOWER(TRIM(u.email))
               AND tl.role_code = ANY($1::text[])
               AND tl.status = 'Active'
           )
         ORDER BY LOWER(TRIM(u.email)), ARRAY_POSITION($1::text[], UPPER(TRIM(ur.role_code)))`,
        [LEADER_ROLES],
      ),
    ])

    const leaders = [...leadersResult.rows, ...appUsersResult.rows].sort((a, b) =>
      String(a.full_name).localeCompare(String(b.full_name), 'vi'),
    )
    return NextResponse.json({ success: true, leaders })
  } catch (error) {
    console.error('[salary-deals/leaders][GET]', error)
    return NextResponse.json({ success: false, error: 'Không thể tải danh sách quản lý.' }, { status: 500 })
  }
}
