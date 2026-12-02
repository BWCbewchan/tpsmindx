import { CheckCongFeedbackValidationError, exportApprovedCheckCongFeedbackCsv } from '@/lib/check-cong-feedback'
import { requireBearerDbRolesMutation } from '@/lib/auth-server'
import { getCheckCongReviewScope } from '@/lib/check-cong-review-access'
import { resolveCheckCongMonth } from '@/lib/check-cong-service'
import { NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  const gate = await requireBearerDbRolesMutation(request, [
    'super_admin',
    'admin',
    'manager',
  ])
  if (!gate.ok) return gate.response
  const scope = await getCheckCongReviewScope(gate.sessionEmail, gate.role)
  if (!scope.canReview) return NextResponse.json({ success: false, error: 'Không có cơ sở được phân công duyệt phản hồi' }, { status: 403 })

  try {
    const body = await request.json().catch(() => ({})) as { month?: string }
    const month = await resolveCheckCongMonth(body.month || 'latest')
    const result = await exportApprovedCheckCongFeedbackCsv(scope, month)
    return new NextResponse(new Uint8Array(result.xlsx), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="check-cong-feedback-approved-${new Date()
          .toISOString()
          .slice(0, 10)}.xlsx"`,
        'X-Exported-Count': String(result.count),
        'X-Skipped-Count': String(result.skippedCount),
        'X-Is-Reexport': String(result.isReexport),
      },
    })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể export phản hồi công'
    return NextResponse.json({ success: false, error: message }, { status: error instanceof CheckCongFeedbackValidationError ? 400 : 500 })
  }
}
