import { createHash } from 'node:crypto'

export function pendingTrainingCode(email: string) {
  return '@tps:' + createHash('sha256').update(normalizeCode(email)).digest('hex').slice(0, 40)
}

type Queryable = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Array<Record<string, unknown>> }>
}

export type TrainingTeacherCodeResolution = {
  canonicalCode: string
  aliases: string[]
}

function normalizeCode(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

function uniqCodes(values: unknown[]): string[] {
  const seen = new Set<string>()
  for (const value of values) {
    const normalized = normalizeCode(value)
    if (normalized) seen.add(normalized)
  }
  return [...seen]
}

/**
 * Resolve mã giáo viên cho training.
 *
 * `teachers.code` là canonical key để ghi dữ liệu mới. `user_name` và prefix
 * của `work_email` là alias để đọc dữ liệu cũ, ví dụ:
 * code=manhnd, user_name=threem2502, work_email=threem2502@mindx.net.vn.
 */
export async function resolveTrainingTeacherCode(
  db: Queryable,
  rawCode: unknown,
  sessionEmail?: string,
): Promise<TrainingTeacherCodeResolution> {
  const inputCode = normalizeCode(rawCode)
  if (!inputCode) {
    return { canonicalCode: '', aliases: [] }
  }

  if (inputCode.includes('@')) {
    const canonicalCode = inputCode.startsWith('@tps:') ? inputCode : pendingTrainingCode(inputCode)
    return { canonicalCode, aliases: [canonicalCode] }
  }

  const result = await db.query(
    `SELECT
       LOWER(TRIM(code)) AS canonical_code,
       COALESCE(NULLIF(work_email, ''), "Work email") AS full_email,
       LOWER(TRIM(COALESCE(NULLIF(user_name, ''), NULLIF("User name", '')))) AS user_name,
       LOWER(TRIM(SPLIT_PART(COALESCE(NULLIF(work_email, ''), NULLIF("Work email", '')), '@', 1))) AS work_email_prefix
     FROM teachers
     WHERE LOWER(TRIM(code)) = $1
        OR LOWER(TRIM(COALESCE(user_name, ''))) = $1
        OR LOWER(TRIM(COALESCE("User name", ''))) = $1
        OR LOWER(TRIM(SPLIT_PART(COALESCE(work_email, ''), '@', 1))) = $1
        OR LOWER(TRIM(SPLIT_PART(COALESCE("Work email", ''), '@', 1))) = $1
     LIMIT 1`,
    [inputCode],
  )

  const row = result.rows[0]
  const canonicalCode = normalizeCode(row?.canonical_code) || inputCode
  const aliases = uniqCodes([
    canonicalCode,
    row?.user_name,
    row?.work_email_prefix,
    sessionEmail && normalizeCode(row?.full_email) === normalizeCode(sessionEmail)
      ? pendingTrainingCode(sessionEmail) : undefined,
    inputCode,
  ])

  return { canonicalCode, aliases }
}

export async function trainingStatsByEmail(pool: Queryable, email: string) {
  const result = await pool.query(
    'SELECT * FROM training_teacher_stats WHERE lower(trim(work_email)) = $1 LIMIT 2',
    [email],
  )
  if (result.rows.length > 1) throw new Error('Ambiguous training identity')
  return result.rows[0]
}
