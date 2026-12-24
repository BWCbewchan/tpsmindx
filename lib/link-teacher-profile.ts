import pool from './db'
import { onboardingRows } from './teacher-onboarding-source'
import { readTeacherSheetSnapshot } from './teacher-sheet-snapshot'
import { insertMissingTeacherFromSource } from './teacher-source-import'

const normalize = (value: string | null | undefined) => value?.trim().toLowerCase() || ''

async function loadIndex() {
  const rows = onboardingRows(await readTeacherSheetSnapshot('onboarding'))
  const emails = new Map<string, Record<string, string> | null>()
  const usernames = new Set<string>()
  const repeatedUsernames = new Set<string>()
  for (const row of rows) {
    const email = normalize(row['Work email'])
    const username = normalize(row['User name'])
    if (username && usernames.has(username)) repeatedUsernames.add(username)
    usernames.add(username)
    if (email) emails.set(email, emails.has(email) ? null : row)
  }
  return { emails, repeatedUsernames }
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
  exists: boolean; dbUnavailable: boolean; awaitingProfile?: boolean; error?: string; importedCode?: string
}> {
  const email = normalize(identity)
  const review = (error: string) => ({ exists: false, dbUnavailable: false, error })
  const conflict = () => review('Email công việc hoặc tên đăng nhập chưa khớp duy nhất. Vui lòng liên hệ quản lý để đối chiếu.')
  try {
    if (!email) return review('Tài khoản thiếu email công việc.')
    const { emails, repeatedUsernames } = await getIndex()
    const row = emails.get(email)
    if (row === undefined) return { exists: false, dbUnavailable: false, awaitingProfile: true }
    const username = normalize(row?.['User name'])
    if (!row || !username || repeatedUsernames.has(username)) return conflict()
    const statuses = [row['Status (update)'], row['Status check']]
      .map(normalize)
      .filter(status => status && status !== '#n/a')
    const statusIssue = () => review('Leader đã tắt trạng thái hoạt động của bạn. Vui lòng liên hệ Leader.')
    if (statuses.some(status => status !== 'active' && status !== 'deactive')) return statusIssue()

    async function lookupIdentity() {
      const result = await pool.query(
        `SELECT status, work_email, "Work email" AS legacy_email, user_name, "User name" AS legacy_username
         FROM teachers WHERE lower(trim(work_email))=$1 OR lower(trim("Work email"))=$1
           OR lower(trim(user_name))=$2 OR lower(trim("User name"))=$2 LIMIT 2`,
        [email, username],
      )
      if (!result.rows.length) return 'missing'
      const teacher = result.rows[0]
      const addresses = [teacher.work_email, teacher.legacy_email].map(normalize).filter(Boolean)
      const names = [teacher.user_name, teacher.legacy_username].map(normalize).filter(Boolean)
      const matches = result.rows.length === 1 && addresses.length && addresses.every(value => value === email) &&
        names.length && names.every(value => value === username)
      if (!matches) return 'conflict'
      if (!statuses.length && normalize(teacher.status) !== 'active') return 'unconfirmed'
      return 'matched'
    }

    const identityState = await lookupIdentity()
    if (identityState === 'matched') return { exists: true, dbUnavailable: false }
    if (identityState === 'conflict') return conflict()
    if (!statuses.length) return statusIssue()
    if (!allowInsert) return { exists: false, dbUnavailable: false }
    if (!row.Code || !row['Full name']) return review('Chưa đủ mã hoặc họ tên để tạo hồ sơ giáo viên.')
    const inserted = await insertMissingTeacherFromSource(pool, row)
    if (!inserted.rows.length) {
      if (await lookupIdentity() === 'matched') return { exists: true, dbUnavailable: false }
      return review('Không tạo được hồ sơ mới vì mã giáo viên đã được sử dụng. Vui lòng liên hệ quản lý.')
    }
    return { exists: true, dbUnavailable: false, importedCode: row.Code }
  } catch (error) {
    console.error('[teacher-link]', error instanceof Error ? error.name : 'unknown')
    return { exists: false, dbUnavailable: true }
  }
}
