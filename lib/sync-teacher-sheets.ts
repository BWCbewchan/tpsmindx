async function download(url: string | undefined, emailColumn: number) {
  if (!url) throw new Error('Missing sheet URL')
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error('Sheet download failed')
  const csv = await response.text()
  const lines = csv.split(/\r?\n/)
  const headerIndex = lines.slice(0, 2).findIndex(line =>
    line.split(',')[emailColumn]?.replaceAll('"', '').trim().toLowerCase() === 'work email'
  )
  if (headerIndex < 0 || !lines.slice(headerIndex + 1).some(line => line.includes('@'))) {
    throw new Error('Unexpected teacher sheet format')
  }
  // Readers expect a title row before the column names.
  return headerIndex === 0 ? `Teacher data\n${csv}` : csv
}

export async function syncTeacherSheets(pool: import('pg').Pool) {
  const startedAt = new Date()
  const [onboarding, profile] = await Promise.all([
    download(process.env.TEACHER_ONBOARDING_CSV_URL, 4),
    download(process.env.NEXT_PUBLIC_TEACHER_PROFILE_CSV_URL, 3),
  ])
  await pool.query('CREATE SCHEMA IF NOT EXISTS tps_internal')
  await pool.query(`CREATE TABLE IF NOT EXISTS tps_internal.teacher_sheet_snapshot (
    source text PRIMARY KEY, csv text NOT NULL, synced_at timestamptz NOT NULL
  )`)
  await pool.query(`INSERT INTO tps_internal.teacher_sheet_snapshot AS current_snapshot (source,csv,synced_at)
    VALUES ('onboarding',$1,$3), ('profile',$2,$3)
    ON CONFLICT (source) DO UPDATE SET csv = excluded.csv, synced_at = excluded.synced_at
    WHERE current_snapshot.synced_at < excluded.synced_at`, [onboarding, profile, startedAt])
}
