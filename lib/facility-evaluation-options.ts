import { FACILITY_EVALUATION_LEADER_ROLE_CODES } from '@/lib/facility-evaluation'
import pool from '@/lib/db'

export type FacilityEvaluationCenterRow = {
  id: number
  full_name: string
  short_code: string | null
  display_name?: string | null
  region: string | null
}

export type FacilityEvaluationLeaderOption = {
  id: string
  centerId: number
  centerName: string
  centerShortCode: string | null
  centerRegion: string | null
  code: string
  fullName: string
  email: string | null
  roleCode: string
  roleName: string
  areas: string[]
}

type DirectLeaderRow = {
  user_id: number
  email: string | null
  display_name: string | null
  username: string | null
  role_code: string
  role_name: string | null
  center_id: number
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim()
}

export async function queryFacilityEvaluationLeaders(
  centers: FacilityEvaluationCenterRow[],
): Promise<FacilityEvaluationLeaderOption[]> {
  if (centers.length === 0) return []

  const centerIds = centers.map((center) => Number(center.id)).filter(Number.isInteger)
  const directResult = await pool.query(
    `
    SELECT
      u.id AS user_id,
      u.email,
      u.display_name,
      u.username,
      UPPER(ur.role_code::text) AS role_code,
      r.role_name,
      mc.center_id
    FROM app_users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN manager_centers mc ON mc.user_id = u.id
    LEFT JOIN roles r ON UPPER(r.role_code) = UPPER(ur.role_code::text)
    WHERE u.is_active = true
      AND UPPER(ur.role_code::text) = ANY($1::text[])
      AND mc.center_id = ANY($2::int[])
    ORDER BY ur.role_code, u.display_name, u.email
    `,
    [FACILITY_EVALUATION_LEADER_ROLE_CODES, centerIds],
  )

  const directRows = directResult.rows as DirectLeaderRow[]

  const centerById = new Map(centers.map((center) => [Number(center.id), center]))
  const roleOrder = new Map<string, number>(
    FACILITY_EVALUATION_LEADER_ROLE_CODES.map((roleCode, index) => [roleCode, index]),
  )
  const leaders: FacilityEvaluationLeaderOption[] = []
  const seen = new Set<string>()

  directRows.forEach((row) => {
    const center = centerById.get(Number(row.center_id))
    if (!center) return

    const roleCode = normalizeText(row.role_code).toUpperCase()
    const email = normalizeText(row.email) || null
    const code =
      normalizeText(row.username) ||
      (email ? email.split('@')[0] : '') ||
      `tps-${row.user_id}`
    const key = `${center.id}:${roleCode}:${row.user_id}`
    if (seen.has(key)) return
    seen.add(key)
    leaders.push({
      id: `leader:tps:${row.user_id}:${roleCode}:${center.id}`,
      centerId: Number(center.id),
      centerName: center.full_name,
      centerShortCode: center.short_code,
      centerRegion: center.region,
      code,
      fullName: normalizeText(row.display_name) || email || code,
      email,
      roleCode,
      roleName: normalizeText(row.role_name) || roleCode,
      areas: center.region ? [center.region] : [],
    })
  })

  return leaders.sort((a, b) => {
    const centerCompare = a.centerName.localeCompare(b.centerName, 'vi')
    if (centerCompare !== 0) return centerCompare
    const roleCompare =
      (roleOrder.get(a.roleCode) ?? 99) - (roleOrder.get(b.roleCode) ?? 99)
    if (roleCompare !== 0) return roleCompare
    return a.fullName.localeCompare(b.fullName, 'vi')
  })
}
