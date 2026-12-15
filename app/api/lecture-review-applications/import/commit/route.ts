import { requireSameOriginMutation } from '@/lib/api-security'
import { requireBearerSession } from '@/lib/datasource-api-auth'
import pool from '@/lib/db'
import {
  LECTURE_REVIEW_LEGACY_LEADERS,
  resolveLectureReviewAccess,
} from '@/lib/lecture-review-applications'
import {
  buildIdentityKey,
  cleanCellText,
  compareRemainingFields,
  dbRecordToComparable,
  normalizeLookupText,
  parseIntCell,
  parseReviewDateCell,
  parseScoreCell,
  resolveOverwriteScores,
  type ExistingLectureReviewRecord,
} from '@/lib/lecture-review-csv-import'
import { clientIpFromRequest, rateLimitOr429Async } from '@/lib/rate-limit-memory'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const MAX_IMPORT_ROWS = 2000

interface CommitRowPayload {
  action?: 'insert' | 'overwrite'
  targetDbId?: number | null
  leaderName?: unknown
  centerName?: unknown
  candidateName?: unknown
  lmsCode?: unknown
  reviewerName?: unknown
  reviewDate?: unknown
  scoringStatus?: unknown
  evaluationScore?: unknown
  theoryScore?: unknown
  finalScore?: unknown
  totalLesson?: unknown
  trainingStatus?: unknown
}

export async function POST(request: NextRequest) {
  try {
    const csrfDenied = requireSameOriginMutation(request)
    if (csrfDenied) return csrfDenied

    const auth = await requireBearerSession(request)
    if (!auth.ok) return auth.response

    const access = await resolveLectureReviewAccess(auth.sessionEmail)
    if (!access.allowed || !access.isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Chỉ Super Admin mới có quyền lưu dữ liệu Import CSV' },
        { status: 403 },
      )
    }

    const rateLimited = await rateLimitOr429Async(
      `lecture-review-csv-commit:${access.email}:${clientIpFromRequest(request)}`,
      10,
      60_000,
    )
    if (rateLimited) return rateLimited

    const body = await request.json().catch(() => ({}))
    const rawRows: CommitRowPayload[] = Array.isArray(body?.rows) ? body.rows : []

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Không có dòng dữ liệu nào được chọn để lưu' },
        { status: 400 },
      )
    }
    if (rawRows.length > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        { success: false, error: `Tối đa ${MAX_IMPORT_ROWS} dòng mỗi lần import` },
        { status: 400 },
      )
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const [leadersRes, centersRes, existingRes] = await Promise.all([
        client.query<{ code: string; full_name: string; role_code: string }>(
          `SELECT code, full_name, role_code FROM teaching_leaders`,
        ),
        client.query<{ id: number; full_name: string }>(
          `SELECT id, full_name FROM centers`,
        ),
        client.query<ExistingLectureReviewRecord>(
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
           FROM lecture_review_applications`,
        ),
      ])

      const leaderByNormName = new Map<
        string,
        { code: string; full_name: string; role_code: string }
      >()
      for (const l of LECTURE_REVIEW_LEGACY_LEADERS) {
        leaderByNormName.set(normalizeLookupText(l.full_name), {
          code: l.code,
          full_name: l.full_name,
          role_code: l.role_code,
        })
      }
      for (const l of leadersRes.rows) {
        leaderByNormName.set(normalizeLookupText(l.full_name), l)
      }

      const centerByNormName = new Map<string, { id: number; full_name: string }>()
      for (const c of centersRes.rows) {
        centerByNormName.set(normalizeLookupText(c.full_name), c)
      }

      // Index DB records by 3-field identity key for exact-duplicate safety check
      const existingByIdentity = new Map<string, ExistingLectureReviewRecord[]>()
      const existingById = new Map<number, ExistingLectureReviewRecord>()
      for (const rec of existingRes.rows) {
        existingById.set(Number(rec.id), rec)
        const key = buildIdentityKey(rec.candidate_name, rec.lms_code, rec.review_date)
        const list = existingByIdentity.get(key) || []
        list.push(rec)
        existingByIdentity.set(key, list)
      }

      let insertedCount = 0
      let overwrittenCount = 0
      let skippedExactCount = 0

      for (const item of rawRows) {
        const candidateName = cleanCellText(item.candidateName).slice(0, 255)
        const lmsCode = cleanCellText(item.lmsCode).slice(0, 80)
        const parsedDate = parseReviewDateCell(item.reviewDate)

        if (!candidateName || !lmsCode || !parsedDate) {
          throw new Error(
            `Dữ liệu không hợp lệ ở ứng viên "${candidateName || lmsCode || 'không rõ'}"`,
          )
        }

        const leaderInput = cleanCellText(item.leaderName).slice(0, 255)
        const matchedLeader = leaderInput
          ? leaderByNormName.get(normalizeLookupText(leaderInput))
          : undefined
        const managerLeaderCode = matchedLeader?.code || 'csv-import'
        const managerLeaderName = matchedLeader?.full_name || leaderInput || 'Import CSV'
        const managerRoleCode = matchedLeader?.role_code || 'LEGACY'

        const centerInput = cleanCellText(item.centerName).slice(0, 255)
        const matchedCenter = centerInput
          ? centerByNormName.get(normalizeLookupText(centerInput))
          : undefined
        const centerId = matchedCenter?.id ?? null
        const centerName = matchedCenter?.full_name || centerInput || 'Chưa xác định'

        const reviewerName = cleanCellText(item.reviewerName).slice(0, 255) || 'Chưa phân công'
        const evaluationScore = parseScoreCell(item.evaluationScore)
        const theoryScore = parseScoreCell(item.theoryScore)
        const finalScore = parseScoreCell(item.finalScore)
        const totalLesson = parseIntCell(item.totalLesson)
        const rawScoringStatus = cleanCellText(item.scoringStatus).slice(0, 100)
        const scoringStatus =
          rawScoringStatus || (evaluationScore !== null ? 'Đã chấm' : 'Chưa chấm')
        const trainingStatus = cleanCellText(item.trainingStatus).slice(0, 255) || null

        const incomingComparable = {
          leaderName: managerLeaderName,
          centerName,
          reviewerName,
          scoringStatus,
          evaluationScore,
          theoryScore,
          finalScore,
          totalLesson,
          trainingStatus,
        }

        const action = item.action === 'overwrite' ? 'overwrite' : 'insert'
        const targetDbId =
          typeof item.targetDbId === 'number' && Number.isInteger(item.targetDbId) && item.targetDbId > 0
            ? item.targetDbId
            : null

        if (action === 'overwrite' && targetDbId && existingById.has(targetDbId)) {
          const existingRecord = existingById.get(targetDbId)!
          const merged = resolveOverwriteScores(existingRecord, {
            scoringStatus,
            evaluationScore,
            theoryScore,
            finalScore,
            totalLesson,
            trainingStatus,
          })

          await client.query(
            `UPDATE lecture_review_applications
             SET
               manager_leader_code = $1,
               manager_leader_name = $2,
               manager_role_code = $3,
               center_id = $4,
               center_name = $5,
               reviewer_name = $6,
               scoring_status = $7,
               evaluation_score = $8,
               theory_score = $9,
               final_score = $10,
               total_lesson = $11,
               training_status = $12,
               updated_at = CURRENT_TIMESTAMP
             WHERE id = $13`,
            [
              managerLeaderCode,
              managerLeaderName,
              managerRoleCode,
              centerId,
              centerName,
              reviewerName,
              merged.scoringStatus,
              merged.evaluationScore,
              merged.theoryScore,
              merged.finalScore,
              merged.totalLesson,
              merged.trainingStatus,
              targetDbId,
            ],
          )

          // Update in-memory snapshot for subsequent rows in the same batch
          const updatedRec: ExistingLectureReviewRecord = {
            id: targetDbId,
            manager_leader_name: managerLeaderName,
            center_name: centerName,
            candidate_name: candidateName,
            lms_code: lmsCode,
            reviewer_name: reviewerName,
            review_date: parsedDate.iso,
            scoring_status: merged.scoringStatus,
            evaluation_score: merged.evaluationScore,
            theory_score: merged.theoryScore,
            final_score: merged.finalScore,
            total_lesson: merged.totalLesson,
            training_status: merged.trainingStatus,
          }
          existingById.set(targetDbId, updatedRec)
          overwrittenCount++
          continue
        }

        // For 'insert': skip only if an EXACT duplicate (3-field identity + all remaining fields) already exists
        const identityKey = buildIdentityKey(candidateName, lmsCode, parsedDate.iso)
        const sameIdentityList = existingByIdentity.get(identityKey) || []
        const isExactDuplicate = sameIdentityList.some(
          (rec) =>
            compareRemainingFields(dbRecordToComparable(rec), incomingComparable).length === 0,
        )
        if (isExactDuplicate) {
          skippedExactCount++
          continue
        }

        const insertRes = await client.query<{ id: number }>(
          `INSERT INTO lecture_review_applications (
             manager_leader_code,
             manager_leader_name,
             manager_role_code,
             center_id,
             center_name,
             candidate_name,
             lms_code,
             review_date,
             reviewer_name,
             teaching_block,
             material_bucket,
             material_key,
             material_file_name,
             material_file_type,
             material_file_size,
             registered_by_user_id,
             registered_by_email,
             scoring_status,
             evaluation_score,
             theory_score,
             final_score,
             total_lesson,
             training_status
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8::date, $9,
             NULL, NULL, NULL, NULL, NULL, NULL,
             $10, $11, $12, $13, $14, $15, $16, $17
           )
           RETURNING id`,
          [
            managerLeaderCode,
            managerLeaderName,
            managerRoleCode,
            centerId,
            centerName,
            candidateName,
            lmsCode,
            parsedDate.iso,
            reviewerName,
            access.appUserId,
            access.email,
            scoringStatus,
            evaluationScore,
            theoryScore,
            finalScore,
            totalLesson,
            trainingStatus,
          ],
        )

        const newId = Number(insertRes.rows[0]?.id || 0)
        const newRec: ExistingLectureReviewRecord = {
          id: newId,
          manager_leader_name: managerLeaderName,
          center_name: centerName,
          candidate_name: candidateName,
          lms_code: lmsCode,
          reviewer_name: reviewerName,
          review_date: parsedDate.iso,
          scoring_status: scoringStatus,
          evaluation_score: evaluationScore,
          theory_score: theoryScore,
          final_score: finalScore,
          total_lesson: totalLesson,
          training_status: trainingStatus,
        }
        sameIdentityList.push(newRec)
        existingByIdentity.set(identityKey, sameIdentityList)
        if (newId > 0) existingById.set(newId, newRec)
        insertedCount++
      }

      await client.query('COMMIT')

      const parts: string[] = []
      if (insertedCount > 0) parts.push(`thêm mới ${insertedCount} phiếu`)
      if (overwrittenCount > 0) parts.push(`ghi đè ${overwrittenCount} phiếu`)
      if (skippedExactCount > 0) parts.push(`bỏ qua ${skippedExactCount} dòng trùng hoàn toàn`)

      return NextResponse.json({
        success: true,
        data: {
          insertedCount,
          overwrittenCount,
          skippedExactCount,
        },
        message:
          parts.length > 0
            ? `Đã ${parts.join(', ')} thành công!`
            : 'Không có thay đổi nào được lưu.',
      })
    } catch (txError) {
      await client.query('ROLLBACK')
      throw txError
    } finally {
      client.release()
    }
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Không thể lưu dữ liệu Import CSV'
    console.error('[lecture-review-applications/import/commit][POST]', error)
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 },
    )
  }
}
