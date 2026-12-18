'use client'
import { useQueryState } from '@/lib/use-query-state'



import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { SalaryAdjustments } from '@/components/SalaryAdjustments'
import type { SalaryAdjustment } from '@/lib/check-cong-service'
import { Icon } from '@/components/ui/primitives/icon'
import { PageLayout, PageLayoutContent } from '@/components/ui/page-layout'
import { PageSkeleton } from '@/components/skeletons/PageSkeleton'
import { SkeletonTable } from '@/components/skeletons/SkeletonTable'
import { toast } from '@/lib/app-toast'
import { buildBrowserLoginRedirectPath } from '@/lib/auth-redirect'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import { useTeacher } from '@/lib/teacher-context'
import { lockBodyScroll, unlockBodyScroll } from '@/lib/body-scroll-lock'
import { computeCycleScore, SCORE_CYCLE_MONTHS } from '@/lib/score-cycle'
import { setVideo } from '@/lib/redux/features/trainingSlice'
import { useAppDispatch } from '@/lib/redux/hooks'
import { mapTeachersDbRowToTeacher } from '@/lib/teacher-db-mapper'
import {
    BookOpen,
    Briefcase,
    Calendar,
    ClipboardCheck,
    Clock,
    DollarSign,
    Eye,
    EyeOff,
    Hash,
    Info,
    Mail,
    MapPin,
    MessageSquare,
    Phone,
    RefreshCw,
    Search,
    Send,
    Shield,
    Star,
    TrendingUp,
    User,
    UserCheck,
    Users,
    X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import WorkMonthPicker from './components/WorkMonthPicker'
import TeacherPortfolioTab from './components/TeacherPortfolioTab'

// Cache for processed data
const dataCache = new Map()
const CACHE_DURATION = 5 * 60 * 1000 // 5 minutes

interface TeacherAvailability {
  timestamp: string
  email: string
  name: string
  mainSubject: string
  subjects: string
  mainBranch: string
  branches: string
  monday: string
  tuesday: string
  wednesday: string
  thursday: string
  friday: string
  saturday: string
  sunday: string
  notes: string
}

interface TestRecord {
  area: string
  name: string
  email: string
  subject?: string
  branch: string
  code: string
  type: string
  teachingLevel?: string
  month: string
  year: string
  batch: string
  time: string
  exam?: string
  correct: string
  score: string
  emailExplanation: string
  processing: string
  date: string
  isCountedInAverage: boolean
}

interface MonthlyAverage {
  month: string
  average: number
  count: number
  records: TestRecord[]
}

import type { Teacher } from '@/types/teacher'

interface TrainingLesson {
  id?: number
  name: string
  score: number
  link?: string
  segments?: Array<{
    id: number
    url: string
    duration_minutes: number
    duration_seconds?: number | null
  }>
  duration_minutes?: number
  lesson_number?: number
  completion_status?: string
  completed_at?: string
  time_spent_seconds?: number
}

interface TrainingData {
  no: string
  fullName: string
  code: string
  userName: string
  workEmail: string
  phoneNumber: string
  status: string
  centers: string
  khoiFinal: string
  position: string
  averageScore: number
  lessons: TrainingLesson[]
}

interface TrainingAssignment {
  id: number
  video_id?: number | null
}

interface TrainingAssignmentsResponse {
  data?: TrainingAssignment[]
}

type TeacherDbRow = Record<string, unknown>

type AvailabilityPeriod = 'week' | 'month' | 'year'
type TeacherInfoTab =
  | 'profile'
  | 'portfolio'
  | 'checkCong'
  | 'checkCongFeedback'
type CheckCongStatusFilter = 'all' | 'CHECKED' | 'UNCHECKED'

interface CheckCongRecord {
  salaryBaseAmount?: number | null
  salaryAdjustments?: SalaryAdjustment[]
  salaryAppliedRank?: string | null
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
  note?: string
  managerNote?: string
  confirmStatus?: string
  confirmNote?: string
  salaryAmount: number | null
  salaryRule: string
  payHours: number
  feedback?: CheckCongFeedback | null
}

interface CheckCongFeedback {
  id: number
  feedbackContent: string
  feedbackStatus: 'pending' | 'approved' | 'rejected'
  reviewerNote?: string | null
  reviewedAt?: string | null
  createdAt?: string
}

interface CheckCongSummary {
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

interface CheckCongResponse {
  adjustmentExample?: CheckCongRecord | null
  success: boolean
  summary: CheckCongSummary
  records: CheckCongRecord[]
  totalMatchedRecords: number
  availableMonths: string[]
  estimatedSalary: number | null
  grossEstimatedSalary: number | null
  salaryTaxAmount: number | null
  feedbackSetting?: {
    isOpen: boolean
    opensAt: string | null
    closesAt: string | null
    canSubmit: boolean
  }
  teacher: {
    rate: number | null
    rank?: string | null
  }
}

interface ApiError extends Error {
  info?: unknown
  status?: number
}

const AVAILABILITY_PERIOD_OPTIONS: ReadonlyArray<{
  label: string
  value: AvailabilityPeriod
}> = [
  { value: 'week', label: 'Tuần' },
  { value: 'month', label: 'Tháng' },
  { value: 'year', label: 'Năm' },
]

const isTrainingLessonCompleted = (lesson: TrainingLesson) =>
  lesson.completion_status === 'completed' ||
  (!lesson.completion_status && Number(lesson.score || 0) > 0)

// Memoized InfoItem component — supports `sensitive` to mask value behind eye toggle
const InfoItem = memo(
  ({
    icon,
    label,
    value,
    sensitive,
  }: {
    icon: React.ReactNode
    label: string
    value: string
    sensitive?: boolean
  }) => {
    const [revealed, setRevealed] = useState(false)

    return (
      <div className="flex items-start gap-2 p-2.5 rounded-lg border border-gray-300 bg-[#f3f3f3]">
        <div className="text-gray-500 mt-0.5">{icon}</div>
        <div className="flex-1 min-w-0">
          <div className="text-xs text-gray-500">{label}</div>
          <div className="text-sm font-semibold text-gray-900 break-words leading-snug">
            {sensitive && !revealed ? '••••••' : value}
          </div>
        </div>
        {sensitive && (
          <Button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            variant="ghost"
            size="icon-sm"
            className="mt-1 shrink-0 h-6 w-6"
            aria-label={revealed ? 'Ẩn' : 'Hiện'}
          >
            <Icon icon={revealed ? EyeOff : Eye} size="sm" />
          </Button>
        )}
      </div>
    )
  },
)
InfoItem.displayName = 'InfoItem'

const SensitiveInlineValue = memo(
  ({
    value,
    className = '',
    mask = '••••••',
  }: {
    value: string
    className?: string
    mask?: string
  }) => {
    const [revealed, setRevealed] = useState(false)

    return (
      <div className="flex min-w-0 w-full items-center justify-between gap-2">
        <span className={`min-w-0 flex-1 break-words ${className}`}>
          {revealed ? value : mask}
        </span>
        <Button
          type="button"
          onClick={() => setRevealed((v) => !v)}
          variant="ghost"
          size="icon-sm"
          className="h-6 w-6 shrink-0 text-gray-500 hover:text-[#a1001f]"
          aria-label={revealed ? 'Ẩn' : 'Hiện'}
        >
          <Icon icon={revealed ? EyeOff : Eye} size="sm" />
        </Button>
      </div>
    )
  },
)
SensitiveInlineValue.displayName = 'SensitiveInlineValue'

/** Gốc API (vd. https://www.tpsmindx.com). Để trống = gọi /api cùng origin (khuyến nghị khi deploy cùng domain). */
const PROFILE_API_ORIGIN = (
  process.env.NEXT_PUBLIC_TPS_PROFILE_API_ORIGIN ?? ''
).replace(/\/$/, '')

// Optimized fetcher with better caching and compression
const fetcher = async (url: string) => {
  // Check cache first
  const cacheKey = url
  const cached = dataCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
    console.log('📦 Using cached data for:', url)
    return cached.data
  }

  const res = await fetch(url, {
    next: { revalidate: 300 }, // Cache 5 minutes
    headers: {
      'Accept-Encoding': 'gzip, deflate, br',
      'Cache-Control': 'max-age=300, stale-while-revalidate=600',
    },
  })
  if (!res.ok) throw new Error('Failed to fetch')

  const data = await res.json()

  // Store in cache
  dataCache.set(cacheKey, {
    data,
    timestamp: Date.now(),
  })

  return data
}

/** Ngày vào (vd. 7/25/2023, 2023-07-25) → dd/MM/yyyy */
function formatJoinedDate(raw: string): string {
  const s = String(raw).trim()
  if (!s) return raw
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) {
    const [, y, m, d] = iso
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`
  }
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (slash) {
    const a = parseInt(slash[1], 10)
    const b = parseInt(slash[2], 10)
    const y = slash[3]
    let day: number
    let month: number
    if (a > 12) {
      day = a
      month = b
    } else if (b > 12) {
      month = a
      day = b
    } else {
      month = a
      day = b
    }
    return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${y}`
  }
  const t = Date.parse(s)
  if (!Number.isNaN(t)) {
    const dt = new Date(t)
    const d = String(dt.getDate()).padStart(2, '0')
    const m = String(dt.getMonth() + 1).padStart(2, '0')
    const y = dt.getFullYear()
    return `${d}/${m}/${y}`
  }
  return s
}

const ROLE_LABELS: Record<string, string> = {
  CL: 'CL (Coding Leader)',
  RL: 'RL (Robotics Leader)',
  AL: 'AL (Art Leader)',
  TC: 'TC (Teaching Coordinator)',
  TE: 'TE (Teaching Executive)',
  TEGL: 'TEGL (Teaching Executive Group Leader)',
  'TEGL+': 'TEGL+ (Teaching Executive Group Leader Plus)',
  HO: 'HO (Teaching HO)',
  AD: 'AD (Administrator)',
  HR: 'HR (Human Resources)',
  TM: 'TM (Teaching Manager)',
  TD: 'TD (Teaching Development)',
  TF: 'TF (Teacher Full-time)',
  TP: 'TP (Teacher Part-time)',
}

function formatRolePosition(raw: string): string {
  const s = String(raw).trim()
  if (!s) return raw
  const normalized = s.toUpperCase()
  if (ROLE_LABELS[normalized]) return ROLE_LABELS[normalized]
  return s
}

/** Ordered profile fields — DB column → Vietnamese label + icon key. Hidden keys omitted. */
const PROFILE_FIELDS: {
  key: string
  label: string
  icon: string
  format?: (v: string) => string
  sensitive?: boolean
}[] = [
  { key: 'code', label: 'Mã giáo viên (LMS)', icon: 'hash' },
  { key: 'full_name', label: 'Họ và tên', icon: 'user' },
  { key: 'user_name', label: 'Tên người dùng (Username)', icon: 'user' },
  { key: 'work_email', label: 'Email (MindX)', icon: 'mail' },
  { key: 'login_email', label: 'Email đăng nhập', icon: 'mail' },
  { key: 'account_role', label: 'Vai trò tài khoản', icon: 'shield' },
  { key: 'personal_email', label: 'Email (Cá nhân)', icon: 'mail' },
  {
    key: 'phone_number',
    label: 'Số điện thoại',
    icon: 'phone',
    format: formatPhone,
  },
  { key: 'main_centre', label: 'Chi nhánh hiện tại', icon: 'mappin' },
  { key: 'khoi_final', label: 'Khối', icon: 'briefcase' },
  { key: 'role', label: 'Vị trí', icon: 'shield', format: formatRolePosition },
  { key: 'course_line', label: 'Course Line', icon: 'briefcase' },
  {
    key: 'joined_date',
    label: 'Ngày vào',
    icon: 'calendar',
    format: formatJoinedDate,
  },
  { key: 'data_hr_raw', label: 'Mã giáo viên (HR)', icon: 'hash' },
  { key: 'check_col', label: 'CHECK', icon: 'shield' },
  { key: 'te_quan_ly', label: 'TE quản lý', icon: 'users' },
  { key: 'leader_quan_ly', label: 'Quản lý trực tiếp', icon: 'users' },
  {
    key: 'rate_k12_check',
    label: 'Mức lương (Rate)',
    icon: 'star',
    format: formatRateVnd,
    sensitive: true,
  },
  {
    key: 'rank_k12_check',
    label: 'Bậc lương (Rank)',
    icon: 'star',
    sensitive: true,
  },
]

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return raw
  const local = digits.startsWith('84') ? `0${digits.slice(2)}` : digits
  if (local.length === 10)
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
  if (local.length === 11)
    return `${local.slice(0, 4)} ${local.slice(4, 8)} ${local.slice(8)}`
  return local
}

function formatRateVnd(raw: string): string {
  const t = raw.replace(/\s/g, '').replace(/\u00A0/g, '')
  if (!t) return raw
  let n: number | null = null
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(t)) n = parseFloat(t.replace(/,/g, ''))
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) n = parseFloat(t.replace(/\./g, ''))
  if (n == null || !isFinite(n)) return raw
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Math.round(n))
}

function formatVndAmount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Chưa có rate'
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Math.round(value))
}

function formatSlotTime(raw: string): string {
  if (!raw) return '-'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

function getCheckCongStatusLabel(status: string): 'Đã xác nhận' | 'Chưa xác nhận' {
  return status === 'CHECKED' ? 'Đã xác nhận' : 'Chưa xác nhận'
}

function getFeedbackStatusLabel(status?: string): string {
  if (status === 'approved') return 'Đã duyệt'
  if (status === 'rejected') return 'Từ chối'
  if (status === 'pending') return 'Chờ duyệt'
  return 'Chưa phản hồi'
}

function getFeedbackStatusClass(status?: string): string {
  if (status === 'approved') return 'bg-green-100 text-green-700'
  if (status === 'rejected') return 'bg-red-100 text-red-700'
  if (status === 'pending') return 'bg-amber-100 text-amber-700'
  return 'bg-gray-100 text-gray-600'
}

function getCheckCongTitle(record: CheckCongRecord): string {
  const className = normalizeCheckCongText(record.className)
  if (className) return className

  if (record.type === 'OFFICE_HOURS') return 'Trực trải nghiệm'

  return (
    normalizeCheckCongText(record.roleType) ||
    normalizeCheckCongText(record.type) ||
    'Ca check công'
  )
}

function getCheckCongSubtitle(record: CheckCongRecord): string {
  return [record.course, record.courseLine, record.teacherName]
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .join(' · ')
}

function getCheckCongDetailType(record: CheckCongRecord): string {
  if (record.type === 'OFFICE_HOURS') {
    return normalizeCheckCongText(record.roleType) || 'Office hours'
  }

  return normalizeCheckCongText(record.type) || '-'
}

function normalizeCheckCongText(value: string | null | undefined): string {
  const text = String(value ?? '').trim()
  if (!text || text.toLowerCase() === 'undefined' || text.toLowerCase() === 'null') {
    return ''
  }
  return text
}

const ICON_MAP: Record<string, React.ReactNode> = {
  hash: <Hash className="h-4 w-4" />,
  user: <User className="h-4 w-4" />,
  mail: <Mail className="h-4 w-4" />,
  phone: <Phone className="h-4 w-4" />,
  mappin: <MapPin className="h-4 w-4" />,
  briefcase: <Briefcase className="h-4 w-4" />,
  shield: <Shield className="h-4 w-4" />,
  star: <Star className="h-4 w-4" />,
  calendar: <Calendar className="h-4 w-4" />,
  users: <Users className="h-4 w-4" />,
}

function ScoreSummarySkeleton() {
  return (
    <div className="border border-gray-200 rounded-xl p-3 sm:p-4 animate-pulse bg-white">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 items-end">
        <div className="space-y-2">
          <div className="h-3 w-12 rounded bg-gray-200" />
          <div className="h-10 rounded-lg bg-gray-100" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-10 rounded bg-gray-200" />
          <div className="h-10 rounded-lg bg-gray-100" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-14 rounded bg-gray-200" />
          <div className="h-12 rounded-lg bg-gray-100" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-14 rounded bg-gray-200" />
          <div className="h-12 rounded-lg bg-gray-100" />
        </div>
      </div>
    </div>
  )
}

function MonthlyMetricsSkeleton() {
  return (
    <div className="p-2 sm:p-4 overflow-x-auto -mx-2 sm:mx-0">
      <SkeletonTable rows={3} columns={13} className="min-w-[960px]" />
    </div>
  )
}

function TrainingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <div className="h-4 w-28 rounded bg-gray-200" />
            <div className="mt-3 h-3 w-20 rounded bg-gray-200" />
            <div className="mt-4 h-2.5 rounded-full bg-gray-200" />
            <div className="mt-2 h-2.5 rounded-full bg-gray-200" />
            <div className="mt-2 h-2.5 w-5/6 rounded-full bg-gray-200" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-10 rounded-lg bg-gray-100" />
        ))}
      </div>
    </div>
  )
}

function AvailabilitySkeleton() {
  return (
    <div className="space-y-4 animate-pulse bg-white p-3 sm:p-4">
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="rounded-lg border border-gray-200 bg-gray-50 p-2 sm:p-3 text-center"
          >
            <div className="mx-auto h-8 w-12 rounded bg-gray-200 sm:h-10 sm:w-16" />
            <div className="mx-auto mt-2 h-3 w-20 rounded bg-gray-200" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <div className="h-4 w-40 rounded bg-gray-200" />
          <div className="mt-4 grid grid-cols-3 gap-3">
            {Array.from({ length: 9 }).map((_, index) => (
              <div key={index} className="h-14 rounded-lg bg-gray-200" />
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
          <div className="h-4 w-32 rounded bg-gray-200" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-16 rounded-lg bg-gray-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Page1() {
  const { user, token, updateUser } = useAuth()
  const { refreshProfile } = useTeacher()
  const [updatingProfile, setUpdatingProfile] = useState(false)
  const profileRefreshLock = useRef(false)
  const { mutate: globalMutate } = useSWRConfig()
  const router = useRouter()
  const dispatch = useAppDispatch()
  const [searchCode, setSearchCode] = useState('')
  const [submitCode, setSubmitCode] = useState('')
  const [hasAutoSearched, setHasAutoSearched] = useState(false)
  const [error, setError] = useState('')
  const [selectedMonth, setSelectedMonth] = useQueryState<string>('month', String(new Date().getMonth() + 1))
  const [selectedYear, setSelectedYear] = useQueryState<string>('year', String(new Date().getFullYear()))
  const [selectedTableYear, setSelectedTableYear] = useState(
    String(new Date().getFullYear()),
  )
  const [teacherInfoTab, setTeacherInfoTab] =
    useQueryState<TeacherInfoTab>('tab', 'profile', {
      values: ['profile', 'portfolio', 'checkCong', 'checkCongFeedback'],
      history: 'push',
    })
  const [checkCongMonth, setCheckCongMonth] = useState('latest')
  const [salaryPreview] = useQueryState<string>('salaryPreview', '', { values: ['', '1'] })
  const [checkCongStatusFilter, setCheckCongStatusFilter] =
    useQueryState<CheckCongStatusFilter>('attendanceStatus', 'all', { values: ["all","CHECKED","UNCHECKED"] })
  const [selectedCheckCongRecord, setSelectedCheckCongRecord] =
    useState<CheckCongRecord | null>(null)
  const [isSalaryRevealed, setIsSalaryRevealed] = useState(false)
  const [selectedCheckCongFeedbackRecord, setSelectedCheckCongFeedbackRecord] =
    useState<CheckCongRecord | null>(null)
  const [checkCongFeedbackText, setCheckCongFeedbackText] = useState('')
  const [isSubmittingCheckCongFeedback, setIsSubmittingCheckCongFeedback] =
    useState(false)

  // Debounce refs
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSearchRef = useRef('')

  const [modalOpen, setModalOpen] = useState(false)
  const [modalMonth, setModalMonth] = useState<string | null>(null)
  const [modalType, setModalType] = useState<'expertise' | 'experience' | null>(
    null,
  )
  const [modalRecords, setModalRecords] = useState<TestRecord[]>([])

  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false)
  const [feedbackRating, setFeedbackRating] = useState(0)
  const [feedbackComment, setFeedbackComment] = useState('')
  const [feedbackFeature, setFeedbackFeature] = useState('')
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)
  const [feedbackSuccessModalOpen, setFeedbackSuccessModalOpen] =
    useState(false)
  const [hasFeedback, setHasFeedback] = useState(false)
  const [isFirstTimeFeedback, setIsFirstTimeFeedback] = useState(false)
  const [feedbackEnabled, setFeedbackEnabled] = useState(true) // can be turned off by user

  const disableFeedback = () => {
    try {
      localStorage.setItem('feedbackDisabled', 'true')
      setFeedbackEnabled(false)
      setFeedbackModalOpen(false)
    } catch (e) {
      console.warn('Unable to persist feedbackDisabled flag', e)
      setFeedbackEnabled(false)
      setFeedbackModalOpen(false)
    }
  }

  const enableFeedback = () => {
    try {
      localStorage.removeItem('feedbackDisabled')
      setFeedbackEnabled(true)
    } catch (e) {
      console.warn('Unable to remove feedbackDisabled flag', e)
      setFeedbackEnabled(true)
    }
  }
  const [availabilityPeriod, setAvailabilityPeriod] =
    useQueryState<AvailabilityPeriod>('period', 'month', { values: ["week","month","year"] })
  const [notFoundModalOpen, setNotFoundModalOpen] = useState(false)
  const [registrationCheckModalOpen, setRegistrationCheckModalOpen] =
    useState(false)

  // Custom fetcher với Authorization header và token refresh
  const secureFetcher = useCallback(async (url: string) => {
    const token = localStorage.getItem('token')

    const doFetch = async (tok: string | null) => {
      const headers: HeadersInit = {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      }
      if (tok) headers['Authorization'] = `Bearer ${tok}`

      // Add timestamp to prevent caching
      const urlWithTimestamp = url.includes('?') 
        ? `${url}&_t=${Date.now()}`
        : `${url}?_t=${Date.now()}`

      console.log('🚀 Secure fetching:', urlWithTimestamp)

      const res = await fetch(urlWithTimestamp, { 
        headers, 
        credentials: 'include',
        cache: 'no-store'
      })
      return res
    }

    const response = await doFetch(token)

    // Handle 401 -> attempt silent refresh with refreshToken
    if (response.status === 401) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      localStorage.removeItem('refreshToken')
      window.location.href = buildBrowserLoginRedirectPath(window.location)
      throw new Error('Unauthorized')
    }

    if (!response.ok) {
      const error = new Error(
        'An error occurred while fetching the data.',
      ) as ApiError
      try {
        error.info = await response.json()
      } catch {
        error.info = null
      }
      error.status = response.status
      throw error
    }

    const data = await response.json()
    console.log('✅ Secure fetch response:', data)
    return data
  }, [])

  // Tải profile: mặc định theo email đăng nhập; có nhập mã thì ?code= (một endpoint /api/checkdatasource/status)
  useEffect(() => {
    if (user?.email && !hasAutoSearched) {
      setHasAutoSearched(true)
    }

    if (!hasAutoSearched) {
      const feedbackGiven = localStorage.getItem('userHasFeedback')
      if (feedbackGiven === 'true') setHasFeedback(true)
      const disabled = localStorage.getItem('feedbackDisabled')
      if (disabled === 'true') setFeedbackEnabled(false)
    }
  }, [user, hasAutoSearched])

  /** Bundle nhanh: teacher + chứng chỉ + training (không chờ CSV/query điểm chuyên sâu–trải nghiệm). */
  const profileUrl = user?.email
    ? `${PROFILE_API_ORIGIN}/api/checkdatasource/status?${
        submitCode.trim()
          ? `code=${encodeURIComponent(submitCode.trim())}&fast=1`
          : `email=${encodeURIComponent(user.email)}&fast=1`
      }`
    : null

  const {
    data: profileBundle,
    isLoading: isLoadingProfile,
    error: profileError,
    mutate: mutateProfile,
  } = useSWR(profileUrl, secureFetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 300000,
    shouldRetryOnError: false,
    revalidateIfStale: false,
  })

  const teacherLmsCode = useMemo(() => {
    if (!profileBundle?.exists || !profileBundle.teacher) return null
    const t = profileBundle.teacher as Record<string, unknown>
    const c = String(t.code ?? '').trim()
    return c || null
  }, [profileBundle])

  /** Khớp thêm với `chuyen_sau_results.ma_giao_vien` khi DB lưu user_name thay vì code. */
  const teacherUserName = useMemo(() => {
    if (!profileBundle?.exists || !profileBundle.teacher) return ''
    const t = profileBundle.teacher as Record<string, unknown>
    return String(t.user_name ?? (t as { 'User name'?: string })['User name'] ?? '')
      .trim()
  }, [profileBundle])

  const selfQuery = !isLoadingProfile && !teacherLmsCode && user?.email && user.teacherSync?.awaitingProfile
    ? 'self=' + encodeURIComponent(user.email.trim().toLowerCase())
    : null
  const scoresUrl = selfQuery ? '/api/checkdatasource/scores?' + selfQuery :
    !isLoadingProfile &&
    user?.email &&
    profileBundle &&
    (profileBundle as { success?: boolean }).success !== false &&
    profileBundle.exists &&
    teacherLmsCode
      ? `${PROFILE_API_ORIGIN}/api/checkdatasource/scores?code=${encodeURIComponent(teacherLmsCode)}${
          teacherUserName
            ? `&userName=${encodeURIComponent(teacherUserName)}`
            : ''
        }`
      : null

  const {
    data: scoresBundle,
    isLoading: isLoadingScores,
    mutate: scoresMutate,
  } = useSWR(scoresUrl, secureFetcher, {
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    dedupingInterval: 0,
    shouldRetryOnError: true,
    revalidateIfStale: true,
    refreshInterval: 0,
  })

  const advancedTrainingUrl = selfQuery ? "/api/training-db?" + selfQuery :
    !isLoadingProfile &&
    user?.email &&
    profileBundle &&
    (profileBundle as { success?: boolean }).success !== false &&
    profileBundle.exists &&
    teacherLmsCode
      ? `/api/training-db?code=${encodeURIComponent(teacherLmsCode)}`
      : null

  const {
    data: advancedTrainingData,
    isLoading: isLoadingAdvancedTraining,
  } = useSWR<TrainingData>(advancedTrainingUrl, secureFetcher, {
    revalidateOnFocus: true,
    revalidateOnReconnect: false,
    dedupingInterval: 30000,
    shouldRetryOnError: false,
  })

  const trainingAssignmentsUrl = selfQuery ? "/api/training-assignments?" + selfQuery :
    advancedTrainingUrl && teacherLmsCode
      ? `/api/training-assignments?teacher_code=${encodeURIComponent(
          teacherLmsCode,
        )}`
      : null

  const { data: trainingAssignmentsData } =
    useSWR<TrainingAssignmentsResponse>(
      trainingAssignmentsUrl,
      secureFetcher,
      {
        revalidateOnFocus: true,
        revalidateOnReconnect: false,
        dedupingInterval: 30000,
        shouldRetryOnError: false,
      },
    )

  const mergedProfileBundle = useMemo(() => {
    if (!profileBundle) return scoresBundle?.success ? scoresBundle : undefined
    
    const s = scoresBundle as
      | { success?: boolean; expertise?: unknown; experience?: unknown }
      | undefined
      
    console.log('📊 ProfileBundle:', profileBundle)
    console.log('📊 ScoresBundle:', s)
    
    if (!s?.success) {
      console.log('⚠️ Scores not successful, using profile bundle only')
      return profileBundle
    }
    
    const merged = {
      ...profileBundle,
      expertise: s.expertise ?? profileBundle.expertise,
      experience: s.experience ?? profileBundle.experience,
    }
    
    console.log('📊 Merged bundle:', merged)
    return merged
  }, [profileBundle, scoresBundle])

  const teacherInfoData = useMemo(() => {
    if (profileBundle && profileBundle.exists && profileBundle.teacher) {
      return { success: true as const, teacher: profileBundle.teacher }
    }

    if (profileBundle) {
      return { success: false as const }
    }

    return undefined
  }, [profileBundle])

  const dbRow: TeacherDbRow | null =
    profileBundle?.exists && profileBundle.teacher
      ? (profileBundle.teacher as TeacherDbRow)
      : null
  const teacher: Teacher | null = dbRow
    ? mapTeachersDbRowToTeacher(dbRow)
    : null

  const checkCongUrl =
    teacher && user?.email
      ? `/api/user/check-cong?month=${encodeURIComponent(checkCongMonth)}&viewer=${encodeURIComponent(user.email)}&salaryPreview=${salaryPreview}`
      : null

  const {
    data: checkCongData,
    isLoading: isLoadingCheckCong,
    mutate: mutateCheckCong,
  } =
    useSWR<CheckCongResponse>(checkCongUrl, secureFetcher, {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 120000,
      shouldRetryOnError: false,
    })

  const filteredCheckCongRecords = useMemo(() => {
    const records = checkCongData?.records ?? []
    if (checkCongStatusFilter === 'all') return records
    return records.filter((record) => record.status === checkCongStatusFilter)
  }, [checkCongData?.records, checkCongStatusFilter])

  const handleTeacherInfoTabChange = useCallback((tab: TeacherInfoTab) => {
    setTeacherInfoTab(tab)
  }, [setTeacherInfoTab])

  const uncheckedCheckCongRecords = useMemo(
    () => (checkCongData?.records ?? []).filter((record) => record.status === 'UNCHECKED'),
    [checkCongData?.records],
  )

  const {
    trainingData,
    expertiseData,
    experienceData,
    scoresLoaded,
    isLoadingTraining,
  } = useMemo(() => {
    const bundle = mergedProfileBundle
    const trainingData = advancedTrainingData ?? null
    const expertiseData = bundle?.expertise?.monthlyData ?? []
    const experienceData = bundle?.experience?.monthlyData ?? []
    
    console.log('🔍 Computing scores data:')
    console.log('  - Bundle:', bundle)
    console.log('  - Expertise monthlyData:', expertiseData)
    console.log('  - Experience monthlyData:', experienceData)
    
    const scoresReady =
      !isLoadingProfile &&
      bundle !== undefined &&
      bundle !== null &&
      !isLoadingScores
    const isLoadingTraining =
      isLoadingProfile ||
      Boolean(advancedTrainingUrl && isLoadingAdvancedTraining)
      
    console.log('📈 Scores ready:', scoresReady)
    console.log('📈 Is loading scores:', isLoadingScores)
    
    return {
      trainingData,
      expertiseData,
      experienceData,
      scoresLoaded: scoresReady,
      isLoadingTraining,
    }
  }, [
    advancedTrainingData,
    advancedTrainingUrl,
    isLoadingAdvancedTraining,
    isLoadingProfile,
    isLoadingScores,
    mergedProfileBundle,
    teacherLmsCode,
  ])

  const trainingLessons = trainingData?.lessons ?? []
  const trainingLessonTotalCount = trainingLessons.length
  const completedTrainingLessonCount = trainingLessons.filter(
    isTrainingLessonCompleted,
  ).length
  const trainingLessonTotalLabel = trainingLessonTotalCount
  const trainingCompletionPercent =
    trainingLessonTotalCount > 0
      ? (completedTrainingLessonCount / trainingLessonTotalCount) * 100
      : 0
  const trainingAssignmentByVideoId = useMemo(() => {
    const map = new Map<number, TrainingAssignment>()
    ;(trainingAssignmentsData?.data ?? []).forEach((assignment) => {
      const videoId = Number(assignment.video_id)
      if (Number.isFinite(videoId) && videoId > 0 && !map.has(videoId)) {
        map.set(videoId, assignment)
      }
    })
    return map
  }, [trainingAssignmentsData])
  const getTrainingAssignmentForLesson = useCallback(
    (lesson: TrainingLesson) => {
      const videoIds = [
        lesson.id,
        ...(lesson.segments?.map((segment) => Number(segment.id)) ?? []),
      ].filter(
        (id): id is number =>
          typeof id === 'number' && Number.isFinite(id) && id > 0,
      )

      for (const videoId of videoIds) {
        const assignment = trainingAssignmentByVideoId.get(videoId)
        if (assignment) return assignment
      }

      return null
    },
    [trainingAssignmentByVideoId],
  )

  const openAdvancedTrainingLesson = useCallback(
    (lesson: TrainingLesson) => {
      if (!lesson.id || !lesson.link) return

      dispatch(
        setVideo({
          id: lesson.id,
          link: lesson.link,
          duration: lesson.duration_minutes || 0,
          title: lesson.name,
          segments: lesson.segments,
        }),
      )
      router.push(`/user/dao-tao-nang-cao/lesson?id=${lesson.id}`)
    },
    [dispatch, router],
  )

  const openAdvancedTrainingAssignment = useCallback(
    (lesson: TrainingLesson) => {
      if (!lesson.id) return

      const assignment = getTrainingAssignmentForLesson(lesson)
      if (!assignment) {
        toast.warning('Chưa có form làm bài', {
          message: 'Bài học này chưa được gắn bài kiểm tra để cải thiện điểm.',
        })
        return
      }

      router.push(
        `/user/dao-tao-nang-cao?start_assignment_id=${assignment.id}`,
      )
    },
    [getTrainingAssignmentForLesson, router],
  )

  // Show feedback modal 30 seconds after successful teacher search
  useEffect(() => {
    // Auto-show disabled by default; enable by setting NEXT_PUBLIC_FEEDBACK_AUTO_SHOW=true
    const autoShowEnabled =
      process.env.NEXT_PUBLIC_FEEDBACK_AUTO_SHOW === 'true'

    if (
      autoShowEnabled &&
      submitCode &&
      teacherInfoData &&
      !hasFeedback &&
      !feedbackModalOpen &&
      feedbackEnabled
    ) {
      const timer = setTimeout(() => {
        setFeedbackModalOpen(true)
        setIsFirstTimeFeedback(false) // Disabled mandatory behavior
      }, 30000)

      return () => clearTimeout(timer)
    }
  }, [
    submitCode,
    teacherInfoData,
    hasFeedback,
    feedbackModalOpen,
    feedbackEnabled,
  ])

  // Prevent body scroll when feedback modal is open
  useEffect(() => {
    if (!feedbackModalOpen) return

    lockBodyScroll()

    return () => {
      unlockBodyScroll()
    }
  }, [feedbackModalOpen])

  // Fetch availability data - dynamic date range based on period
  const { fromDate: availabilityFromDate, toDate: availabilityToDate } =
    useMemo(() => {
      const date = new Date()
      const today = date.toISOString().split('T')[0]
      const fromDate = new Date()

      if (availabilityPeriod === 'week') {
        // Get start of current week (Sunday)
        const dayOfWeek = date.getDay()
        fromDate.setDate(date.getDate() - dayOfWeek)
      } else if (availabilityPeriod === 'month') {
        // Get start of current month
        fromDate.setDate(1)
      } else {
        // Get start of current year
        fromDate.setMonth(0)
        fromDate.setDate(1)
      }

      return {
        fromDate: fromDate.toISOString().split('T')[0],
        toDate: today,
      }
    }, [availabilityPeriod])

  // Load availability AFTER scores are loaded - filter by teacher name on server side
  // This allows UI to render first, then load availability data later
  const { data: availabilityDataRes, isLoading: isLoadingAvailabilityData } =
    useSWR(
      teacher && !isLoadingProfile
        ? `/api/availability?fromDate=${availabilityFromDate}&toDate=${availabilityToDate}&teacherName=${encodeURIComponent(teacher.name || '')}`
        : null,
      fetcher,
      {
        revalidateOnFocus: false,
        revalidateOnReconnect: false,
        dedupingInterval: 120000,
        shouldRetryOnError: false,
      },
    )

  const availabilityRecords = useMemo(() => {
    if (!availabilityDataRes?.teachers || !teacher) return []
    // Additional client-side filter for email matching (backup)
    const records = availabilityDataRes.teachers.filter(
      (t: TeacherAvailability) => {
        const emailMatch =
          t.email?.toLowerCase() === teacher.emailMindx?.toLowerCase() ||
          t.email?.toLowerCase() === teacher.emailPersonal?.toLowerCase()
        const nameMatch =
          t.name?.toLowerCase().includes(teacher.name?.toLowerCase()) ||
          teacher.name?.toLowerCase().includes(t.name?.toLowerCase())
        return emailMatch || nameMatch
      },
    )

    return records
  }, [availabilityDataRes, teacher])

  useEffect(() => {
    const handleEscKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && modalOpen) {
        setModalOpen(false)
      }
    }

    document.addEventListener('keydown', handleEscKey)
    return () => {
      document.removeEventListener('keydown', handleEscKey)
    }
  }, [modalOpen])

  useEffect(() => {
    setCheckCongFeedbackText(
      selectedCheckCongFeedbackRecord?.feedback?.feedbackContent || '',
    )
  }, [selectedCheckCongFeedbackRecord])

  // Handle teacher data errors
  useEffect(() => {
    ;(async () => {
      if (profileError) {
        // If unauthorized, invalidate the cached session and require login again
        const status =
          typeof profileError === 'object' && profileError !== null
            ? (profileError as ApiError).status
            : undefined
        if (status === 401) {
          localStorage.removeItem('token')
          localStorage.removeItem('user')
          localStorage.removeItem('refreshToken')
          window.location.href = buildBrowserLoginRedirectPath(window.location)
          return
        }

        // Other API errors: show not found modal
        setNotFoundModalOpen(true)
      } else if (teacher) {
        setError('')
        setNotFoundModalOpen(false)
      } else if (
        submitCode.trim() &&
        !isLoadingProfile &&
        profileBundle &&
        !profileBundle.exists
      ) {
        setNotFoundModalOpen(true)
      }
    })()
  }, [
    teacherInfoData,
    teacher,
    submitCode,
    isLoadingProfile,
    profileError,
    profileBundle,
    profileUrl,
    scoresUrl,
    mutateProfile,
    scoresMutate,
  ])

  // Handle not found modal confirm
  const handleNotFoundConfirm = useCallback(() => {
    setNotFoundModalOpen(false)
    setSearchCode('')
    setSubmitCode('')
    setError('')
    localStorage.removeItem('lastSearchCode')
  }, [])

  // Optimized search with better debouncing
  const handleSearch = useCallback(() => {
    if (!searchCode.trim()) {
      setError('Vui lòng nhập mã giáo viên')
      return
    }

    const trimmedCode = searchCode.trim()

    // Skip if same as previous search
    if (trimmedCode === lastSearchRef.current) {
      return
    }

    lastSearchRef.current = trimmedCode
    setError('')
    setSubmitCode(trimmedCode)

    // Save to localStorage for quick access
    try {
      localStorage.setItem('lastSearchCode', trimmedCode)
    } catch (e) {
      console.warn('Unable to save to localStorage:', e)
    }

    // Track search analytics (non-blocking)
    fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'search',
        searchCode: trimmedCode,
      }),
    }).catch((err) => console.warn('Analytics tracking failed:', err))
  }, [searchCode])

  // Improved debounced search
  useEffect(() => {
    if (!searchCode.trim()) return

    // Clear previous timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
    }

    // Set new timeout for auto-search
    searchTimeoutRef.current = setTimeout(() => {
      const trimmedCode = searchCode.trim()
      if (
        trimmedCode &&
        trimmedCode !== submitCode &&
        trimmedCode.length >= 2
      ) {
        handleSearch()
      }
    }, 800) // Increased debounce time for better performance

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current)
      }
    }
  }, [searchCode, submitCode, handleSearch])

  // Track page visit on mount — ref guard prevents double-fire in Strict Mode
  const visitTracked = useRef(false)
  useEffect(() => {
    if (visitTracked.current) return
    visitTracked.current = true
    fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'visit' }),
    }).catch(() => {})
  }, [])

  // Force refresh scores when scoresUrl becomes available
  useEffect(() => {
    if (scoresUrl && scoresMutate) {
      console.log('🔄 Force refreshing scores data...')
      scoresMutate()
    }
  }, [scoresUrl, scoresMutate])

  // Handle ESC key to close modals
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (feedbackSuccessModalOpen) {
          setFeedbackSuccessModalOpen(false)
        } else if (feedbackModalOpen) {
          setFeedbackModalOpen(false)
          setFeedbackRating(0)
          setFeedbackComment('')
          setFeedbackFeature('')
        } else if (registrationCheckModalOpen) {
          setRegistrationCheckModalOpen(false)
        } else if (notFoundModalOpen) {
          setNotFoundModalOpen(false)
        } else if (modalOpen) {
          setModalOpen(false)
        }
      }
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [
    feedbackSuccessModalOpen,
    feedbackModalOpen,
    isFirstTimeFeedback,
    registrationCheckModalOpen,
    notFoundModalOpen,
    modalOpen,
  ])

  const getScoreForMonth = useCallback(
    (data: MonthlyAverage[], month: string): string => {
      const found = data.find((d) => d.month === month)
      return found ? found.average.toFixed(1) : 'N/A'
    },
    [],
  )

  const openModal = useCallback(
    (month: string, type: 'expertise' | 'experience') => {
      const data = type === 'expertise' ? expertiseData : experienceData
      const monthData = data.find((d: MonthlyAverage) => d.month === month)

      if (monthData && monthData.records.length > 0) {
        setModalMonth(month)
        setModalType(type)
        setModalRecords(monthData.records)
        setModalOpen(true)
      }
    },
    [expertiseData, experienceData],
  )

  const handleFeedbackSubmit = async () => {
    if (feedbackRating === 0) {
      toast.error('Vui lòng chọn số sao đánh giá')
      return
    }
    const email = (user?.email || '').trim().toLowerCase()
    if (!email) {
      toast.error('Vui lòng đăng nhập để gửi phản hồi')
      return
    }

    setFeedbackSubmitting(true)
    try {
      const content = `Đánh giá ${feedbackRating}/5 sao${feedbackComment.trim() ? `. ${feedbackComment.trim()}` : ''}`
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({
          requestEmail: email,
          userName: (user?.displayName || '').trim() || undefined,
          userCode: submitCode.trim() || undefined,
          screenPath: '/user/thongtingv',
          content,
          feature: feedbackFeature.trim(),
        }),
      })

      if (response.ok) {
        setFeedbackRating(0)
        setFeedbackComment('')
        setFeedbackFeature('')
        setFeedbackModalOpen(false)
        setFeedbackSuccessModalOpen(true)
        setIsFirstTimeFeedback(false) // Reset first-time flag after successful submission

        // Save to localStorage so modal doesn't show again
        localStorage.setItem('userHasFeedback', 'true')
        setHasFeedback(true)
      } else {
        toast.error('Gửi feedback thất bại. Vui lòng thử lại.')
      }
    } catch {
      toast.error('Lỗi kết nối. Vui lòng thử lại.')
    } finally {
      setFeedbackSubmitting(false)
    }
  }

  const handleCheckCongFeedbackSubmit = async () => {
    if (!selectedCheckCongFeedbackRecord) return

    setIsSubmittingCheckCongFeedback(true)
    try {
      const response = await fetch('/api/user/check-cong', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({
          checkKey: selectedCheckCongFeedbackRecord.checkKey,
          content: checkCongFeedbackText.trim(),
          month: checkCongMonth,
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || result.success === false) {
        throw new Error(result.error || 'Gửi phản hồi công thất bại')
      }

      toast.success('Đã gửi phản hồi công', {
        message: 'Bộ phận phụ trách sẽ kiểm tra và phản hồi lại trên hệ thống.',
      })
      setCheckCongFeedbackText('')
      setSelectedCheckCongFeedbackRecord(null)
      await mutateCheckCong()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Gửi phản hồi công thất bại',
      )
    } finally {
      setIsSubmittingCheckCongFeedback(false)
    }
  }

  const expertiseScore = useMemo(() => {
    return computeCycleScore(
      expertiseData as MonthlyAverage[],
      parseInt(selectedMonth),
      parseInt(selectedYear),
    )
  }, [selectedMonth, selectedYear, expertiseData])

  const experienceScore = useMemo(() => {
    return computeCycleScore(
      experienceData as MonthlyAverage[],
      parseInt(selectedMonth),
      parseInt(selectedYear),
    )
  }, [selectedMonth, selectedYear, experienceData])

  // Memoize highlighted months
  const highlightedMonths = useMemo(() => {
    const currentMonth = parseInt(selectedMonth)
    const currentYear = parseInt(selectedYear)
    const months: string[] = []

    for (let i = 0; i < SCORE_CYCLE_MONTHS; i++) {
      let month = currentMonth - i
      let year = currentYear

      if (month <= 0) {
        month += 12
        year -= 1
      }

      months.push(`${month}/${year}`)
    }

    return months
  }, [selectedMonth, selectedYear])

  // Calculate detailed availability statistics with time slot analysis
  const availabilityStats = useMemo(() => {
    if (availabilityRecords.length === 0) return null

    const DAYS = [
      { key: 'monday' as const, label: 'Thứ 2', short: 'T2' },
      { key: 'tuesday' as const, label: 'Thứ 3', short: 'T3' },
      { key: 'wednesday' as const, label: 'Thứ 4', short: 'T4' },
      { key: 'thursday' as const, label: 'Thứ 5', short: 'T5' },
      { key: 'friday' as const, label: 'Thứ 6', short: 'T6' },
      { key: 'saturday' as const, label: 'Thứ 7', short: 'T7' },
      { key: 'sunday' as const, label: 'Chủ nhật', short: 'CN' },
    ]
    const TIME_SLOTS = ['Sáng', 'Chiều', 'Tối'] as const

    const dayCount: Record<string, number> = {}
    const timeSlotCount: Record<string, number> = { Sáng: 0, Chiều: 0, Tối: 0 }
    const periodData: { label: string; count: number }[] = []

    // Create availability matrix for heatmap
    type DayKey =
      | 'monday'
      | 'tuesday'
      | 'wednesday'
      | 'thursday'
      | 'friday'
      | 'saturday'
      | 'sunday'
    type TimeSlot = 'Sáng' | 'Chiều' | 'Tối'
    const availabilityMatrix: Record<DayKey, Record<TimeSlot, number>> = {
      monday: { Sáng: 0, Chiều: 0, Tối: 0 },
      tuesday: { Sáng: 0, Chiều: 0, Tối: 0 },
      wednesday: { Sáng: 0, Chiều: 0, Tối: 0 },
      thursday: { Sáng: 0, Chiều: 0, Tối: 0 },
      friday: { Sáng: 0, Chiều: 0, Tối: 0 },
      saturday: { Sáng: 0, Chiều: 0, Tối: 0 },
      sunday: { Sáng: 0, Chiều: 0, Tối: 0 },
    }

    DAYS.forEach((day) => {
      dayCount[day.key] = 0
    })

    // Group records by period and count slots
    const recordsByPeriod = new Map<string, number>()

    availabilityRecords.forEach((record: TeacherAvailability) => {
      // Parse record date
      const [datePart] = record.timestamp.split(' ')
      const [day, month, year] = datePart.split('/').map(Number)
      const recordDate = new Date(year, month - 1, day)

      // Count total available slots in this record
      let recordSlotCount = 0

      DAYS.forEach(({ key: dayKey }) => {
        const availability = record[
          dayKey as keyof TeacherAvailability
        ] as string
        if (availability && availability !== 'Bận') {
          dayCount[dayKey]++

          // Count by time slot and build matrix
          TIME_SLOTS.forEach((slot) => {
            if (availability.includes(slot)) {
              timeSlotCount[slot as TimeSlot]++
              availabilityMatrix[dayKey as DayKey][slot as TimeSlot]++
              recordSlotCount++
            }
          })
        }
      })

      // Determine period key based on filter selection
      let periodKey = ''
      const now = new Date()
      const recordMonth = recordDate.getMonth()
      const recordYear = recordDate.getFullYear()
      const nowMonth = now.getMonth()
      const nowYear = now.getFullYear()

      if (availabilityPeriod === 'week') {
        // Only include records in current week
        const nowWeekStart = new Date(now)
        nowWeekStart.setDate(now.getDate() - now.getDay())
        nowWeekStart.setHours(0, 0, 0, 0)

        if (recordDate >= nowWeekStart && recordDate <= now) {
          const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
          periodKey = `${dayNames[recordDate.getDay()]} (${day}/${month})`
        }
      } else if (availabilityPeriod === 'month') {
        // Only include records in current month
        if (recordMonth === nowMonth && recordYear === nowYear) {
          // Group by week of month
          const weekOfMonth = Math.floor((day - 1) / 7) + 1
          periodKey = `Tuần ${weekOfMonth}`
        }
      } else {
        // Only include records in current year
        if (recordYear === nowYear) {
          const displayMonth = recordMonth + 1 // 1-based month
          periodKey = `T${displayMonth}/${recordYear}`
        }
      }

      if (periodKey) {
        recordsByPeriod.set(
          periodKey,
          (recordsByPeriod.get(periodKey) || 0) + recordSlotCount,
        )
      }
    })

    // Convert to array and sort
    const entries = Array.from(recordsByPeriod.entries()).map(
      ([label, count]) => ({ label, count }),
    )

    if (availabilityPeriod === 'week') {
      // Sort by day of week (CN, T2, T3, ...)
      entries.sort((a, b) => {
        const dayOrder = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
        const aDay = a.label.split(' ')[0]
        const bDay = b.label.split(' ')[0]
        return dayOrder.indexOf(aDay) - dayOrder.indexOf(bDay)
      })
    } else if (availabilityPeriod === 'month') {
      // Sort by week number
      entries.sort((a, b) => {
        const aNum = parseInt(a.label.replace('Tuần ', ''))
        const bNum = parseInt(b.label.replace('Tuần ', ''))
        return aNum - bNum
      })
    } else {
      // Sort by month
      entries.sort((a, b) => {
        const [aMonth, aYear] = a.label.replace('T', '').split('/').map(Number)
        const [bMonth, bYear] = b.label.replace('T', '').split('/').map(Number)
        if (aYear !== bYear) return aYear - bYear
        return aMonth - bMonth
      })
    }

    periodData.push(...entries)

    // Find most available day and time
    const mostAvailableDay = Object.entries(dayCount).reduce((a, b) =>
      a[1] > b[1] ? a : b,
    )[0]
    const mostAvailableTime = Object.entries(timeSlotCount).reduce((a, b) =>
      a[1] > b[1] ? a : b,
    )[0]

    const totalRegistrations = availabilityRecords.length
    const avgPerPeriod =
      availabilityPeriod === 'week'
        ? Math.round(totalRegistrations / 7)
        : availabilityPeriod === 'month'
          ? Math.round((totalRegistrations / 30) * 7)
          : Math.round(totalRegistrations / 12)

    // Calculate total slots across all records
    const totalSlots = Object.values(timeSlotCount).reduce(
      (sum, count) => sum + count,
      0,
    )

    const stats = {
      totalRegistrations,
      dayCount,
      timeSlotCount,
      periodData,
      mostAvailableDay,
      mostAvailableTime,
      avgPerPeriod,
      availabilityMatrix,
      totalSlots,
      DAYS,
      TIME_SLOTS,
    }

    return stats
  }, [
    availabilityRecords,
    availabilityPeriod,
    availabilityFromDate,
    availabilityToDate,
  ])

  // Show skeleton while loading initial profile
  const handleRefreshProfile = async () => {
    if (!user?.email || profileRefreshLock.current) return
    profileRefreshLock.current = true
    setUpdatingProfile(true)
    let persisted = false
    try {
      const response = await fetch('/api/user/teacher-profile/refresh', {
        method: 'POST', headers: authHeaders(token),
      })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.error || 'Không thể cập nhật thông tin')
      persisted = true
      if (user.teacherSync?.awaitingProfile && token) {
        updateUser({ ...user, teacherSync: { foundInDatabase: true, dbUnavailable: false } }, token)
      }
      dataCache.clear()
      await mutateProfile()
      await Promise.allSettled([refreshProfile(), ...(scoresUrl ? [scoresMutate()] : [])])
      toast.success('Đã cập nhật thông tin giáo viên mới nhất')
    } catch (refreshError) {
      toast.error(persisted ? 'Đã lưu dữ liệu mới nhưng chưa tải lại được hồ sơ. Vui lòng tải lại trang.'
        : refreshError instanceof Error ? refreshError.message : 'Không thể cập nhật thông tin. Vui lòng thử lại sau.')
    } finally {
      profileRefreshLock.current = false
      setUpdatingProfile(false)
    }
  }

  if (isLoadingProfile && !teacher) {
    return <PageSkeleton variant="default" itemCount={6} showHeader={true} />
  }

  const awaitingProfile = !teacher && user?.teacherSync?.awaitingProfile
  const profileName = teacher?.name || user?.displayName || 'Giáo viên'
  const profileValues: Record<string, unknown> = dbRow ?? {
    full_name: user?.displayName,
    login_email: user?.email,
    account_role: 'Giáo viên',
  }
  const pendingNotice = 'Thông tin giảng dạy sẽ được bổ sung sau khi đồng bộ bảng công đầu tiên. Bạn có thể xem điểm kiểm tra và đào tạo nâng cao bên dưới.'

  return (
    <PageLayout maxWidth="7xl" padding="md">
      <PageLayoutContent spacing="lg">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-2 sm:pb-3">
          <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Thông Tin Của Tôi
          </h1>
          <div className="text-xs text-gray-600 mt-1">
            {user?.displayName ? `Xin chào ${user.displayName}` : 'Thông tin giáo viên'}
          </div>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleRefreshProfile} disabled={updatingProfile || !user?.email} aria-busy={updatingProfile}>
              <RefreshCw className={`mr-2 h-4 w-4 ${updatingProfile ? 'animate-spin' : ''}`} />
              {updatingProfile ? 'Đang cập nhật…' : 'Cập nhật thông tin'}
            </Button>
            <span className="group relative inline-flex">
              <button type="button" aria-label="Khi nào cần cập nhật thông tin giáo viên?" aria-describedby="teacher-profile-refresh-help" className="rounded-full p-1 text-gray-500 hover:text-[#a1001f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a1001f]">
                <Info className="h-4 w-4" />
              </button>
              <span id="teacher-profile-refresh-help" role="tooltip" className="absolute right-0 top-full z-50 mt-2 hidden w-72 max-w-[85vw] rounded-lg border border-gray-200 bg-white p-3 text-left text-xs leading-5 text-gray-700 shadow-lg group-hover:block group-focus-within:block">
                <strong>Giáo viên mới:</strong> Thông tin sẽ đầy đủ sau khi có bảng công.<br />
                <strong>Giáo viên đang giảng dạy:</strong> Thông tin có thể thay đổi sau mỗi đợt review. Bấm “Cập nhật thông tin” để lấy dữ liệu mới nhất.
              </span>
            </span>
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center gap-2">
            <svg
              className="w-5 h-5 shrink-0"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                clipRule="evenodd"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* Empty State — chưa có GV (kể cả sau khi tải theo email) */}
        {!user?.teacherSync?.awaitingProfile && !submitCode && !teacher && !error && (
          <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 sm:p-12 text-center">
            <div className="flex flex-col items-center gap-3">
              <div className="w-16 h-16 bg-white border-2 border-gray-200 rounded-full flex items-center justify-center">
                <Search className="w-8 h-8 text-gray-400" />
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-gray-900">
                Tìm kiếm giáo viên
              </h3>
              <p className="text-xs sm:text-sm text-gray-600 max-w-md">
                Nhập mã giáo viên vào ô tìm kiếm phía trên để xem thông tin chi
                tiết, điểm đánh giá và hiệu suất làm việc
              </p>
            </div>
          </div>
        )}

        {/* Teacher Profile — unified from DB */}
        {((teacher && dbRow) || awaitingProfile) && (
          <div
            className="border border-gray-200 rounded-xl overflow-hidden animate-fadeIn"
            style={{ animationDelay: '0.1s' }}
          >
            {/* Header */}
            <div className="bg-[#a1001f] text-white p-3 sm:p-4">
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-white text-[#a1001f] flex items-center justify-center font-bold text-base sm:text-lg shrink-0">
                  {profileName.split(' ').pop()?.charAt(0)}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base sm:text-lg font-bold break-words text-pretty leading-snug">
                    {profileName}
                  </h2>
                  <p className="text-xs opacity-90">{teacher?.code || 'Giáo viên'}</p>
                </div>
              </div>
            </div>

            <div className="border-b border-gray-200 bg-gray-50 px-3 py-2 sm:px-4">
              <div className="flex flex-wrap gap-2">
                {[
                  { value: 'profile' as const, label: 'Hồ sơ', icon: User },
                  {
                    value: 'portfolio' as const,
                    label: 'Teacher Portfolio',
                    icon: BookOpen,
                  },
                  {
                    value: 'checkCong' as const,
                    label: 'Kiểm tra công & lương',
                    icon: ClipboardCheck,
                  },
                  {
                    value: 'checkCongFeedback' as const,
                    label: 'Phản hồi công',
                    icon: MessageSquare,
                  },
                ].map((tab) => {
                  const ActiveIcon = tab.icon
                  const active = teacherInfoTab === tab.value
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => handleTeacherInfoTabChange(tab.value)}
                      className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#a1001f] text-white shadow-sm'
                          : 'bg-white text-gray-700 border border-gray-200 hover:border-[#a1001f]/40 hover:text-[#a1001f]'
                      }`}
                    >
                      <ActiveIcon className="h-4 w-4" />
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {awaitingProfile && (
              <p className="flex items-start gap-2 px-3 py-2 text-xs text-gray-600 sm:px-4">
                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                {pendingNotice}
              </p>
            )}
            {teacherInfoTab === 'profile' ? (
              <div className="p-3 sm:p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3">
                  {PROFILE_FIELDS.map(
                    ({ key, label, icon, format, sensitive }) => {
                      const raw = profileValues[key]
                      if (
                        raw == null ||
                        String(raw).trim() === '' ||
                        String(raw).trim() === 'N/A'
                      )
                        return null
                      const display = format
                        ? format(String(raw).trim())
                        : String(raw).trim()
                      return (
                        <InfoItem
                          key={key}
                          icon={ICON_MAP[icon] || <Hash className="h-4 w-4" />}
                          label={label}
                          value={display}
                          sensitive={sensitive}
                        />
                      )
                    },
                  )}
                </div>
              </div>
            ) : !teacher || !dbRow ? null : teacherInfoTab === 'portfolio' ? (
              <TeacherPortfolioTab teacher={teacher} />
            ) : teacherInfoTab === 'checkCong' ? (
              <div className="space-y-4 p-3 sm:p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-gray-900">
                      Bảng công của bạn
                    </h3>
                    <p className="text-xs text-gray-500">
                      Chỉ hiển thị dữ liệu khớp email/username của tài khoản đang đăng nhập.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="grid grid-cols-3 rounded-lg border border-gray-200 bg-white p-1 sm:inline-flex">
                      {[
                        { value: 'all' as const, label: 'Tất cả' },
                        { value: 'CHECKED' as const, label: 'Đã xác nhận' },
                        { value: 'UNCHECKED' as const, label: 'Chưa xác nhận' },
                      ].map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setCheckCongStatusFilter(option.value)}
                          className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-center text-xs font-semibold transition-colors sm:px-3 ${
                            checkCongStatusFilter === option.value
                              ? 'bg-[#a1001f] text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-50 hover:text-[#a1001f]'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <WorkMonthPicker months={checkCongData?.availableMonths ?? []} value={checkCongMonth} onChange={setCheckCongMonth} />
                  </div>
                </div>

                {isLoadingCheckCong ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
                      {Array.from({ length: 5 }).map((_, index) => (
                        <div
                          key={index}
                          className={`h-20 animate-pulse rounded-lg bg-gray-100 ${index === 4 ? 'col-span-2 lg:col-span-1' : ''}`}
                        />
                      ))}
                    </div>
                    <div className="h-40 animate-pulse rounded-lg bg-gray-100" />
                  </div>
                ) : !checkCongData?.success ||
                  checkCongData.summary.totalRecords === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center">
                    <ClipboardCheck className="mx-auto mb-2 h-10 w-10 text-gray-400" />
                    <p className="text-sm font-semibold text-gray-800">
                      Chưa có dữ liệu check công trong kỳ này
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      Hệ thống đã tìm theo email MindX, email cá nhân và username.
                    </p>
                  </div>
                ) : (
                  <>
                    {salaryPreview === '1' && checkCongData.adjustmentExample && <details open className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-slate-800">
                      <summary className="cursor-pointer font-semibold text-sky-900">Xem mẫu Bonus +20.000đ trên lớp của tôi</summary>
                      <div className="mt-3 space-y-2">
                        <p className="text-xs text-slate-600">Mẫu minh họa trên một buổi đã có công. Số tiền mẫu không cộng vào tổng lương thực tế.</p>
                        <p className="font-semibold">{getCheckCongTitle(checkCongData.adjustmentExample)} · {formatSlotTime(checkCongData.adjustmentExample.slotTime)}</p>
                        <p>Tiền công hiện tại: <strong>{isSalaryRevealed ? formatVndAmount(checkCongData.adjustmentExample.salaryBaseAmount ?? null) : '••••••'}</strong> · Sau Bonus mẫu: <strong>{isSalaryRevealed ? formatVndAmount(checkCongData.adjustmentExample.salaryAmount) : '••••••'}</strong></p>
                        <SalaryAdjustments items={checkCongData.adjustmentExample.salaryAdjustments} reveal={isSalaryRevealed} />
                      </div>
                    </details>}
                    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
                      <button
                        type="button"
                        onClick={() => setCheckCongStatusFilter('all')}
                        className={`min-w-0 rounded-lg border-2 bg-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 ${
                          checkCongStatusFilter === 'all'
                            ? 'border-blue-500 shadow-blue-100'
                            : 'border-gray-200 hover:border-blue-300'
                        }`}
                      >
                        <div className="truncate text-xs text-gray-500">Tổng số</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-gray-950">
                          {checkCongData.summary.totalRecords}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCheckCongStatusFilter('CHECKED')}
                        className={`min-w-0 rounded-lg border bg-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 ${
                          checkCongStatusFilter === 'CHECKED'
                            ? 'border-green-500 ring-2 ring-green-100'
                            : 'border-gray-200 hover:border-green-300'
                        }`}
                      >
                        <div className="truncate text-xs text-gray-500">Đã xác nhận</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-gray-950">
                          {checkCongData.summary.checkedRecords}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCheckCongStatusFilter('UNCHECKED')}
                        className={`min-w-0 rounded-lg border bg-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 ${
                          checkCongStatusFilter === 'UNCHECKED'
                            ? 'border-red-500 ring-2 ring-red-100'
                            : 'border-gray-200 hover:border-red-300'
                        }`}
                      >
                        <div className="truncate text-xs text-gray-500">Chưa xác nhận</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-gray-950">
                          {checkCongData.summary.uncheckedRecords}
                        </div>
                      </button>
                      <div className="min-w-0 rounded-lg border border-gray-200 bg-[#f3f3f3] p-3">
                        <div className="truncate text-xs text-gray-500">Giờ đã xác nhận</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-[#a1001f]">
                          {checkCongData.summary.totalEffectiveDuration.toFixed(1)}
                        </div>
                      </div>
                      <div className="col-span-2 min-w-0 rounded-lg border border-[#a1001f]/20 bg-red-50 p-3 lg:col-span-1">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#a1001f]">
                          <div className="flex min-w-0 items-center gap-1 font-medium">
                            <DollarSign className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {Number(checkCongData.salaryTaxAmount || 0) > 0
                                ? 'Lương dự tính (đã trừ thuế)'
                                : 'Lương dự tính'}
                            </span>
                          </div>
                          <Button
                            type="button"
                            onClick={() => setIsSalaryRevealed((v) => !v)}
                            variant="ghost"
                            size="icon-sm"
                            className="h-6 w-6 shrink-0 text-[#a1001f] hover:bg-red-100"
                            aria-label={isSalaryRevealed ? 'Ẩn mức lương' : 'Hiện mức lương'}
                            title={isSalaryRevealed ? 'Ẩn mức lương' : 'Hiện mức lương'}
                          >
                            <Icon icon={isSalaryRevealed ? EyeOff : Eye} size="sm" />
                          </Button>
                        </div>
                        <div className="mt-1">
                          <span className="font-mono text-lg font-bold tabular-nums text-[#a1001f]">
                            {isSalaryRevealed
                              ? formatVndAmount(checkCongData.estimatedSalary)
                              : '••••••'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg border border-gray-200 p-3 text-xs sm:text-sm">
                        <span className="text-gray-500">Rate theo giờ:</span>
                        <span className="font-mono font-bold tabular-nums text-gray-900">
                          {isSalaryRevealed
                            ? formatVndAmount(checkCongData.teacher.rate)
                            : '••••••'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg border border-gray-200 p-3 text-xs sm:text-sm">
                        <span className="text-gray-500">Lớp học:</span>
                        <strong className="tabular-nums text-gray-900">{checkCongData.summary.classSessions}</strong>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg border border-gray-200 p-3 text-xs sm:text-sm">
                        <span className="text-gray-500" title="Office hours (Makeup/Trial/Fixed)">
                          Office hours:
                        </span>
                        <strong className="tabular-nums text-gray-900">{checkCongData.summary.officeHours}</strong>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg border border-gray-200 p-3 text-xs sm:text-sm">
                        <span className="text-gray-500">Tỷ lệ check:</span>
                        <strong className="tabular-nums text-gray-900">
                          {checkCongData.summary.checkRate.toFixed(1)}%
                        </strong>
                      </div>
                    </div>

                    {/* Mobile card list */}
                    <div className="space-y-2.5 md:hidden">
                      {filteredCheckCongRecords.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center text-sm text-gray-500">
                          Không có dòng nào theo bộ lọc hiện tại.
                        </div>
                      ) : (
                        filteredCheckCongRecords.map((record, index) => (
                          <div
                            key={`${record.slotTime}-${index}-mobile`}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedCheckCongRecord(record)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                setSelectedCheckCongRecord(record)
                              }
                            }}
                            className="cursor-pointer rounded-xl border border-gray-200 bg-white p-3.5 shadow-xs transition-colors hover:border-[#a1001f]/40 hover:bg-red-50/40 focus:border-[#a1001f] focus:outline-none"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-gray-900">
                                  {getCheckCongTitle(record)}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-gray-500">
                                  <span className="whitespace-nowrap font-medium tabular-nums text-gray-700">
                                    {formatSlotTime(record.slotTime)}
                                  </span>
                                  <span>·</span>
                                  <span className="whitespace-nowrap">{record.centre || '-'}</span>
                                </p>
                              </div>
                              <span
                                className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                                  record.status === 'CHECKED'
                                    ? 'bg-green-100 text-green-700'
                                    : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {record.status === 'CHECKED'
                                  ? 'Đã xác nhận'
                                  : 'Chưa xác nhận'}
                              </span>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                              <span className="rounded bg-gray-100 px-2 py-0.5 font-medium">
                                {record.type || '-'}
                              </span>
                              <span className="rounded bg-gray-100 px-2 py-0.5 font-medium">
                                {record.roleType || '-'}
                              </span>
                            </div>

                            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-100 pt-2.5 text-xs">
                              <div>
                                <div className="text-[10px] uppercase tracking-wide text-gray-400">
                                  Số học viên
                                </div>
                                <div className="mt-0.5 font-semibold tabular-nums text-gray-900">
                                  {record.studentCount ?? '-'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] uppercase tracking-wide text-gray-400">
                                  Công
                                </div>
                                <div className="mt-0.5 font-semibold tabular-nums text-gray-900">
                                  {record.payHours || record.effectiveDuration || record.slotDuration || 0}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] uppercase tracking-wide text-gray-400">
                                  Lương
                                </div>
                                <div className="mt-0.5 whitespace-nowrap font-mono font-semibold tabular-nums text-gray-900">
                                  {isSalaryRevealed
                                    ? formatVndAmount(record.salaryAmount)
                                    : '••••••'}
                                </div>
                              </div>
                            </div>

                            <SalaryAdjustments items={record.salaryAdjustments} reveal={isSalaryRevealed} />
                          </div>
                        ))
                      )}
                    </div>

                    {/* Desktop & tablet table */}
                    <div className="hidden max-h-[560px] overflow-auto rounded-lg border border-gray-200 bg-white md:block">
                      <table className="w-full min-w-[880px] border-collapse text-xs">
                        <thead className="sticky top-0 z-10 bg-gray-50 shadow-[inset_0_-1px_0_0_#e5e7eb]">
                          <tr>
                            <th className="whitespace-nowrap px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Thời gian
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Loại
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Vai trò
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Lớp/OH
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Cơ sở
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Số học viên
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Công
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Lương
                            </th>
                            <th className="whitespace-nowrap px-3 py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                              Trạng thái
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 bg-white">
                          {filteredCheckCongRecords.length === 0 ? (
                            <tr>
                              <td
                                colSpan={9}
                                className="px-4 py-8 text-center text-sm text-gray-500"
                              >
                                Không có dòng nào theo bộ lọc hiện tại.
                              </td>
                            </tr>
                          ) : (
                            filteredCheckCongRecords.map((record, index) => (
                              <tr
                                key={`${record.slotTime}-${index}`}
                                role="button"
                                tabIndex={0}
                                onClick={() => setSelectedCheckCongRecord(record)}
                                onKeyDown={(event) => {
                                  if (
                                    event.key === 'Enter' ||
                                    event.key === ' '
                                  ) {
                                    event.preventDefault()
                                    setSelectedCheckCongRecord(record)
                                  }
                                }}
                                className="cursor-pointer transition-colors hover:bg-red-50/60 focus:bg-red-50/60 focus:outline-none"
                              >
                                <td className="whitespace-nowrap px-3 py-3 align-middle font-medium text-gray-800">
                                  <div className="flex items-center gap-2 tabular-nums">
                                    <Eye className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                                    <span>{formatSlotTime(record.slotTime)}</span>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 align-middle text-gray-700">
                                  {record.type || '-'}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 align-middle text-gray-700">
                                  {record.roleType || '-'}
                                </td>
                                <td
                                  className="max-w-[220px] truncate px-3 py-3 align-middle font-medium text-gray-900"
                                  title={getCheckCongTitle(record)}
                                >
                                  {getCheckCongTitle(record)}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 align-middle text-gray-700">
                                  {record.centre || '-'}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-center align-middle font-semibold tabular-nums text-gray-900">
                                  {record.studentCount ?? '-'}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-center align-middle font-semibold tabular-nums text-gray-900">
                                  {record.payHours || record.effectiveDuration || record.slotDuration || 0}
                                </td>
                                <td className="min-w-[130px] max-w-[240px] px-3 py-3 text-right align-middle">
                                  <div className="whitespace-nowrap font-mono font-semibold tabular-nums text-gray-900">
                                    {isSalaryRevealed
                                      ? formatVndAmount(record.salaryAmount)
                                      : '••••••'}
                                  </div>
                                  <div className="text-left">
                                    <SalaryAdjustments items={record.salaryAdjustments} reveal={isSalaryRevealed} />
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-center align-middle">
                                  <span
                                    className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                                      record.status === 'CHECKED'
                                        ? 'bg-green-100 text-green-700'
                                        : 'bg-red-100 text-red-700'
                                    }`}
                                  >
                                    {record.status === 'CHECKED'
                                      ? 'Đã xác nhận'
                                      : 'Chưa xác nhận'}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            ) : teacherInfoTab === 'checkCongFeedback' ? (
              <div className="space-y-4 p-3 sm:p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">
                      Phản hồi ca chưa xác nhận
                    </h3>
                    <p className="text-xs text-gray-500">
                      Chọn ca cần đối chiếu để gửi yêu cầu kiểm tra công.
                    </p>
                  </div>
                  <WorkMonthPicker months={checkCongData?.availableMonths ?? []} value={checkCongMonth} onChange={setCheckCongMonth} />
                </div>

                {isLoadingCheckCong ? (
                  <div className="grid gap-3 lg:grid-cols-[1fr_380px]">
                    <div className="space-y-3">
                      {Array.from({ length: 3 }).map((_, index) => (
                        <div
                          key={index}
                          className="h-24 animate-pulse rounded-lg bg-gray-100"
                        />
                      ))}
                    </div>
                    <div className="h-56 animate-pulse rounded-lg bg-gray-100" />
                  </div>
                ) : uncheckedCheckCongRecords.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center">
                    <MessageSquare className="mx-auto mb-2 h-10 w-10 text-gray-400" />
                    <p className="text-sm font-semibold text-gray-800">
                      {checkCongMonth === 'all' ? 'Không có ca cần phản hồi' : 'Không có ca cần phản hồi trong tháng đã chọn'}
                    </p>
                    {checkCongMonth !== 'all' && (
                      <button type="button" onClick={() => setCheckCongMonth('all')} className="mt-2 rounded-md px-3 py-2 text-sm font-semibold text-[#a1001f] hover:bg-rose-50">
                        Xem tất cả các tháng
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
                    <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
                      {uncheckedCheckCongRecords.map((record, index) => {
                        const active =
                          selectedCheckCongFeedbackRecord?.checkKey ===
                          record.checkKey
                        return (
                          <button
                            key={`${record.checkKey}-${index}`}
                            type="button"
                            onClick={() => setSelectedCheckCongFeedbackRecord(record)}
                            className={`w-full rounded-lg border bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#a1001f]/40 hover:shadow-md ${
                              active
                                ? 'border-[#a1001f] ring-2 ring-[#a1001f]/10'
                                : 'border-gray-200'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded-full bg-red-50 px-2 py-1 text-[10px] font-bold text-red-700">
                                    Chưa xác nhận
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-1 text-[10px] font-bold ${getFeedbackStatusClass(
                                      record.feedback?.feedbackStatus,
                                    )}`}
                                  >
                                    {getFeedbackStatusLabel(
                                      record.feedback?.feedbackStatus,
                                    )}
                                  </span>
                                </div>
                                <p className="mt-2 truncate text-sm font-bold text-gray-950">
                                  {getCheckCongTitle(record)}
                                </p>
                                <p className="mt-1 text-xs text-gray-500">
                                  {formatSlotTime(record.slotTime)} · {record.centre || 'Chưa có cơ sở'}
                                </p>
                              </div>
                              <div className="shrink-0 rounded-lg bg-gray-50 px-3 py-2 text-center">
                                <div className="text-[10px] font-semibold uppercase text-gray-500">
                                  Công
                                </div>
                                <div className="text-sm font-bold text-gray-950">
                                  {record.payHours ??
                                    record.effectiveDuration ??
                                    record.slotDuration}
                                </div>
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>

                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                      {selectedCheckCongFeedbackRecord ? (
                        <div className="space-y-4">
                          <div>
                            <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                              Công cần phản hồi
                            </div>
                            <h4 className="mt-1 text-base font-bold text-gray-950">
                              {getCheckCongTitle(selectedCheckCongFeedbackRecord)}
                            </h4>
                            <p className="mt-1 text-xs text-gray-500">
                              {formatSlotTime(selectedCheckCongFeedbackRecord.slotTime)}
                            </p>
                            <p className="mt-1 text-xs text-gray-500">
                              {selectedCheckCongFeedbackRecord.centre || '-'} ·{' '}
                              {selectedCheckCongFeedbackRecord.type || '-'}
                            </p>
                          </div>

                          <span
                            className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${getFeedbackStatusClass(
                              selectedCheckCongFeedbackRecord.feedback
                                ?.feedbackStatus,
                            )}`}
                          >
                            {getFeedbackStatusLabel(
                              selectedCheckCongFeedbackRecord.feedback
                                ?.feedbackStatus,
                            )}
                          </span>

                          {selectedCheckCongFeedbackRecord.feedback?.reviewerNote ? (
                            <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
                              <span className="font-semibold text-gray-900">
                                Ghi chú duyệt:
                              </span>{' '}
                              {selectedCheckCongFeedbackRecord.feedback.reviewerNote}
                            </div>
                          ) : null}

                          {!checkCongData?.feedbackSetting?.canSubmit ? (
                            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                              Hiện chưa trong thời gian mở phản hồi công.
                            </div>
                          ) : (
                            <>
                              <textarea
                                value={checkCongFeedbackText}
                                onChange={(event) =>
                                  setCheckCongFeedbackText(event.target.value)
                                }
                                rows={5}
                                placeholder="Nhập lý do hoặc ghi chú nếu có..."
                                className="w-full resize-none rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 focus:border-[#a1001f] focus:outline-none focus:ring-2 focus:ring-[#a1001f]/15"
                              />
                              <Button
                                type="button"
                                variant="mindx"
                                className="w-full"
                                onClick={handleCheckCongFeedbackSubmit}
                                disabled={isSubmittingCheckCongFeedback}
                              >
                                <Send className="h-4 w-4" />
                                {isSubmittingCheckCongFeedback
                                  ? 'Đang gửi...'
                                  : selectedCheckCongFeedbackRecord.feedback
                                    ? 'Gửi lại phản hồi'
                                    : 'Gửi phản hồi'}
                              </Button>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="flex min-h-56 flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 bg-white px-4 text-center">
                          <MessageSquare className="mb-2 h-9 w-9 text-gray-400" />
                          <p className="text-sm font-semibold text-gray-800">
                            Chọn một ca chưa xác nhận
                          </p>
                          <p className="mt-1 text-xs text-gray-500">
                            Thông tin phản hồi sẽ hiện ở đây.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        {selectedCheckCongRecord && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
            onClick={() => setSelectedCheckCongRecord(null)}
          >
            <div
              className="max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="bg-[#a1001f] px-5 py-4 text-white sm:px-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white/75">
                      {selectedCheckCongRecord.centre || 'Chưa có cơ sở'} ·{' '}
                      {formatSlotTime(selectedCheckCongRecord.slotTime)}
                    </p>
                    <h3 className="mt-1 truncate text-xl font-bold">
                      {getCheckCongTitle(selectedCheckCongRecord)}
                    </h3>
                    <p className="mt-1 text-sm text-white/85">
                      {getCheckCongSubtitle(selectedCheckCongRecord) || 'Chưa có thông tin môn học'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCheckCongRecord(null)}
                    className="rounded-full p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-white/70"
                    aria-label="Đóng chi tiết check công"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="max-h-[calc(88vh-92px)] overflow-y-auto">
                <div className="grid grid-cols-1 gap-6 px-5 py-5 sm:grid-cols-2 sm:px-6">
                  <div className="space-y-4">
                    {[
                      {
                        label: 'Cơ sở',
                        value: selectedCheckCongRecord.centre || '-',
                      },
                      {
                        label: 'Giáo viên',
                        value: selectedCheckCongRecord.teacherName || '-',
                      },
                      {
                        label: 'Khung giờ',
                        value: formatSlotTime(selectedCheckCongRecord.slotTime),
                      },
                      {
                        label: 'Rank lương',
                        value: (() => {
                          const origRank =
                            normalizeCheckCongText(selectedCheckCongRecord.salaryAppliedRank) || '-'
                          const isJudge =
                            String(selectedCheckCongRecord.roleType || '')
                              .trim()
                              .toLowerCase() === 'judge'
                          if (isJudge && origRank !== '-') {
                            const match = origRank.match(/T(\d+)/i)
                            if (match && Number(match[1]) > 5) {
                              return `T5 (Tối đa cho Judge, gốc: ${origRank})`
                            }
                          }
                          return origRank
                        })(),
                      },
                    ].map((item) => (
                      <div key={item.label}>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                          {item.label}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-gray-900">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-4">
                    {[
                      {
                        label: 'Loại',
                        value: getCheckCongDetailType(selectedCheckCongRecord),
                      },
                      {
                        label: 'Bộ môn',
                        value:
                          [
                            selectedCheckCongRecord.course,
                            selectedCheckCongRecord.courseLine,
                          ]
                            .map((item) => normalizeCheckCongText(item))
                            .filter(Boolean)
                            .join(', ') || '-',
                      },
                      {
                        label: 'Số học viên',
                        value:
                          selectedCheckCongRecord.studentCount == null
                            ? '-'
                            : String(selectedCheckCongRecord.studentCount),
                      },
                      {
                        label: 'Trạng thái',
                        value: getCheckCongStatusLabel(selectedCheckCongRecord.status),
                      },
                    ].map((item) => (
                      <div key={item.label}>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                          {item.label}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-gray-900">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-gray-100 px-5 py-4 sm:px-6">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                    Note tư vấn
                  </div>
                  <div className="mt-1 space-y-1 text-sm font-semibold leading-relaxed text-gray-900">
                    {[
                      normalizeCheckCongText(selectedCheckCongRecord.note),
                      normalizeCheckCongText(selectedCheckCongRecord.managerNote),
                      normalizeCheckCongText(selectedCheckCongRecord.confirmStatus)
                        ? `Confirm: ${normalizeCheckCongText(selectedCheckCongRecord.confirmStatus)}`
                        : '',
                      normalizeCheckCongText(selectedCheckCongRecord.confirmNote),
                    ].filter(Boolean).length > 0 ? (
                      [
                        normalizeCheckCongText(selectedCheckCongRecord.note),
                        normalizeCheckCongText(selectedCheckCongRecord.managerNote),
                        normalizeCheckCongText(selectedCheckCongRecord.confirmStatus)
                          ? `Confirm: ${normalizeCheckCongText(selectedCheckCongRecord.confirmStatus)}`
                          : '',
                        normalizeCheckCongText(selectedCheckCongRecord.confirmNote),
                      ]
                        .filter(Boolean)
                        .map((note, index) => <p key={`${note}-${index}`}>{note}</p>)
                    ) : (
                      <p>Không có</p>
                    )}
                  </div>
                </div>

                <div className="border-t border-gray-100 px-5 py-4 sm:px-6">
                  <p className="text-sm font-semibold text-gray-900">Tiền công và điều chỉnh</p>
                  <p className="mt-1 text-sm text-gray-700">Trước điều chỉnh: {isSalaryRevealed ? formatVndAmount(selectedCheckCongRecord.salaryBaseAmount ?? null) : '••••••'} · Sau điều chỉnh: {isSalaryRevealed ? formatVndAmount(selectedCheckCongRecord.salaryAmount) : '••••••'}</p>
                  <SalaryAdjustments items={selectedCheckCongRecord.salaryAdjustments} reveal={isSalaryRevealed} />
                </div>
                <div className="border-t border-gray-100 bg-gray-50 px-5 py-4 sm:px-6">
                  <div className="mb-3 text-[11px] font-bold uppercase tracking-wide text-gray-500">
                    Case / trạng thái
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-gray-900">
                        {getCheckCongTitle(selectedCheckCongRecord)}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {selectedCheckCongRecord.studentCount ?? 0} học viên ·{' '}
                        {selectedCheckCongRecord.username || selectedCheckCongRecord.workEmail || '-'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                        selectedCheckCongRecord.status === 'CHECKED'
                          ? 'bg-green-100 text-green-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {getCheckCongStatusLabel(selectedCheckCongRecord.status)}
                    </span>
                  </div>
                </div>

              </div>
            </div>
          </div>
        )}

        {/* Score Summary */}
        {(teacher || awaitingProfile) &&
          (isLoadingScores ? (
            <ScoreSummarySkeleton />
          ) : (
            <div
              className="border border-gray-200 rounded-xl p-3 sm:p-4 animate-fadeIn bg-white"
              style={{ animationDelay: '0.2s' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Tháng
                  </label>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 bg-[#f3f3f3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#a1001f]/30 focus:border-[#a1001f]"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map(
                      (month) => (
                        <option key={month} value={month}>
                          {month}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Năm
                  </label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 bg-[#f3f3f3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#a1001f]/30 focus:border-[#a1001f]"
                  >
                    <option value="2024">2024</option>
                    <option value="2025">2025</option>
                    <option value="2026">2026</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Chuyên môn
                  </label>
                  <div className="px-4 py-2 bg-[#a1001f] text-white rounded-lg text-center">
                    <span className="text-lg font-bold">{expertiseData.length ? expertiseScore : 'N/A'}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Quy trình & Kỹ năng trải nghiệm
                  </label>
                  <div className="px-4 py-2 bg-[#a1001f] text-white rounded-lg text-center">
                    <span className="text-lg font-bold">{experienceData.length ? experienceScore : 'N/A'}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}

        {/* Monthly Metrics */}
        {(teacher || awaitingProfile) && (
          <div
            className="border border-gray-200 rounded-xl overflow-hidden mt-3 sm:mt-4 animate-fadeIn bg-white"
            style={{ animationDelay: '0.3s' }}
          >
            <div className="bg-[#a1001f] text-white p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Các chỉ số theo tháng</h3>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <label className="text-xs">Năm gốc:</label>
                <select
                  value={selectedTableYear}
                  onChange={(e) => setSelectedTableYear(e.target.value)}
                  className="px-2 py-1 text-xs bg-white text-gray-900 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-white flex-1 sm:flex-initial"
                >
                  <option value={String(new Date().getFullYear())}>
                    {new Date().getFullYear()}
                  </option>
                  <option value={String(new Date().getFullYear() - 1)}>
                    {new Date().getFullYear() - 1}
                  </option>
                  <option value={String(new Date().getFullYear() - 2)}>
                    {new Date().getFullYear() - 2}
                  </option>
                </select>
              </div>
            </div>
            <div className="p-2 sm:p-4 overflow-x-auto -mx-2 sm:mx-0">
              {isLoadingScores ? (
                <MonthlyMetricsSkeleton />
              ) : (
                /* Actual Table */
                <div className="flex flex-col gap-6">
                  {[0, 1].map((offset) => {
                    const yearDisplay = parseInt(selectedTableYear) - offset
                    const months = Array.from(
                      { length: 12 },
                      (_, i) => `${i + 1}/${yearDisplay}`,
                    )

                    return (
                      <div key={yearDisplay} className="space-y-2">
                        <h4 className="font-bold text-gray-800 text-sm px-1">
                          Năm {yearDisplay}
                        </h4>
                        <Table className="text-[10px] sm:text-xs min-w-150">
                          <TableHeader>
                            <TableRow className="border-b border-gray-900">
                              <TableHead className="text-left font-bold text-gray-900 min-w-25 sticky left-0 bg-white z-10 w-32 border-r border-gray-100 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                                Chỉ tiêu
                              </TableHead>
                              {months.map((month) => (
                                <TableHead
                                  key={month}
                                  className={`text-center min-w-12.5 sm:min-w-15 ${
                                    highlightedMonths.includes(month)
                                      ? 'bg-blue-50'
                                      : ''
                                  }`}
                                >
                                  <div className="font-medium text-gray-700 whitespace-nowrap">
                                    T{month.split('/')[0]}
                                  </div>
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            <TableRow className="border-b border-gray-200">
                              <TableCell className="sticky left-0 bg-white z-10 w-32 font-medium text-gray-900 text-[10px] sm:text-xs border-r border-gray-100 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                                CM Chuyên sâu
                              </TableCell>
                              {months.map((month) => {
                                const [mStr, yStr] = month.split('/')
                                const actualScore = getScoreForMonth(
                                  expertiseData,
                                  month,
                                )
                                const isActual = actualScore !== 'N/A'
                                const displayScore = isActual || !expertiseData.length
                                  ? actualScore
                                  : computeCycleScore(
                                      expertiseData as MonthlyAverage[],
                                      parseInt(mStr),
                                      parseInt(yStr),
                                    )
                                const scoreValue =
                                  displayScore === 'N/A'
                                    ? 0
                                    : parseFloat(displayScore)
                                const isCurrentMonth =
                                  month ===
                                  `${new Date().getMonth() + 1}/${new Date().getFullYear()}`
                                const isCurrentMonthCell =
                                  isCurrentMonth && displayScore === 'N/A'

                                return (
                                  <TableCell
                                    key={month}
                                    className={`text-center ${
                                      highlightedMonths.includes(month)
                                        ? 'bg-blue-50'
                                        : ''
                                    }`}
                                  >
                                    <span
                                      onClick={() => {
                                        if (
                                          displayScore === 'N/A' &&
                                          isCurrentMonth
                                        ) {
                                          router.push(
                                            '/user/hoat-dong-hang-thang?showRegisterHint=1',
                                          )
                                        } else if (isActual) {
                                          openModal(month, 'expertise')
                                        }
                                      }}
                                      className={`inline-block px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-[10px] sm:text-xs font-medium whitespace-nowrap ${
                                        displayScore === 'N/A'
                                          ? isCurrentMonth
                                            ? 'bg-yellow-200 text-yellow-900 cursor-pointer hover:bg-yellow-300 animate-pulse font-bold shadow-lg border-2 border-yellow-400'
                                            : 'bg-gray-200 text-gray-700'
                                          : !isActual
                                            ? scoreValue >= 8
                                              ? 'bg-green-50 text-green-700 border border-dashed border-green-400'
                                              : 'bg-orange-50 text-orange-700 border border-dashed border-orange-300'
                                            : scoreValue >= 8
                                              ? 'bg-green-100 text-green-800 cursor-pointer hover:bg-green-200'
                                              : 'bg-red-100 text-red-800 cursor-pointer hover:bg-red-200'
                                      }`}
                                    >
                                      {isCurrentMonthCell
                                        ? '📝 Đăng ký'
                                        : displayScore}
                                    </span>
                                  </TableCell>
                                )
                              })}
                            </TableRow>
                            <TableRow className="border-b border-gray-200">
                              <TableCell className="sticky left-0 bg-white z-10 w-32 font-medium text-gray-900 text-[10px] sm:text-xs border-r border-gray-100 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                                KN - QT Trải nghiệm
                              </TableCell>
                              {months.map((month) => {
                                const [mStr, yStr] = month.split('/')
                                const actualScore = getScoreForMonth(
                                  experienceData,
                                  month,
                                )
                                const isActual = actualScore !== 'N/A'
                                const displayScore = isActual || !experienceData.length
                                  ? actualScore
                                  : computeCycleScore(
                                      experienceData as MonthlyAverage[],
                                      parseInt(mStr),
                                      parseInt(yStr),
                                    )
                                const scoreValue =
                                  displayScore === 'N/A'
                                    ? 0
                                    : parseFloat(displayScore)
                                const isCurrentMonth =
                                  month ===
                                  `${new Date().getMonth() + 1}/${new Date().getFullYear()}`
                                const isCurrentMonthCell =
                                  isCurrentMonth && displayScore === 'N/A'

                                return (
                                  <TableCell
                                    key={month}
                                    className={`text-center ${
                                      highlightedMonths.includes(month)
                                        ? 'bg-blue-50'
                                        : ''
                                    }`}
                                  >
                                    <span
                                      onClick={() => {
                                        if (
                                          displayScore === 'N/A' &&
                                          isCurrentMonth
                                        ) {
                                          router.push(
                                            '/user/hoat-dong-hang-thang?showRegisterHint=1',
                                          )
                                        } else if (isActual) {
                                          openModal(month, 'experience')
                                        }
                                      }}
                                      className={`inline-block px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-[10px] sm:text-xs font-medium whitespace-nowrap ${
                                        displayScore === 'N/A'
                                          ? isCurrentMonth
                                            ? 'bg-yellow-200 text-yellow-900 cursor-pointer hover:bg-yellow-300 animate-pulse font-bold shadow-lg border-2 border-yellow-400'
                                            : 'bg-gray-200 text-gray-700'
                                          : !isActual
                                            ? scoreValue >= 8
                                              ? 'bg-green-50 text-green-700 border border-dashed border-green-400'
                                              : 'bg-orange-50 text-orange-700 border border-dashed border-orange-300'
                                            : scoreValue >= 8
                                              ? 'bg-green-100 text-green-800 cursor-pointer hover:bg-green-200'
                                              : 'bg-red-100 text-red-800 cursor-pointer hover:bg-red-200'
                                      }`}
                                    >
                                      {isCurrentMonthCell
                                        ? '📝 Đăng ký'
                                        : displayScore}
                                    </span>
                                  </TableCell>
                                )
                              })}
                            </TableRow>
                          </TableBody>
                        </Table>
                      </div>
                    )
                  })}
                  {scoresLoaded && (
                    <div className="mt-2 sm:mt-3 flex flex-col sm:flex-row gap-1.5 sm:gap-4 text-[10px] sm:text-xs text-gray-600">
                      <div className="flex items-center gap-1">
                        <span className="inline-block w-3 h-3 sm:w-4 sm:h-4 bg-green-100 border border-green-200 rounded shrink-0"></span>
                        <span>≥ 8.0 điểm</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="inline-block w-3 h-3 sm:w-4 sm:h-4 bg-red-100 border border-red-200 rounded shrink-0"></span>
                        <span>&lt; 7.0 điểm</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="inline-block w-3 h-3 sm:w-4 sm:h-4 bg-orange-50 border border-dashed border-orange-300 rounded shrink-0"></span>
                        <span>Điểm kế thừa chu kỳ (1 năm)</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="inline-block w-3 h-3 sm:w-4 sm:h-4 bg-gray-200 border border-gray-300 rounded shrink-0"></span>
                        <span>N/A (Click vào tháng hiện tại để đăng ký)</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Advanced Training Section */}
        {(teacher || awaitingProfile) && (
          <div
            className="border border-gray-200 rounded-xl overflow-hidden mt-3 sm:mt-4 animate-fadeIn bg-white"
            style={{ animationDelay: '0.3s' }}
          >
            {/* Header */}
            <div className="bg-[#a1001f] text-white p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <UserCheck className="w-5 h-5 sm:w-6 sm:h-6" />
                <div>
                  <h3 className="text-base sm:text-lg font-bold">
                    Đào tạo nâng cao
                  </h3>
                  <p className="text-xs sm:text-sm opacity-90 mt-0.5">
                    Điểm học trực tuyến - {trainingLessonTotalLabel} bài học
                  </p>
                </div>
                <Link href="/user/dao-tao-nang-cao" className="ml-auto rounded-lg bg-white px-3 py-2 text-sm font-semibold text-[#a1001f]">
                  Vào học
                </Link>
              </div>
            </div>

            {/* Content */}
            <div className="p-3 sm:p-4">
              {isLoadingTraining ? (
                <TrainingSkeleton />
              ) : !trainingData ? (
                /* No Data Message */
                <div className="text-center py-8 text-gray-500">
                  <p className="text-sm">Chưa có dữ liệu đào tạo</p>
                </div>
              ) : (
                /* Actual Data */
                <>
                  <div className="mb-4 p-3 bg-[#f3f3f3] rounded-lg border border-gray-200">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-medium text-gray-700">
                          Điểm trung bình
                        </div>
                        <div className="text-2xl font-bold text-[#a1001f] mt-1">
                          {trainingData.averageScore?.toFixed(2) || '0.00'}
                        </div>
                      </div>
                      <div className="text-right text-xs text-gray-600">
                        <div>
                          Hoàn thành:{' '}
                          {completedTrainingLessonCount}
                          /{trainingLessonTotalLabel}
                        </div>
                        <div className="mt-1">
                          <div className="w-32 h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#a1001f] rounded-full transition-all"
                              style={{
                                width: `${trainingCompletionPercent}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Lessons Grid */}
                  {trainingLessonTotalCount === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3 py-6 text-center text-sm text-gray-500">
                      Chưa có bài học nâng cao
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {trainingLessons.map((lesson, idx) => {
                      const score = lesson.score || 0
                      const hasScore = score > 0
                      const isPerfect = score >= 10
                      const notStarted = !hasScore && lesson.completion_status !== 'completed'
                      const assignment = getTrainingAssignmentForLesson(lesson)
                      const canOpenLesson = Boolean(lesson.id && lesson.link)
                      const canOpenAssignment = Boolean(assignment)
                      const actionAvailable = notStarted
                        ? canOpenLesson
                        : canOpenAssignment

                      const scoreColor = hasScore
                        ? 'text-[#a1001f]'
                        : 'text-gray-400'
                      const bgColor = hasScore
                        ? 'bg-[#f3f3f3] border-gray-300'
                        : 'bg-gray-50 border-gray-200'

                      return (
                        <div
                          key={lesson.id ?? idx}
                          className={`border rounded-lg p-3 transition-all hover:shadow-md ${bgColor}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold text-[#a1001f] mb-1">
                                Lesson {lesson.lesson_number ?? idx + 1}
                              </div>
                              <div className="text-xs text-gray-700 line-clamp-2 mb-2">
                                {lesson.name.replace(/^Lesson \d+:\s*/, '')}
                              </div>

                              {/* Buttons - Show only for lessons not perfect (< 10 points) */}
                              {!isPerfect &&
                                (actionAvailable ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (notStarted) {
                                        openAdvancedTrainingLesson(lesson)
                                      } else {
                                        openAdvancedTrainingAssignment(lesson)
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded transition-colors ${
                                      notStarted
                                        ? 'bg-[#a1001f] hover:bg-[#870019] text-white cursor-pointer'
                                        : 'bg-orange-500 hover:bg-orange-600 text-white cursor-pointer'
                                    }`}
                                  >
                                    <svg
                                      className="w-3 h-3"
                                      fill="none"
                                      stroke="currentColor"
                                      viewBox="0 0 24 24"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                                      />
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                      />
                                    </svg>
                                    {notStarted ? 'Xem đào tạo' : hasScore ? 'Cải thiện điểm' : 'Làm bài kiểm tra'}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded bg-gray-300 text-gray-500 cursor-not-allowed">
                                    {notStarted ? 'Chưa có link' : 'Chưa có bài làm'}
                                  </span>
                                ))}
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-xl font-bold ${scoreColor}`}>
                                {hasScore ? score?.toFixed(1) || '—' : '—'}
                              </div>
                              <div className="text-[10px] text-gray-500">
                                {hasScore ? '/10' : 'Chưa học'}
                              </div>
                            </div>
                          </div>
                        </div>
                      )
                      })}
                    </div>
                  )}

                  {/* Legend */}
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-600">
                      <div className="flex items-center gap-1">
                        <span className="w-4 h-4 rounded border bg-emerald-100 border-emerald-200" />
                        <span>Xuất sắc (10)</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-4 h-4 rounded border bg-green-100 border-green-200" />
                        <span>Đạt yêu cầu (≥7)</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-4 h-4 rounded border bg-amber-100 border-amber-200" />
                        <span>Chưa đạt</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-4 h-4 rounded border bg-sky-100 border-sky-200" />
                        <span>Đang học</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-4 h-4 rounded border bg-gray-100 border-gray-200" />
                        <span>Chưa học</span>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Availability Performance Analysis - Show skeleton while loading */}
        {teacher && (
          <div
            className="border border-gray-200 rounded-xl overflow-hidden mt-3 sm:mt-4 animate-fadeIn bg-white"
            style={{ animationDelay: '0.5s' }}
          >
            {/* Header */}
            <div className="bg-[#a1001f] text-white p-3 sm:p-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 sm:gap-3">
                  <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" />
                  <div>
                    <h3 className="text-base sm:text-lg font-bold">
                      Phân tích hiệu suất làm việc
                    </h3>
                    <p className="text-xs sm:text-sm opacity-90 mt-0.5">
                      Xu hướng đăng ký lịch rảnh theo khung giờ
                    </p>
                  </div>
                </div>

                {/* Period Filter */}
                <div className="flex rounded-lg border border-white/15 bg-white/10 p-1 gap-1 sm:gap-2">
                  {AVAILABILITY_PERIOD_OPTIONS.map(({ value, label }) => (
                    <button
                      key={value}
                      onClick={() => setAvailabilityPeriod(value)}
                      className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs sm:text-sm font-medium transition-all ${
                        availabilityPeriod === value
                          ? 'bg-white text-[#a1001f] shadow-sm'
                          : 'text-white/90 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-3 sm:p-4 bg-white space-y-4">
              {isLoadingAvailabilityData ? (
                <AvailabilitySkeleton />
              ) : !availabilityStats || availabilityStats.totalSlots === 0 ? (
                /* No Data Message */
                <div className="text-center py-8 text-gray-500">
                  <Calendar className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">
                    Chưa có dữ liệu lịch rảnh trong khoảng thời gian này
                  </p>
                </div>
              ) : (
                /* Actual Data */
                <>
                  {/* Summary Stats */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
                    <div className="bg-[#f3f3f3] border border-gray-200 rounded-lg p-2 sm:p-3 text-center">
                      <div className="text-lg sm:text-2xl font-bold text-[#a1001f]">
                        {availabilityStats.totalSlots}
                      </div>
                      <div className="text-[10px] sm:text-xs text-gray-600 mt-0.5">
                        Tổng slots rảnh
                      </div>
                    </div>
                    <div className="bg-[#f3f3f3] border border-gray-200 rounded-lg p-2 sm:p-3 text-center">
                      <div className="text-lg sm:text-2xl font-bold text-[#a1001f]">
                        {availabilityStats.DAYS.find(
                          (d) => d.key === availabilityStats.mostAvailableDay,
                        )?.short || 'N/A'}
                      </div>
                      <div className="text-[10px] sm:text-xs text-gray-600 mt-0.5">
                        Ngày ưa thích
                      </div>
                    </div>
                    <div className="bg-[#f3f3f3] border border-gray-200 rounded-lg p-2 sm:p-3 text-center">
                      <div className="text-lg sm:text-2xl font-bold text-[#a1001f]">
                        {availabilityStats.mostAvailableTime}
                      </div>
                      <div className="text-[10px] sm:text-xs text-gray-600 mt-0.5">
                        Khung giờ ưa thích
                      </div>
                    </div>
                    <div className="bg-[#f3f3f3] border border-gray-200 rounded-lg p-2 sm:p-3 text-center">
                      <div className="text-lg sm:text-2xl font-bold text-[#a1001f]">
                        {availabilityStats.totalRegistrations}
                      </div>
                      <div className="text-[10px] sm:text-xs text-gray-600 mt-0.5">
                        Lần đăng ký
                      </div>
                    </div>
                  </div>

                  {/* Heatmap - Availability Matrix */}
                  <div className="border border-gray-200 rounded-lg p-3 sm:p-4 bg-gray-50">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        Bản đồ nhiệt - Phân bố theo ngày & khung giờ
                      </h4>

                      {/* Info Icon with Tooltip */}
                      <div className="relative group">
                        <div className="w-5 h-5 rounded-full bg-blue-500 text-white flex items-center justify-center text-xs font-bold cursor-help">
                          i
                        </div>
                        <div className="absolute right-0 top-6 w-72 bg-gray-900 text-white text-xs rounded-lg p-3 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-30 shadow-xl">
                          <div className="font-bold mb-2">
                            Hướng dẫn đọc bản đồ:
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 bg-gray-100 rounded shrink-0 border border-gray-600"></div>
                              <span>
                                <strong>0 lần:</strong> Không có lịch rảnh
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 bg-blue-300 rounded shrink-0"></div>
                              <span>
                                <strong>1 lần:</strong> Ít
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 bg-blue-400 rounded shrink-0"></div>
                              <span>
                                <strong>2 lần:</strong> Trung bình
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 bg-blue-500 rounded shrink-0"></div>
                              <span>
                                <strong>3 lần:</strong> Nhiều
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 bg-blue-600 rounded shrink-0"></div>
                              <span>
                                <strong>4+ lần:</strong> Rất nhiều
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 pt-2 border-t border-gray-700 text-[10px] text-gray-300 space-y-1">
                            <div>
                              <strong>Thang đo chuẩn:</strong>
                            </div>
                            <div>
                              • <strong>Tuần:</strong> 1 lần = Rất nhiều
                            </div>
                            <div>
                              • <strong>Tháng:</strong> 4 lần = Rất nhiều
                            </div>
                            <div>
                              • <strong>Năm:</strong> 48 lần = Rất nhiều
                            </div>
                            <div className="text-[9px] italic mt-1">
                              (Năm: 4 lần/tháng × 12 tháng = 48 lần)
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <div className="min-w-125">
                        {/* Header */}
                        <div className="grid grid-cols-8 gap-1 mb-1">
                          <div className="text-xs text-gray-600 font-medium"></div>
                          {availabilityStats.DAYS.map((day) => (
                            <div
                              key={day.key}
                              className="text-xs text-gray-600 font-medium text-center"
                            >
                              {day.short}
                            </div>
                          ))}
                        </div>

                        {/* Rows */}
                        {availabilityStats.TIME_SLOTS.map((slot) => {
                          // Fixed scale based on period: week=1, month=4, year=48
                          const maxStandard =
                            availabilityPeriod === 'week'
                              ? 1
                              : availabilityPeriod === 'month'
                                ? 4
                                : 48

                          return (
                            <div
                              key={slot}
                              className="grid grid-cols-8 gap-1 mb-1"
                            >
                              <div className="text-xs text-gray-600 font-medium flex items-center">
                                {slot}
                              </div>
                              {availabilityStats.DAYS.map((day) => {
                                const dayKey = day.key as
                                  | 'monday'
                                  | 'tuesday'
                                  | 'wednesday'
                                  | 'thursday'
                                  | 'friday'
                                  | 'saturday'
                                  | 'sunday'
                                const timeSlot = slot as
                                  | 'Sáng'
                                  | 'Chiều'
                                  | 'Tối'
                                const count =
                                  availabilityStats.availabilityMatrix[dayKey][
                                    timeSlot
                                  ]

                                // Fixed scale: calculate thresholds based on maxStandard
                                const threshold4 = maxStandard // 100% = Very high
                                const threshold3 = Math.ceil(maxStandard * 0.75) // 75% = High
                                const threshold2 = Math.ceil(maxStandard * 0.5) // 50% = Medium
                                const threshold1 = Math.ceil(maxStandard * 0.25) // 25% = Low

                                let bgColor = 'bg-gray-100'
                                if (count >= threshold4)
                                  bgColor = 'bg-blue-600' // 100%+ = Very high
                                else if (count >= threshold3)
                                  bgColor = 'bg-blue-500' // 75%+ = High
                                else if (count >= threshold2)
                                  bgColor = 'bg-blue-400' // 50%+ = Medium
                                else if (count >= threshold1)
                                  bgColor = 'bg-blue-300' // 25%+ = Low

                                return (
                                  <div
                                    key={`${day.key}-${slot}`}
                                    className={`${bgColor} rounded p-2 text-center text-xs font-bold transition-all hover:scale-105 cursor-pointer relative group ${
                                      count >= 2
                                        ? 'text-white'
                                        : 'text-gray-900'
                                    }`}
                                  >
                                    {count}
                                    <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 bg-gray-900 text-white px-2 py-1 rounded text-xs whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-20">
                                      {day.label} {slot}: {count} lần
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })}

                        {/* Legend */}
                        <div className="mt-4 flex items-center gap-3 text-xs">
                          <span className="text-gray-600 font-medium">
                            Cường độ:
                          </span>
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1">
                              <div className="w-4 h-4 bg-gray-100 rounded border border-gray-300"></div>
                              <span>0</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 h-4 bg-blue-300 rounded"></div>
                              <span>Ít</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 h-4 bg-blue-400 rounded"></div>
                              <span>TB</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 h-4 bg-blue-500 rounded"></div>
                              <span>Nhiều</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 h-4 bg-blue-600 rounded"></div>
                              <span>Rất nhiều</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bar Charts Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* By Day */}
                    <div className="border border-gray-200 rounded-lg p-3 sm:p-4 bg-white">
                      <h4 className="text-sm font-bold text-gray-900 mb-6">
                        Phân bố theo ngày
                      </h4>
                      <div className="flex items-end justify-between gap-2 h-64">
                        {availabilityStats.DAYS.map((day) => {
                          const count = availabilityStats.dayCount[day.key] || 0
                          const maxDay = Math.max(
                            ...availabilityStats.DAYS.map(
                              (d) => availabilityStats.dayCount[d.key] || 0,
                            ),
                            1,
                          )
                          // Calculate height in pixels for better control (180px max in h-64 container)
                          const maxHeight = 180
                          const heightPx =
                            count > 0
                              ? Math.max(24, (count / maxDay) * maxHeight)
                              : 8

                          return (
                            <div
                              key={day.key}
                              className="flex-1 flex flex-col items-center gap-2 group"
                            >
                              <div className="relative w-full flex flex-col justify-end h-64">
                                <div
                                  className={`w-full rounded-t transition-all duration-300 hover:scale-105 relative cursor-pointer shadow-md ${
                                    count === 0
                                      ? 'bg-gray-200'
                                      : 'bg-linear-to-t from-blue-600 to-blue-400 hover:from-blue-700 hover:to-blue-500'
                                  }`}
                                  style={{
                                    height: `${heightPx}px`,
                                  }}
                                >
                                  {/* Count inside bar */}
                                  {count > 0 && (
                                    <div className="absolute inset-0 flex items-center justify-center text-white text-xs font-bold">
                                      {count}
                                    </div>
                                  )}

                                  {/* Tooltip */}
                                  <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 bg-gray-900 text-white px-2 py-1 rounded text-xs font-bold opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10">
                                    {day.label}: {count} lần
                                  </div>
                                </div>
                              </div>
                              <div className="text-center">
                                <div className="text-xs text-gray-900 font-bold">
                                  {day.short}
                                </div>
                                <div className="text-[10px] text-gray-500">
                                  {count}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* By Time Slot */}
                    <div className="border border-gray-200 rounded-lg p-3 sm:p-4 bg-white">
                      <h4 className="text-sm font-bold text-gray-900 mb-6">
                        Phân bố theo khung giờ
                      </h4>
                      <div className="flex items-end justify-around gap-4 h-64">
                        {availabilityStats.TIME_SLOTS.map((slot, idx) => {
                          const count =
                            availabilityStats.timeSlotCount[slot] || 0
                          const maxSlot = Math.max(
                            ...availabilityStats.TIME_SLOTS.map(
                              (s) => availabilityStats.timeSlotCount[s] || 0,
                            ),
                            1,
                          )
                          // Calculate height in pixels for better control (180px max in h-64 container)
                          const maxHeight = 180
                          const heightPx =
                            count > 0
                              ? Math.max(24, (count / maxSlot) * maxHeight)
                              : 8
                          const colors = [
                            'from-amber-500 to-amber-400',
                            'from-blue-500 to-blue-400',
                            'from-indigo-600 to-indigo-500',
                          ]
                          const textColors = [
                            'text-amber-600',
                            'text-blue-600',
                            'text-indigo-600',
                          ]

                          return (
                            <div
                              key={slot}
                              className="flex-1 flex flex-col items-center gap-2 max-w-32 group"
                            >
                              <div className="relative w-full flex flex-col justify-end h-64">
                                <div
                                  className={`w-full rounded-t transition-all duration-300 hover:scale-105 relative cursor-pointer shadow-md ${
                                    count === 0
                                      ? 'bg-gray-200'
                                      : `bg-linear-to-t ${colors[idx]}`
                                  }`}
                                  style={{
                                    height: `${heightPx}px`,
                                  }}
                                >
                                  {/* Count inside bar */}
                                  {count > 0 && (
                                    <div className="absolute inset-0 flex items-center justify-center text-white text-sm font-bold">
                                      {count}
                                    </div>
                                  )}

                                  {/* Tooltip */}
                                  <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 bg-gray-900 text-white px-2 py-1 rounded text-xs font-bold opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10">
                                    {slot}: {count} lần
                                  </div>
                                </div>
                              </div>
                              <div className="text-center">
                                <div
                                  className={`text-sm font-bold ${textColors[idx]}`}
                                >
                                  {slot}
                                </div>
                                <div className="text-[10px] text-gray-500">
                                  {count} lần
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Insights */}
                  <div className="bg-[#f3f3f3] border border-gray-200 rounded-lg p-3 sm:p-4">
                    <h4 className="text-sm font-bold text-[#a1001f] mb-2 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4" />
                      Nhận xét xu hướng
                    </h4>
                    <div className="space-y-1 text-xs sm:text-sm text-gray-700">
                      <p>
                        • Giáo viên thường rảnh nhất vào{' '}
                        <strong className="text-[#a1001f]">
                          {
                            availabilityStats.DAYS.find(
                              (d) =>
                                d.key === availabilityStats.mostAvailableDay,
                            )?.label
                          }
                        </strong>
                      </p>
                      <p>
                        • Khung giờ ưa thích:{' '}
                        <strong className="text-[#a1001f]">
                          {availabilityStats.mostAvailableTime}
                        </strong>
                      </p>
                      <p>
                        • Tổng cộng đã đăng ký{' '}
                        <strong className="text-[#a1001f]">
                          {availabilityStats.totalSlots} slots
                        </strong>{' '}
                        trong {availabilityStats.totalRegistrations} lần đăng ký
                      </p>
                      <p>
                        • Trung bình:{' '}
                        <strong className="text-[#a1001f]">
                          {availabilityStats.totalRegistrations > 0
                            ? (
                                availabilityStats.totalSlots /
                                availabilityStats.totalRegistrations
                              ).toFixed(1)
                            : '0'}{' '}
                          slots/lần
                        </strong>
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Modal - Chi tiết bài test */}
        {modalOpen && modalMonth && modalType && (
          <div
            className="fixed inset-0 z-modal-backdrop-custom flex items-center justify-center p-4 sm:p-6"
            onClick={() => setModalOpen(false)}
          >
            <div
              className="bg-white rounded-xl shadow-2xl w-full sm:max-w-6xl max-h-[95vh] sm:max-h-[90vh] overflow-hidden border border-gray-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-[#a1001f] text-white px-3 sm:px-6 py-3 sm:py-5 flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <h3 className="text-base sm:text-xl font-bold break-words text-pretty leading-snug">
                    Test T{modalMonth}
                  </h3>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 mt-1 sm:mt-2">
                    <span className="px-2 sm:px-3 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-semibold w-fit bg-white/20">
                      {modalType === 'expertise' ? 'Chuyên môn' : 'Kỹ năng'}
                    </span>
                    <p className="text-xs sm:text-sm text-white/90">
                      <span className="font-semibold">
                        {modalRecords.length}
                      </span>{' '}
                      bài •
                      <span className="font-semibold">
                        {' '}
                        {
                          modalRecords.filter((r) => r.isCountedInAverage)
                            .length
                        }
                      </span>{' '}
                      tính điểm
                    </p>
                  </div>
                </div>
                <Button
                  onClick={() => setModalOpen(false)}
                  variant="ghost"
                  size="icon-sm"
                  className="text-white hover:bg-white hover:bg-opacity-20 shrink-0"
                  title="Đóng"
                >
                  <Icon icon={X} size="sm" />
                </Button>
              </div>

              <div className="overflow-y-auto max-h-[calc(95vh-150px)] sm:max-h-[calc(90vh-220px)] bg-gray-50 overflow-x-auto">
                <Table className="w-full text-xs sm:text-sm bg-white min-w-150">
                  <TableHeader className="bg-linear-to-b from-gray-100 to-gray-50 border-b-2 border-gray-300 sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="text-left font-bold text-gray-700 w-10 sm:w-16">
                        STT
                      </TableHead>
                      <TableHead className="text-left font-bold text-gray-700">
                        {modalType === 'expertise' ? 'Bộ môn' : 'Môn kiểm tra'}
                      </TableHead>
                      {modalType === 'expertise' && (
                        <TableHead className="text-left font-bold text-gray-700">
                          Đề
                        </TableHead>
                      )}
                      <TableHead className="text-center font-bold text-gray-700 w-16 sm:w-24">
                        Cđ
                      </TableHead>
                      <TableHead className="text-center font-bold text-gray-700 w-16 sm:w-24">
                        Điểm
                      </TableHead>
                      <TableHead className="text-left font-bold text-gray-700">
                        Email
                      </TableHead>
                      <TableHead className="text-center font-bold text-gray-700 w-20 sm:w-32">
                        Tính
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {modalRecords.map((record, index) => (
                      <TableRow
                        key={index}
                        className={`border-b border-gray-200 transition-colors ${
                          !record.isCountedInAverage
                            ? 'bg-red-50'
                            : 'hover:bg-blue-50'
                        }`}
                      >
                        <TableCell className="text-gray-500 font-medium text-center">
                          {index + 1}
                        </TableCell>
                        <TableCell className="font-semibold text-gray-900">
                          {modalType === 'expertise'
                            ? record.subject
                            : record.subject
                              ? <span>{record.subject}{record.teachingLevel ? <span className="ml-1 text-xs font-normal text-gray-500">({record.teachingLevel})</span> : null}</span>
                              : record.teachingLevel}
                        </TableCell>
                        {modalType === 'expertise' && (
                          <TableCell className="text-gray-600">
                            {record.exam}
                          </TableCell>
                        )}
                        <TableCell className="text-center font-medium text-gray-700">
                          {record.correct}
                        </TableCell>
                        <TableCell className="text-center">
                          <span
                            className={`inline-block px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg font-bold text-xs sm:text-base whitespace-nowrap ${
                              parseFloat(record.score.replace(',', '.')) >= 4
                                ? 'bg-green-100 text-green-700'
                                : parseFloat(record.score.replace(',', '.')) >=
                                    3
                                  ? 'bg-yellow-100 text-yellow-700'
                                  : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {record.score}
                          </span>
                        </TableCell>
                        <TableCell>
                          {record.emailExplanation ? (
                            <span className="inline-flex min-w-0 max-w-37.5 items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 bg-orange-50 text-orange-700 rounded-md text-[10px] sm:text-xs font-medium break-words leading-snug sm:max-w-full">
                              <svg
                                className="w-3 h-3 shrink-0"
                                fill="currentColor"
                                viewBox="0 0 20 20"
                              >
                                <path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z" />
                                <path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z" />
                              </svg>
                              <span className="min-w-0 break-words">
                                {record.emailExplanation}
                              </span>
                            </span>
                          ) : (
                            <span className="text-gray-400 text-xs sm:text-sm">
                              -
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {record.isCountedInAverage ? (
                            <span className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-3 py-1 sm:py-1.5 bg-green-100 text-green-800 rounded-lg text-[10px] sm:text-xs font-semibold whitespace-nowrap">
                              <svg
                                className="w-3 h-3 sm:w-4 sm:h-4 shrink-0"
                                fill="currentColor"
                                viewBox="0 0 20 20"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                  clipRule="evenodd"
                                />
                              </svg>
                              <span className="hidden sm:inline">Tính</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-3 py-1 sm:py-1.5 bg-red-100 text-red-800 rounded-lg text-[10px] sm:text-xs font-semibold whitespace-nowrap">
                              <svg
                                className="w-3 h-3 sm:w-4 sm:h-4 shrink-0"
                                fill="currentColor"
                                viewBox="0 0 20 20"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                              <span className="hidden sm:inline">Không</span>
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="px-3 sm:px-6 py-3 sm:py-4 bg-linear-to-b from-gray-50 to-gray-100 border-t border-gray-200">
                <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-6 text-[10px] sm:text-xs text-gray-600">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <svg
                      className="w-3 h-3 sm:w-4 sm:h-4 text-green-600 shrink-0"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span>
                      <strong>Tính:</strong> Đưa vào TB
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <svg
                      className="w-3 h-3 sm:w-4 sm:h-4 text-red-600 shrink-0"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span>
                      <strong>Không:</strong> Điểm 0 + email GT
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 bg-red-50 border border-red-200 rounded"></div>
                    <span>
                      <strong>Nền đỏ:</strong> Bài test không được tính
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Registration Check Modal */}
        {registrationCheckModalOpen && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-modal-backdrop-custom p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[85vh] flex flex-col">
              <div className="bg-[#a1001f] text-white px-4 py-3 rounded-t-lg flex items-center justify-between">
                <h3 className="font-semibold">Đăng ký kiểm tra</h3>
                <button
                  onClick={() => setRegistrationCheckModalOpen(false)}
                  className="hover:bg-white/20 rounded p-1"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>

              <div className="flex-1 overflow-auto p-4 space-y-3">
                <div className="bg-gray-100 border-l-4 border-gray-800 p-3 text-sm">
                  <p className="font-medium text-gray-900">
                    Tháng này chưa có điểm kiểm tra
                  </p>
                </div>

                {/* Embedded Schedule */}
                <div className="border border-gray-300 rounded overflow-hidden">
                  <div className="bg-gray-100 px-3 py-2 border-b border-gray-300">
                    <h4 className="text-sm font-medium text-gray-900">
                      Lịch kiểm tra
                    </h4>
                  </div>
                  <div
                    className="relative"
                    style={{ height: '300px', overflow: 'auto' }}
                  >
                    <iframe
                      src={process.env.NEXT_PUBLIC_TEST_SCHEDULE_URL}
                      className="w-full border-0"
                      style={{
                        height: '600px',
                        transform: 'scale(0.5)',
                        transformOrigin: 'top left',
                        width: '200%',
                      }}
                      title="Lịch kiểm tra"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={process.env.NEXT_PUBLIC_TEST_REGISTER_FORM_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-[#a1001f] hover:bg-[#870019] text-white rounded text-sm font-medium text-center"
                  >
                    Đăng ký chính thức
                  </a>

                  <a
                    href={
                      process.env.NEXT_PUBLIC_TEST_REGISTER_ADDITIONAL_FORM_URL
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-gray-700 hover:bg-gray-800 text-white rounded text-sm font-medium text-center"
                  >
                    Đăng ký bổ sung
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Not Found Modal */}
        {notFoundModalOpen && (
          <div className="fixed inset-0 backdrop-blur-xs bg-white/30 flex items-center justify-center z-modal-backdrop-custom p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full animate-fadeIn">
              <div className="p-6">
                <div className="flex items-center justify-center w-16 h-16 mx-auto bg-red-100 rounded-full mb-4">
                  <svg
                    className="w-8 h-8 text-red-600"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </div>
                <h3 className="text-xl font-bold text-gray-900 text-center mb-2">
                  Không tìm thấy giáo viên
                </h3>
                <p className="text-sm text-gray-600 text-center mb-6">
                  Không tìm thấy giáo viên với mã{' '}
                  <strong className="text-gray-900">{searchCode}</strong>. Vui
                  lòng kiểm tra lại mã giáo viên.
                </p>
                <Button
                  onClick={handleNotFoundConfirm}
                  variant="default"
                  className="w-full"
                >
                  OK
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Feedback Button */}
        {false && feedbackEnabled && (
          <div className="fixed bottom-6 right-6 z-40">
            <button
              onClick={() => {
                setFeedbackModalOpen(true)
                setIsFirstTimeFeedback(false) // Manual click is not mandatory
              }}
              disabled={feedbackModalOpen}
              className="w-14 h-14 bg-[#a1001f] hover:bg-[#870019] text-white rounded-full shadow-lg hover:shadow-xl transition-all flex items-center justify-center group disabled:opacity-50 disabled:cursor-not-allowed"
              title="Gửi phản hồi"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"
                />
              </svg>
            </button>

            {/* Small disable control */}
            <button
              onClick={(e) => {
                e.stopPropagation()
                disableFeedback()
              }}
              title="Tắt nút phản hồi"
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-gray-200 text-gray-700 flex items-center justify-center shadow"
            >
              <svg className="w-3 h-3" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        )}

        {/* If feedback is disabled, show small pill to re-enable it */}
        {false && !feedbackEnabled && (
          <div className="fixed bottom-6 right-6 z-40">
            <button
              onClick={() => enableFeedback()}
              className="px-3 py-2 rounded-full bg-gray-100 text-gray-700 shadow flex items-center gap-2"
              title="Bật lại nút phản hồi"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 10h4l3-7 4 18 3-7h4"
                />
              </svg>
              <span className="text-xs">Bật phản hồi</span>
            </button>
          </div>
        )}

        {/* Feedback Modal */}
        {false && feedbackModalOpen && (
          <div
            className="fixed inset-0 bg-black/40 flex items-center justify-center z-modal-backdrop-custom p-4"
            onClick={(e) => {
              // Allow closing modal by clicking outside
              if (e.target === e.currentTarget) {
                setFeedbackModalOpen(false)
                setFeedbackRating(0)
                setFeedbackComment('')
                setFeedbackFeature('')
              }
            }}
          >
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
              <div className="bg-[#a1001f] text-white px-4 py-3 rounded-t-lg flex items-center justify-between">
                <h3 className="font-semibold">
                  {isFirstTimeFeedback
                    ? 'Góp ý để cải thiện hệ thống'
                    : 'Gửi phản hồi'}
                </h3>
                <button
                  onClick={() => {
                    setFeedbackModalOpen(false)
                    setFeedbackRating(0)
                    setFeedbackComment('')
                    setFeedbackFeature('')
                  }}
                  className="hover:bg-white/20 rounded p-1"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>

              <div className="p-5 space-y-5">
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-3">
                    Đánh giá hệ thống <span className="text-red-500">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFeedbackRating(star)}
                        className="transition-all hover:scale-110"
                      >
                        <svg
                          className={`w-10 h-10 ${
                            star <= feedbackRating
                              ? 'text-yellow-400 fill-yellow-400'
                              : 'text-gray-300'
                          }`}
                          fill={
                            star <= feedbackRating ? 'currentColor' : 'none'
                          }
                          stroke="currentColor"
                          strokeWidth={1.5}
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
                          />
                        </svg>
                      </button>
                    ))}
                    {feedbackRating > 0 && (
                      <span className="ml-2 text-sm font-medium text-gray-700">
                        ({feedbackRating} {feedbackRating === 1 ? 'sao' : 'sao'}
                        )
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-2">
                    Nhận xét về hệ thống
                  </label>
                  <textarea
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder="Chia sẻ trải nghiệm của bạn khi sử dụng hệ thống..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#a1001f]/30 focus:border-[#a1001f] resize-none text-sm"
                    rows={3}
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-2">
                    Đề xuất tính năng mới
                  </label>
                  <textarea
                    value={feedbackFeature}
                    onChange={(e) => setFeedbackFeature(e.target.value)}
                    placeholder="Bạn muốn hệ thống có thêm tính năng gì?"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#a1001f]/30 focus:border-[#a1001f] resize-none text-sm"
                    rows={3}
                  />
                </div>

                <div className="pt-2">
                  <button
                    onClick={handleFeedbackSubmit}
                    disabled={feedbackSubmitting || feedbackRating === 0}
                    className="w-full px-4 py-2.5 bg-[#a1001f] text-white rounded-lg hover:bg-[#870019] disabled:bg-[#d16b7e] disabled:cursor-not-allowed font-medium"
                  >
                    {feedbackSubmitting ? 'Đang gửi...' : 'Gửi phản hồi'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Feedback Success Modal */}
        {false && feedbackSuccessModalOpen && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-modal-backdrop-custom p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full animate-fadeIn">
              <div className="p-6 text-center">
                <div className="flex items-center justify-center w-20 h-20 mx-auto bg-green-100 rounded-full mb-4">
                  <svg
                    className="w-10 h-10 text-green-600"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                </div>
                <h3 className="text-2xl font-bold text-gray-900 mb-2">
                  Cảm ơn bạn!
                </h3>
                <p className="text-gray-600 mb-6">
                  Phản hồi của bạn đã được ghi nhận. Chúng tôi sẽ sử dụng ý kiến
                  này để cải thiện hệ thống.
                </p>
                <button
                  onClick={() => setFeedbackSuccessModalOpen(false)}
                  className="w-full px-6 py-3 bg-green-600 text-white rounded-lg text-base font-medium hover:bg-green-700 transition-colors"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}
      </PageLayoutContent>
    </PageLayout>
  )
}
