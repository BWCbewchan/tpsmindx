// Nguồn: tài liệu "Quy định đánh giá lương" (k12_documents). Cập nhật cả hai nơi khi quy định thay đổi.
export type SalaryRankRow = {
  rank: string
  teacherRate: number
  studentLoad: string
  assistantRate: number
  assistantStudentLoad: string
}

const rows: Array<[string, number, string, string]> = [
  ['T0', 70000, '1 - 5', '3.75'],
  ['T1', 90000, '6', '4.5'],
  ['T2', 100000, '7', '5.25'],
  ['T3', 120000, '8', '6'],
  ['T4', 140000, '9', '6.75'],
  ['T5', 150000, '9', '6.75'],
  ['T6', 160000, '10', '7.5'],
  ['T7', 170000, '10', '7.5'],
  ['T8', 180000, '10', '7.5'],
  ['T9', 190000, '10', '7.5'],
  ['T10', 200000, '10', '7.5'],
  ['T11', 210000, '11', '8.25'],
  ['T12', 220000, '11', '8.25'],
  ['T13', 230000, '11', '8.25'],
  ['T14', 240000, '12', '9'],
  ['T15', 250000, '12', '9'],
  ['T16', 260000, '13', '9.75'],
  ['T17', 270000, '13', '9.75'],
  ['T18', 280000, '14', '10.5'],
  ['T19', 290000, '14', '10.5'],
  ['T20', 300000, '15', '11.25'],
]

export const SALARY_RANK_TABLE: SalaryRankRow[] = rows.map(([rank, teacherRate, studentLoad, assistantStudentLoad]) => ({
  rank,
  teacherRate,
  studentLoad,
  assistantRate: Math.round(teacherRate * 0.75),
  assistantStudentLoad,
}))

export function salaryRankForRate(rate: number | null | undefined) {
  return SALARY_RANK_TABLE.find((row) => row.teacherRate === rate) ?? null
}

export function parseSalaryRate(value: unknown, rank?: unknown): number | null {
  const raw = String(value ?? '').trim().toUpperCase()
  const byRank = SALARY_RANK_TABLE.find((row) => row.rank === raw)
  if (byRank) return byRank.teacherRate
  const normalized = raw.replace(/[\s\u00a0]/g, '')
  let numeric = NaN
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized) || /^\d+(\.\d{1,2})?$/.test(normalized)) {
    numeric = Number(normalized.replace(/,/g, ''))
  } else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    numeric = Number(normalized.replace(/\./g, '').replace(',', '.'))
  } else if (/^\d+,\d{1,2}$/.test(normalized)) {
    numeric = Number(normalized.replace(',', '.'))
  }
  if (raw && Number.isFinite(numeric) && numeric > 1000) return numeric
  const rankText = (String(rank ?? '').trim() || raw).toUpperCase().replace(/^T?/, 'T')
  return SALARY_RANK_TABLE.find((row) => row.rank === rankText)?.teacherRate ?? null
}
