import { randomBytes } from 'node:crypto'
import pool from '@/lib/db'
import {
  formatDesiredCampusDisplay,
  formatGenDisplayLabel,
  parseGenName,
  type GenType,
} from '@/lib/hr-gen-utils'

export type PublicTrainingSession = {
  id: number
  sessionNumber: number
  title: string
  date: string | null
  startTime: string
  endTime: string
  trainingMode: 'offline' | 'online'
  location: string
  centerName: string
  centerAddress: string | null
  centerMapUrl: string | null
  mentorName: string
  mentorEmail: string
  status: string
}

export type PublicLeaderItem = {
  code: string
  fullName: string
  roleCode: string
  roleName: string
  area: string
  areas: string[]
  centers: string[]
  courses: string
  phone: string
  email: string
  regionScope: 'south' | 'north' | 'online' | 'all'
}

export type PublicCandidateSessionRecord = {
  sessionNumber: number
  attendance: boolean | null
  score: number | null
  absenceNote: string
}

export type PublicCandidateAssessment = {
  assessmentType: string
  totalScore: number | null
  isPassed: boolean | null
}

export type PublicTrainingCandidate = {
  id: number
  candidateCode: string
  fullName: string
  desiredCampus: string
  rawCampus: string
  regionCode: string
  workBlock: string
  managingLeader: string
  email: string
  phone: string
  facebookUrl: string
  status: string
  sessions: PublicCandidateSessionRecord[]
  assessments: PublicCandidateAssessment[]
  attendanceScore: number | null
  avgTestScore: number | null
}

export type PublicTrainingSchedulePayload = {
  gen: {
    id: number
    rawName: string
    label: string
    type: GenType
    number: number | null
    regionScope: 'south' | 'north' | 'all'
    regionLabel: string
  }
  sessions: PublicTrainingSession[]
  leaders: PublicLeaderItem[]
  candidates: PublicTrainingCandidate[]
  updatedAt: string
}

export function generatePublicTrainingToken(): string {
  return randomBytes(18).toString('base64url')
}

export function isValidPublicTrainingToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,64}$/.test(token)
}

function normalizeAscii(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function classifyAreaScope(areaText: string): 'south' | 'north' | 'online' | 'all' {
  const norm = normalizeAscii(areaText)
  if (!norm) return 'all'
  if (norm.includes('online')) return 'online'
  if (norm.includes('hcm') || norm.includes('tinh nam') || norm.includes('mien nam') || norm.includes('phia nam')) {
    return 'south'
  }
  if (norm.includes('hn') || norm.includes('ha noi') || norm.includes('tinh bac') || norm.includes('tinh trung') || norm.includes('mien bac')) {
    return 'north'
  }
  return 'all'
}

export function inferGenRegionScope(
  genName: string,
  candidateRegionCodes: string[],
): { scope: 'south' | 'north' | 'all'; label: string } {
  const parsed = parseGenName(genName)
  if (parsed.type === 'HCM') return { scope: 'south', label: 'Miền Nam (HCM)' }
  if (parsed.type === 'HN') return { scope: 'north', label: 'Miền Bắc (HN)' }

  let southCount = 0
  let northCount = 0
  for (const code of candidateRegionCodes) {
    if (code === '1' || code === '3') southCount++
    else if (code === '2' || code === '4' || code === '5') northCount++
  }
  if (southCount > 0 && northCount === 0) {
    return { scope: 'south', label: parsed.type === 'TINH' ? 'Tỉnh Nam' : 'Miền Nam' }
  }
  if (northCount > 0 && southCount === 0) {
    return { scope: 'north', label: parsed.type === 'TINH' ? 'Tỉnh Bắc / Trung' : 'Miền Bắc' }
  }
  if (parsed.type === 'TINH') return { scope: 'all', label: 'Tỉnh' }
  return { scope: 'all', label: 'Toàn quốc' }
}

function workBlockRolePreference(workBlock: string): string[] {
  const norm = normalizeAscii(workBlock)
  if (norm.includes('coding') || norm.includes('tech') || norm.includes('web') || norm.includes('computer')) {
    return ['CL', 'TE']
  }
  if (norm.includes('robot')) return ['RL', 'TE']
  if (norm.includes('art') || norm.includes('design')) return ['AL', 'TE']
  return ['TE', 'CL', 'RL', 'AL']
}

function campusMatchesLeader(candidateCampus: string, leader: PublicLeaderItem): boolean {
  const candNorm = normalizeAscii(candidateCampus.split('|')[0])
  if (!candNorm) return false
  const candTokens = candNorm
    .replace(/^(hcm|hn|tp hcm|ha noi|thu duc|tinh nam|tinh bac|tinh trung|binh duong|dong nai)\s+/, '')
    .trim()
  for (const center of leader.centers) {
    const centerNorm = normalizeAscii(center)
    if (!centerNorm) continue
    const cleanCenter = centerNorm
      .replace(/^(hcm|hn|tp hcm|ha noi|thu duc|tinh nam|tinh bac|tinh trung|binh duong|dong nai)\s+/, '')
      .trim()
    if (
      candNorm.includes(centerNorm) ||
      centerNorm.includes(candNorm) ||
      (candTokens.length >= 4 && cleanCenter.length >= 4 && (candTokens.includes(cleanCenter) || cleanCenter.includes(candTokens)))
    ) {
      return true
    }
  }
  return false
}

export function matchManagingLeader(
  candidateCampus: string,
  workBlock: string,
  leaders: PublicLeaderItem[],
): string {
  const preferredRoles = workBlockRolePreference(workBlock)
  const matchingCenterLeaders = leaders.filter(leader => campusMatchesLeader(candidateCampus, leader))
  if (matchingCenterLeaders.length > 0) {
    for (const roleCode of preferredRoles) {
      const exact = matchingCenterLeaders.find(l => l.roleCode === roleCode)
      if (exact) return exact.fullName
    }
    const te = matchingCenterLeaders.find(l => l.roleCode === 'TE' || l.roleCode === 'TEGL')
    if (te) return te.fullName
  }
  return ''
}

const ROLE_ORDER: Record<string, number> = {
  TEGL: 1,
  CL: 2,
  RL: 3,
  AL: 4,
  TE: 5,
  TC: 6,
}

export async function getOrCreateGenPublicLink(genId: number, actorEmail: string, rotate = false) {
  const genRes = await pool.query<{ id: number; gen_name: string }>(
    'SELECT id, gen_name FROM hr_gen_catalog WHERE id = $1 AND is_active = true LIMIT 1',
    [genId],
  )
  const gen = genRes.rows[0]
  if (!gen) return null

  const existing = await pool.query<{
    id: number
    gen_id: number
    token: string
    is_active: boolean
    created_at: string
    updated_at: string
  }>('SELECT id, gen_id, token, is_active, created_at, updated_at FROM hr_gen_public_links WHERE gen_id = $1 LIMIT 1', [genId])

  if (existing.rows[0] && !rotate) {
    if (!existing.rows[0].is_active) {
      const reactivated = await pool.query(
        `UPDATE hr_gen_public_links
         SET is_active = TRUE, updated_by_email = $2, updated_at = NOW()
         WHERE gen_id = $1
         RETURNING id, gen_id, token, is_active, created_at, updated_at`,
        [genId, actorEmail],
      )
      return { ...reactivated.rows[0], genName: gen.gen_name, genLabel: formatGenDisplayLabel(gen.gen_name) }
    }
    return { ...existing.rows[0], genName: gen.gen_name, genLabel: formatGenDisplayLabel(gen.gen_name) }
  }

  const nextToken = generatePublicTrainingToken()
  const upserted = await pool.query<{
    id: number
    gen_id: number
    token: string
    is_active: boolean
    created_at: string
    updated_at: string
  }>(
    `INSERT INTO hr_gen_public_links (gen_id, token, is_active, created_by_email, updated_by_email)
     VALUES ($1, $2, TRUE, $3, $3)
     ON CONFLICT (gen_id) DO UPDATE SET
       token = EXCLUDED.token,
       is_active = TRUE,
       updated_by_email = EXCLUDED.updated_by_email,
       updated_at = NOW()
     RETURNING id, gen_id, token, is_active, created_at, updated_at`,
    [genId, nextToken, actorEmail],
  )
  return { ...upserted.rows[0], genName: gen.gen_name, genLabel: formatGenDisplayLabel(gen.gen_name) }
}

export async function toggleGenPublicLink(genId: number, isActive: boolean, actorEmail: string) {
  const res = await pool.query<{
    id: number
    gen_id: number
    token: string
    is_active: boolean
    created_at: string
    updated_at: string
  }>(
    `UPDATE hr_gen_public_links
     SET is_active = $2, updated_by_email = $3, updated_at = NOW()
     WHERE gen_id = $1
     RETURNING id, gen_id, token, is_active, created_at, updated_at`,
    [genId, isActive, actorEmail],
  )
  return res.rows[0] ?? null
}

export async function loadPublicTrainingScheduleByToken(
  token: string,
): Promise<PublicTrainingSchedulePayload | null> {
  if (!isValidPublicTrainingToken(token)) return null

  const linkRes = await pool.query<{ gen_id: number; gen_name: string }>(
    `SELECT l.gen_id, g.gen_name
     FROM hr_gen_public_links l
     JOIN hr_gen_catalog g ON g.id = l.gen_id AND g.is_active = true
     WHERE l.token = $1 AND l.is_active = true
     LIMIT 1`,
    [token],
  )
  const link = linkRes.rows[0]
  if (!link) return null

  const genId = link.gen_id
  const parsedGen = parseGenName(link.gen_name)

  const [sessionsRes, candidatesRes, leadersRes] = await Promise.all([
    pool.query(
      `SELECT
         s.id,
         s.session_number,
         s.title,
         to_char(s.session_date, 'YYYY-MM-DD') AS session_date,
         to_char(s.start_time, 'HH24:MI') AS start_time,
         to_char(s.end_time, 'HH24:MI') AS end_time,
         s.training_mode,
         s.location,
         COALESCE(NULLIF(c.display_name, ''), c.full_name, '') AS center_name,
         COALESCE(c.full_address, c.address) AS center_address,
         COALESCE(c.map_url, c.map_link) AS center_map_url,
         COALESCE(s.mentor_name, '') AS mentor_name,
         COALESCE(s.mentor_email, '') AS mentor_email,
         COALESCE(s.status, 'scheduled') AS status
       FROM hr_training_sessions s
       LEFT JOIN centers c ON c.id = s.center_id
       WHERE s.gen_id = $1
         AND COALESCE(s.status, 'scheduled') NOT IN ('cancelled', 'canceled')
       ORDER BY s.session_number ASC`,
      [genId],
    ),
    pool.query(
      `SELECT
         id,
         COALESCE(candidate_code, '') AS candidate_code,
         COALESCE(full_name, '') AS full_name,
         COALESCE(desired_campus, '') AS desired_campus,
         COALESCE(region_code, '') AS region_code,
         COALESCE(work_block, '') AS work_block,
         COALESCE(email, '') AS email,
         COALESCE(phone, '') AS phone,
         COALESCE(facebook_url, '') AS facebook_url,
         COALESCE(status, 'new') AS status
       FROM hr_candidates
       WHERE is_deleted = false
         AND (current_gen_id = $1 OR (current_gen_id IS NULL AND gen_id = $1))
       ORDER BY NULLIF(candidate_code, '') ASC NULLS LAST, full_name ASC, id ASC`,
      [genId],
    ),
    pool.query(
      `SELECT
         tl.code,
         COALESCE(tl.full_name, '') AS full_name,
         UPPER(TRIM(COALESCE(tl.role_code, ''))) AS role_code,
         COALESCE(NULLIF(tl.role_name, ''), tl.role_code, '') AS role_name,
         COALESCE(tl.area, '') AS area,
         COALESCE(tl.areas, '[]'::jsonb) AS areas,
         COALESCE(tl.center, '') AS center_text,
         COALESCE(tl.courses, '') AS courses,
         COALESCE(tl.email, '') AS email,
         COALESCE(tl.phone, '') AS phone,
         ARRAY_REMOVE(ARRAY_AGG(DISTINCT COALESCE(NULLIF(c.display_name, ''), c.full_name)), NULL) AS assigned_centers
       FROM teaching_leaders tl
       LEFT JOIN app_users u ON LOWER(TRIM(u.email)) = LOWER(TRIM(tl.email))
       LEFT JOIN manager_centers mc ON mc.user_id = u.id
       LEFT JOIN centers c ON c.id = mc.center_id AND COALESCE(c.status, 'Active') = 'Active'
       WHERE COALESCE(tl.status, 'Active') = 'Active'
         AND UPPER(TRIM(COALESCE(tl.role_code, ''))) IN ('TEGL', 'TE', 'CL', 'RL', 'AL', 'TC')
         AND NULLIF(TRIM(tl.full_name), '') IS NOT NULL
       GROUP BY tl.code, tl.full_name, tl.role_code, tl.role_name, tl.area, tl.areas, tl.center, tl.courses, tl.email, tl.phone`,
    ),
  ])

  const candidateIds = candidatesRes.rows.map(row => Number(row.id))
  const [recordsRes, assessmentsRes] = candidateIds.length > 0
    ? await Promise.all([
        pool.query(
          `SELECT r.candidate_id, s.session_number, r.attendance, r.score, COALESCE(r.absence_note, '') AS absence_note
           FROM hr_candidate_training_records r
           JOIN hr_training_sessions s ON s.id = r.session_id
           WHERE s.gen_id = $1 AND r.candidate_id = ANY($2::int[])`,
          [genId, candidateIds],
        ),
        pool.query(
          `SELECT DISTINCT ON (candidate_id, assessment_type)
             candidate_id, assessment_type, total_score, is_passed
           FROM hr_candidate_assessments
           WHERE candidate_id = ANY($1::int[])
           ORDER BY candidate_id, assessment_type, created_at DESC`,
          [candidateIds],
        ),
      ])
    : [{ rows: [] }, { rows: [] }]

  const sessions: PublicTrainingSession[] = sessionsRes.rows.map(row => ({
    id: Number(row.id),
    sessionNumber: Number(row.session_number),
    title: String(row.title || `Training Day ${row.session_number}`),
    date: row.session_date ? String(row.session_date) : null,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : '10:00',
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : '12:00',
    trainingMode: String(row.training_mode || '').toLowerCase() === 'online' ? 'online' : 'offline',
    location: String(row.location || row.center_name || ''),
    centerName: String(row.center_name || ''),
    centerAddress: row.center_address ? String(row.center_address) : null,
    centerMapUrl: row.center_map_url ? String(row.center_map_url) : null,
    mentorName: String(row.mentor_name || ''),
    mentorEmail: String(row.mentor_email || ''),
    status: String(row.status || 'scheduled'),
  }))

  const leaders: PublicLeaderItem[] = leadersRes.rows
    .map(row => {
      const assignedCenters: string[] = Array.isArray(row.assigned_centers) ? row.assigned_centers : []
      const textCenters = String(row.center_text || '')
        .split(',')
        .map(item => item.trim())
        .filter(Boolean)
      const centers = assignedCenters.length > 0 ? assignedCenters : textCenters
      const rawAreas: unknown[] = Array.isArray(row.areas) ? row.areas : []
      const areas: string[] = rawAreas.length > 0
        ? rawAreas.map((item: unknown) => String(item).trim()).filter(Boolean)
        : row.area ? [String(row.area).trim()] : []
      const primaryScope = classifyAreaScope(String(row.area || ''))
      const regionScope = primaryScope !== 'all' ? primaryScope : classifyAreaScope(areas.join(' '))
      return {
        code: String(row.code),
        fullName: String(row.full_name).trim(),
        roleCode: String(row.role_code || ''),
        roleName: String(row.role_name || ''),
        area: String(row.area || areas[0] || ''),
        areas,
        centers: [...new Set(centers)],
        courses: String(row.courses || ''),
        phone: String(row.phone || '').trim(),
        email: String(row.email || '').trim().toLowerCase(),
        regionScope,
      }
    })
    .sort((a, b) => {
      const areaCmp = a.area.localeCompare(b.area, 'vi', { numeric: true })
      if (areaCmp !== 0) return areaCmp
      const roleCmp = (ROLE_ORDER[a.roleCode] ?? 99) - (ROLE_ORDER[b.roleCode] ?? 99)
      if (roleCmp !== 0) return roleCmp
      return a.fullName.localeCompare(b.fullName, 'vi')
    })

  const recordsByCandidate = new Map<number, Map<number, PublicCandidateSessionRecord>>()
  for (const row of recordsRes.rows) {
    const cid = Number(row.candidate_id)
    const map = recordsByCandidate.get(cid) ?? new Map<number, PublicCandidateSessionRecord>()
    map.set(Number(row.session_number), {
      sessionNumber: Number(row.session_number),
      attendance: row.attendance === null || row.attendance === undefined ? null : Boolean(row.attendance),
      score: row.score != null ? Number(row.score) : null,
      absenceNote: String(row.absence_note || ''),
    })
    recordsByCandidate.set(cid, map)
  }

  const assessmentsByCandidate = new Map<number, PublicCandidateAssessment[]>()
  for (const row of assessmentsRes.rows) {
    const cid = Number(row.candidate_id)
    const list = assessmentsByCandidate.get(cid) ?? []
    list.push({
      assessmentType: String(row.assessment_type || ''),
      totalScore: row.total_score != null ? Number(row.total_score) : null,
      isPassed: row.is_passed === null || row.is_passed === undefined ? null : Boolean(row.is_passed),
    })
    assessmentsByCandidate.set(cid, list)
  }

  const totalSessions = sessions.length
  const candidates: PublicTrainingCandidate[] = candidatesRes.rows.map(row => {
    const cid = Number(row.id)
    const recMap = recordsByCandidate.get(cid)
    const sessionRecords: PublicCandidateSessionRecord[] = sessions.map(session => {
      const existing = recMap?.get(session.sessionNumber)
      return existing ?? {
        sessionNumber: session.sessionNumber,
        attendance: null,
        score: null,
        absenceNote: '',
      }
    })
    const attended = sessionRecords.filter(item => item.attendance === true).length
    const hasAnyAttendance = sessionRecords.some(item => item.attendance !== null)
    const scores = sessionRecords.map(item => item.score).filter((value): value is number => value !== null)
    const rawCampus = String(row.desired_campus || '')
    const regionCode = String(row.region_code || '')
    const workBlock = String(row.work_block || '')

    return {
      id: cid,
      candidateCode: String(row.candidate_code || ''),
      fullName: String(row.full_name || ''),
      desiredCampus: formatDesiredCampusDisplay(rawCampus, regionCode),
      rawCampus,
      regionCode,
      workBlock,
      managingLeader: matchManagingLeader(rawCampus, workBlock, leaders),
      email: String(row.email || ''),
      phone: String(row.phone || ''),
      facebookUrl: String(row.facebook_url || ''),
      status: String(row.status || 'new'),
      sessions: sessionRecords,
      assessments: assessmentsByCandidate.get(cid) ?? [],
      attendanceScore: totalSessions > 0 && hasAnyAttendance ? Number(((attended / totalSessions) * 10).toFixed(1)) : null,
      avgTestScore: scores.length > 0 ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)) : null,
    }
  })

  const regionInfo = inferGenRegionScope(
    link.gen_name,
    candidates.map(c => c.regionCode),
  )

  return {
    gen: {
      id: genId,
      rawName: link.gen_name,
      label: formatGenDisplayLabel(link.gen_name),
      type: parsedGen.type,
      number: parsedGen.number,
      regionScope: regionInfo.scope,
      regionLabel: regionInfo.label,
    },
    sessions,
    leaders,
    candidates,
    updatedAt: new Date().toISOString(),
  }
}
