import { resolveAppUserAccessForEmail } from '@/lib/app-user-access'
import pool from '@/lib/db'

// Keep only historical payroll aliases that are not LMS centre shortNames.
const CENTRE_IMPORT_ALIASES: Record<string, string[]> = {
  // The November 2026 export uses this numeric code for classes named 3T2-* (314/314 class rows).
  '6183/2': ['1564367'],
  'HN-VHRS': ['HN-VHSR'],
}

export type CheckCongReviewScope = {
  canReview: boolean
  canManageSchedule: boolean
  canViewAll: boolean
  centreNames: string[]
}

export async function getCheckCongReviewScope(email: string, role: string): Promise<CheckCongReviewScope> {
  if (role === 'super_admin' || role === 'admin') {
    return { canReview: true, canManageSchedule: true, canViewAll: true, centreNames: [] }
  }

  const access = await resolveAppUserAccessForEmail(email)
  if (!access.found || !access.isActive) {
    return { canReview: false, canManageSchedule: false, canViewAll: false, centreNames: [] }
  }

  const result = await pool.query<{ short_code: string }>(
    `SELECT c.short_code
     FROM check_cong_active_center_reviewers r
     JOIN centers c ON c.id = r.center_id
     WHERE r.email = $1`,
    [email.trim().toLowerCase()],
  )
  const centers = result.rows
  const names = centers.flatMap(center => [
    center.short_code,
    ...(CENTRE_IMPORT_ALIASES[center.short_code ?? ''] ?? []),
  ])
  const centreNames = [...new Set(names.filter((name): name is string => Boolean(name?.trim())).map(name => name.trim().toLowerCase()))]
  return { canReview: centreNames.length > 0, canManageSchedule: false, canViewAll: false, centreNames }
}
