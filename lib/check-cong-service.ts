import { promises as fs } from 'fs'
import { createHash } from 'crypto'
import path from 'path'
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import * as XLSX from 'xlsx'
import pool from '@/lib/db'
import { createSupabaseS3Client, isSupabaseS3Configured } from '@/lib/supabase-s3'
import { SALARY_RANK_TABLE, parseSalaryRate, salaryRankForRate } from '@/lib/salary-rank-table'

export type SalaryAdjustment = {
  requestId: number
  type: 'bonus' | 'salary_reduction'
  amount: number | null
  description: string
}

export type CheckCongRecord = {
  checkKey: string
  centre: string
  type: string
  className: string
  course: string
  courseLine: string
  teacherName: string
  workEmail: string
  personalEmail: string
  username: string
  roleType: string
  status: string
  slotTime: string
  slotDuration: number
  effectiveDuration: number
  studentCount: number | null
  note: string
  managerNote: string
  confirmStatus: string
  confirmNote: string
  salaryAmount: number | null
  salaryRule: string
  payHours: number
  salaryBaseAmount?: number | null
  salaryAdjustments?: SalaryAdjustment[]
  salaryAppliedRank?: string | null
}

export type CheckCongSummary = {
  totalRecords: number
  checkedRecords: number
  uncheckedRecords: number
  classSessions: number
  officeHours: number
  totalSlotDuration: number
  totalEffectiveDuration: number
  estimatedSalary: number | null
  grossEstimatedSalary: number | null
  salaryTaxAmount: number | null
  checkRate: number
  monthLabel: string
}

type AdminTeacherRankingItem = {
  teacherName: string
  username: string
  workEmail: string
  checkedRecords: number
  totalRecords: number
  centres: string[]
}

type AdminMonthBase = {
  scoped: CheckCongRecord[]
  summary: CheckCongSummary
  analytics: {
    teacherCount: number
    checkedByType: Record<string, number>
    teacherRanking: AdminTeacherRankingItem[]
    topTeachers: AdminTeacherRankingItem[]
    monthLabel: string
  }
}

type ParsedCheckCongCsv = {
  headers: string[]
  rows: string[][]
  records: CheckCongRecord[]
  availableMonths: string[]
}

type StoredCheckCongImportFile = {
  id: number
  periodMonth: string
  originalFileName: string
  originalFileType: 'csv' | 'excel'
  sheetName: string | null
  s3Bucket: string
  s3Key: string
  fileSize: number
  recordCount: number
  contentSha256: string
  uploadedByEmail: string | null
  createdAt: string
}

type CheckCongImportResult = {
  savedPath: string
  recordCount: number
  files: Array<{
    month: string
    recordCount: number
    storagePath: string
  }>
  ignoredMonths: Array<{
    month: string
    recordCount: number
  }>
  sheetName?: string
}

const CSV_PATH =
  process.env.CHECK_CONG_CSV_PATH ||
  path.join(process.cwd(), 'public', 'data', 'check-cong-class.csv')

const STORAGE_BUCKET =
  process.env.CHECK_CONG_STORAGE_BUCKET || 'check-cong-data'

const STORAGE_PREFIX = (process.env.CHECK_CONG_STORAGE_PREFIX || 'check-cong')
  .replace(/^\/+|\/+$/g, '')

const ACTIVE_IMPORT_CACHE_TTL_MS = 30_000

const REQUIRED_HEADERS = [
  'Centre shortname',
  'Type',
  'Teacher name',
  'Work email',
  'Username',
  'Status',
  'Slot time',
]

let cached:
  | {
      loadedAt: number
      mtimeMs: number
      records: CheckCongRecord[]
      availableMonths: string[]
    }
  | undefined

let adminBaseCache:
  | {
      cacheKey: string
      months: string[]
      byMonth: Map<string, AdminMonthBase>
    }
  | undefined

let activeImportsCache:
  | {
      loadedAt: number
      files: StoredCheckCongImportFile[]
    }
  | undefined

const storageCsvCache = new Map<
  string,
  {
    loadedAt: number
    csvText: string
    parsed: ParsedCheckCongCsv
  }
>()

function parseCSVRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuote = false
  const source = text.replace(/^\uFEFF/, '')

  for (let i = 0; i < source.length; i++) {
    const char = source[i]

    if (char === '"') {
      if (inQuote && source[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        inQuote = !inQuote
      }
    } else if (char === ',' && !inQuote) {
      row.push(cell.trim())
      cell = ''
    } else if ((char === '\n' || char === '\r') && !inQuote) {
      if (char === '\r' && source[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some((value) => value !== '')) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }

  if (cell || row.length > 0) {
    row.push(cell.trim())
    if (row.some((value) => value !== '')) rows.push(row)
  }

  return rows
}

function serializeCSVRows(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = String(value ?? '')
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
        })
        .join(','),
    )
    .join('\r\n')
}

function isDurationColumn(header: string): boolean {
  const norm = normalizeToken(header)
  return (
    norm.includes('slot duration') ||
    norm.includes('effective duration') ||
    norm.includes('thoi luong') ||
    norm.includes('so gio') ||
    norm === 'duration'
  )
}

function formatWorkbookDurationCell(value: unknown): string {
  if (value == null) return ''

  // 1. Nếu là số (number): giữ nguyên số thập phân, không làm tròn
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return ''
    // Mã serial ngày của Excel cho ngày 1/5/2026 (46143), 2/5 (46144), 3/5 (46145) do gõ 1/5, 2/5, 3/5
    if (value === 46143) return '1.5'
    if (value === 46144) return '2.5'
    if (value === 46145) return '3.5'
    // Nếu số rơi vào khoảng 23.9 đến 24.1 (lỗi múi giờ 23:59:30)
    if (value >= 23.9 && value <= 24.1) return '1.5'
    return String(value)
  }

  // 2. Nếu là Date (do Excel auto-convert từ 1/5, 2/5, 3/5 hoặc format time)
  if (value instanceof Date) {
    // Làm tròn phút gần nhất để xử lý lệch 30s timezone Việt Nam (+0700)
    const roundedMs = Math.round(value.getTime() / 60000) * 60000
    const vnDate = new Date(roundedMs + 7 * 3600000)
    const vnMonth = vnDate.getUTCMonth() + 1
    const vnDay = vnDate.getUTCDate()
    const vnHour = vnDate.getUTCHours()
    const vnMinute = vnDate.getUTCMinutes()

    // Người dùng gõ 1/5, 2/5, 3/5 -> ngày 1, 2, 3 tháng 5
    if (vnMonth === 5 && (vnDay === 1 || vnDay === 2 || vnDay === 3)) {
      return String(vnDay + 0.5)
    }

    // Giờ gần nửa đêm (do ngày 01/05 bị lệch múi giờ thành 23h59)
    if (vnHour >= 23) {
      return '1.5'
    }

    // Nếu Date mang giá trị giờ:phút thực tế (<= 8 tiếng)
    if ((vnHour > 0 || vnMinute > 0) && vnHour <= 8) {
      const decHours = vnHour + vnMinute / 60
      return String(Number(decHours.toFixed(2)))
    }

    return ''
  }

  // 3. Nếu là chuỗi
  const str = String(value).trim()
  if (!str) return ''

  if (str === '23.99' || str === '23,99' || str === '23.98') {
    return '1.5'
  }

  // Chuỗi số thập phân (chấp nhận cả dấu phẩy 1,5 -> 1.5)
  const normalizedNumberStr = str.replace(',', '.')
  const num = Number(normalizedNumberStr)
  if (Number.isFinite(num)) {
    if (num >= 23.9 && num <= 24.1) return '1.5'
    return normalizedNumberStr
  }

  // Chuỗi date kiểu 2026-05-01 hoặc 2026-04-30
  if (str.includes('2026-05-01') || str.includes('2026-04-30')) {
    return '1.5'
  }
  if (str.includes('2026-05-02')) return '2.5'
  if (str.includes('2026-05-03')) return '3.5'

  // Chuỗi time 1:30 hoặc 01:30
  const timeMatch = str.match(/^0?(\d+):([0-5]\d)(?::[0-5]\d)?$/)
  if (timeMatch) {
    const h = Number(timeMatch[1])
    const m = Number(timeMatch[2])
    if (h <= 8) {
      return String(Number((h + m / 60).toFixed(2)))
    }
  }

  return str
}

function formatWorkbookCell(value: unknown): string {
  if (value == null) return ''
  if (value instanceof Date) {
    const year = value.getFullYear()
    const month = value.getMonth() + 1
    const day = value.getDate()
    const hour = value.getHours()
    const minute = value.getMinutes()
    const second = value.getSeconds()

    // Nếu ô Date thực chất do Excel tự động convert từ 1/5, 2/5, 3/5 (1.5h, 2.5h, 3.5h)
    if (
      month === 5 &&
      (day === 1 || day === 2 || day === 3) &&
      hour === 0 &&
      minute === 0 &&
      second === 0
    ) {
      return String(day + 0.5)
    }

    const monthStr = String(month).padStart(2, '0')
    const dayStr = String(day).padStart(2, '0')
    const hourStr = String(hour).padStart(2, '0')
    const minuteStr = String(minute).padStart(2, '0')
    const secondStr = String(second).padStart(2, '0')
    return `${year}-${monthStr}-${dayStr} ${hourStr}:${minuteStr}:${secondStr}`
  }
  return String(value).trim()
}

function validateCheckCongHeaders(headers: string[], fileTypeLabel: string) {
  const missingHeaders = REQUIRED_HEADERS.filter(
    (header) => !headers.includes(header),
  )

  if (missingHeaders.length > 0) {
    throw new Error(`${fileTypeLabel} thiếu cột: ${missingHeaders.join(', ')}`)
  }
}

function workbookBufferToCsvText(buffer: Buffer): {
  csvText: string
  sheetName: string
  recordCount: number
} {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) {
    throw new Error('File Excel không có sheet dữ liệu')
  }

  const worksheet = workbook.Sheets[sheetName]
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: false,
  })

  if (rawRows.length === 0) {
    return { csvText: '', sheetName, recordCount: 0 }
  }

  const headerRow = (rawRows[0] || []).map((cell) => String(cell ?? '').trim())
  const durationColumnIndices = new Set<number>()
  headerRow.forEach((colName, index) => {
    if (isDurationColumn(colName)) {
      durationColumnIndices.add(index)
    }
  })

  const rows = rawRows
    .map((row, rowIndex) => {
      // Dòng header giữ nguyên
      if (rowIndex === 0) {
        return row.map((cell) => String(cell ?? '').trim())
      }
      return row.map((cell, colIndex) => {
        if (durationColumnIndices.has(colIndex)) {
          return formatWorkbookDurationCell(cell)
        }
        return formatWorkbookCell(cell)
      })
    })
    .filter((row) => row.some((value) => value !== ''))

  const headers = rows[0] ?? []
  validateCheckCongHeaders(headers, 'File Excel')

  return {
    csvText: serializeCSVRows(rows),
    sheetName,
    recordCount: Math.max(0, rows.length - 1),
  }
}

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

function normalizeSearchText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function toNumber(value: string): number {
  const parsed = Number(value.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : 0
}

function fallbackDuration(recordHint?: {
  className?: string
  course?: string
  type?: string
}): number {
  if (!recordHint) return 0
  const cls = (recordHint.className || '').toUpperCase()
  const course = (recordHint.course || '').toUpperCase()

  // Các lớp Robotics Kindergarten MindX (ROB4B, ROB4I, KIND...) luôn có thời lượng chuẩn là 1.5 giờ
  if (
    cls.includes('KIND') ||
    cls.includes('ROB4') ||
    course.includes('KIND') ||
    course.includes('ROB4')
  ) {
    return 1.5
  }

  return 0
}

function parseDuration(
  value: unknown,
  recordHint?: { className?: string; course?: string; type?: string },
): number {
  if (value == null) return fallbackDuration(recordHint)
  const raw = String(value).trim()
  if (!raw) return fallbackDuration(recordHint)

  // Nhận diện lỗi múi giờ 23.99 (do ngày 01/05 bị lệch 30s thành 23:59:30)
  if (raw === '23.99' || raw === '23,99' || raw === '23.98') {
    return fallbackDuration(recordHint) || 1.5
  }

  // 1. Số chuẩn ("1.5", "1,5", "2", "3")
  const standardNumber = Number(raw.replace(',', '.'))
  if (Number.isFinite(standardNumber) && standardNumber > 0) {
    if (standardNumber >= 23.9 && standardNumber <= 24.1) {
      return fallbackDuration(recordHint) || 1.5
    }
    return standardNumber
  }

  // 2. Format Date do Excel tự convert từ "1/5", "2/5", "3/5" (tức 1.5h, 2.5h, 3.5h)
  if (raw.includes('2026-05-01') || raw.includes('2026-04-30')) {
    return 1.5
  }
  if (raw.includes('2026-05-02')) return 2.5
  if (raw.includes('2026-05-03')) return 3.5
  const dateMatch1 = raw.match(/^\d{4}-0?5-0?([123])(?:\s+00:00:00)?/)
  if (dateMatch1) {
    return Number(dateMatch1[1]) + 0.5
  }

  // Format Date đảo ngày/tháng: "2026-01-05" hoặc "2026-02-05", "2026-03-05"
  const dateMatch2 = raw.match(/^\d{4}-0?([123])-0?5(?:\s+00:00:00)?/)
  if (dateMatch2) {
    return Number(dateMatch2[1]) + 0.5
  }

  // 3. Chuỗi dạng phân số hoặc viết nhầm: "1/5" -> 1.5, "2/5" -> 2.5, "3/5" -> 3.5
  const fractionMatch = raw.match(/^([123])\/5$/)
  if (fractionMatch) {
    return Number(fractionMatch[1]) + 0.5
  }

  // 4. Chuỗi định dạng thời gian "1:30", "01:30", "01:30:00"
  const timeMatch = raw.match(/^0?(\d+):([0-5]\d)(?::[0-5]\d)?$/)
  if (timeMatch) {
    const hours = Number(timeMatch[1])
    const minutes = Number(timeMatch[2])
    return Number((hours + minutes / 60).toFixed(2))
  }

  return fallbackDuration(recordHint)
}

function toNullableNumber(value: string): number | null {
  const parsed = Number(value.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeToken(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function hasSmallPrivateClassMarker(value: string): boolean {
  return /(?:^|[^0-9])1\s*[:-]\s*[123](?:[^0-9]|$)/i.test(value)
}

function isSmallPrivateClass(record: {
  className: string
  course: string
  courseLine: string
}): boolean {
  return [record.className, record.course, record.courseLine].some(
    hasSmallPrivateClassMarker,
  )
}

function isCancelledWithTeacherOnDuty(status: string): boolean {
  return (
    status.includes('huy') &&
    status.includes('truc') &&
    !status.includes('khong truc') &&
    !status.includes('k truc')
  )
}

function countsTowardTotalHours(record: {
  type: string
  roleType: string
}): boolean {
  const type = normalizeToken(record.type)
  const role = normalizeToken(record.roleType)

  return (
    type === 'class' ||
    role === 'makeup' ||
    role === 'judge' ||
    role === 'supply'
  )
}

function trialOfflineSalary(record: {
  studentCount: number | null
  confirmStatus: string
}): Pick<CheckCongRecord, 'salaryAmount' | 'salaryRule' | 'payHours'> {
  const status = normalizeToken(record.confirmStatus)
  if (status.includes('gvien k truc') || status.includes('giao vien k truc')) {
    return {
      salaryAmount: 0,
      salaryRule: 'OFFICE HOURS Fixed/Trial offline cancel - không trực',
      payHours: 0,
    }
  }
  if (status.includes('truc 30p')) {
    return {
      salaryAmount: 50000,
      salaryRule: 'OFFICE HOURS Fixed/Trial offline cancel - trực 30 phút, không cộng tổng giờ',
      payHours: 0,
    }
  }
  if (isCancelledWithTeacherOnDuty(status) && status.includes('truc het gio')) {
    return {
      salaryAmount: 80000,
      salaryRule: 'OFFICE HOURS Fixed/Trial offline cancel - trực hết giờ, không cộng tổng giờ',
      payHours: 0,
    }
  }

  const students = Math.max(0, record.studentCount ?? 0)
  return {
    salaryAmount: Math.min(300000, 80000 + students * 30000),
    salaryRule: 'OFFICE HOURS Fixed/Trial offline: 80k + 30k/học viên, tối đa 300k',
    payHours: 0,
  }
}

function trialOnlineSalary(record: {
  studentCount: number | null
  confirmStatus: string
}): {
  salaryAmount: number
  salaryRule: string
  payHours: number
} {
  const status = normalizeToken(record.confirmStatus)
  if (status.includes('huy')) {
    const hasTeacherOnDuty = isCancelledWithTeacherOnDuty(status)
    return {
      salaryAmount: 40000,
      salaryRule:
        hasTeacherOnDuty
          ? 'OFFICE HOURS Trial online cancel - giáo viên có trực, không cộng tổng giờ'
          : 'OFFICE HOURS Trial online cancel sát giờ: 40k',
      payHours: 0,
    }
  }

  const students = Math.max(0, Math.min(record.studentCount ?? 0, 3))
  const amount = students <= 1 ? 40000 : students === 2 ? 60000 : 80000
  return {
    salaryAmount: amount,
    salaryRule: 'OFFICE HOURS Trial online: 40k/1 HV, 60k/2 HV, 80k/3 HV',
    payHours: 0,
  }
}

function calculateSalary(
  record: Omit<
    CheckCongRecord,
    'salaryAmount' | 'salaryRule' | 'payHours'
  >,
  hourlyRate: number | null,
): Pick<CheckCongRecord, 'salaryAmount' | 'salaryRule' | 'payHours'> {
  if (record.status !== 'CHECKED') {
    return { salaryAmount: 0, salaryRule: 'Unchecked - không tính lương', payHours: 0 }
  }

  const role = normalizeToken(record.roleType)
  const type = normalizeToken(record.type)
  let hours =
    record.effectiveDuration ||
    record.slotDuration ||
    fallbackDuration({
      className: record.className,
      course: record.course,
      type: record.type,
    }) ||
    0
  if (hours >= 20) {
    hours =
      fallbackDuration({
        className: record.className,
        course: record.course,
        type: record.type,
      }) || 1.5
  }
  const students = record.studentCount ?? 0

  // ── XỬ LÝ VAI TRÒ JUDGE (GIÁM KHẢO) ──
  // Nếu vai trò là Judge: rank lương tối đa chỉ là T5 (tương đương 150.000 VNĐ/giờ).
  // Nếu giáo viên có rank từ T6 trở lên (rate > 150.000đ), hạ xuống T5 (150.000đ).
  const isJudge = role === 'judge' || record.roleType?.toLowerCase().includes('judge')
  let effectiveHourlyRate = hourlyRate
  if (isJudge && effectiveHourlyRate !== null && effectiveHourlyRate !== undefined) {
    const RATE_T5 = 150000 // Mức lương của rank T5 (150.000 VNĐ/giờ)
    if (effectiveHourlyRate > RATE_T5) {
      effectiveHourlyRate = RATE_T5
    }
  }

  if (isJudge) {
    if (!effectiveHourlyRate) {
      return {
        salaryAmount: null,
        salaryRule: 'Judge: Thiếu rate theo giờ (tối đa rank T5)',
        payHours: hours,
      }
    }
    const isCapped = (hourlyRate ?? 0) > 150000
    return {
      salaryAmount: Math.round(effectiveHourlyRate * hours),
      salaryRule: isCapped
        ? 'Judge (hạ từ T6+ xuống rank T5): 100% x rate T5 (150k) x giờ'
        : 'Judge (rank <= T5): 100% x rate x giờ',
      payHours: hours,
    }
  }

  if (type === 'class') {
    if (!hourlyRate) {
      return { salaryAmount: null, salaryRule: 'Thiếu rate theo giờ', payHours: hours }
    }

    if (role === 'ta') {
      return {
        salaryAmount: Math.round(hourlyRate * hours * 0.75),
        salaryRule: 'CLASS TA: 75% x rate x giờ',
        payHours: hours,
      }
    }

    if (role === 'lec') {
      const smallPrivateClass = isSmallPrivateClass(record)
      const multiplier = students > 3 || smallPrivateClass ? 1 : 0.75
      return {
        salaryAmount: Math.round(hourlyRate * hours * multiplier),
        salaryRule:
          smallPrivateClass && students <= 3
            ? 'CLASS LEC lớp 1:1/1:2/1:3: 100% x rate x giờ'
            : multiplier === 1
              ? 'CLASS LEC: 100% x rate x giờ'
              : 'CLASS LEC thiếu sĩ số: 75% x rate x giờ',
        payHours: hours,
      }
    }

    return {
      salaryAmount: Math.round(hourlyRate * hours),
      salaryRule: 'CLASS vai trò khác: 100% x rate x giờ',
      payHours: hours,
    }
  }

  if (type === 'office_hours') {
    if (role === 'trial') return trialOnlineSalary(record)
    if (role === 'fixed') return trialOfflineSalary(record)

    if (role === 'makeup') {
      if (!hourlyRate) {
        return { salaryAmount: null, salaryRule: 'Thiếu rate theo giờ', payHours: hours }
      }
      const payHours = students > 3 ? hours : Math.min(hours, 1)
      const multiplier = students > 3 ? 1 : 0.75
      return {
        salaryAmount: Math.round(hourlyRate * payHours * multiplier),
        salaryRule:
          students > 3
            ? 'OFFICE HOURS Makeup > 3 HV: 100% x rate x giờ'
            : 'OFFICE HOURS Makeup <= 3 HV: 75% x rate x 1 giờ/ca',
        payHours,
      }
    }

    if (!hourlyRate) {
      return { salaryAmount: null, salaryRule: 'Thiếu rate theo giờ', payHours: hours }
    }
    return {
      salaryAmount: Math.round(hourlyRate * hours),
      salaryRule: 'Office hours khác (Makeup/Trial/Fixed): 100% x rate x giờ',
      payHours: hours,
    }
  }

  return { salaryAmount: 0, salaryRule: 'Không xác định loại công', payHours: 0 }
}

function makeCheckCongKey(record: {
  centre: string
  type: string
  className: string
  course: string
  courseLine: string
  teacherName: string
  workEmail: string
  personalEmail: string
  username: string
  roleType: string
  slotTime: string
}): string {
  const raw = [
    record.workEmail,
    record.personalEmail,
    record.username,
    record.teacherName,
    record.slotTime,
    record.type,
    record.roleType,
    record.className,
    record.course,
    record.courseLine,
    record.centre,
  ]
    .map(normalizeSearchText)
    .join('|')
  return createHash('sha1').update(raw).digest('hex')
}

function rowToRecord(row: Record<string, string>): CheckCongRecord {
  const className = row['Class name'] || ''
  const course = row.Course || ''
  const type = row.Type || ''
  const recordHint = { className, course, type }

  const base = {
    centre: row['Centre shortname'] || '',
    type,
    className,
    course,
    courseLine: row['Course Line'] || '',
    teacherName: row['Teacher name'] || '',
    workEmail: row['Work email'] || '',
    personalEmail: row['Personal email'] || '',
    username: row.Username || '',
    roleType: row['Class role/Office hour type'] || '',
    status: row.Status || '',
    slotTime: row['Slot time'] || '',
    slotDuration: parseDuration(row['Slot duration'] || '', recordHint),
    // Chỉ suy ra thời lượng từ tên lớp khi cả nguồn không có giờ slot.
    // Effective duration để trống phải dùng slot duration khi tính công.
    effectiveDuration: parseDuration(row['Effective duration'] || ''),
    studentCount: toNullableNumber(row['Student count'] || ''),
    note: row.Note || '',
    managerNote: row['Manager Note'] || '',
    confirmStatus: row['Confirm Status (OH only)'] || '',
    confirmNote: row['Confirm Note (OH only)'] || '',
  }

  return {
    checkKey: makeCheckCongKey(base),
    ...base,
    salaryAmount: 0,
    salaryRule: '',
    payHours: 0,
  }
}

function rowsToParsedCheckCongCsv(rows: string[], fileTypeLabel: string): ParsedCheckCongCsv
function rowsToParsedCheckCongCsv(rows: string[][], fileTypeLabel: string): ParsedCheckCongCsv
function rowsToParsedCheckCongCsv(
  inputRows: string[] | string[][],
  fileTypeLabel: string,
): ParsedCheckCongCsv {
  const rows =
    typeof inputRows[0] === 'string'
      ? parseCSVRows((inputRows as string[]).join('\n'))
      : (inputRows as string[][])
  const headers = rows[0] ?? []
  validateCheckCongHeaders(headers, fileTypeLabel)

  const records = rows
    .slice(1)
    .map((values) => {
      const row: Record<string, string> = {}
      headers.forEach((header, index) => {
        row[header] = values[index] || ''
      })
      return rowToRecord(row)
    })
    .filter((record) => record.username || record.workEmail || record.personalEmail)

  return {
    headers,
    rows,
    records,
    availableMonths: uniqueMonthKeys(records),
  }
}

function parseCheckCongCsvText(
  csvText: string,
  fileTypeLabel = 'File CSV',
): ParsedCheckCongCsv {
  return rowsToParsedCheckCongCsv(parseCSVRows(csvText), fileTypeLabel)
}

function getRecordMonth(record: CheckCongRecord): string {
  const date = parseSlotDate(record.slotTime)
  if (!date) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function splitParsedCsvByMonth(parsed: ParsedCheckCongCsv): Map<string, string[][]> {
  const byMonth = new Map<string, string[][]>()

  parsed.rows.slice(1).forEach((values) => {
    const row: Record<string, string> = {}
    parsed.headers.forEach((header, index) => {
      row[header] = values[index] || ''
    })
    const record = rowToRecord(row)
    if (!record.username && !record.workEmail && !record.personalEmail) return
    const month = getRecordMonth(record)
    if (!month) {
      throw new Error(
        `Không xác định được tháng từ Slot time: ${record.slotTime || '(trống)'}`,
      )
    }
    const current = byMonth.get(month) || [parsed.headers]
    current.push(values)
    byMonth.set(month, current)
  })

  if (byMonth.size === 0) {
    throw new Error('File không có dòng công hợp lệ để import')
  }

  return byMonth
}

function selectPrimaryImportMonth(groupedRows: Map<string, string[][]>): {
  month: string
  rows: string[][]
  ignoredMonths: Array<{ month: string; recordCount: number }>
} {
  const groups = Array.from(groupedRows, ([month, rows]) => ({
    month,
    rows,
    recordCount: Math.max(0, rows.length - 1),
  })).sort(
    (left, right) =>
      right.recordCount - left.recordCount || right.month.localeCompare(left.month),
  )

  const primary = groups[0]
  if (!primary) {
    throw new Error('File không có dòng công hợp lệ để import')
  }

  if (groups[1]?.recordCount === primary.recordCount) {
    throw new Error(
      'Không xác định được tháng chính vì file có nhiều tháng với số dòng bằng nhau. Vui lòng tách thành từng file theo tháng.',
    )
  }

  return {
    month: primary.month,
    rows: primary.rows,
    ignoredMonths: groups.slice(1).map(({ month, recordCount }) => ({
      month,
      recordCount,
    })),
  }
}

function parseSlotDate(slotTime: string): Date | null {
  const raw = slotTime.trim()
  if (!raw) return null

  const monthNames: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  }

  const buildDate = (
    year: number,
    month: number,
    day: number,
    timeText = '',
  ) => {
    const time = timeText
      .trim()
      .match(/^(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?/)
    const hour = time ? Number(time[1] || 0) : 0
    const minute = time ? Number(time[2] || 0) : 0
    const second = time ? Number(time[3] || 0) : 0
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return null
    }
    const parsed = new Date(year, month - 1, day, hour, minute, second)
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null
    }
    return parsed
  }

  const iso = raw.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}:\d{1,2}(?::\d{1,2})?))?/,
  )
  if (iso) {
    return buildDate(Number(iso[1]), Number(iso[2]), Number(iso[3]), iso[4])
  }

  const englishDate = raw.match(
    /^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})(?:\s+(\d{1,2}:\d{1,2}(?::\d{1,2})?))?/,
  )
  if (englishDate) {
    const month = monthNames[englishDate[1].toLowerCase()]
    if (month) {
      return buildDate(
        Number(englishDate[3]),
        month,
        Number(englishDate[2]),
        englishDate[4],
      )
    }
  }

  const slashDateFirst = raw.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{1,2}(?::\d{1,2})?))?/,
  )
  if (slashDateFirst) {
    const day = Number(slashDateFirst[1])
    const month = Number(slashDateFirst[2])
    const year = Number(slashDateFirst[3])
    return buildDate(year, month, day, slashDateFirst[4])
  }

  const slashTimeFirst = raw.match(
    /^(\d{1,2}:\d{1,2}(?::\d{1,2})?)\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/,
  )
  if (slashTimeFirst) {
    const day = Number(slashTimeFirst[2])
    const month = Number(slashTimeFirst[3])
    const year = Number(slashTimeFirst[4])
    return buildDate(year, month, day, slashTimeFirst[1])
  }

  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

function sameMonth(record: CheckCongRecord, month: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(month)) return true
  const date = parseSlotDate(record.slotTime)
  if (!date) return false
  const yyyyMm = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0',
  )}`
  return yyyyMm === month
}

function uniqueMonthKeys(records: CheckCongRecord[]): string[] {
  return Array.from(
    new Set(
      records
        .map((record) => {
          const date = parseSlotDate(record.slotTime)
          if (!date) return ''
          return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
            2,
            '0',
          )}`
        })
        .filter(Boolean),
    ),
  ).sort((a, b) => b.localeCompare(a))
}

function buildSummary(records: CheckCongRecord[], month: string): CheckCongSummary {
  const checked = records.filter((record) => record.status === 'CHECKED')
  const uncheckedRecords = records.filter((record) => record.status === 'UNCHECKED')
  const classSessions = records.filter((record) => record.type === 'CLASS')
  const officeHours = records.filter((record) => record.type === 'OFFICE_HOURS')
  const recordsCountedInTotalHours = checked.filter(countsTowardTotalHours)
  const totalEffectiveDuration = recordsCountedInTotalHours.reduce(
    (sum, record) => sum + record.payHours,
    0,
  )
  const totalSlotDuration = recordsCountedInTotalHours.reduce(
    (sum, record) => sum + record.slotDuration,
    0,
  )
  const salaryValues = checked.map((record) => record.salaryAmount)
  const grossEstimatedSalary: number | null = salaryValues.some((value) => value == null)
    ? null
    : salaryValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const salaryTaxAmount =
    grossEstimatedSalary != null && grossEstimatedSalary > 5000000
      ? Math.round(grossEstimatedSalary * 0.1)
      : grossEstimatedSalary == null
        ? null
        : 0
  const estimatedSalary =
    grossEstimatedSalary == null || salaryTaxAmount == null
      ? null
      : grossEstimatedSalary - salaryTaxAmount

  return {
    totalRecords: records.length,
    checkedRecords: checked.length,
    uncheckedRecords: uncheckedRecords.length,
    classSessions: classSessions.length,
    officeHours: officeHours.length,
    totalSlotDuration,
    totalEffectiveDuration,
    estimatedSalary,
    grossEstimatedSalary,
    salaryTaxAmount,
    checkRate: records.length > 0 ? (checked.length / records.length) * 100 : 0,
    monthLabel: /^\d{4}-\d{2}$/.test(month) ? month : 'all',
  }
}

function isMissingRelationError(error: unknown): boolean {
  return (error as { code?: string })?.code === '42P01'
}

function mapImportFileRow(row: Record<string, unknown>): StoredCheckCongImportFile {
  return {
    id: Number(row.id),
    periodMonth: String(row.period_month ?? ''),
    originalFileName: String(row.original_file_name ?? ''),
    originalFileType: String(row.original_file_type || 'csv') as 'csv' | 'excel',
    sheetName: row.sheet_name == null ? null : String(row.sheet_name),
    s3Bucket: String(row.s3_bucket ?? ''),
    s3Key: String(row.s3_key ?? ''),
    fileSize: Number(row.file_size ?? 0),
    recordCount: Number(row.record_count ?? 0),
    contentSha256: String(row.content_sha256 ?? ''),
    uploadedByEmail:
      row.uploaded_by_email == null ? null : String(row.uploaded_by_email),
    createdAt:
      row.created_at == null
        ? new Date().toISOString()
        : new Date(String(row.created_at)).toISOString(),
  }
}

async function waitForMigrationInit() {
  if (!global.migrationInitPromise) return
  await global.migrationInitPromise.catch(() => undefined)
}

async function ensureCheckCongImportTable() {
  await waitForMigrationInit()
  await pool.query(`
    CREATE TABLE IF NOT EXISTS check_cong_import_files (
      id BIGSERIAL PRIMARY KEY,
      period_month VARCHAR(7) NOT NULL CHECK (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
      original_file_name TEXT NOT NULL,
      original_file_type VARCHAR(20) NOT NULL DEFAULT 'csv'
        CHECK (original_file_type IN ('csv', 'excel')),
      sheet_name TEXT,
      s3_bucket TEXT NOT NULL,
      s3_key TEXT NOT NULL,
      file_size BIGINT NOT NULL DEFAULT 0,
      record_count INTEGER NOT NULL DEFAULT 0,
      content_sha256 VARCHAR(64) NOT NULL,
      uploaded_by_email VARCHAR(255),
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      activated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE check_cong_import_files
      ADD COLUMN IF NOT EXISTS sheet_name TEXT,
      ADD COLUMN IF NOT EXISTS uploaded_by_email VARCHAR(255),
      ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP;

    CREATE INDEX IF NOT EXISTS idx_check_cong_import_files_period_active
      ON check_cong_import_files(period_month, is_active, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_check_cong_import_files_created
      ON check_cong_import_files(created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_check_cong_import_active_month
      ON check_cong_import_files(period_month)
      WHERE is_active IS TRUE;
  `)
}

async function listActiveCheckCongImportFiles(): Promise<StoredCheckCongImportFile[]> {
  if (
    activeImportsCache &&
    Date.now() - activeImportsCache.loadedAt < ACTIVE_IMPORT_CACHE_TTL_MS
  ) {
    return activeImportsCache.files
  }

  await waitForMigrationInit()
  try {
    const result = await pool.query(
      `
      SELECT *
      FROM check_cong_import_files
      WHERE is_active IS TRUE
      ORDER BY period_month DESC, created_at DESC
      `,
    )
    const files = result.rows.map(mapImportFileRow)
    activeImportsCache = { loadedAt: Date.now(), files }
    return files
  } catch (error: unknown) {
    if (isMissingRelationError(error)) return []
    throw error
  }
}

export async function getAvailableCheckCongMonths(): Promise<string[]> {
  const [activeFiles, legacy] = await Promise.all([
    listActiveCheckCongImportFiles(),
    loadLegacyCheckCongParsed(),
  ])
  return Array.from(new Set([
    ...activeFiles.map((file) => file.periodMonth),
    ...legacy.availableMonths,
  ])).sort((a, b) => b.localeCompare(a))
}

export async function resolveCheckCongMonth(month: string): Promise<string> {
  if (month !== 'latest') return month
  return (await getAvailableCheckCongMonths())[0] ?? 'all'
}

async function ensureStorageBucket() {
  if (!isSupabaseS3Configured()) {
    throw new Error('Chưa cấu hình Supabase S3 Storage để lưu file check công')
  }

  const client = createSupabaseS3Client()
  try {
    await client.send(new HeadBucketCommand({ Bucket: STORAGE_BUCKET }))
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: STORAGE_BUCKET }))
  }
}

async function streamToBuffer(stream: AsyncIterable<Uint8Array> | undefined) {
  if (!stream) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

async function readStorageCsvText(file: StoredCheckCongImportFile): Promise<string> {
  const cacheKey = `${file.id}:${file.contentSha256}`
  const cachedText = storageCsvCache.get(cacheKey)
  if (cachedText) return cachedText.csvText

  const client = createSupabaseS3Client()
  const object = await client.send(
    new GetObjectCommand({
      Bucket: file.s3Bucket,
      Key: file.s3Key,
    }),
  )
  const buffer = await streamToBuffer(object.Body as AsyncIterable<Uint8Array>)
  const csvText = buffer.toString('utf8')
  storageCsvCache.set(cacheKey, {
    loadedAt: Date.now(),
    csvText,
    parsed: parseCheckCongCsvText(csvText),
  })
  return csvText
}

async function loadStorageRecordsForFile(
  file: StoredCheckCongImportFile,
): Promise<ParsedCheckCongCsv> {
  const cacheKey = `${file.id}:${file.contentSha256}`
  const cachedParsed = storageCsvCache.get(cacheKey)
  if (cachedParsed) return cachedParsed.parsed

  const csvText = await readStorageCsvText(file)
  const parsed = parseCheckCongCsvText(csvText)
  storageCsvCache.set(cacheKey, { loadedAt: Date.now(), csvText, parsed })
  return parsed
}

async function loadLegacyCheckCongParsed(): Promise<
  ParsedCheckCongCsv & { mtimeMs: number }
> {
  try {
    const stat = await fs.stat(/* turbopackIgnore: true */ CSV_PATH)
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return {
        headers: [],
        rows: [],
        records: cached.records,
        availableMonths: cached.availableMonths,
        mtimeMs: stat.mtimeMs,
      }
    }

    const csvText = await fs.readFile(
      /* turbopackIgnore: true */ CSV_PATH,
      'utf8',
    )
    const parsed = parseCheckCongCsvText(csvText)
    cached = {
      loadedAt: Date.now(),
      mtimeMs: stat.mtimeMs,
      records: parsed.records,
      availableMonths: parsed.availableMonths,
    }
    return { ...parsed, mtimeMs: stat.mtimeMs }
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
    cached = {
      loadedAt: Date.now(),
      mtimeMs: 0,
      records: [],
      availableMonths: [],
    }
    return {
      headers: [],
      rows: [],
      records: [],
      availableMonths: [],
      mtimeMs: 0,
    }
  }
}

async function loadCheckCongData(inputMonth: string = 'all'): Promise<{
  records: CheckCongRecord[]
  availableMonths: string[]
  cacheKey: string
}> {
  const month = inputMonth || 'all'
  const activeFiles = await listActiveCheckCongImportFiles()
  const activeByMonth = new Map(
    activeFiles.map((file) => [file.periodMonth, file]),
  )
  const targetFiles =
    /^\d{4}-\d{2}$/.test(month)
      ? activeByMonth.get(month)
        ? [activeByMonth.get(month)!]
        : []
      : activeFiles

  const records: CheckCongRecord[] = []
  const loadedStorageMonths = new Set<string>()
  const storageCacheParts: string[] = []

  for (const file of targetFiles) {
    try {
      const parsed = await loadStorageRecordsForFile(file)
      records.push(...parsed.records.filter((record) => sameMonth(record, month)))
      loadedStorageMonths.add(file.periodMonth)
      storageCacheParts.push(`${file.id}:${file.contentSha256}`)
    } catch (error) {
      console.warn(
        `Không đọc được file check công trên Storage (${file.periodMonth}):`,
        error,
      )
    }
  }

  const legacy = await loadLegacyCheckCongParsed()
  const legacyRecords = legacy.records.filter((record) => {
    const recordMonth = getRecordMonth(record)
    if (recordMonth && loadedStorageMonths.has(recordMonth)) return false
    return sameMonth(record, month)
  })
  records.push(...legacyRecords)

  const availableMonths = Array.from(
    new Set([
      ...activeFiles.map((file) => file.periodMonth),
      ...legacy.availableMonths,
    ]),
  ).sort((a, b) => b.localeCompare(a))

  return {
    records,
    availableMonths,
    cacheKey: [
      `storage:${storageCacheParts.join('|')}`,
      `legacy:${legacy.mtimeMs}`,
      `month:${month}`,
    ].join(';'),
  }
}

export async function loadCheckCongRecords(month = 'all'): Promise<CheckCongRecord[]> {
  const data = await loadCheckCongData(month)
  return data.records
}

export async function saveCheckCongCsv(csvText: string): Promise<{
  savedPath: string
  recordCount: number
}> {
  const rows = parseCSVRows(csvText)
  const headers = rows[0] ?? []
  validateCheckCongHeaders(headers, 'File CSV')

  await fs.mkdir(path.dirname(CSV_PATH), { recursive: true })
  await fs.writeFile(CSV_PATH, csvText, 'utf8')
  cached = undefined
  adminBaseCache = undefined

  return {
    savedPath: CSV_PATH,
    recordCount: Math.max(0, rows.length - 1),
  }
}

export async function saveCheckCongWorkbook(buffer: Buffer): Promise<{
  savedPath: string
  recordCount: number
  sheetName: string
}> {
  const parsed = workbookBufferToCsvText(buffer)
  const result = await saveCheckCongCsv(parsed.csvText)

  return {
    ...result,
    recordCount: parsed.recordCount,
    sheetName: parsed.sheetName,
  }
}

function buildMonthlyStorageKey(month: string, contentSha256: string): string {
  const year = month.slice(0, 4)
  const monthValue = month.slice(5, 7)
  const prefix = STORAGE_PREFIX ? `${STORAGE_PREFIX}/` : ''
  return `${prefix}${year}/${monthValue}/check-cong-${month}-${Date.now()}-${contentSha256.slice(
    0,
    12,
  )}.csv`
}

async function persistCheckCongImport(input: {
  parsed: ParsedCheckCongCsv
  originalFileName: string
  originalFileType: 'csv' | 'excel'
  sheetName?: string | null
  uploadedByEmail?: string | null
}): Promise<CheckCongImportResult> {
  await ensureStorageBucket()
  await ensureCheckCongImportTable()

  const groupedRows = splitParsedCsvByMonth(input.parsed)
  // Báo cáo theo tháng đôi khi có vài ca bù thuộc tháng liền kề. Chỉ snapshot
  // tháng chiếm đa số được phép thay thế manifest đang active của tháng đó.
  const primaryImport = selectPrimaryImportMonth(groupedRows)
  const uploadedFiles: Array<{
    month: string
    recordCount: number
    storagePath: string
    bucket: string
    key: string
    size: number
    sha256: string
  }> = []

  const client = createSupabaseS3Client()
  for (const [month, rows] of [
    [primaryImport.month, primaryImport.rows],
  ] as const) {
    const csvText = `\uFEFF${serializeCSVRows(rows)}`
    const body = Buffer.from(csvText, 'utf8')
    const sha256 = createHash('sha256').update(body).digest('hex')
    const key = buildMonthlyStorageKey(month, sha256)

    await client.send(
      new PutObjectCommand({
        Bucket: STORAGE_BUCKET,
        Key: key,
        Body: body,
        ContentType: 'text/csv; charset=utf-8',
        Metadata: {
          period_month: month,
          source: 'check-cong',
        },
      }),
    )

    uploadedFiles.push({
      month,
      recordCount: Math.max(0, rows.length - 1),
      storagePath: `s3://${STORAGE_BUCKET}/${key}`,
      bucket: STORAGE_BUCKET,
      key,
      size: body.length,
      sha256,
    })
  }

  async function cleanupUploadedFiles() {
    await Promise.allSettled(
      uploadedFiles.map((file) =>
        client.send(
          new DeleteObjectCommand({
            Bucket: file.bucket,
            Key: file.key,
          }),
        ),
      ),
    )
  }

  const dbClient = await pool.connect()
  try {
    await dbClient.query('BEGIN')
    for (const file of uploadedFiles) {
      await dbClient.query(
        `
        UPDATE check_cong_import_files
        SET is_active = FALSE
        WHERE period_month = $1
          AND is_active IS TRUE
        `,
        [file.month],
      )
      await dbClient.query(
        `
        INSERT INTO check_cong_import_files (
          period_month,
          original_file_name,
          original_file_type,
          sheet_name,
          s3_bucket,
          s3_key,
          file_size,
          record_count,
          content_sha256,
          uploaded_by_email,
          is_active,
          activated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, CURRENT_TIMESTAMP)
        `,
        [
          file.month,
          input.originalFileName,
          input.originalFileType,
          input.sheetName || null,
          file.bucket,
          file.key,
          file.size,
          file.recordCount,
          file.sha256,
          input.uploadedByEmail || null,
        ],
      )
    }
    await dbClient.query('COMMIT')
  } catch (error) {
    await dbClient.query('ROLLBACK')
    await cleanupUploadedFiles()
    throw error
  } finally {
    dbClient.release()
  }

  cached = undefined
  adminBaseCache = undefined
  activeImportsCache = undefined
  storageCsvCache.clear()

  return {
    savedPath:
      uploadedFiles.length === 1
        ? uploadedFiles[0].storagePath
        : `s3://${STORAGE_BUCKET}/${STORAGE_PREFIX || ''}`,
    recordCount: uploadedFiles.reduce((sum, file) => sum + file.recordCount, 0),
    files: uploadedFiles.map((file) => ({
      month: file.month,
      recordCount: file.recordCount,
      storagePath: file.storagePath,
    })),
    ignoredMonths: primaryImport.ignoredMonths,
    sheetName: input.sheetName || undefined,
  }
}

export async function saveCheckCongImportCsv(input: {
  csvText: string
  originalFileName: string
  uploadedByEmail?: string | null
}): Promise<CheckCongImportResult> {
  const parsed = parseCheckCongCsvText(input.csvText, 'File CSV')
  return persistCheckCongImport({
    parsed,
    originalFileName: input.originalFileName,
    originalFileType: 'csv',
    uploadedByEmail: input.uploadedByEmail,
  })
}

export async function saveCheckCongImportWorkbook(input: {
  buffer: Buffer
  originalFileName: string
  uploadedByEmail?: string | null
}): Promise<CheckCongImportResult> {
  const workbook = workbookBufferToCsvText(input.buffer)
  const parsed = parseCheckCongCsvText(workbook.csvText, 'File Excel')
  return persistCheckCongImport({
    parsed,
    originalFileName: input.originalFileName,
    originalFileType: 'excel',
    sheetName: workbook.sheetName,
    uploadedByEmail: input.uploadedByEmail,
  })
}

export async function exportOriginalCheckCongRowsByKeys(
  checkKeys: string[],
  preferredMonth?: string,
): Promise<{ csv: string; count: number; matchedKeys: string[] }> {
  const keys = new Set(checkKeys.filter(Boolean))
  if (keys.size === 0) return { csv: '', count: 0, matchedKeys: [] }

  const activeFiles = await listActiveCheckCongImportFiles()
  const csvSources: string[] = []

  const orderedFiles = preferredMonth
    ? [...activeFiles].sort((a, b) =>
        Number(b.periodMonth === preferredMonth) - Number(a.periodMonth === preferredMonth),
      )
    : activeFiles
  for (const file of orderedFiles) {
    try {
      csvSources.push(await readStorageCsvText(file))
    } catch (error) {
      console.warn(
        `Không đọc được file check công khi export phản hồi (${file.periodMonth}):`,
        error,
      )
    }
  }

  try {
    csvSources.push(
      await fs.readFile(/* turbopackIgnore: true */ CSV_PATH, 'utf8'),
    )
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
  }

  const headers: string[] = []
  const matchedRows: Record<string, string>[] = []
  const seenKeys = new Set<string>()

  for (const csvText of csvSources) {
    const rows = parseCSVRows(csvText)
    const sourceHeaders = rows[0] ?? []
    for (const values of rows.slice(1)) {
      const row: Record<string, string> = {}
      sourceHeaders.forEach((header, index) => {
        row[header] = values[index] || ''
      })
      const record = rowToRecord(row)
      if (keys.has(record.checkKey) && !seenKeys.has(record.checkKey)) {
        // Derive the export columns from the rows actually selected. A newer
        // month's workbook may have a different set of columns from this one.
        for (const header of sourceHeaders) {
          if (!headers.includes(header)) headers.push(header)
        }
        matchedRows.push(row)
        seenKeys.add(record.checkKey)
      }
    }
  }

  const csvRows = [headers, ...matchedRows.map((row) =>
    headers.map((header) => row[header] ?? ''),
  )].map((row) =>
    row
      .map((value) => {
        const text = String(value ?? '')
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      })
      .join(','),
  )

  const csv = csvRows.join('\r\n')
  return {
    csv: csv ? `\uFEFF${csv}` : csv,
    count: matchedRows.length,
    matchedKeys: Array.from(seenKeys),
  }
}

function matchesAdminQuery(record: CheckCongRecord, query: string): boolean {
  const normalizedQuery = normalizeSearchText(query)
  if (!normalizedQuery) return true

  const className = String(record.className ?? '').trim()
  const sessionTitle =
    className && !['undefined', 'null'].includes(className.toLowerCase())
      ? className
      : record.type === 'OFFICE_HOURS'
        ? 'trực trải nghiệm ca trực trải nghiệm'
        : ''

  return [
    sessionTitle,
    record.teacherName,
    record.username,
    record.workEmail,
    record.personalEmail,
    record.centre,
    record.className,
    record.course,
    record.courseLine,
    record.roleType,
    record.type,
  ]
    .map(normalizeSearchText)
    .join(' ')
    .includes(normalizedQuery)
}

function buildAdminMonthBase(
  allRecords: CheckCongRecord[],
  month: string,
): AdminMonthBase {
  const scoped = allRecords
    .filter((record) => sameMonth(record, month))
    .sort((a, b) => {
      const dateA = parseSlotDate(a.slotTime)?.getTime() ?? 0
      const dateB = parseSlotDate(b.slotTime)?.getTime() ?? 0
      return dateB - dateA
    })

  const teacherMap = new Map<
    string,
    {
      teacherName: string
      username: string
      workEmail: string
      checkedRecords: number
      totalRecords: number
      centres: Set<string>
    }
  >()

  for (const record of scoped) {
    const key =
      normalize(record.username) ||
      normalize(record.workEmail) ||
      normalize(record.teacherName)
    if (!key) continue

    const current =
      teacherMap.get(key) ||
      {
        teacherName: record.teacherName,
        username: record.username,
        workEmail: record.workEmail,
        checkedRecords: 0,
        totalRecords: 0,
        centres: new Set<string>(),
      }

    current.totalRecords += 1
    if (record.status === 'CHECKED') current.checkedRecords += 1
    if (record.centre) current.centres.add(record.centre)
    teacherMap.set(key, current)
  }

  const teacherRanking = Array.from(teacherMap.values())
    .map((teacher) => ({
      teacherName: teacher.teacherName,
      username: teacher.username,
      workEmail: teacher.workEmail,
      checkedRecords: teacher.checkedRecords,
      totalRecords: teacher.totalRecords,
      centres: Array.from(teacher.centres).sort(),
    }))
    .sort((a, b) => {
      if (b.checkedRecords !== a.checkedRecords) {
        return b.checkedRecords - a.checkedRecords
      }
      return a.teacherName.localeCompare(b.teacherName, 'vi')
    })

  const checkedByType = scoped.reduce<Record<string, number>>((acc, record) => {
    if (record.status !== 'CHECKED') return acc
    const key = record.type || 'UNKNOWN'
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})

  return {
    scoped,
    summary: buildSummary(scoped, month),
    analytics: {
      teacherCount: teacherMap.size,
      checkedByType,
      teacherRanking,
      topTeachers: teacherRanking.slice(0, 10),
      monthLabel: /^\d{4}-\d{2}$/.test(month) ? month : 'all',
    },
  }
}

export async function getAdminCheckCong(input: {
  month?: string
  page?: number
  limit?: number
  status?: string
  query?: string
}) {
  const month = await resolveCheckCongMonth(input.month || 'all')
  const page = Math.max(1, Math.floor(input.page || 1))
  const limit = Math.min(100, Math.max(1, Math.floor(input.limit || 20)))
  const status = normalize(input.status)
  const query = input.query || ''
  const checkCongData = await loadCheckCongData(month)
  const allRecords = checkCongData.records
  if (!adminBaseCache || adminBaseCache.cacheKey !== checkCongData.cacheKey) {
    adminBaseCache = {
      cacheKey: checkCongData.cacheKey,
      months: checkCongData.availableMonths,
      byMonth: new Map(),
    }
  }
  let base = adminBaseCache.byMonth.get(month)
  if (!base) {
    base = buildAdminMonthBase(allRecords, month)
    adminBaseCache.byMonth.set(month, base)
  }

  const filtered = base.scoped.filter((record) => {
    if (status && status !== 'all' && normalize(record.status) !== status) {
      return false
    }
    return matchesAdminQuery(record, query)
  })
  const offset = (page - 1) * limit
  const paginatedRecords = filtered.slice(offset, offset + limit)

  return {
    summary: base.summary,
    records: await annotateAdminPayroll(paginatedRecords),
    totalAvailableRecords: allRecords.length,
    availableMonths: adminBaseCache.months,
    pagination: {
      page,
      limit,
      totalRecords: filtered.length,
      returnedRecords: paginatedRecords.length,
      hasMore: offset + paginatedRecords.length < filtered.length,
    },
    analytics: base.analytics,
  }
}

type AppliedSalaryRequest = {
  id: number
  deal_type: 'bonus' | 'salary_reduction' | 'salary_deal'
  class_code: string | null
  payroll_month: string | null
  bonus_amount: number | null
  bonus_reason: string | null
  tegl_plus_note: string | null
  salary_applied_at: Date | string
  previous_rate: number | null
  approved_rate: number | null
  applied_teacher_code: string
}

async function loadAppliedSalaryRequests(codes: string[]): Promise<AppliedSalaryRequest[]> {
  if (!codes.length) return []
  const result = await pool.query<AppliedSalaryRequest>(
    `SELECT id, deal_type, class_code, payroll_month, bonus_amount, bonus_reason,
       tegl_plus_note, salary_applied_at, previous_rate, approved_rate, applied_teacher_code
     FROM salary_deals WHERE status = 'tegl_plus_approved' AND salary_applied_at IS NOT NULL
       AND LOWER(applied_teacher_code) = ANY($1::text[])
     ORDER BY salary_applied_at ASC, id ASC`,
    [codes.map(normalize)],
  )
  return result.rows
}

function salaryForRecord(record: CheckCongRecord, currentRate: number | null, requests: AppliedSalaryRequest[]): CheckCongRecord {
  const slot = parseSlotDate(record.slotTime)
  // Slot dates in the import are Vietnam wall-clock values, regardless of server timezone.
  const slotWallTime = slot ? `${slot.getFullYear()}-${String(slot.getMonth() + 1).padStart(2, '0')}-${String(slot.getDate()).padStart(2, '0')} ${String(slot.getHours()).padStart(2, '0')}:${String(slot.getMinutes()).padStart(2, '0')}:${String(slot.getSeconds()).padStart(2, '0')}` : ''
  const history = requests.filter((request) => request.deal_type === 'salary_deal')
  let rate = currentRate
  if (slotWallTime && history.length) {
    rate = history[0].previous_rate
    for (const request of history) {
      const applied = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).format(new Date(request.salary_applied_at))
      if (applied <= slotWallTime) rate = request.approved_rate
    }
  }
  const base = calculateSalary(record, rate)
  const result: CheckCongRecord = { ...record, ...base, salaryBaseAmount: base.salaryAmount,
    salaryAdjustments: [], salaryAppliedRank: salaryRankForRate(rate)?.rank ?? null }
  if (record.status !== 'CHECKED' || normalizeToken(record.type) !== 'class') return result
  const matching = requests.filter((request) => request.deal_type !== 'salary_deal'
    && normalize(request.class_code).replace(/\s+/g, ' ') === normalize(record.className).replace(/\s+/g, ' ')
    && Boolean(request.payroll_month) && sameMonth(record, request.payroll_month!))
  const reduction = matching.filter((request) => request.deal_type === 'salary_reduction').at(-1)
  if (reduction) {
    const rank = salaryRankForRate(rate)
    const lower = rank ? SALARY_RANK_TABLE[Math.max(0, SALARY_RANK_TABLE.indexOf(rank) - 1)] : null
    const adjusted = lower ? calculateSalary(record, lower.teacherRate) : { ...base, salaryAmount: null }
    result.salaryAmount = adjusted.salaryAmount
    result.salaryRule = adjusted.salaryRule
    result.salaryAppliedRank = lower?.rank ?? null
    result.salaryAdjustments!.push({
      requestId: reduction.id, type: 'salary_reduction',
      amount: adjusted.salaryAmount == null || base.salaryAmount == null ? null : adjusted.salaryAmount - base.salaryAmount,
      description: `${lower ? (rank === lower ? 'Đã ở bậc thấp nhất T0, không giảm thêm' : `Hạ 1 bậc ${rank!.rank} → ${lower.rank}`) : 'Chưa xác định được bậc rate chuẩn để hạ lương'} · Tháng ${reduction.payroll_month} · ${reduction.tegl_plus_note || 'Áp dụng hạ lương lớp theo phiếu đã được TEGL+ duyệt'}`,
    })
  }
  for (const bonus of matching.filter((request) => request.deal_type === 'bonus')) {
    const amount = Number(bonus.bonus_amount)
    if (!Number.isSafeInteger(amount) || amount <= 0) continue
    if (result.salaryAmount != null) result.salaryAmount += amount
    result.salaryAdjustments!.push({ requestId: bonus.id, type: 'bonus', amount,
      description: `Bonus ${amount.toLocaleString('vi-VN')}đ/buổi · Tháng ${bonus.payroll_month} · ${bonus.bonus_reason || bonus.tegl_plus_note || 'Theo phiếu đã được TEGL+ duyệt'}` })
  }
  if (result.salaryAdjustments!.length) {
    result.salaryRule += ' | ' + result.salaryAdjustments!.map((item) => `Phiếu #${item.requestId}: ${item.description}`).join(' | ')
  }
  return result
}

/** Enrich only the visible admin page; source/import rows and caches stay untouched. */
async function annotateAdminPayroll(records: CheckCongRecord[]) {
  if (!records.length) return records
  const aliases = [...new Set(records.flatMap((record) => [record.workEmail, record.personalEmail, record.username]).map(normalize).filter(Boolean))]
  const profiles = await pool.query(
    `SELECT code, work_email, "Work email", personal_email, user_name, "User name", rate_k12_check, rank_k12_check
     FROM teachers WHERE LOWER(TRIM(work_email)) = ANY($1::text[])
       OR LOWER(TRIM("Work email")) = ANY($1::text[]) OR LOWER(TRIM(personal_email)) = ANY($1::text[])
       OR LOWER(TRIM(user_name)) = ANY($1::text[]) OR LOWER(TRIM("User name")) = ANY($1::text[])`, [aliases])
  const requests = await loadAppliedSalaryRequests(profiles.rows.map((teacher) => teacher.code))
  return records.map((record) => {
    const recordAliases = new Set([record.workEmail, record.personalEmail, record.username].map(normalize).filter(Boolean))
    const matches = profiles.rows.filter((teacher) => [teacher.work_email, teacher['Work email'], teacher.personal_email, teacher.user_name, teacher['User name']].some((value) => recordAliases.has(normalize(value))))
    const teacher = matches.length === 1 ? matches[0] : null
    return salaryForRecord(record, teacher ? parseSalaryRate(teacher.rate_k12_check, teacher.rank_k12_check) : null,
      teacher ? requests.filter((request) => normalize(request.applied_teacher_code) === normalize(teacher.code)) : [])
  })
}

export async function getTeacherCheckCong(input: {
  email: string
  sessionEmail?: string
  personalEmail?: string
  username?: string
  code?: string
  fullName?: string
  month?: string
  hourlyRate?: number | null
  previewSalaryAdjustment?: boolean
}) {
  const month = await resolveCheckCongMonth(input.month || 'all')
  const records = await loadCheckCongRecords(month)
  const lookup = new Set<string>()
  const addLookupAlias = (value: unknown) => {
    const normalized = normalize(value)
    if (!normalized) return
    lookup.add(normalized)
    if (normalized.includes('@')) {
      const prefix = normalized.split('@')[0]
      if (prefix) lookup.add(prefix)
    } else {
      lookup.add(`${normalized}@mindx.net.vn`)
    }
  }

  const lookupSources = [
    input.email,
    input.sessionEmail,
    input.personalEmail,
    input.username,
    input.code,
  ]
  lookupSources.forEach(addLookupAlias)

  const findByAliases = () =>
    records.filter((record) => {
      const candidates = [
        record.workEmail,
        record.personalEmail,
        record.username,
        record.username ? `${record.username}@mindx.net.vn` : '',
        record.workEmail ? record.workEmail.split('@')[0] : '',
        record.personalEmail ? record.personalEmail.split('@')[0] : '',
      ].map(normalize)
      return candidates.some((candidate) => lookup.has(candidate))
    })

  let teacherRecords = findByAliases()
  const fullName = normalizeSearchText(input.fullName)
  if (teacherRecords.length === 0 && fullName) {
    teacherRecords = records.filter(
      (record) => normalizeSearchText(record.teacherName) === fullName,
    )
  }

  const requests = await loadAppliedSalaryRequests(input.code ? [input.code] : [])
  const scoped = teacherRecords
    .filter((record) => sameMonth(record, month))
    .map((record) => salaryForRecord(record, input.hourlyRate ?? null, requests))
    .sort((a, b) => {
      const dateA = parseSlotDate(a.slotTime)?.getTime() ?? 0
      const dateB = parseSlotDate(b.slotTime)?.getTime() ?? 0
      return dateB - dateA
    })

  const exampleRecord = input.previewSalaryAdjustment ? scoped.find((record) => record.type === 'CLASS' && record.status === 'CHECKED' && record.salaryAmount != null) : undefined
  const exampleMonth = exampleRecord ? uniqueMonthKeys([exampleRecord])[0] : null
  const example = exampleRecord && exampleMonth ? salaryForRecord(exampleRecord, input.hourlyRate ?? null, [...requests, {
      id: 0, deal_type: 'bonus', class_code: exampleRecord.className, payroll_month: exampleMonth,
      bonus_amount: 20000, bonus_reason: 'Mẫu minh họa: hỗ trợ lớp học', tegl_plus_note: null,
      salary_applied_at: new Date(), previous_rate: null, approved_rate: null, applied_teacher_code: input.code || '',
    }]) : null
  if (example && exampleRecord) {
    example.salaryBaseAmount = exampleRecord.salaryAmount
    example.salaryAdjustments = example.salaryAdjustments?.filter((item) => item.requestId === 0)
  }
  return {
    summary: buildSummary(scoped, month),
    records: scoped,
    adjustmentExample: example,
    totalMatchedRecords: teacherRecords.length,
    availableMonths: await getAvailableCheckCongMonths(),
  }
}
