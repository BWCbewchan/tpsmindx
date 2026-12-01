import pool from './db'
import { onboardingRows } from './teacher-onboarding-source'
import { readTeacherSheetSnapshot } from './teacher-sheet-snapshot'
import { insertMissingTeacherFromSource } from './teacher-source-import'

const normalize = (value: string | null | undefined) => value?.trim().toLowerCase() || ''

async function loadIndex() {
  const rows = onboardingRows(await readTeacherSheetSnapshot('onboarding'))
  const emails = new Map<string, Record<string, string> | null>()
  const codes = new Set<string>()
  const repeatedCodes = new Set<string>()
  for (const row of rows) {
    const email = normalize(row['Work email'])
    const code = normalize(row.Code)
    if (email) emails.set(email, emails.has(email) ? null : row)
    if (codes.has(code)) repeatedCodes.add(code)
    codes.add(code)
  }
  return { emails, repeatedCodes }
}

let cached: { expires: number; index: Awaited<ReturnType<typeof loadIndex>> } | undefined
let pending: ReturnType<typeof loadIndex> | undefined
async function getIndex() {
  if (cached && cached.expires > Date.now()) return cached.index
  pending ??= loadIndex().then(index => {
    cached = { expires: Date.now() + 60_000, index }
    return index
  }).finally(() => { pending = undefined })
  return pending
}

export async function linkTeacherProfile(identity: string, allowInsert = true): Promise<{
  exists: boolean; dbUnavailable: boolean; error?: string; importedCode?: string
}> {
  const email = normalize(identity)
  const review = (error: string) => ({ exists: false, dbUnavailable: false, error })
  const conflict = () => review('Mã hoặc email trùng với một hồ sơ khác. Vui lòng liên hệ quản lý để đối chiếu.')
  try {
    if (!email) return review('Tài khoản thiếu email công việc.')
    const existing = await pool.query(
      'SELECT code, work_email, "Work email" AS legacy FROM teachers WHERE lower(trim(work_email))=$1 OR lower(trim("Work email"))=$1 LIMIT 2', [email],
    )
    const { emails, repeatedCodes } = await getIndex()
    const source = emails.get(email)
    if (existing.rows.length) {
      const row = existing.rows[0]
      if (existing.rows.length !== 1 || [row.work_email, row.legacy].some(x => normalize(x) && normalize(x) !== email)) return conflict()
      if (source === null || (source && (normalize(source.Code) !== normalize(row.code) || repeatedCodes.has(normalize(source.Code))))) return conflict()
      return { exists: true, dbUnavailable: false }
    }
    const row = source
    if (row === undefined) return review('Chưa tìm thấy email công việc trong bản đồng bộ. Vui lòng kiểm tra lại sau kỳ cập nhật hoặc gửi góp ý.')
    if (!row || repeatedCodes.has(normalize(row.Code))) return conflict()
    if (!row.Code || !row['Full name']) return review('Nguồn hồ sơ còn thiếu mã hoặc tên giáo viên. Vui lòng liên hệ quản lý.')
    const statuses = [row['Status (update)'], row['Status check']].map(normalize).filter(Boolean)
    if (!statuses.length || statuses.some(status => status !== 'active')) return review('Hồ sơ chưa xác nhận trạng thái hoạt động. Vui lòng liên hệ quản lý.')
    const owner = await pool.query('SELECT work_email, "Work email" AS legacy FROM teachers WHERE lower(trim(code))=$1 LIMIT 2', [normalize(row.Code)])
    if (owner.rows.length) {
      const addresses = [owner.rows[0].work_email, owner.rows[0].legacy].map(normalize).filter(Boolean)
      if (owner.rows.length === 1 && addresses.length && addresses.every(address => address === email)) {
        return { exists: true, dbUnavailable: false }
      }
      return conflict()
    }
    if (!allowInsert) return { exists: false, dbUnavailable: false }
    const inserted = await insertMissingTeacherFromSource(pool, row)
    if (!inserted.rows.length) {
      const same = await pool.query('SELECT 1 FROM teachers WHERE code=$1 AND lower(trim(work_email))=$2', [row.Code, email])
      return same.rows.length ? { exists: true, dbUnavailable: false } : conflict()
    }
    return { exists: true, dbUnavailable: false, importedCode: row.Code }
  } catch (error) {
    console.error('[teacher-link]', error instanceof Error ? error.name : 'unknown')
    return { exists: false, dbUnavailable: true }
  }
}
