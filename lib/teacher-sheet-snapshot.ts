import pool from './db'

export async function readTeacherSheetSnapshot(source: 'profile' | 'onboarding'): Promise<string> {
  const result = await pool.query(
    'SELECT csv FROM tps_internal.teacher_sheet_snapshot WHERE source = $1',
    [source],
  )
  if (!result.rows.length) throw new Error('Chưa có bản đồng bộ nguồn giáo viên')
  return result.rows[0].csv
}
