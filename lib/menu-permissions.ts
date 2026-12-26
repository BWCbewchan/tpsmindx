import { filterManagementPermissions, normalizeRoutePath } from '@/lib/admin-permission-routes'
import {
  canAccessLectureReviewCalendar,
  isLectureReviewCalendarPath,
  LECTURE_REVIEW_CALENDAR_PATH,
} from '@/lib/lecture-review-calendar-access'
import {
  HC_TEACHER_PORTFOLIO_PATH,
  HC_TEACHING_SCHEDULE_PATH,
  isHcAccountEmail,
  isHcOperationsUser,
  isHcTeachingSchedulePath,
} from '@/lib/hc-operations-access'

export function normalizeRoleToken(value?: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

function hasExplicitGrant(user: any, path: string): boolean {
  if (!user || user.isActive === false) return false
  if (normalizeRoleToken(user.role) === 'super_admin') return true
  return filterManagementPermissions(user.permissions || []).some(
    (grant) => grant.split(/[?#]/)[0].replace(/\/+$/, '') === path,
  )
}

const SPCK_MANAGEMENT_ROLE_CODES = new Set([
  'tegl',
  'tegl+',
  'tm',
  'ad',
  'admin',
])

const FACILITY_EVALUATION_MANAGEMENT_ROLE_CODES = new Set([
  'tegl',
  'tegl+',
  'tm',
  'k12',
  'ad',
  'admin',
  'super_admin',
])

export const TEACHER_AVAILABILITY_MANAGEMENT_PATH = '/admin/page4/quan-ly-lich-lam-viec'

const TEACHER_AVAILABILITY_ALLOWED_ROLE_CODES = new Set([
  'te',
  'tc',
  'super_admin',
])

export function canAccessTeacherAvailabilityManagement(user: any): boolean {
  if (!user || user.isActive === false || isCandidateIdentity(user)) return false
  if (normalizeRoleToken(user.role) === 'super_admin') return true
  return Array.from(getUserRoleTokens(user)).some((roleCode) =>
    TEACHER_AVAILABILITY_ALLOWED_ROLE_CODES.has(roleCode),
  )
}

export function hasFacilityEvaluationManagementRole(user: any): boolean {
  if (!user || user.isActive === false) return false
  return Array.from(getUserRoleTokens(user)).some((roleCode) =>
    FACILITY_EVALUATION_MANAGEMENT_ROLE_CODES.has(roleCode),
  )
}

function getUserRoleTokens(user: any): Set<string> {
  const tokens = new Set<string>()
  const addRole = (value: unknown) => {
    if (typeof value === 'string') {
      const normalized = normalizeRoleToken(value)
      if (normalized) tokens.add(normalized)
      return
    }
    if (value && typeof value === 'object') {
      const roleCode = (value as { role_code?: unknown }).role_code
      if (typeof roleCode === 'string') {
        const normalized = normalizeRoleToken(roleCode)
        if (normalized) tokens.add(normalized)
      }
    }
  }

  addRole(user?.role)
  if (Array.isArray(user?.userRoles)) {
    user.userRoles.forEach(addRole)
  }
  return tokens
}

/** Shared by navigation, search, page controls and the recruitment API. */
export function newCandidatePermissions(user: any): { allowed: boolean; canManage: boolean } {
  if (!user || user.isActive === false || isCandidateIdentity(user)) return { allowed: false, canManage: false }
  const roles = getUserRoleTokens(user)
  const canManage = roles.has('super_admin') || roles.has('hr')
  const leader = ['te', 'cl', 'al', 'rl', 'leader', 'tegl', 'tegl+'].some(role => roles.has(role))
  return { allowed: canManage || leader, canManage }
}

export function hasSpckManagementRole(user: any): boolean {
  if (!user || user.isActive === false) return false
  if (normalizeRoleToken(user.role) === 'super_admin') return true
  return Array.from(getUserRoleTokens(user)).some((roleCode) =>
    SPCK_MANAGEMENT_ROLE_CODES.has(roleCode),
  )
}

// TEGL and higher teaching-management roles can manage SPCK by role.
// Other users need an explicit editor grant; a list-only Portfolio grant stays read-only.
export function isPortfolioEditorUser(user: any): boolean {
  return (
    hasSpckManagementRole(user) ||
    hasExplicitGrant(user, '/admin/kiem-soat-spck') ||
    hasExplicitGrant(user, '/admin/portfolio/builder')
  )
}

export function isPortfolioReadOnlyLeaderUser(user: any): boolean {
  return isPortfolioAllowedUser(user) && !isPortfolioEditorUser(user)
}

export function isPortfolioManagementRoutePath(path: string): boolean {
  const targetPath = path.split('?')[0]
  return targetPath === '/admin/portfolio' || targetPath === '/admin/portfolio/'
}

export function isPortfolioBuilderRoutePath(path: string): boolean {
  const targetPath = path.split('?')[0]
  return targetPath === '/admin/portfolio/builder' || targetPath.startsWith('/admin/portfolio/builder/')
}

export function isSpckSubmissionRoutePath(path: string): boolean {
  const targetPath = path.split('?')[0]
  return (
    targetPath === '/admin/kiem-soat-spck' ||
    targetPath.startsWith('/admin/kiem-soat-spck/')
  )
}

export function isPortfolioRoutePath(path: string): boolean {
  const targetPath = path.split('?')[0]
  return (
    isSpckSubmissionRoutePath(targetPath) ||
    isPortfolioManagementRoutePath(targetPath) ||
    isPortfolioBuilderRoutePath(targetPath)
  )
}

export function isPortfolioAllowedUser(user: any): boolean {
  return hasExplicitGrant(user, '/admin/portfolio') || isPortfolioEditorUser(user)
}

export function canAccessPortfolioPath(user: any, path: string): boolean {
  if (isPortfolioManagementRoutePath(path)) {
    return hasExplicitGrant(user, '/admin/portfolio')
  }
  if (isPortfolioBuilderRoutePath(path) || isSpckSubmissionRoutePath(path)) {
    return isPortfolioEditorUser(user)
  }
  return false
}

export const K12_LEADER_USER_PATH = '/user/quy-trinh-quy-dinh-leader'
export const K12_LEADER_ADMIN_PATH = '/admin/quy-trinh-quy-dinh-leader'
export const K12_LEADER_MANAGE_PATH = '/admin/quy-trinh-quy-dinh-leader/manage'

const K12_LEADER_VIEW_ROLE_CODES = new Set([
  'leader',
  'lead',
  'te',
  'tc',
  'tegl',
  'tegl+',
  'tm',
  'cl',
  'rl',
  'al',
  'ad',
  'ho',
  'manager',
  'admin',
  'super_admin',
])

function isCandidateIdentity(user: any): boolean {
  const email = String(user?.email || '').trim().toLowerCase()
  return (
    normalizeRoleToken(user?.role) === 'candidate' ||
    /^candidate-\d+@candidate\.local$/i.test(email)
  )
}

export function isK12LeaderUserPath(path: string): boolean {
  const normalized = normalizeRoutePath(path.split('#')[0])
  return (
    normalized === K12_LEADER_USER_PATH ||
    normalized.startsWith(`${K12_LEADER_USER_PATH}/`)
  )
}

/**
 * Unified access policy for "Quy Trình, Quy Định - Leader/TE/TC"
 * on /admin/quy-trinh-quy-dinh-leader and /api/k12-leader-docs.
 * Regular teachers ("teacher" / user role) and candidates are denied.
 */
export function canAccessK12LeaderDocs(user: any): boolean {
  if (!user || user.isActive === false) return false
  if (isCandidateIdentity(user)) return false
  if (isHcAccountEmail(user.email)) {
    return (
      hasExplicitGrant(user, K12_LEADER_ADMIN_PATH) ||
      hasExplicitGrant(user, K12_LEADER_MANAGE_PATH)
    )
  }

  const primaryRole = normalizeRoleToken(user.role)
  if (['super_admin', 'admin', 'manager'].includes(primaryRole)) {
    return true
  }

  if (
    Array.from(getUserRoleTokens(user)).some((roleCode) =>
      K12_LEADER_VIEW_ROLE_CODES.has(roleCode),
    )
  ) {
    return true
  }

  return (
    hasExplicitGrant(user, K12_LEADER_ADMIN_PATH) ||
    hasExplicitGrant(user, K12_LEADER_MANAGE_PATH)
  )
}

const SALARY_REGISTRATION_PATH = '/admin/tao-deal-luong'
const SALARY_MANAGEMENT_PATH = '/admin/deal-luong'

/** Quyền duyệt phiếu lương & thưởng: chỉ grant trực tiếp màn quản lý, không suy ra từ quyền đăng ký. */
export function canReviewSalaryRequests(user: any): boolean {
  if (!user || user.isActive === false) return false
  return hasExplicitGrant(user, SALARY_MANAGEMENT_PATH)
}

/** One policy for navigation, page guards and server API checks.
 * A grant includes descendants, never ancestors or similarly named siblings.
 * Separately configured management/editor screens need their own grant.
 */
export function checkHrefPermission(href: string, user: any): boolean {
  if (!user || user.isActive === false) return false
  const path = normalizeRoutePath(href.split('#')[0])
  if (path === '/admin/hr-new-candidates' || path.startsWith('/admin/hr-new-candidates/')) {
    return newCandidatePermissions(user).allowed
  }
  if (
    path === TEACHER_AVAILABILITY_MANAGEMENT_PATH ||
    path.startsWith(`${TEACHER_AVAILABILITY_MANAGEMENT_PATH}/`)
  ) {
    return canAccessTeacherAvailabilityManagement(user)
  }
  if (isLectureReviewCalendarPath(path)) {
    return canAccessLectureReviewCalendar(user.email)
  }
  if (isHcTeachingSchedulePath(path)) {
    return isHcOperationsUser(user)
  }
  if (isK12LeaderUserPath(path)) {
    return false
  }
  if (path === '/user/dao-tao-dau-vao' || path.startsWith('/user/dao-tao-dau-vao/')) {
    return !isCandidateIdentity(user)
  }
  if (path === '/user' || path.startsWith('/user/') ||
      path === '/candidate-portal' || path.startsWith('/candidate-portal/')) return true
  if (normalizeRoleToken(user.role) === 'super_admin') return true
  if (path === '/admin/tao-deal-luong') {
    const leaderRoles = new Set(['cl', 'al', 'rl', 'tc', 'te'])
    return Array.from(getUserRoleTokens(user)).some((role) => leaderRoles.has(role)) && hasExplicitGrant(user, path)
  }
  if (path === SALARY_MANAGEMENT_PATH) {
    // Leader đăng ký được xem danh sách để theo dõi trạng thái; quyền duyệt vẫn cần grant riêng.
    return canReviewSalaryRequests(user) || checkHrefPermission(SALARY_REGISTRATION_PATH, user)
  }
  if (path === '/admin/check-cong') {
    return user.canReviewCheckCong === true
  }
  if (path === '/admin/system-metrics' || path.startsWith('/admin/system-metrics/')) return false
  if (path === '/admin/quan-ly-co-so' || path.startsWith('/admin/quan-ly-co-so/')) return false
  if (path === '/admin/profile') return Boolean(user.isAdmin)
  if (path === '/admin/hr-onboarding/exams') {
    return hasExplicitGrant(user, path) || hasExplicitGrant(user, '/admin/hr-candidates/input-training-tests')
  }
  if (
    path === '/admin/phieu-danh-gia-co-so' ||
    path.startsWith('/admin/phieu-danh-gia-co-so/')
  ) {
    return hasFacilityEvaluationManagementRole(user)
  }
  if (isPortfolioRoutePath(path)) return canAccessPortfolioPath(user, path)
  const separateScreens = ['/admin/page2/manage', '/admin/quy-trinh-quy-dinh-leader/manage']
  const separateScreen = separateScreens.find((route) => path === route || path.startsWith(`${route}/`))
  if (separateScreen) return hasExplicitGrant(user, separateScreen)
  if (path === K12_LEADER_ADMIN_PATH) {
    return canAccessK12LeaderDocs(user)
  }
  return filterManagementPermissions(user.permissions || []).some((permission) => {
    const grant = permission.split(/[?#]/)[0].replace(/\/+$/, '')
    return grant.startsWith('/admin/') && (path === grant || path.startsWith(`${grant}/`))
  })
}

function firstMenuDestination(items: any[]): string | undefined {
  for (const item of items) {
    if (item.href) return item.href
    const destination = firstMenuDestination(item.submenu || item.items || [])
    if (destination) return destination
  }
  return undefined
}

export function getFilteredAdminMenuItems(adminMenuItems: any[], user: any, _pathname = ''): any[] {
  if (!user) return []
  return adminMenuItems.flatMap((item) => {
    const childKey = Array.isArray(item.submenu) ? 'submenu' : Array.isArray(item.items) ? 'items' : null
    if (childKey) {
      const children = getFilteredAdminMenuItems(item[childKey], user)
      if (!children.length) return []
      // A visible group may only have child grants. Its heading must not link
      // to the denied parent; use the first permitted destination instead.
      const href = item.href && !checkHrefPermission(item.href, user)
        ? firstMenuDestination(children)
        : item.href
      return [{ ...item, ...(item.href ? { href } : {}), [childKey]: children }]
    }
    if (!item.href || !checkHrefPermission(item.href, user)) return []

    // The dedicated HC account has a deliberately compact navigation with
    // two groups. This only shapes the menu; server-side permission checks
    // remain authoritative for every route.
    if (isHcAccountEmail(user.email)) {
      const path = normalizeRoutePath(item.href.split('#')[0])
      const visibleHcPaths = new Set([
        LECTURE_REVIEW_CALENDAR_PATH,
        HC_TEACHING_SCHEDULE_PATH,
        HC_TEACHER_PORTFOLIO_PATH,
        '/admin/page2',
      ])
      return visibleHcPaths.has(path) ? [item] : []
    }

    return [item]
  })
}
