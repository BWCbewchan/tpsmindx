import { resolveAppUserAccessForEmail } from '@/lib/app-user-access'
import { getAccessibleCenters } from '@/lib/center-access'

const REVIEW_ROLE_CODES = new Set(['TC', 'TE', 'TEGL', 'TEGL+', 'TM', 'RL', 'CL', 'AL'])
// Payroll files can use different centre codes from the TPS centres catalogue.
const CENTRE_IMPORT_ALIASES: Record<string, string[]> = {
  'HN-OP': ['Oceanpark1'],
  '25LB': ['HN-VHRS', 'HN-VHSR'],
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
  if (!access.found || !access.isActive || !access.userRoles.some(code => REVIEW_ROLE_CODES.has(code.toUpperCase()))) {
    return { canReview: false, canManageSchedule: false, canViewAll: false, centreNames: [] }
  }

  const centers = await getAccessibleCenters(email)
  const names = centers.flatMap(center => [
    center.short_code,
    center.full_name,
    ...(CENTRE_IMPORT_ALIASES[center.short_code ?? ''] ?? []),
  ])
  const centreNames = [...new Set(names.filter((name): name is string => Boolean(name?.trim())).map(name => name.trim().toLowerCase()))]
  return { canReview: centreNames.length > 0, canManageSchedule: false, canViewAll: false, centreNames }
}
