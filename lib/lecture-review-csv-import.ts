export interface ExistingLectureReviewRecord {
  id: number
  manager_leader_name: string | null
  center_name: string | null
  candidate_name: string | null
  lms_code: string | null
  reviewer_name: string | null
  review_date: string // YYYY-MM-DD
  scoring_status?: string | null
  evaluation_score?: number | string | null
  evaluation_details?: unknown
  theory_score?: number | string | null
  final_score?: number | string | null
  total_lesson?: number | string | null
  training_status?: string | null
}

export interface ParsedLectureReviewCsvRow {
  rowKey: string
  csvRowNumber: number
  leaderName: string
  centerName: string
  candidateName: string
  lmsCode: string
  reviewerName: string
  reviewDate: string // YYYY-MM-DD
  reviewDateDisplay: string // DD/MM/YYYY
  scoringStatus: string | null
  evaluationScore: number | null
  theoryScore: number | null
  finalScore: number | null
  totalLesson: number | null
  trainingStatus: string | null
  monthDisplay: string
}

export interface FieldDiff {
  field: string
  label: string
  existingValue: string
  incomingValue: string
}

export interface DuplicateMatchInfo {
  source: 'db' | 'csv'
  dbId?: number
  refLabel: string // e.g. "DB #15" or "CSV dòng #48"
  lmsCode: string
  candidateName: string
  reviewDate: string // DD/MM/YYYY
  leaderName: string
  centerName: string
  reviewerName: string
  scoringStatus: string | null
  evaluationScore: number | null
  theoryScore: number | null
  finalScore: number | null
  totalLesson: number | null
  trainingStatus: string | null
  diffs: FieldDiff[]
}

export interface ClassifiedDuplicateRow extends ParsedLectureReviewCsvRow {
  duplicateType: 'exact' | 'partial'
  duplicateSource: 'db' | 'csv' | 'both'
  reason: string
  targetDbId: number | null
  diffs: FieldDiff[]
  matches: DuplicateMatchInfo[]
}

export interface InvalidCsvRow {
  csvRowNumber: number
  candidateName: string
  lmsCode: string
  reviewDateRaw: string
  errors: string[]
}

export interface CsvImportPreviewResult {
  summary: {
    totalRows: number
    validCount: number
    partialDuplicateCount: number
    partialDbCount: number
    partialCsvCount: number
    exactDuplicateCount: number
    exactDbCount: number
    exactCsvCount: number
    invalidCount: number
  }
  validRows: ParsedLectureReviewCsvRow[]
  partialDuplicates: ClassifiedDuplicateRow[]
  exactDuplicates: ClassifiedDuplicateRow[]
  invalidRows: InvalidCsvRow[]
}

export function normalizeLookupText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function cleanCellText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function detectCsvDelimiter(text: string): string {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5)
  if (lines.length === 0) return ','

  const candidates = [',', ';', '\t']
  let best = ','
  let bestScore = -1

  for (const delim of candidates) {
    let total = 0
    for (const line of lines) {
      let inQuotes = false
      let count = 0
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]
        if (ch === '"') inQuotes = !inQuotes
        else if (!inQuotes && ch === delim) count++
      }
      total += count
    }
    if (total > bestScore) {
      bestScore = total
      best = delim
    }
  }

  return bestScore > 0 ? best : ','
}

export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const delimiter = detectCsvDelimiter(clean)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows
}

export function parseScoreCell(value: unknown): number | null {
  const s = cleanCellText(value)
  if (!s || /^chưa đánh giá$/i.test(s) || /^3t$/i.test(s) || s === '-' || s === '—') {
    return null
  }
  const num = Number(s.replace(',', '.'))
  if (!Number.isFinite(num) || num < 0) return null
  return num
}

export function parseIntCell(value: unknown): number | null {
  const s = cleanCellText(value)
  if (!s || /^3t$/i.test(s) || s === '-' || s === '—') return null
  const num = Number.parseInt(s, 10)
  return Number.isFinite(num) && num >= 0 ? num : null
}

export function parseReviewDateCell(
  value: unknown,
): { iso: string; display: string; monthDisplay: string } | null {
  const s = cleanCellText(value)
  if (!s) return null

  let year = 0
  let month = 0
  let day = 0

  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)

  if (dmy) {
    day = Number(dmy[1])
    month = Number(dmy[2])
    year = Number(dmy[3])
  } else if (ymd) {
    year = Number(ymd[1])
    month = Number(ymd[2])
    day = Number(ymd[3])
  } else {
    return null
  }

  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }

  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  const dd = String(day).padStart(2, '0')
  const mm = String(month).padStart(2, '0')
  return {
    iso: `${year}-${mm}-${dd}`,
    display: `${dd}/${mm}/${year}`,
    monthDisplay: `${mm}/${year}`,
  }
}

export function formatIsoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '')
}

export function buildIdentityKey(
  candidateName: unknown,
  lmsCode: unknown,
  reviewDateIso: string,
): string {
  return `${normalizeLookupText(candidateName)}|${cleanCellText(lmsCode).toLowerCase()}|${String(reviewDateIso || '').slice(0, 10)}`
}

type ComparablePayload = {
  leaderName: string
  centerName: string
  reviewerName: string
  scoringStatus: string | null
  evaluationScore: number | null
  theoryScore: number | null
  finalScore: number | null
  totalLesson: number | null
  trainingStatus: string | null
}

function fmtDiffVal(val: string | number | null | undefined): string {
  if (val === null || val === undefined || String(val).trim() === '') return 'Trống'
  return String(val)
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeLookupText(a) === normalizeLookupText(b)
}

function sameNumber(a: number | null | undefined, b: number | null | undefined): boolean {
  const na = a === null || a === undefined ? null : Number(a)
  const nb = b === null || b === undefined ? null : Number(b)
  if (na === null || nb === null) return na === nb
  return Math.abs(na - nb) < 1e-6
}

function hasHigherIncomingNumber(
  existing: number | null | undefined,
  incoming: number | null | undefined,
): boolean {
  const inc = incoming === null || incoming === undefined ? null : Number(incoming)
  if (inc === null) return false
  const ex = existing === null || existing === undefined ? null : Number(existing)
  if (ex === null) return true
  return inc - ex > 1e-6
}

export function compareRemainingFields(
  existing: ComparablePayload,
  incoming: ComparablePayload,
): FieldDiff[] {
  const diffs: FieldDiff[] = []

  if (!sameText(existing.leaderName, incoming.leaderName)) {
    diffs.push({
      field: 'leaderName',
      label: 'Leader duyệt giảng',
      existingValue: fmtDiffVal(existing.leaderName),
      incomingValue: fmtDiffVal(incoming.leaderName),
    })
  }
  if (!sameText(existing.centerName, incoming.centerName)) {
    diffs.push({
      field: 'centerName',
      label: 'Cơ sở',
      existingValue: fmtDiffVal(existing.centerName),
      incomingValue: fmtDiffVal(incoming.centerName),
    })
  }
  if (!sameText(existing.reviewerName, incoming.reviewerName)) {
    diffs.push({
      field: 'reviewerName',
      label: 'Giáo viên đăng ký',
      existingValue: fmtDiffVal(existing.reviewerName),
      incomingValue: fmtDiffVal(incoming.reviewerName),
    })
  }
  if (!sameText(existing.scoringStatus, incoming.scoringStatus)) {
    diffs.push({
      field: 'scoringStatus',
      label: 'Trạng thái chấm',
      existingValue: fmtDiffVal(existing.scoringStatus),
      incomingValue: fmtDiffVal(incoming.scoringStatus),
    })
  }
  if (hasHigherIncomingNumber(existing.evaluationScore, incoming.evaluationScore)) {
    diffs.push({
      field: 'evaluationScore',
      label: 'Điểm duyệt giảng',
      existingValue: fmtDiffVal(existing.evaluationScore),
      incomingValue: fmtDiffVal(incoming.evaluationScore),
    })
  }
  if (hasHigherIncomingNumber(existing.theoryScore, incoming.theoryScore)) {
    diffs.push({
      field: 'theoryScore',
      label: 'Điểm lý thuyết',
      existingValue: fmtDiffVal(existing.theoryScore),
      incomingValue: fmtDiffVal(incoming.theoryScore),
    })
  }
  if (hasHigherIncomingNumber(existing.finalScore, incoming.finalScore)) {
    diffs.push({
      field: 'finalScore',
      label: 'Điểm tổng kết',
      existingValue: fmtDiffVal(existing.finalScore),
      incomingValue: fmtDiffVal(incoming.finalScore),
    })
  }
  if (hasHigherIncomingNumber(existing.totalLesson, incoming.totalLesson)) {
    diffs.push({
      field: 'totalLesson',
      label: 'Tổng số bài học',
      existingValue: fmtDiffVal(existing.totalLesson),
      incomingValue: fmtDiffVal(incoming.totalLesson),
    })
  }
  if (!sameText(existing.trainingStatus, incoming.trainingStatus)) {
    diffs.push({
      field: 'trainingStatus',
      label: 'Trạng thái',
      existingValue: fmtDiffVal(existing.trainingStatus),
      incomingValue: fmtDiffVal(incoming.trainingStatus),
    })
  }

  return diffs
}

function hasRubricEvalDetails(details: unknown): boolean {
  if (!details || typeof details !== 'object') return false
  const record = details as Record<string, unknown>
  if (typeof record.totalScore === 'number' && Number.isFinite(record.totalScore)) return true
  if (
    record.scores &&
    typeof record.scores === 'object' &&
    Object.keys(record.scores as Record<string, unknown>).length > 0
  ) {
    return true
  }
  return false
}

function normalizeDbEvalScore10(raw: unknown, evaluationDetails?: unknown): number | null {
  const num = parseScoreCell(raw)
  if (num === null || num <= 0) return null
  const isRubricScale125 = num > 10 || hasRubricEvalDetails(evaluationDetails)
  return isRubricScale125 ? (num / 125) * 10 : num
}

function normalizeDbTheoryScore10(raw: unknown): number | null {
  const num = parseScoreCell(raw)
  if (num === null) return null
  return num > 10 ? (num / 100) * 10 : num
}

function normalizeDbFinalScore10(
  dg10: number | null,
  lt10: number | null,
  rawFinal: unknown,
  evaluationDetails?: unknown,
): number | null {
  if (dg10 === null || lt10 === null) return null
  const rawNum = parseScoreCell(rawFinal)
  if (!hasRubricEvalDetails(evaluationDetails) && rawNum !== null && rawNum <= 10) return rawNum
  return Math.round((dg10 * 0.7 + lt10 * 0.3) * 1000) / 1000
}

export function dbRecordToComparable(record: ExistingLectureReviewRecord): ComparablePayload {
  const evalScore10 = normalizeDbEvalScore10(record.evaluation_score, record.evaluation_details)
  const theoryScore10 = normalizeDbTheoryScore10(record.theory_score)
  const finalScore10 = normalizeDbFinalScore10(
    evalScore10,
    theoryScore10,
    record.final_score,
    record.evaluation_details,
  )
  const rawScoring = cleanCellText(record.scoring_status)
  return {
    leaderName: cleanCellText(record.manager_leader_name),
    centerName: cleanCellText(record.center_name),
    reviewerName: cleanCellText(record.reviewer_name),
    scoringStatus: rawScoring || (evalScore10 !== null ? 'Đã chấm' : 'Chưa chấm'),
    evaluationScore: evalScore10,
    theoryScore: theoryScore10,
    finalScore: finalScore10,
    totalLesson: parseIntCell(record.total_lesson),
    trainingStatus: cleanCellText(record.training_status) || null,
  }
}

export function resolveOverwriteScores(
  existing: ExistingLectureReviewRecord,
  incoming: {
    scoringStatus: string | null
    evaluationScore: number | null
    theoryScore: number | null
    finalScore: number | null
    totalLesson: number | null
    trainingStatus: string | null
  },
): {
  scoringStatus: string | null
  evaluationScore: number | null
  theoryScore: number | null
  finalScore: number | null
  totalLesson: number | null
  trainingStatus: string | null
} {
  const existingEvalRaw = parseScoreCell(existing.evaluation_score)
  const existingEval10 = normalizeDbEvalScore10(existing.evaluation_score, existing.evaluation_details)
  const incomingEval = incoming.evaluationScore
  const evaluationScore =
    existingEval10 !== null && (incomingEval === null || existingEval10 >= incomingEval)
      ? existingEvalRaw
      : incomingEval

  const existingTheoryRaw = parseScoreCell(existing.theory_score)
  const existingTheory10 = normalizeDbTheoryScore10(existing.theory_score)
  const incomingTheory = incoming.theoryScore
  const theoryScore =
    existingTheory10 !== null && (incomingTheory === null || existingTheory10 >= incomingTheory)
      ? existingTheoryRaw
      : incomingTheory

  const existingFinal10 = normalizeDbFinalScore10(
    existingEval10,
    existingTheory10,
    existing.final_score,
    existing.evaluation_details,
  )
  const incomingFinal = incoming.finalScore
  const finalScore =
    existingFinal10 !== null && (incomingFinal === null || existingFinal10 >= incomingFinal)
      ? existingFinal10
      : incomingFinal

  const existingLesson = parseIntCell(existing.total_lesson)
  const incomingLesson = incoming.totalLesson
  const totalLesson =
    existingLesson !== null && (incomingLesson === null || existingLesson >= incomingLesson)
      ? existingLesson
      : incomingLesson

  const existingScoring = cleanCellText(existing.scoring_status)
  const scoringStatus =
    existingScoring === 'Đã chấm' ||
    incoming.scoringStatus === 'Đã chấm' ||
    (evaluationScore !== null && evaluationScore > 0)
      ? 'Đã chấm'
      : incoming.scoringStatus || existingScoring || 'Chưa chấm'

  const existingTraining = cleanCellText(existing.training_status) || null
  const trainingStatus =
    existingTraining === 'Đã hoàn thành tập huấn' ||
    incoming.trainingStatus === 'Đã hoàn thành tập huấn'
      ? 'Đã hoàn thành tập huấn'
      : incoming.trainingStatus || existingTraining

  return {
    scoringStatus,
    evaluationScore,
    theoryScore,
    finalScore,
    totalLesson,
    trainingStatus,
  }
}

type ColumnMap = {
  leader: number
  center: number
  candidateName: number
  lmsCode: number
  reviewer: number
  reviewDate: number
  scoringStatus: number
  evaluationScore: number
  theoryScore: number
  finalScore: number
  totalLesson: number
  trainingStatus: number
  month: number
}

const HEADER_ALIASES: Record<keyof ColumnMap, string[]> = {
  leader: ['leader duyet giang', 'te leader', 'leader quan ly', 'leader'],
  center: ['co so', 'center'],
  candidateName: ['ho va ten ung vien', 'ho ten ung vien', 'ung vien', 'ho va ten'],
  lmsCode: ['ma lms', 'lms code', 'lms'],
  reviewer: ['giao vien dang ky', 'ban giam khao', 'giam khao', 'nguoi danh gia'],
  reviewDate: ['ngay dang ky duyet giang', 'ngay duyet giang', 'review date'],
  scoringStatus: ['trang thai cham', 'check cham diem'],
  evaluationScore: ['diem duyet giang', 'danh gia', 'evaluation score'],
  theoryScore: ['diem ly thuyet', 'diem lt', 'theory score'],
  finalScore: ['diem tong ket', 'final score'],
  totalLesson: ['tong so bai hoc', 'total lesson', 'so bai hoc'],
  trainingStatus: ['trang thai', 'training status'],
  month: ['thang', 'month'],
}

function resolveColumnMap(headerRow: string[]): ColumnMap {
  const normalizedHeaders = headerRow.map((h) => normalizeLookupText(h))
  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const exactIdx = normalizedHeaders.findIndex((h) => h === alias)
      if (exactIdx !== -1) return exactIdx
    }
    return -1
  }

  return {
    leader: findCol(HEADER_ALIASES.leader),
    center: findCol(HEADER_ALIASES.center),
    candidateName: findCol(HEADER_ALIASES.candidateName),
    lmsCode: findCol(HEADER_ALIASES.lmsCode),
    reviewer: findCol(HEADER_ALIASES.reviewer),
    reviewDate: findCol(HEADER_ALIASES.reviewDate),
    scoringStatus: findCol(HEADER_ALIASES.scoringStatus),
    evaluationScore: findCol(HEADER_ALIASES.evaluationScore),
    theoryScore: findCol(HEADER_ALIASES.theoryScore),
    finalScore: findCol(HEADER_ALIASES.finalScore),
    totalLesson: findCol(HEADER_ALIASES.totalLesson),
    trainingStatus: findCol(HEADER_ALIASES.trainingStatus),
    month: findCol(HEADER_ALIASES.month),
  }
}

function getCell(row: string[], index: number): string {
  return index >= 0 && index < row.length ? row[index] : ''
}

export function buildCsvImportPreview(
  csvText: string,
  existingDbRows: ExistingLectureReviewRecord[],
): CsvImportPreviewResult {
  const rawRows = parseCsvText(csvText)
  if (rawRows.length < 2) {
    return {
      summary: {
        totalRows: 0,
        validCount: 0,
        partialDuplicateCount: 0,
        partialDbCount: 0,
        partialCsvCount: 0,
        exactDuplicateCount: 0,
        exactDbCount: 0,
        exactCsvCount: 0,
        invalidCount: 0,
      },
      validRows: [],
      partialDuplicates: [],
      exactDuplicates: [],
      invalidRows: [],
    }
  }

  const maxHeaderScan = Math.min(rawRows.length, 10)
  let headerRowIndex = 0
  let colMap = resolveColumnMap(rawRows[0])

  if (colMap.candidateName === -1 || colMap.lmsCode === -1 || colMap.reviewDate === -1) {
    for (let r = 1; r < maxHeaderScan; r++) {
      const candidate = resolveColumnMap(rawRows[r])
      if (
        candidate.candidateName !== -1 &&
        candidate.lmsCode !== -1 &&
        candidate.reviewDate !== -1
      ) {
        headerRowIndex = r
        colMap = candidate
        break
      }
    }
  }

  if (colMap.candidateName === -1 || colMap.lmsCode === -1 || colMap.reviewDate === -1) {
    const missing: string[] = []
    if (colMap.candidateName === -1) missing.push('Họ và tên ứng viên')
    if (colMap.lmsCode === -1) missing.push('Mã LMS')
    if (colMap.reviewDate === -1) missing.push('Ngày đăng ký duyệt giảng')
    throw new Error(
      `File CSV thiếu cột bắt buộc: ${missing.join(', ')}. Các cột đọc được ở dòng đầu: ${rawRows[0].filter(Boolean).slice(0, 8).join(' | ') || '(trống)'}`,
    )
  }

  // Index existing DB rows by 3-field identity key: (candidate_name + lms_code + review_date)
  const dbByIdentity = new Map<string, ExistingLectureReviewRecord[]>()
  for (const dbRow of existingDbRows) {
    const key = buildIdentityKey(dbRow.candidate_name, dbRow.lms_code, dbRow.review_date)
    const list = dbByIdentity.get(key) || []
    list.push(dbRow)
    dbByIdentity.set(key, list)
  }

  // Track earlier seen CSV rows by the same 3-field identity key
  const seenCsvByIdentity = new Map<string, ParsedLectureReviewCsvRow[]>()

  const validRows: ParsedLectureReviewCsvRow[] = []
  const partialDuplicates: ClassifiedDuplicateRow[] = []
  const exactDuplicates: ClassifiedDuplicateRow[] = []
  const invalidRows: InvalidCsvRow[] = []

  let exactDbCount = 0
  let exactCsvCount = 0
  let partialDbCount = 0
  let partialCsvCount = 0

  for (let i = headerRowIndex + 1; i < rawRows.length; i++) {
    const raw = rawRows[i]
    const csvRowNumber = i + 1

    const leaderName = cleanCellText(getCell(raw, colMap.leader))
    const centerName = cleanCellText(getCell(raw, colMap.center))
    const candidateName = cleanCellText(getCell(raw, colMap.candidateName))
    const lmsCode = cleanCellText(getCell(raw, colMap.lmsCode))
    const reviewerName = cleanCellText(getCell(raw, colMap.reviewer))
    const reviewDateRaw = cleanCellText(getCell(raw, colMap.reviewDate))

    // Ignore completely empty / trailing formula rows
    if (!leaderName && !centerName && !candidateName && !lmsCode && !reviewDateRaw) {
      continue
    }

    const errors: string[] = []
    if (!candidateName) errors.push('Thiếu Họ và tên ứng viên')
    if (!lmsCode) errors.push('Thiếu Mã LMS')
    const parsedDate = parseReviewDateCell(reviewDateRaw)
    if (!parsedDate) errors.push(`Ngày duyệt giảng không hợp lệ ("${reviewDateRaw || 'trống'}")`)

    if (errors.length > 0 || !parsedDate) {
      invalidRows.push({
        csvRowNumber,
        candidateName,
        lmsCode,
        reviewDateRaw,
        errors,
      })
      continue
    }

    const evaluationScore = parseScoreCell(getCell(raw, colMap.evaluationScore))
    const theoryScore = parseScoreCell(getCell(raw, colMap.theoryScore))
    const finalScore = parseScoreCell(getCell(raw, colMap.finalScore))
    const totalLesson = parseIntCell(getCell(raw, colMap.totalLesson))
    const rawScoringStatus = cleanCellText(getCell(raw, colMap.scoringStatus))
    const scoringStatus =
      rawScoringStatus || (evaluationScore !== null ? 'Đã chấm' : 'Chưa chấm')
    const trainingStatus = cleanCellText(getCell(raw, colMap.trainingStatus)) || null
    const monthDisplay =
      cleanCellText(getCell(raw, colMap.month)) || parsedDate.monthDisplay

    const parsed: ParsedLectureReviewCsvRow = {
      rowKey: `csv-${csvRowNumber}`,
      csvRowNumber,
      leaderName,
      centerName,
      candidateName,
      lmsCode,
      reviewerName,
      reviewDate: parsedDate.iso,
      reviewDateDisplay: parsedDate.display,
      scoringStatus,
      evaluationScore,
      theoryScore,
      finalScore,
      totalLesson,
      trainingStatus,
      monthDisplay,
    }

    const identityKey = buildIdentityKey(candidateName, lmsCode, parsedDate.iso)
    const dbMatches = dbByIdentity.get(identityKey) || []
    const csvMatches = seenCsvByIdentity.get(identityKey) || []

    if (dbMatches.length === 0 && csvMatches.length === 0) {
      validRows.push(parsed)
    } else {
      // Evaluate diffs against all matched DB and earlier CSV records
      const dbEvaluated: DuplicateMatchInfo[] = dbMatches.map((d) => {
        const comp = dbRecordToComparable(d)
        const diffs = compareRemainingFields(comp, parsed)
        return {
          source: 'db',
          dbId: d.id,
          refLabel: `DB #${d.id}`,
          lmsCode: cleanCellText(d.lms_code),
          candidateName: cleanCellText(d.candidate_name),
          reviewDate: formatIsoToDisplay(d.review_date),
          ...comp,
          diffs,
        }
      })

      const csvEvaluated: DuplicateMatchInfo[] = csvMatches.map((c) => {
        const diffs = compareRemainingFields(c, parsed)
        return {
          source: 'csv',
          refLabel: `CSV dòng #${c.csvRowNumber}`,
          lmsCode: c.lmsCode,
          candidateName: c.candidateName,
          reviewDate: c.reviewDateDisplay,
          leaderName: c.leaderName,
          centerName: c.centerName,
          reviewerName: c.reviewerName,
          scoringStatus: c.scoringStatus,
          evaluationScore: c.evaluationScore,
          theoryScore: c.theoryScore,
          finalScore: c.finalScore,
          totalLesson: c.totalLesson,
          trainingStatus: c.trainingStatus,
          diffs,
        }
      })

      const exactDbMatch = dbEvaluated.find((m) => m.diffs.length === 0)
      const exactCsvMatch = csvEvaluated.find((m) => m.diffs.length === 0)

      if (exactDbMatch || exactCsvMatch) {
        const duplicateSource =
          exactDbMatch && exactCsvMatch ? 'both' : exactDbMatch ? 'db' : 'csv'
        if (exactDbMatch) exactDbCount++
        else exactCsvCount++

        const exactMatches = [
          ...(exactDbMatch ? [exactDbMatch] : []),
          ...(exactCsvMatch ? [exactCsvMatch] : []),
        ]

        exactDuplicates.push({
          ...parsed,
          duplicateType: 'exact',
          duplicateSource,
          targetDbId: exactDbMatch?.dbId ?? null,
          diffs: [],
          reason:
            duplicateSource === 'db'
              ? `Trùng hoàn toàn tất cả thông tin với ${exactDbMatch!.refLabel} (không thêm vào)`
              : duplicateSource === 'csv'
                ? `Trùng hoàn toàn tất cả thông tin với ${exactCsvMatch!.refLabel} (không thêm vào)`
                : `Trùng hoàn toàn với ${exactDbMatch!.refLabel} và ${exactCsvMatch!.refLabel} (không thêm vào)`,
          matches: exactMatches,
        })
        continue
      }

      // Partial duplicate: 3-field identity matches, but 1+ remaining fields differ
      const primaryMatch = dbEvaluated[0] || csvEvaluated[0]
      const hasDb = dbEvaluated.length > 0
      const hasCsv = csvEvaluated.length > 0
      const duplicateSource = hasDb && hasCsv ? 'both' : hasDb ? 'db' : 'csv'

      if (hasDb) partialDbCount++
      else partialCsvCount++

      const diffLabels = primaryMatch.diffs.map((d) => d.label).join(', ')

      partialDuplicates.push({
        ...parsed,
        duplicateType: 'partial',
        duplicateSource,
        targetDbId: dbEvaluated[0]?.dbId ?? null,
        diffs: primaryMatch.diffs,
        reason: `Trùng Họ tên + Mã LMS + Ngày với ${primaryMatch.refLabel}, nhưng khác ${primaryMatch.diffs.length} trường: ${diffLabels}`,
        matches: [...dbEvaluated, ...csvEvaluated],
      })
    }

    const seenList = seenCsvByIdentity.get(identityKey) || []
    seenList.push(parsed)
    seenCsvByIdentity.set(identityKey, seenList)
  }

  return {
    summary: {
      totalRows:
        validRows.length +
        partialDuplicates.length +
        exactDuplicates.length +
        invalidRows.length,
      validCount: validRows.length,
      partialDuplicateCount: partialDuplicates.length,
      partialDbCount,
      partialCsvCount,
      exactDuplicateCount: exactDuplicates.length,
      exactDbCount,
      exactCsvCount,
      invalidCount: invalidRows.length,
    },
    validRows,
    partialDuplicates,
    exactDuplicates,
    invalidRows,
  }
}
