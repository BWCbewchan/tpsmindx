import { requireSameOriginMutation } from '@/lib/api-security'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import { resolveLectureReviewAccess } from '@/lib/lecture-review-applications'
import {
  buildCsvImportPreview,
  type ExistingLectureReviewRecord,
} from '@/lib/lecture-review-csv-import'
import { clientIpFromRequest, rateLimitOr429Async } from '@/lib/rate-limit-memory'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const MAX_CSV_BYTES = 10 * 1024 * 1024 // 10 MB

export async function POST(request: NextRequest) {
  try {
    const csrfDenied = requireSameOriginMutation(request)
    if (csrfDenied) return csrfDenied

    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    const access = await resolveLectureReviewAccess(auth.sessionEmail)
    if (!access.allowed || !access.isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Chỉ Super Admin mới có quyền Import CSV duyệt giảng' },
        { status: 403 },
      )
    }

    const rateLimited = await rateLimitOr429Async(
      `lecture-review-csv-preview:${access.email}:${clientIpFromRequest(request)}`,
      20,
      60_000,
    )
    if (rateLimited) return rateLimited

    let csvText = ''
    let fileName = 'import.csv'
    const contentType = request.headers.get('content-type') || ''

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData()
      const file = formData.get('file')
      if (!file || typeof file === 'string' || typeof (file as Blob).text !== 'function') {
        return NextResponse.json(
          { success: false, error: 'Vui lòng chọn file CSV hợp lệ' },
          { status: 400 },
        )
      }
      const blobFile = file as File
      fileName = blobFile.name || fileName
      if (!/\.csv$/i.test(fileName)) {
        return NextResponse.json(
          { success: false, error: 'Chỉ hỗ trợ định dạng file .csv' },
          { status: 400 },
        )
      }
      if (blobFile.size <= 0 || blobFile.size > MAX_CSV_BYTES) {
        return NextResponse.json(
          { success: false, error: 'File CSV trống hoặc vượt quá 10 MB' },
          { status: 400 },
        )
      }
      csvText = await blobFile.text()
    } else {
      const body = await request.json().catch(() => ({}))
      csvText = typeof body.csvText === 'string' ? body.csvText : ''
      if (typeof body.fileName === 'string' && body.fileName.trim()) {
        fileName = body.fileName.trim().slice(0, 255)
      }
    }

    if (!csvText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Nội dung file CSV đang trống' },
        { status: 400 },
      )
    }

    const { rows: dbRows } = await pool.query<ExistingLectureReviewRecord>(
      `SELECT
         id,
         manager_leader_name,
         center_name,
         candidate_name,
         lms_code,
         reviewer_name,
         TO_CHAR(review_date, 'YYYY-MM-DD') AS review_date,
         scoring_status,
         evaluation_score,
         evaluation_details,
         theory_score,
         final_score,
         total_lesson,
         training_status
       FROM lecture_review_applications
       ORDER BY review_date DESC, id DESC`,
    )

    const preview = buildCsvImportPreview(csvText, dbRows)

    return NextResponse.json({
      success: true,
      data: {
        fileName,
        dbTotalCount: dbRows.length,
        ...preview,
      },
    })
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể phân tích file CSV'
    console.error('[lecture-review-applications/import/preview][POST]', error)
    return NextResponse.json(
      { success: false, error: message },
      { status: 400 },
    )
  }
}
