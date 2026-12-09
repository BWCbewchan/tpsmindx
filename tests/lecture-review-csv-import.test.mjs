import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadTs(relPath) {
  const source = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require: () => { throw new Error('No deps expected') } })
  return exports
}

const {
  buildCsvImportPreview,
  parseScoreCell,
  resolveOverwriteScores,
} = loadTs('../lib/lecture-review-csv-import.ts')

test('parseScoreCell converts 3T and Chưa đánh giá to null and normalizes comma decimals', () => {
  assert.equal(parseScoreCell('3T'), null)
  assert.equal(parseScoreCell('3t'), null)
  assert.equal(parseScoreCell('Chưa đánh giá'), null)
  assert.equal(parseScoreCell(''), null)
  assert.equal(parseScoreCell('7,92'), 7.92)
  assert.equal(parseScoreCell('9,166666667'), 9.166666667)
  assert.equal(parseScoreCell('8,294'), 8.294)
  assert.equal(parseScoreCell('8'), 8)
})

test('3-field identity check separates exact duplicates (all remaining fields match) from partial duplicates (with diffs & targetDbId)', () => {
  const existingDb = [
    {
      id: 15,
      manager_leader_name: 'Nguyễn Trung',
      center_name: 'Cần Thơ - 153Q Trần Hưng Đạo',
      candidate_name: 'Thạch Thảo',
      lms_code: 'thaot',
      reviewer_name: 'Thầy Trần Văn Nghĩa',
      review_date: '2026-11-27',
      scoring_status: 'Đã chấm',
      evaluation_score: 8,
      theory_score: 8.67,
      final_score: 8.2,
      total_lesson: 4,
      training_status: 'Đã hoàn thành tập huấn',
    },
    {
      id: 16,
      manager_leader_name: 'Nguyễn Trung',
      center_name: 'Cần Thơ - 153Q Trần Hưng Đạo',
      candidate_name: 'Trịnh Nhật Linh',
      lms_code: 'nhatt',
      reviewer_name: 'Thầy Trần Văn Nghĩa',
      review_date: '2026-11-27',
      scoring_status: 'Chưa chấm',
      evaluation_score: null,
      theory_score: null,
      final_score: null,
      total_lesson: 0,
      training_status: 'Chưa hoàn thành tập huấn',
    },
  ]

  const csv = [
    'Leader duyệt giảng,Cơ sở,Họ và tên ứng viên,Mã LMS,Giáo viên đăng ký,Tài liệu duyệt giảng,Ngày đăng ký duyệt giảng,Trạng thái chấm,Điểm duyệt giảng,Điểm lý thuyết,Điểm tổng kết,Tổng số bài học,Trạng thái,Tháng',
    // 1. Brand new row (with 3T -> null)
    'Phạm Tiến Thịnh,Hải Phòng,Hoàng Mạnh Hướng,huonghm,Thầy Phạm Tiến Thịnh,,03/06/2026,Đã chấm,"7,92",3T,3T,4,Đã hoàn thành tập huấn,06/2026',
    // 2. Exact duplicate with DB #15 (3-field key + ALL remaining fields identical)
    'Nguyễn Trung,Cần Thơ - 153Q Trần Hưng Đạo,Thạch Thảo,thaot,Thầy Trần Văn Nghĩa,,27/11/2026,Đã chấm,8,"8,67","8,2",4,Đã hoàn thành tập huấn,11/2026',
    // 3. Partial duplicate with DB #16 (same Name+LMS+Date, but scoring_status & evaluation_score differ)
    'Nguyễn Trung,Cần Thơ - 153Q Trần Hưng Đạo,Trịnh Nhật Linh,nhatt,Thầy Trần Văn Nghĩa,,27/11/2026,Đã chấm,"7,8",3T,3T,0,Chưa hoàn thành tập huấn,11/2026',
    // 4. Same Name+LMS but DIFFERENT date -> treated as brand new valid row
    'Nguyễn Trung,Cần Thơ - 153Q Trần Hưng Đạo,Thạch Thảo,thaot,Thầy Trần Văn Nghĩa,,29/11/2026,Đã chấm,8,"8,67","8,2",4,Đã hoàn thành tập huấn,11/2026',
    // 5. Exact duplicate inside CSV (repeats row #1 identically)
    'Phạm Tiến Thịnh,Hải Phòng,Hoàng Mạnh Hướng,huonghm,Thầy Phạm Tiến Thịnh,,03/06/2026,Đã chấm,"7,92",3T,3T,4,Đã hoàn thành tập huấn,06/2026',
    // 6. Partial duplicate inside CSV (same Name+LMS+Date as row #1, but evaluationScore differs)
    'Phạm Tiến Thịnh,Hải Phòng,Hoàng Mạnh Hướng,huonghm,Thầy Phạm Tiến Thịnh,,03/06/2026,Đã chấm,"8,5",3T,3T,4,Đã hoàn thành tập huấn,06/2026',
    // 7. Invalid row (bad date)
    'Phạm Tiến Thịnh,Hải Phòng,Nguyễn Văn Lỗi,loinv,Thầy Phạm Tiến Thịnh,,99/99/2026,Chưa chấm,,,,,Chưa hoàn thành tập huấn,',
  ].join('\n')

  const result = buildCsvImportPreview(csv, existingDb)

  assert.equal(result.summary.validCount, 2)
  assert.equal(result.validRows[0].lmsCode, 'huonghm')
  assert.equal(result.validRows[1].lmsCode, 'thaot')
  assert.equal(result.validRows[1].reviewDate, '2026-11-29')

  assert.equal(result.summary.exactDuplicateCount, 2)
  assert.equal(result.summary.exactDbCount, 1)
  assert.equal(result.summary.exactCsvCount, 1)

  assert.equal(result.summary.partialDuplicateCount, 2)
  assert.equal(result.summary.partialDbCount, 1)
  assert.equal(result.summary.partialCsvCount, 1)

  const dbPartial = result.partialDuplicates.find((r) => r.lmsCode === 'nhatt')
  assert.ok(dbPartial)
  assert.equal(dbPartial.targetDbId, 16)
  assert.deepEqual(
    Array.from(dbPartial.diffs, (d) => d.field),
    ['scoringStatus', 'evaluationScore'],
  )

  const csvPartial = result.partialDuplicates.find((r) => r.lmsCode === 'huonghm')
  assert.ok(csvPartial)
  assert.equal(csvPartial.targetDbId, null)
  assert.deepEqual(
    Array.from(csvPartial.diffs, (d) => d.field),
    ['evaluationScore'],
  )

  assert.equal(result.summary.invalidCount, 1)
})

test('DB evaluation_score on 125-point scale (e.g. 100) equals 8 on 10-point CSV scale without false diff', () => {
  const existingDb = [
    {
      id: 15,
      manager_leader_name: 'Nguyễn Trung',
      center_name: 'Cần Thơ - 153Q Trần Hưng Đạo',
      candidate_name: 'Thạch Thảo',
      lms_code: 'thaot',
      reviewer_name: 'Thầy Trần Văn Nghĩa',
      review_date: '2026-11-27',
      scoring_status: 'Đã chấm',
      evaluation_score: 100, // 100/125 = 8.0 on 10-point scale
      theory_score: null,
      final_score: 100, // raw DB value when theory_score is null -> displays as empty on UI
      total_lesson: null,
      training_status: 'Chưa hoàn thành tập huấn',
    },
  ]

  const csv = [
    'Leader duyệt giảng,Cơ sở,Họ và tên ứng viên,Mã LMS,Giáo viên đăng ký,Tài liệu duyệt giảng,Ngày đăng ký duyệt giảng,Trạng thái chấm,Điểm duyệt giảng,Điểm lý thuyết,Điểm tổng kết,Tổng số bài học,Trạng thái,Tháng',
    'Nguyễn Trung,Cần Thơ - 153Q Trần Hưng Đạo,Thạch Thảo,thaot,Thầy Trần Văn Nghĩa,,27/11/2026,Đã chấm,8,8.666666667,8.2,4,Đã hoàn thành tập huấn,11/2026',
  ].join('\n')

  const res = buildCsvImportPreview(csv, existingDb)
  assert.equal(res.summary.partialDuplicateCount, 1)
  const diffFields = Array.from(res.partialDuplicates[0].diffs, (d) => d.field)
  // evaluationScore (100/125 === 8) must NOT appear as a diff; finalScore shows Trống -> 8.2
  assert.ok(!diffFields.includes('evaluationScore'))
  assert.deepEqual(diffFields, ['theoryScore', 'finalScore', 'totalLesson', 'trainingStatus'])
  const finalDiff = res.partialDuplicates[0].diffs.find((d) => d.field === 'finalScore')
  assert.equal(finalDiff.existingValue, 'Trống')
  assert.equal(finalDiff.incomingValue, '8.2')

  // When DB score (98/125 = 7.84) is higher than CSV (7.8), evaluationScore is NOT reported as a diff
  const resLowerCsv = buildCsvImportPreview(
    [
      'Leader duyệt giảng,Cơ sở,Họ và tên ứng viên,Mã LMS,Giáo viên đăng ký,Tài liệu duyệt giảng,Ngày đăng ký duyệt giảng,Trạng thái chấm,Điểm duyệt giảng,Điểm lý thuyết,Điểm tổng kết,Tổng số bài học,Trạng thái,Tháng',
      'Nguyễn Trung,Cần Thơ - 153Q Trần Hưng Đạo,Thạch Thảo,thaot,Thầy Trần Văn Nghĩa,,27/11/2026,Đã chấm,7.8,,0,0,Chưa hoàn thành tập huấn,11/2026',
    ].join('\n'),
    [{ ...existingDb[0], evaluation_score: 98 }],
  )
  assert.equal(resLowerCsv.summary.partialDuplicateCount, 1)
  assert.ok(!Array.from(resLowerCsv.partialDuplicates[0].diffs, (d) => d.field).includes('evaluationScore'))
})

test('resolveOverwriteScores merges DB and CSV scores cleanly', () => {
  const merged1 = resolveOverwriteScores(
    {
      id: 16,
      manager_leader_name: 'Nguyễn Trung',
      center_name: 'Cần Thơ',
      candidate_name: 'Trịnh Nhật Linh',
      lms_code: 'nhatt',
      reviewer_name: 'Thầy Trần Văn Nghĩa',
      review_date: '2026-11-27',
      scoring_status: 'Đã chấm',
      evaluation_score: 98,
      theory_score: null,
      final_score: 98,
      total_lesson: null,
      training_status: 'Chưa hoàn thành tập huấn',
    },
    {
      scoringStatus: 'Đã chấm',
      evaluationScore: 7.8,
      theoryScore: 8.666666667,
      finalScore: 8.06,
      totalLesson: 4,
      trainingStatus: 'Đã hoàn thành tập huấn',
    },
  )

  assert.equal(merged1.evaluationScore, 98)
  assert.equal(merged1.theoryScore, 8.666666667)
  assert.equal(merged1.finalScore, 8.06)
  assert.equal(merged1.totalLesson, 4)
  assert.equal(merged1.trainingStatus, 'Đã hoàn thành tập huấn')

  const merged2 = resolveOverwriteScores(
    {
      id: 16,
      manager_leader_name: 'Nguyễn Trung',
      center_name: 'Cần Thơ',
      candidate_name: 'Trịnh Nhật Linh',
      lms_code: 'nhatt',
      reviewer_name: 'Thầy Trần Văn Nghĩa',
      review_date: '2026-11-27',
      scoring_status: 'Đã chấm',
      evaluation_score: 98,
      theory_score: 9,
      final_score: 8.19,
      total_lesson: 4,
      training_status: 'Đã hoàn thành tập huấn',
    },
    {
      scoringStatus: 'Đã chấm',
      evaluationScore: 8.5,
      theoryScore: 7.5,
      finalScore: 8.2,
      totalLesson: 2,
      trainingStatus: 'Chưa hoàn thành tập huấn',
    },
  )

  assert.equal(merged2.evaluationScore, 8.5)
  assert.equal(merged2.theoryScore, 9)
  assert.equal(merged2.finalScore, 8.2)
  assert.equal(merged2.totalLesson, 4)
  assert.equal(merged2.trainingStatus, 'Đã hoàn thành tập huấn')
})
