import { NextRequest, NextResponse } from 'next/server'
import { withApiProtection } from '@/lib/api-protection'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { formatGenDisplayLabel, parseGenName } from '@/lib/hr-gen-utils'
import { getOrCreateGenPublicLink, toggleGenPublicLink } from '@/lib/hr-public-training-schedule'

export const dynamic = 'force-dynamic'

const HR_PERMISSION_ROUTE = '/admin/hr-candidates'

function resolveOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.trim()
  if (proto && host) return `${proto}://${host}`
  return request.nextUrl.origin
}

async function validateHrAccess(requestEmail: string): Promise<{ ok: boolean; status: number; message?: string }> {
  const userResult = await pool.query(
    `SELECT id, role, is_active FROM app_users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [requestEmail],
  )
  if (userResult.rows.length === 0 || !userResult.rows[0].is_active) {
    return { ok: false, status: 403, message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.' }
  }
  const user = userResult.rows[0] as { id: number; role: string }
  const role = String(user.role || '').trim().toLowerCase()
  if (role === 'super_admin' || role === 'hr') return { ok: true, status: 200 }

  const rolesResult = await pool.query(`SELECT role_code FROM user_roles WHERE user_id = $1`, [user.id])
  const hasAllowedRole = rolesResult.rows.some((row: { role_code: string }) => {
    const code = String(row.role_code || '').trim().toUpperCase()
    return code === 'HR' || code === 'TE' || code === 'TF' || code === 'SUPER_ADMIN'
  })
  if (hasAllowedRole) return { ok: true, status: 200 }

  const permissionResult = await pool.query(
    `SELECT route_path FROM app_permissions WHERE user_id = $1 AND can_access = true
     UNION
     SELECT rp.route_path
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_code = ur.role_code
     WHERE ur.user_id = $1`,
    [user.id],
  )
  const hasAccess = permissionResult.rows.some((row: { route_path: string }) => {
    const routePath = String(row.route_path || '')
    return (
      routePath === HR_PERMISSION_ROUTE ||
      HR_PERMISSION_ROUTE.startsWith(`${routePath}/`) ||
      routePath.startsWith(`${HR_PERMISSION_ROUTE}/`)
    )
  })
  return hasAccess
    ? { ok: true, status: 200 }
    : { ok: false, status: 403, message: 'Bạn không có quyền xuất lịch training.' }
}

const handleGet = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response
    const access = await validateHrAccess(auth.sessionEmail)
    if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status })

    const origin = resolveOrigin(request)
    const result = await pool.query<{
      id: number
      gen_name: string
      candidate_count: number
      session_count: number
      first_session_date: string | null
      token: string | null
      link_active: boolean | null
      link_updated_at: string | null
    }>(
      `SELECT
         g.id,
         g.gen_name,
         COALESCE(c.candidate_count, 0)::int AS candidate_count,
         COALESCE(s.session_count, 0)::int AS session_count,
         s.first_session_date,
         l.token,
         l.is_active AS link_active,
         l.updated_at AS link_updated_at
       FROM hr_gen_catalog g
       LEFT JOIN (
         SELECT COALESCE(current_gen_id, gen_id) AS gid, COUNT(*)::int AS candidate_count
         FROM hr_candidates
         WHERE is_deleted = false AND COALESCE(current_gen_id, gen_id) IS NOT NULL
         GROUP BY COALESCE(current_gen_id, gen_id)
       ) c ON c.gid = g.id
       LEFT JOIN (
         SELECT gen_id, COUNT(*)::int AS session_count, to_char(MIN(session_date), 'YYYY-MM-DD') AS first_session_date
         FROM hr_training_sessions
         WHERE COALESCE(status, 'scheduled') NOT IN ('cancelled', 'canceled')
         GROUP BY gen_id
       ) s ON s.gen_id = g.id
       LEFT JOIN hr_gen_public_links l ON l.gen_id = g.id
       WHERE g.is_active = true
       ORDER BY g.id DESC`,
    )

    const gens = result.rows.map(row => {
      const parsed = parseGenName(row.gen_name)
      const path = row.token ? `/public/lich-training/${row.token}` : null
      return {
        id: row.id,
        rawName: row.gen_name,
        label: formatGenDisplayLabel(row.gen_name),
        type: parsed.type,
        number: parsed.number,
        candidateCount: row.candidate_count,
        sessionCount: row.session_count,
        firstSessionDate: row.first_session_date,
        publicLink: row.token
          ? {
              token: row.token,
              isActive: Boolean(row.link_active),
              path: path!,
              url: `${origin}${path}`,
              updatedAt: row.link_updated_at,
            }
          : null,
      }
    })

    return NextResponse.json({ success: true, gens }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[hr/training-schedules/public-link GET]', error)
    return NextResponse.json({ error: 'Không thể tải danh sách link công khai.' }, { status: 500 })
  }
}

const handlePost = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response
    const access = await validateHrAccess(auth.sessionEmail)
    if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status })

    const body = await request.json().catch(() => ({}))
    const genId = Number(body.genId)
    const action = typeof body.action === 'string' ? body.action : 'create'

    if (!Number.isSafeInteger(genId) || genId <= 0) {
      return NextResponse.json({ error: 'Vui lòng chọn GEN hợp lệ để xuất lịch.' }, { status: 400 })
    }

    const origin = resolveOrigin(request)

    if (action === 'disable' || action === 'enable') {
      const updated = await toggleGenPublicLink(genId, action === 'enable', auth.sessionEmail)
      if (!updated) {
        return NextResponse.json({ error: 'GEN này chưa có link công khai.' }, { status: 404 })
      }
      const path = `/public/lich-training/${updated.token}`
      return NextResponse.json({
        success: true,
        link: {
          genId: updated.gen_id,
          token: updated.token,
          isActive: updated.is_active,
          path,
          url: `${origin}${path}`,
          updatedAt: updated.updated_at,
        },
      })
    }

    if (action !== 'create' && action !== 'rotate') {
      return NextResponse.json({ error: 'Thao tác không hợp lệ.' }, { status: 400 })
    }

    const link = await getOrCreateGenPublicLink(genId, auth.sessionEmail, action === 'rotate')
    if (!link) {
      return NextResponse.json({ error: 'GEN không tồn tại hoặc đã ngừng hoạt động.' }, { status: 404 })
    }

    const path = `/public/lich-training/${link.token}`
    return NextResponse.json({
      success: true,
      link: {
        genId: link.gen_id,
        genName: link.genName,
        genLabel: link.genLabel,
        token: link.token,
        isActive: link.is_active,
        path,
        url: `${origin}${path}`,
        updatedAt: link.updated_at,
      },
    })
  } catch (error) {
    console.error('[hr/training-schedules/public-link POST]', error)
    return NextResponse.json({ error: 'Không thể tạo link công khai lúc này.' }, { status: 500 })
  }
}

export const GET = withApiProtection(handleGet)
export const POST = withApiProtection(handlePost)
