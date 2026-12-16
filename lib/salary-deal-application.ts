import type { PoolClient } from 'pg'
import { parseSalaryRate, salaryRankForRate } from '@/lib/salary-rank-table'

export class SalaryApplicationError extends Error {}

/** Called inside the approval transaction, with the request row locked. */
export async function applyApprovedSalaryDeal(client: PoolClient, deal: {
  id: number
  deal_type: string
  teacher_codename: string
  teacher_email: string
  deal_salary_amount: number | null
  payroll_month: string | null
  salary_applied_at?: unknown
}) {
  if (deal.salary_applied_at) throw new SalaryApplicationError('Phiếu đã được áp dụng trước đó.')
  const teachers = await client.query(
    `SELECT code, rate_k12_check, rank_k12_check FROM teachers
     WHERE LOWER(TRIM(code)) = LOWER(TRIM($1))
        OR LOWER(TRIM(COALESCE(work_email, ''))) = LOWER(TRIM($2))
        OR LOWER(TRIM(COALESCE("Work email", ''))) = LOWER(TRIM($2))
     FOR UPDATE`,
    [deal.teacher_codename, deal.teacher_email],
  )
  if (teachers.rows.length !== 1) {
    throw new SalaryApplicationError('Mã LMS và email phải xác định đúng một hồ sơ giáo viên. Vui lòng kiểm tra lại phiếu.')
  }
  const teacher = teachers.rows[0]
  const previousRate = parseSalaryRate(teacher.rate_k12_check, teacher.rank_k12_check)
  const previousRank = salaryRankForRate(previousRate)?.rank || teacher.rank_k12_check || null
  let approvedRate: number | null = null
  let approvedRank: string | null = null
  if (deal.deal_type === 'salary_deal') {
    const rank = salaryRankForRate(Number(deal.deal_salary_amount))
    if (!rank) throw new SalaryApplicationError('Mức deal phải khớp một bậc rate chuẩn T0–T20.')
    approvedRate = rank.teacherRate
    approvedRank = rank.rank
    await client.query(
      `UPDATE teachers SET rate_k12_check = $2, rank_k12_check = $3,
         updated_at = CURRENT_TIMESTAMP WHERE code = $1`,
      [teacher.code, String(approvedRate), approvedRank],
    )
  } else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(deal.payroll_month || '')) {
    throw new SalaryApplicationError('Vui lòng chọn tháng công áp dụng cho Bonus/Hạ lương.')
  }
  await client.query(
    `UPDATE salary_deals SET salary_applied_at = clock_timestamp(),
       applied_teacher_code = $2, previous_rate = $3, previous_rank = $4,
       approved_rate = $5, approved_rank = $6, payroll_month = $7 WHERE id = $1`,
    [deal.id, teacher.code, previousRate, previousRank, approvedRate, approvedRank, deal.payroll_month],
  )
}
