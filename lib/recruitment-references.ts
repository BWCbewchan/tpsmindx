import pool from '@/lib/db'
import { INTERVIEWER_ROLES, type CandidateReferences } from '@/lib/new-candidates'

/** Same reference sources and deduplication as lecture-review registration. */
export async function getRecruitmentReferences(): Promise<CandidateReferences> {
  const [leaders, accounts, centers] = await Promise.all([
    pool.query(`SELECT code, full_name, role_code, email FROM teaching_leaders
      WHERE UPPER(TRIM(COALESCE(role_code, ''))) = ANY($1::text[])
        AND UPPER(TRIM(COALESCE(status, ''))) <> 'DEACTIVE'
        AND NULLIF(TRIM(full_name), '') IS NOT NULL`, [INTERVIEWER_ROLES]),
    pool.query(`SELECT 'app-user-' || u.id AS code, u.display_name AS full_name,
        COALESCE(assigned.role_code, UPPER(TRIM(u.role))) AS role_code, u.email
      FROM app_users u LEFT JOIN LATERAL (
        SELECT UPPER(TRIM(ur.role_code)) AS role_code FROM user_roles ur
        WHERE ur.user_id = u.id AND UPPER(TRIM(ur.role_code)) = ANY($1::text[])
        ORDER BY ARRAY_POSITION($1::text[], UPPER(TRIM(ur.role_code))) LIMIT 1
      ) assigned ON TRUE
      WHERE u.is_active IS TRUE AND NULLIF(TRIM(u.display_name), '') IS NOT NULL
        AND (assigned.role_code IS NOT NULL OR UPPER(TRIM(u.role)) = ANY($1::text[]))
        AND NOT EXISTS (SELECT 1 FROM teaching_leaders l
          WHERE LOWER(TRIM(l.email)) = LOWER(TRIM(u.email))
            AND UPPER(TRIM(COALESCE(l.role_code, ''))) = ANY($1::text[])
            AND UPPER(TRIM(COALESCE(l.status, ''))) <> 'DEACTIVE')`, [INTERVIEWER_ROLES]),
    pool.query(`SELECT id, region, short_code, full_name, display_name, status FROM centers
      WHERE NULLIF(TRIM(COALESCE(full_name, '')), '') IS NOT NULL
        AND REGEXP_REPLACE(LOWER(CONCAT_WS(' ', full_name, display_name, short_code)), '\\s+', '', 'g') NOT LIKE '%testmail%'
      ORDER BY region ASC NULLS LAST, full_name ASC`),
  ])
  return { leaders: [...leaders.rows, ...accounts.rows].sort((a, b) => a.full_name.localeCompare(b.full_name, 'vi')), centers: centers.rows }
}
