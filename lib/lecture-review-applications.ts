import pool from '@/lib/db'
import {
  canAccessLectureReviewApplication,
  canDeleteLectureReviewApplication,
  getLectureReviewVisibilityScope,
  type LectureReviewVisibilityScope,
} from '@/lib/lecture-review-visibility'

export {
  canAccessLectureReviewApplication,
  canDeleteLectureReviewApplication,
  getLectureReviewVisibilityScope,
  type LectureReviewVisibilityScope,
}

export const LECTURE_REVIEW_ALLOWED_ROLE_CODES = [
  'CL',
  'AL',
  'RL',
  'TE',
  'TEGL',
  'TEGL+',
  'LEADER',
] as const

export const LECTURE_REVIEW_MANAGER_ROLE_CODES = [
  'CL',
  'RL',
  'AL',
  'TE',
  'TC',
  'TEGL',
  'TEGL+',
  'TM',
] as const

export const LECTURE_REVIEW_DELETE_ROLE_CODES = [
  'SUPER_ADMIN',
  'TEGL',
  'TEGL+',
  'TM',
  'TOM',
] as const

export const LECTURE_REVIEW_LEGACY_LEADERS = [
  {
    code: 'legacy-huynh-minh-nhut',
    full_name: 'Huỳnh Minh Nhựt',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-trinh-hung-thinh',
    full_name: 'Trịnh Hưng Thịnh',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-ho-xuan-hoan',
    full_name: 'Hồ Xuân Hoàn',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-vu-trung-duc',
    full_name: 'Vũ Trung Đức',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-tran-thi-minh-anh',
    full_name: 'Trần Thị Minh Anh',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-nguyen-vu-ngoc-phuong',
    full_name: 'Nguyễn Vũ Ngọc Phương',
    role_code: 'LEGACY',
    email: null,
  },
  {
    code: 'legacy-vu-nam-dan',
    full_name: 'Vũ Nam Đàn',
    role_code: 'LEGACY',
    email: null,
  },
] as const

export const LECTURE_REVIEW_ROUTES = [
  '/admin/dang-ky-duyet-giang',
  '/admin/quan-ly-dang-ky-duyet-giang',
] as const

export const LECTURE_REVIEW_REVIEWERS = [
  'Thầy Hoàng Việt Hùng',
  'Thầy Cao Quang Sơn',
  'Thầy Trần Văn Nghĩa',
  'Thầy Phạm Tiến Thịnh',
] as const

export const LECTURE_REVIEW_REVIEWER_BY_EMAIL: Record<string, string> = {
  'hunghv@mindx.com.vn': 'Thầy Hoàng Việt Hùng',
  'soncq@mindx.com.vn': 'Thầy Cao Quang Sơn',
  'nghiatv@mindx.com.vn': 'Thầy Trần Văn Nghĩa',
  'thinhpt@mindx.com.vn': 'Thầy Phạm Tiến Thịnh',
}

export const LECTURE_REVIEW_BLOCKS = [
  'coding',
  'art',
  'robotics',
  'age_4_plus',
] as const

export type LectureReviewAccess = {
  allowed: boolean
  appUserId: number | null
  email: string
  displayName: string
  leaderCode: string | null
  roleCodes: string[]
  isSystemAdmin: boolean
  isSuperAdmin: boolean
  assignedReviewer: string | null
  canDelete: boolean
}

export function resolveReviewerForUser(
  rawEmail: string,
  displayName?: string | null,
): string | null {
  const email = rawEmail.trim().toLowerCase()
  if (LECTURE_REVIEW_REVIEWER_BY_EMAIL[email]) {
    return LECTURE_REVIEW_REVIEWER_BY_EMAIL[email]
  }
  if (displayName) {
    const normName = displayName.toLowerCase().trim()
    for (const reviewer of LECTURE_REVIEW_REVIEWERS) {
      const cleanRev = reviewer.toLowerCase().replace(/^(thầy|cô)\s+/, '').trim()
      if (normName.includes(cleanRev) || cleanRev.includes(normName)) {
        return reviewer
      }
    }
  }
  return null
}

function normalizeRoleCode(value: unknown): string {
  return String(value || '').trim().toUpperCase()
}

export async function resolveLectureReviewAccess(
  rawEmail: string,
): Promise<LectureReviewAccess> {
  const email = rawEmail.trim().toLowerCase()
  const [appUserResult, leaderResult] = await Promise.all([
    pool.query(
      `SELECT
         u.id,
         u.display_name,
         u.role,
         u.is_active,
         COALESCE(
           ARRAY_AGG(DISTINCT ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL),
           ARRAY[]::varchar[]
         ) AS role_codes
       FROM app_users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       WHERE LOWER(TRIM(u.email)) = $1
       GROUP BY u.id
       LIMIT 1`,
      [email],
    ),
    pool.query(
      `SELECT code, full_name, role_code, status
       FROM teaching_leaders
       WHERE LOWER(TRIM(email)) = $1
          OR EXISTS (
            SELECT 1 FROM teachers t
            WHERE (
              LOWER(TRIM(COALESCE(t.work_email, ''))) = $1
              OR LOWER(TRIM(COALESCE(t."Work email", ''))) = $1
            )
              AND LOWER(TRIM(t.code)) = LOWER(TRIM(teaching_leaders.code))
          )
       ORDER BY
         CASE WHEN LOWER(TRIM(COALESCE(email, ''))) = $1 THEN 0 ELSE 1 END,
         CASE WHEN UPPER(TRIM(COALESCE(status, ''))) <> 'DEACTIVE' THEN 0 ELSE 1 END
       LIMIT 1`,
      [email],
    ),
  ])

  const appUser = appUserResult.rows[0] as
    | {
        id: number
        display_name: string | null
        role: string | null
        is_active: boolean
        role_codes: string[] | null
      }
    | undefined
  const leader = leaderResult.rows[0] as
    | {
        code: string | null
        full_name: string | null
        role_code: string | null
        status: string | null
      }
    | undefined

  const userSystemRole = normalizeRoleCode(appUser?.role)
  const roleCodes = Array.from(
    new Set([
      ...((appUser?.role_codes || []).map(normalizeRoleCode)),
      normalizeRoleCode(leader?.role_code),
      userSystemRole,
    ].filter(Boolean)),
  )
  const systemRole = String(appUser?.role || '').trim().toLowerCase()
  const appUserActive = appUser ? appUser.is_active !== false : true
  const leaderActive = leader
    ? normalizeRoleCode(leader.status) !== 'DEACTIVE'
    : true
  const hasAllowedRole = roleCodes.some((code) =>
    (LECTURE_REVIEW_ALLOWED_ROLE_CODES as readonly string[]).includes(code),
  )
  const isSystemAdmin = ['super_admin', 'admin', 'manager'].includes(systemRole)
  const isSuperAdmin = systemRole === 'super_admin'
  const displayName =
    String(appUser?.display_name || leader?.full_name || email).trim() || email
  const assignedReviewer = resolveReviewerForUser(email, displayName)

  // Chỉ cho phép Super Admin và cấp từ TEGL trở lên (TEGL, TEGL+, TM, TOM) có quyền xóa
  const canDelete =
    isSuperAdmin ||
    roleCodes.some((code) =>
      (LECTURE_REVIEW_DELETE_ROLE_CODES as readonly string[]).includes(
        String(code).trim().toUpperCase(),
      ),
    )

  const leaderCode = leader?.code ? String(leader.code).trim() || null : null

  return {
    allowed: appUserActive && leaderActive && (isSystemAdmin || hasAllowedRole || Boolean(assignedReviewer)),
    appUserId: appUser?.id ?? null,
    email,
    displayName,
    leaderCode,
    roleCodes,
    isSystemAdmin,
    isSuperAdmin,
    assignedReviewer,
    canDelete,
  }
}

export function isLectureReviewReviewer(
  value: string,
): value is (typeof LECTURE_REVIEW_REVIEWERS)[number] {
  return (LECTURE_REVIEW_REVIEWERS as readonly string[]).includes(value)
}

export function isLectureReviewBlock(
  value: string,
): value is (typeof LECTURE_REVIEW_BLOCKS)[number] {
  return (LECTURE_REVIEW_BLOCKS as readonly string[]).includes(value)
}

export function findLegacyLectureReviewLeader(code: string) {
  return LECTURE_REVIEW_LEGACY_LEADERS.find((leader) => leader.code === code)
}
