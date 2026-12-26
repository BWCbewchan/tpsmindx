import { getAccessibleCenters } from '@/lib/center-access'
import { filterManagementPermissions } from '@/lib/admin-permission-routes'
import pool from '@/lib/db'
import {
  canAccessTeacherAvailabilityManagement,
  hasSpckManagementRole,
  newCandidatePermissions,
  TEACHER_AVAILABILITY_MANAGEMENT_PATH,
} from '@/lib/menu-permissions'
import { getOrSetRequestCache } from '@/lib/request-cache'
import { TEACHING_SCHEDULE_ALLOWED_ROLE_CODES } from '@/lib/teaching-schedule'
import {
  LECTURE_REVIEW_ALLOWED_ROLE_CODES,
  LECTURE_REVIEW_ROUTES,
} from '@/lib/lecture-review-applications'

export type AppUserAccess = {
  found: boolean
  /** Không thể đọc quyền do lỗi DB tạm thời; không được hiểu là tài khoản không tồn tại. */
  unavailable?: boolean
  /** Email chuẩn hóa (lower case). */
  email: string
  role: string
  isAdmin: boolean
  permissions: string[]
  userRoles: string[]
  isAppUser: boolean
  isActive: boolean
  canReviewCheckCong: boolean
  /** Centers assigned to this manager/admin */
  assignedCenters: Array<{
    id: number
    full_name: string
    short_code: string | null
    email?: string | null
  }>
}

/**
 * Quyền thực tế từ DB — dùng cho đăng nhập và check-admin (không tin client).
 */
export async function resolveAppUserAccessForEmail(
  rawEmail: string,
): Promise<AppUserAccess> {
  const normalized = rawEmail.trim().toLowerCase()
  // Cache per-request: tránh gọi DB nhiều lần với cùng 1 email trong 1 request
  return getOrSetRequestCache(`app-user-access:${normalized}`, () => resolveWithProcessCache(normalized))
}

/**
 * Cache quyền ngắn hạn trong tiến trình (dùng chung giữa các request trên cùng instance).
 * Mỗi API có xác thực đều cần quyền (~5 truy vấn DB tuần tự) → khi đông người dùng,
 * cache vài giây giảm mạnh tải Postgres. Gộp request đồng thời cùng email (in-flight dedupe).
 * Thay đổi quyền có hiệu lực tối đa sau APP_ACCESS_CACHE_TTL_MS (mặc định 15s);
 * các API quản trị quyền gọi clearAppUserAccessCache() để áp dụng ngay trên instance đó.
 */
const ACCESS_CACHE_TTL_MS = Math.max(
  0,
  Number.parseInt(process.env.APP_ACCESS_CACHE_TTL_MS || '15000', 10) || 0,
)
const ACCESS_CACHE_MAX_ENTRIES = 5000
const accessCache = new Map<string, { value: AppUserAccess; expiresAt: number }>()
const accessInFlight = new Map<string, Promise<AppUserAccess>>()
const failedResults = new WeakSet<AppUserAccess>()
let accessCacheGeneration = 0

export function clearAppUserAccessCache(email?: string): void {
  accessCacheGeneration += 1
  if (email) {
    const key = email.trim().toLowerCase()
    accessCache.delete(key)
    accessInFlight.delete(key)
    return
  }
  accessCache.clear()
  accessInFlight.clear()
}

function resolveWithProcessCache(normalized: string): Promise<AppUserAccess> {
  if (ACCESS_CACHE_TTL_MS <= 0) return _resolveAppUserAccess(normalized)

  const now = Date.now()
  const cached = accessCache.get(normalized)
  if (cached && cached.expiresAt > now) return Promise.resolve(cached.value)

  const pending = accessInFlight.get(normalized)
  if (pending) return pending

  const generation = accessCacheGeneration
  const promise = _resolveAppUserAccess(normalized)
    .then((value) => {
      // Không cache kết quả lỗi DB, và bỏ qua nếu cache vừa bị xóa trong lúc chờ.
      if (!failedResults.has(value) && generation === accessCacheGeneration) {
        if (accessCache.size >= ACCESS_CACHE_MAX_ENTRIES) {
          const oldestKey = accessCache.keys().next().value
          if (oldestKey !== undefined) accessCache.delete(oldestKey)
        }
        accessCache.set(normalized, { value, expiresAt: Date.now() + ACCESS_CACHE_TTL_MS })
      }
      return value
    })
    .finally(() => {
      if (accessInFlight.get(normalized) === promise) accessInFlight.delete(normalized)
    })
  accessInFlight.set(normalized, promise)
  return promise
}

async function _resolveAppUserAccess(normalized: string): Promise<AppUserAccess> {
  try {
    const dbResult = await pool.query(
      'SELECT id, role, is_active, auth_type FROM app_users WHERE email = $1',
      [normalized],
    )

    if (dbResult.rows.length === 0) {
      const leaderResult = await pool.query(
        'SELECT status, role_code FROM teaching_leaders WHERE LOWER(TRIM(email)) = $1 LIMIT 1',
        [normalized],
      )

      if (leaderResult.rows.length > 0) {
        const leaderRow = leaderResult.rows[0] as {
          status?: string
          role_code?: string
        }
        const isActive = leaderRow.status !== 'Deactive'
        const roleCode = String(leaderRow.role_code || '').toUpperCase()
        const canRegisterTeachingSchedule = (
          TEACHING_SCHEDULE_ALLOWED_ROLE_CODES as readonly string[]
        ).includes(roleCode)
        const canUseLectureReview = (
          LECTURE_REVIEW_ALLOWED_ROLE_CODES as readonly string[]
        ).includes(roleCode)
        const canViewTeacherAvailability = canAccessTeacherAvailabilityManagement({
          role: 'manager',
          userRoles: roleCode ? [roleCode] : [],
          isActive,
        })
        const leaderPermissions = [
          ...(canRegisterTeachingSchedule ? ['/admin/schedule'] : []),
          ...(canViewTeacherAvailability ? [TEACHER_AVAILABILITY_MANAGEMENT_PATH] : []),
          ...(canUseLectureReview ? LECTURE_REVIEW_ROUTES : []),
        ]
        return {
          found: true,
          email: normalized,
          role: 'manager',
          isAdmin: isActive,
          permissions: isActive ? Array.from(leaderPermissions) : [],
          userRoles: roleCode ? [roleCode] : [],
          isAppUser: false,
          isActive,
          canReviewCheckCong: false,
          assignedCenters: await getAccessibleCenters(normalized),
        }
      }

      return {
        found: false,
        email: normalized,
        role: 'teacher',
        isAdmin: false,
        permissions: [],
        userRoles: [],
        isAppUser: false,
        isActive: true,
        canReviewCheckCong: false,
        assignedCenters: [],
      }
    }

    const appUser = dbResult.rows[0] as {
      id: number
      role: string
      is_active: boolean
      auth_type: string
    }

    const assignedCenters = await getAccessibleCenters(normalized)

    const directPerms = await pool.query(
      'SELECT route_path FROM app_permissions WHERE user_id = $1 AND can_access = true',
      [appUser.id],
    )

    const rolePerms = await pool.query(
      `
      SELECT DISTINCT rp.route_path
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_code = ur.role_code
      WHERE ur.user_id = $1
    `,
      [appUser.id],
    )

    const userRoles = await pool.query(
      'SELECT role_code FROM user_roles WHERE user_id = $1',
      [appUser.id],
    )

    const roleCodes: string[] = userRoles.rows.map((r: { role_code: string }) =>
      (r.role_code || '').toUpperCase(),
    )
    const canManageSpckByRole = hasSpckManagementRole({
      role: appUser.role,
      userRoles: roleCodes,
      isActive: appUser.is_active,
    })
    const allPerms = new Set<string>()
    directPerms.rows.forEach((r: { route_path: string }) =>
      allPerms.add(r.route_path),
    )
    rolePerms.rows.forEach((r: { route_path: string }) => {
      if (r.route_path === '/admin/kiem-soat-spck' && !canManageSpckByRole) {
        return
      }
      allPerms.add(r.route_path)
    })

    const recruitmentAccess = newCandidatePermissions({ role: appUser.role, userRoles: roleCodes, isActive: appUser.is_active })
    if (recruitmentAccess.allowed) allPerms.add('/admin/hr-new-candidates')
    if (
      canAccessTeacherAvailabilityManagement({
        role: appUser.role,
        userRoles: roleCodes,
        isActive: appUser.is_active,
      })
    ) {
      allPerms.add(TEACHER_AVAILABILITY_MANAGEMENT_PATH)
    } else {
      allPerms.delete(TEACHER_AVAILABILITY_MANAGEMENT_PATH)
    }
    const permissions = filterManagementPermissions(Array.from(allPerms))
    const hasTrainingInputRole = roleCodes.some(
      (code) => code === 'HR' || code === 'TE' || code === 'TF',
    )
    const hasManagementRole = roleCodes.some(
      (code) => [
        'HR',
        'TE',
        'TF',
        'LEADER',
        'TC',
        'TEGL',
        'TEGL+',
        'TM',
        'MANAGER',
        'ADMIN',
        'SUPER_ADMIN',
      ].includes(code),
    )
    const hasAdminPerms = permissions.some((p) => p.startsWith('/admin'))
    const effectiveRole =
      assignedCenters.length > 0 &&
      !['super_admin', 'admin', 'manager'].includes(appUser.role)
        ? 'manager'
        : appUser.role
    const isAdmin =
      appUser.is_active &&
      (['super_admin', 'admin', 'manager'].includes(effectiveRole) ||
        hasAdminPerms ||
        hasManagementRole ||
        hasTrainingInputRole)

    let canReviewCheckCong = Boolean(appUser.is_active) &&
      (effectiveRole === 'super_admin' || effectiveRole === 'admin')
    if (!canReviewCheckCong && appUser.is_active && effectiveRole === 'manager') {
      try {
        const reviewAssignment = await pool.query(
          `SELECT 1 FROM check_cong_active_center_reviewers WHERE email = $1 LIMIT 1`,
          [normalized],
        )
        canReviewCheckCong = (reviewAssignment.rowCount ?? 0) > 0
      } catch (error) {
        // During first startup the assignment migration may still be running.
        if ((error as { code?: string }).code !== '42P01') throw error
      }
    }

    return {
      found: true,
      email: normalized,
      role: effectiveRole,
      isAdmin,
      permissions,
      userRoles: [...new Set([
        ...userRoles.rows.map((r: { role_code: string }) => r.role_code),
        ...(recruitmentAccess.allowed ? [appUser.role] : []),
      ])],
      isAppUser: appUser.auth_type === 'app',
      isActive: Boolean(appUser.is_active),
      canReviewCheckCong,
      assignedCenters,
    }
  } catch (e) {
    console.error('resolveAppUserAccessForEmail:', e)
    const fallback: AppUserAccess = {
      found: false,
      unavailable: true,
      email: normalized,
      role: 'teacher',
      isAdmin: false,
      permissions: [],
      userRoles: [],
      isAppUser: false,
      isActive: true,
      canReviewCheckCong: false,
      assignedCenters: [],
    }
    failedResults.add(fallback)
    return fallback
  }
}
