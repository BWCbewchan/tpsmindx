import {
  approveAllCheckCongFeedbacks,
  CheckCongFeedbackValidationError,
  getCheckCongFeedbackSetting,
  listCheckCongFeedbacks,
  reviewCheckCongFeedback,
  updateCheckCongFeedbackSetting,
} from '@/lib/check-cong-feedback'
import { getCheckCongReviewScope } from '@/lib/check-cong-review-access'
import { getAvailableCheckCongMonths, resolveCheckCongMonth } from '@/lib/check-cong-service'
import {
  requireBearerDbRoles,
  requireBearerDbRolesMutation,
} from '@/lib/auth-server'
import { NextRequest, NextResponse } from 'next/server'

const REVIEW_ROLES = ['super_admin', 'admin', 'manager']

export async function GET(request: NextRequest) {
  const gate = await requireBearerDbRoles(request, REVIEW_ROLES)
  if (!gate.ok) return gate.response
  const scope = await getCheckCongReviewScope(gate.sessionEmail, gate.role)
  if (!scope.canReview) return NextResponse.json({ success: false, error: 'Không có cơ sở được phân công duyệt phản hồi' }, { status: 403 })

  try {
    const status = String(request.nextUrl.searchParams.get('status') || 'all')
    const requestedMonth = String(request.nextUrl.searchParams.get('month') || 'latest')
    const [setting, availableMonths] = await Promise.all([
      getCheckCongFeedbackSetting(),
      getAvailableCheckCongMonths(),
    ])
    const month = requestedMonth === 'latest' ? (availableMonths[0] ?? 'all') : requestedMonth
    const feedbacks = await listCheckCongFeedbacks({ status, month, scope })
    return NextResponse.json({ success: true, setting, feedbacks, availableMonths, selectedMonth: month, canManageSchedule: scope.canManageSchedule, canViewAll: scope.canViewAll })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể tải phản hồi công'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const gate = await requireBearerDbRolesMutation(request, REVIEW_ROLES)
  if (!gate.ok) return gate.response
  const scope = await getCheckCongReviewScope(gate.sessionEmail, gate.role)
  if (!scope.canManageSchedule) return NextResponse.json({ success: false, error: 'Không có quyền mở hoặc đóng lịch phản hồi' }, { status: 403 })

  try {
    const body = (await request.json().catch(() => ({}))) as {
      isOpen?: boolean
      opensAt?: string | null
      closesAt?: string | null
    }
    if (typeof body.isOpen !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Trạng thái mở phản hồi không hợp lệ' },
        { status: 400 },
      )
    }
    const setting = await updateCheckCongFeedbackSetting({
      isOpen: body.isOpen,
      opensAt: body.opensAt || null,
      closesAt: body.closesAt || null,
      updatedByEmail: gate.sessionEmail,
    })
    return NextResponse.json({ success: true, setting })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể cập nhật lịch phản hồi'
    return NextResponse.json(
      { success: false, error: message },
      { status: error instanceof CheckCongFeedbackValidationError ? 400 : 500 },
    )
  }
}

export async function PATCH(request: NextRequest) {
  const gate = await requireBearerDbRolesMutation(request, REVIEW_ROLES)
  if (!gate.ok) return gate.response
  const scope = await getCheckCongReviewScope(gate.sessionEmail, gate.role)
  if (!scope.canReview) return NextResponse.json({ success: false, error: 'Không có cơ sở được phân công duyệt phản hồi' }, { status: 403 })

  try {
    const body = (await request.json().catch(() => ({}))) as {
      id?: number
      status?: 'approved' | 'rejected'
      reviewerNote?: string
    }
    const id = Number(body.id)
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json(
        { success: false, error: 'Thiếu phản hồi cần duyệt' },
        { status: 400 },
      )
    }
    if (body.status !== 'approved' && body.status !== 'rejected') {
      return NextResponse.json(
        { success: false, error: 'Trạng thái duyệt không hợp lệ' },
        { status: 400 },
      )
    }

    const feedback = await reviewCheckCongFeedback({
      id,
      status: body.status,
      reviewerEmail: gate.sessionEmail,
      reviewerNote: body.reviewerNote,
      scope,
    })
    return NextResponse.json({ success: true, feedback })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể duyệt phản hồi công'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const gate = await requireBearerDbRolesMutation(request, REVIEW_ROLES)
  if (!gate.ok) return gate.response
  const scope = await getCheckCongReviewScope(gate.sessionEmail, gate.role)
  if (!scope.canReview) return NextResponse.json({ success: false, error: 'Không có cơ sở được phân công duyệt phản hồi' }, { status: 403 })
  try {
    const body = await request.json().catch(() => ({})) as { month?: string }
    const month = await resolveCheckCongMonth(body.month || 'latest')
    const result = await approveAllCheckCongFeedbacks({ reviewerEmail: gate.sessionEmail, month, scope })
    return NextResponse.json({ success: true, ...result })
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Không thể duyệt hàng loạt' }, { status: 500 })
  }
}
