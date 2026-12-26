'use client'

import { PageHeader } from '@/components/PageHeader'
import { TrialTimeRangeField } from '@/components/checkout/TrialTimeRangeField'
import { PageLayout, PageLayoutContent } from '@/components/ui/page-layout'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'
import {
  ACTIVE_CASE_RESULT_OPTIONS,
  ALL_SUBJECT_OPTIONS,
  CASE_RESULT_OPTIONS,
  RUBRICS,
  SUBJECT_OPTIONS,
  TRACKS,
  calculateAverageScore,
  getRequiredScoreKeys,
  resolveRubricType,
  type CaseResult,
  type RubricConfig,
  type ScoreColumn,
  type ScoreMap,
  type TrialTrack,
} from '@/lib/trial-checkout-rubrics'
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  CloudCheck,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Layers3,
  ListChecks,
  Loader2,
  MapPin,
  Search,
  UserRound,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from '@/lib/app-toast'

type CenterOption = {
  id: number
  region: string | null
  short_code: string | null
  full_name: string
}

type CheckoutContext = {
  email: string
  teacherCode: string | null
  teacherName: string
  defaultCenter: string
  centers: CenterOption[]
}

type FormState = {
  teacherName: string
  lmsCode: string
  center: string
  salesOwner: string
  studentName: string
  studentAge: string
  trialDate: string
  trialTimeStart: string
  trialTimeEnd: string
  track: TrialTrack | ''
  subject: string
  generalComment: string
  caseResult: CaseResult | ''
  note: string
}

type SubmittedInfo = {
  id: number
  publicUrl: string
  studentName: string
  track: string
  subject: string
  center: string
  totalScore: string
  caseResult: string
  note?: string
}

const INITIAL_FORM: FormState = {
  teacherName: '',
  lmsCode: '',
  center: '',
  salesOwner: '',
  studentName: '',
  studentAge: '',
  trialDate: '',
  trialTimeStart: '',
  trialTimeEnd: '',
  track: '',
  subject: '',
  generalComment: '',
  caseResult: '',
  note: '',
}

function SearchableCenterSelect({
  value,
  onChange,
  options,
  disabled,
  placeholder = 'Chọn cơ sở',
}: {
  value: string
  onChange: (value: string) => void
  options: CenterOption[]
  disabled?: boolean
  placeholder?: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return options
    return options.filter((c) => {
      const name = c.full_name.toLowerCase()
      const code = (c.short_code || '').toLowerCase()
      const reg = (c.region || '').toLowerCase()
      return name.includes(q) || code.includes(q) || reg.includes(q)
    })
  }, [options, search])

  const selectedCenter = options.find((c) => c.full_name === value)
  const displayText = selectedCenter
    ? selectedCenter.short_code
      ? `${selectedCenter.full_name} (${selectedCenter.short_code})`
      : selectedCenter.full_name
    : value || placeholder

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => !prev)
            setSearch('')
          }
        }}
        className={cn(
          'flex h-11 w-full items-center justify-between rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-left text-sm font-medium transition-colors outline-none focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10 disabled:bg-gray-50 disabled:cursor-not-allowed',
          value ? 'text-gray-900' : 'text-gray-500'
        )}
      >
        <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <span className="truncate">{displayText}</span>
        <ChevronDown className={cn('h-4 w-4 text-gray-400 transition-transform duration-200 shrink-0 ml-2', isOpen && 'rotate-180')} />
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-64 w-full rounded-lg border border-gray-200 bg-white p-2 shadow-xl ring-1 ring-black/5">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm kiếm cơ sở..."
              className="h-9 w-full rounded-md border border-gray-200 bg-gray-50 pl-8 pr-3 text-xs outline-none focus:border-[#b00020] focus:bg-white focus:ring-1 focus:ring-[#b00020]"
            />
          </div>

          <div className="max-h-48 overflow-y-auto space-y-0.5 custom-scrollbar">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-2 text-center text-xs text-gray-500">
                Không tìm thấy cơ sở phù hợp
              </div>
            ) : (
              filteredOptions.map((center) => {
                const isSelected = center.full_name === value
                return (
                  <button
                    key={`${center.id}-${center.full_name}`}
                    type="button"
                    onClick={() => {
                      onChange(center.full_name)
                      setIsOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-[#b00020]/10 text-[#b00020] font-semibold'
                        : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                    )}
                  >
                    <span className="truncate">
                      {center.full_name}
                      {center.short_code ? ` (${center.short_code})` : ''}
                    </span>
                    {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-[#b00020] shrink-0" />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const REQUIRED_LABELS: Record<keyof FormState, string> = {
  teacherName: 'Tên giáo viên',
  lmsCode: 'Mã LMS',
  center: 'Cơ sở',
  salesOwner: 'Tên tư vấn phụ trách',
  studentName: 'Họ tên học viên',
  studentAge: 'Tuổi',
  trialDate: 'Ngày trải nghiệm',
  trialTimeStart: 'Giờ bắt đầu',
  trialTimeEnd: 'Giờ kết thúc',
  track: 'Khối trải nghiệm',
  subject: 'Môn trải nghiệm',
  generalComment: 'Nhận xét chung',
  caseResult: 'Thông tin chốt case',
  note: 'Định hướng thêm',
}

function toDdMmYyyy(isoString: string): string {
  if (!isoString) return ''
  const parts = isoString.split('-')
  if (parts.length === 3) {
    const [y, m, d] = parts
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`
  }
  return isoString
}

function toIsoDate(ddMmYyyy: string): string {
  if (!ddMmYyyy) return ''
  const parts = ddMmYyyy.split('/')
  if (parts.length === 3) {
    const [d, m, y] = parts
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  return ''
}

function isValidDdMmYyyy(dateStr: string): boolean {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateStr.trim())
  if (!match) return false
  const day = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10)
  const year = Number.parseInt(match[3], 10)
  if (year < 2000 || year > 2100) return false
  if (month < 1 || month > 12) return false
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

const SCORE_VALUES = [1, 2, 3, 4, 5]

function normalizeEmailName(email: string | undefined): string {
  const value = String(email ?? '').trim()
  if (!value) return ''
  return value.split('@')[0] || value
}

type CheckoutDraft = {
  version: 1
  form: FormState
  scores: ScoreMap
  phase: number
  isCustomSubject: boolean
  customSubjectInput: string
  savedAt: string
}

const CHECKOUT_DRAFT_VERSION = 1 as const

function checkoutDraftKey(email: string): string {
  return `tps:checkout:create-draft:v${CHECKOUT_DRAFT_VERSION}:${email.trim().toLowerCase()}`
}

function isLaterTime(start: string, end: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return false
  const [startHour, startMinute] = start.split(':').map(Number)
  const [endHour, endMinute] = end.split(':').map(Number)
  return endHour * 60 + endMinute > startHour * 60 + startMinute
}

function PhaseProgress({ phase }: { phase: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Tiến trình phiếu kết quả trải nghiệm">
      {[1, 2, 3].map((step, index) => {
        const isActive = step === phase
        const isDone = step < phase

        return (
          <div key={step} className="flex items-center gap-2">
            <div
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold transition-colors',
                isActive
                  ? 'border-[#b00020] bg-[#b00020] text-white shadow-sm'
                  : isDone
                    ? 'border-[#b00020]/40 bg-[#fff1f3] text-[#b00020]'
                    : 'border-gray-300 bg-white text-gray-500',
              )}
            >
              {isDone ? <CheckCircle2 className="h-4 w-4" /> : step}
            </div>
            {index < 2 && (
              <div
                className={cn(
                  'h-px w-9 sm:w-16',
                  step < phase ? 'bg-[#b00020]/45' : 'bg-gray-200',
                )}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

function FieldLabel({
  children,
  required = true,
}: {
  children: ReactNode
  required?: boolean
}) {
  return (
    <label className="text-sm font-semibold text-gray-900">
      {children}
      {required && <span className="ml-1 text-[#b00020]">*</span>}
    </label>
  )
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-xs font-medium text-[#b00020]">{message}</p>
}

function RadioTile({
  checked,
  label,
  description,
  onSelect,
}: {
  checked: boolean
  label: string
  description?: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        'flex min-h-14 w-full items-center gap-3 rounded-lg border bg-white px-3 py-3 text-left transition-colors',
        checked
          ? 'border-[#b00020] bg-[#fff7f8] shadow-sm'
          : 'border-gray-200 hover:border-[#f0a8b3] hover:bg-[#fffafb]',
      )}
    >
      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
          checked ? 'border-[#b00020] bg-[#b00020]' : 'border-gray-300 bg-white',
        )}
      >
        {checked && <CircleDot className="h-3.5 w-3.5 text-white" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-gray-900">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-gray-500">{description}</span>}
      </span>
    </button>
  )
}

function ScoreDot({
  selected,
  value,
  onSelect,
}: {
  selected: boolean
  value: number
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={`Chọn điểm ${value}`}
      onClick={onSelect}
      className={cn(
        'mx-auto flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold transition-all',
        selected
          ? 'border-[#087f80] bg-[#087f80] text-white shadow-sm ring-4 ring-[#087f80]/25 scale-105'
          : 'border-gray-300 bg-white text-gray-400 hover:border-[#087f80] hover:bg-[#087f80]/10 hover:text-[#087f80]',
      )}
    >
      {value}
    </button>
  )
}

function MatrixRubric({
  rubric,
  scores,
  onScore,
}: {
  rubric: RubricConfig
  scores: ScoreMap
  onScore: (key: ScoreColumn, value: number) => void
}) {
  return (
    <div className="space-y-5">
      {rubric.sections.map((section, index) => (
        <section key={section.id} className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-200 bg-gray-50 px-4 py-3">
            <div className="inline-flex h-7 min-w-7 items-center justify-center rounded bg-[#087f80] px-2 text-xs font-bold text-white">
              {index + 1}
            </div>
            <h3 className="mt-2 text-sm font-bold uppercase text-gray-950">{section.title}</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[760px] w-full table-fixed border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-white text-xs font-bold text-gray-600">
                  <th className="w-[46%] px-4 py-3 text-left">Năng lực</th>
                  {SCORE_VALUES.map((score) => (
                    <th key={score} className="px-3 py-3 text-center font-bold text-gray-700">
                      Điểm {score}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {section.criteria.map((criterion) => (
                  <tr key={criterion.key} className="odd:bg-gray-50/60 even:bg-white transition-colors hover:bg-teal-50/20">
                    <td className="px-4 py-3 text-xs font-medium leading-relaxed text-gray-800">
                      {criterion.label}
                    </td>
                    {SCORE_VALUES.map((score) => (
                      <td key={score} className="px-3 py-3 text-center">
                        <ScoreDot
                          value={score}
                          selected={scores[criterion.key] === score}
                          onSelect={() => onScore(criterion.key, score)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}

function LevelListRubric({
  rubric,
  scores,
  onScore,
}: {
  rubric: RubricConfig
  scores: ScoreMap
  onScore: (key: ScoreColumn, value: number) => void
}) {
  return (
    <div className="space-y-5">
      {rubric.sections.map((section, index) => {
        const criterion = section.criteria[0]

        return (
          <section key={section.id} className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-4 py-3">
              <div className="inline-flex h-7 min-w-7 items-center justify-center rounded bg-[#087f80] px-2 text-xs font-bold text-white">
                {index + 1}
              </div>
              <h3 className="mt-2 text-sm font-bold uppercase text-gray-950">{section.title}</h3>
              <p className="mt-1 text-xs text-gray-600">{criterion.label}</p>
            </div>
            <div className="divide-y divide-gray-100" role="radiogroup" aria-label={section.title}>
              {criterion.levels?.map((level, levelIndex) => {
                const score = levelIndex + 1
                const checked = scores[criterion.key] === score

                return (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => onScore(criterion.key, score)}
                    className={cn(
                      'grid w-full grid-cols-[48px_minmax(0,1fr)] items-center gap-3 px-4 py-3.5 text-left transition-all border-l-4',
                      checked
                        ? 'border-l-[#087f80] bg-[#eef8f8]'
                        : 'border-l-transparent hover:bg-gray-50',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold transition-all',
                        checked
                          ? 'border-[#087f80] bg-[#087f80] text-white shadow-sm ring-4 ring-[#087f80]/20'
                          : 'border-gray-300 bg-white text-gray-500',
                      )}
                    >
                      {score}
                    </span>
                    <span className={cn('text-sm leading-relaxed', checked ? 'font-semibold text-gray-950' : 'text-gray-700')}>
                      {level}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function CaseResultTile({
  option,
  checked,
  onSelect,
}: {
  option: (typeof ACTIVE_CASE_RESULT_OPTIONS)[number]
  checked: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border px-4 py-4 text-left transition-colors',
        checked
          ? 'border-[#b00020] bg-[#fff7f8]'
          : 'border-gray-200 bg-white hover:border-[#f0a8b3]',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
          checked ? 'border-[#b00020] bg-[#b00020]' : 'border-gray-300 bg-white',
        )}
      >
        {checked && <CircleDot className="h-3.5 w-3.5 text-white" />}
      </span>
      <span>
        <span className={cn('block text-sm font-bold', option.className)}>{option.label}</span>
        <span className="mt-1 block text-sm text-gray-600">{option.description}</span>
      </span>
    </button>
  )
}

export default function UserCheckoutCreatePage() {
  const { user, token } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const manageHref = pathname.startsWith('/admin/')
    ? '/admin/quan-ly-phieu-trai-nghiem'
    : '/user/checkout/manage'
  const [phase, setPhase] = useState(1)
  const [form, setForm] = useState<FormState>(INITIAL_FORM)
  const [scores, setScores] = useState<ScoreMap>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [context, setContext] = useState<CheckoutContext | null>(null)
  const [isLoadingContext, setIsLoadingContext] = useState(true)
  const [contextError, setContextError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submittedData, setSubmittedData] = useState<SubmittedInfo | null>(null)
  const [isCustomSubject, setIsCustomSubject] = useState(false)
  const [customSubjectInput, setCustomSubjectInput] = useState('')
  const [isDraftReady, setIsDraftReady] = useState(false)
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null)
  const [draftRestoredAt, setDraftRestoredAt] = useState<Date | null>(null)
  const draftSnapshotRef = useRef<CheckoutDraft | null>(null)

  useEffect(() => {
    draftSnapshotRef.current = {
      version: CHECKOUT_DRAFT_VERSION,
      form,
      scores,
      phase,
      isCustomSubject,
      customSubjectInput,
      savedAt: new Date().toISOString(),
    }
  }, [customSubjectInput, form, isCustomSubject, phase, scores])

  useEffect(() => {
    const email = user?.email?.trim().toLowerCase()
    if (!email) {
      setIsDraftReady(false)
      return
    }

    try {
      const stored = localStorage.getItem(checkoutDraftKey(email))
      if (stored) {
        const draft = JSON.parse(stored) as Partial<CheckoutDraft>
        if (draft.version === CHECKOUT_DRAFT_VERSION && draft.form && typeof draft.form === 'object') {
          const restoredForm = { ...INITIAL_FORM, ...draft.form }
          if (!TRACKS.some((track) => track.value === restoredForm.track)) {
            restoredForm.track = ''
            restoredForm.subject = ''
          }
          if (!CASE_RESULT_OPTIONS.some((option) => option.value === restoredForm.caseResult)) {
            restoredForm.caseResult = ''
          }
          setForm(restoredForm)
          setScores(draft.scores && typeof draft.scores === 'object' ? draft.scores : {})
          setPhase(Math.min(3, Math.max(1, Number(draft.phase) || 1)))
          setIsCustomSubject(Boolean(draft.isCustomSubject))
          setCustomSubjectInput(String(draft.customSubjectInput || ''))
          const restoredAt = draft.savedAt ? new Date(draft.savedAt) : null
          if (restoredAt && !Number.isNaN(restoredAt.getTime())) {
            setDraftRestoredAt(restoredAt)
            setDraftSavedAt(restoredAt)
          }
        }
      }
    } catch {
      localStorage.removeItem(checkoutDraftKey(email))
    } finally {
      setIsDraftReady(true)
    }
  }, [user?.email])

  useEffect(() => {
    const email = user?.email?.trim().toLowerCase()
    if (!email || !isDraftReady || submittedData) return

    const timer = window.setTimeout(() => {
      const snapshot = draftSnapshotRef.current
      if (!snapshot) return
      const savedAt = new Date()
      try {
        localStorage.setItem(
          checkoutDraftKey(email),
          JSON.stringify({ ...snapshot, savedAt: savedAt.toISOString() }),
        )
        setDraftSavedAt(savedAt)
      } catch {
        // Ignore storage quota/privacy-mode failures; the form remains usable.
      }
    }, 500)

    return () => window.clearTimeout(timer)
  }, [customSubjectInput, form, isCustomSubject, isDraftReady, phase, scores, submittedData, user?.email])

  useEffect(() => {
    const email = user?.email?.trim().toLowerCase()
    if (!email || !isDraftReady || submittedData) return

    const saveImmediately = () => {
      const snapshot = draftSnapshotRef.current
      if (!snapshot) return
      try {
        localStorage.setItem(checkoutDraftKey(email), JSON.stringify(snapshot))
      } catch {
        // Ignore storage quota/privacy-mode failures during tab shutdown.
      }
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveImmediately()
    }

    window.addEventListener('beforeunload', saveImmediately)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('beforeunload', saveImmediately)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isDraftReady, submittedData, user?.email])

  useEffect(() => {
    const fallbackTeacherName = user?.displayName || normalizeEmailName(user?.email)
    const fallbackCenter = user?.assignedCenters?.[0]?.full_name || ''

    setForm((current) => ({
      ...current,
      teacherName: current.teacherName || fallbackTeacherName,
      center: current.center || fallbackCenter,
      lmsCode: current.lmsCode || (user as any)?.teacherCode || (user as any)?.code || '',
    }))
  }, [user?.assignedCenters, user?.displayName, user?.email])

  useEffect(() => {
    if (!user?.email) return

    const controller = new AbortController()
    setIsLoadingContext(true)
    setContextError('')

    fetch('/api/user/checkout/context', {
      headers: authHeaders(token),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json()
        if (!response.ok || !payload?.success) {
          throw new Error(payload?.error || 'Không thể tải dữ liệu checkout')
        }
        return payload.data as CheckoutContext
      })
      .then((data) => {
        setContext(data)
        setForm((current) => ({
          ...current,
          teacherName: data.teacherName || current.teacherName,
          center: current.center || data.defaultCenter,
          lmsCode: data.teacherCode || current.lmsCode,
        }))
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setContextError(error instanceof Error ? error.message : 'Không thể tải dữ liệu checkout')
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingContext(false)
      })

    return () => controller.abort()
  }, [token, user?.email])

  const centerOptions = useMemo(() => {
    const options = context?.centers || []
    if (!form.center) return options
    if (options.some((center) => center.full_name === form.center)) return options
    return [{ id: 0, region: null, short_code: null, full_name: form.center }, ...options]
  }, [context?.centers, form.center])

  const subjectOptions = form.track ? SUBJECT_OPTIONS[form.track] : ALL_SUBJECT_OPTIONS
  const rubricType = form.track && form.subject ? resolveRubricType(form.track, form.subject) : 'common'
  const rubric = RUBRICS[rubricType]
  const scoreKeys = form.track && form.subject ? getRequiredScoreKeys(form.track, form.subject) : []
  const averageScore = calculateAverageScore(scores, scoreKeys)

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({
      ...current,
      [key]: '',
      ...((key === 'trialTimeStart' || key === 'trialTimeEnd') ? { trialTime: '' } : {}),
    }))
  }

  function selectTrack(track: TrialTrack) {
    setIsCustomSubject(false)
    setCustomSubjectInput('')
    setForm((current) => ({
      ...current,
      track,
      subject: '',
    }))
    setScores({})
    setErrors((current) => ({ ...current, track: '', subject: '' }))
  }

  function updateScore(key: ScoreColumn, value: number) {
    setScores((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, scores: '' }))
  }

  function validatePhaseOne(): boolean {
    const nextErrors: Record<string, string> = {}
    ;(
      [
        'teacherName',
        'center',
        'salesOwner',
        'studentName',
        'studentAge',
        'track',
        'subject',
      ] as Array<keyof FormState>
    ).forEach((key) => {
      if (!String(form[key] ?? '').trim()) {
        nextErrors[key] = `Vui lòng nhập ${REQUIRED_LABELS[key].toLowerCase()}`
      }
    })

    if (!form.trialDate.trim()) {
      nextErrors.trialDate = 'Vui lòng nhập ngày trải nghiệm (dd/mm/yyyy)'
    } else if (!isValidDdMmYyyy(form.trialDate)) {
      nextErrors.trialDate = 'Ngày trải nghiệm không hợp lệ (định dạng đúng: dd/mm/yyyy)'
    }

    if (!form.trialTimeStart || !form.trialTimeEnd) {
      nextErrors.trialTime = 'Vui lòng chọn đủ giờ bắt đầu và giờ kết thúc'
    } else if (!isLaterTime(form.trialTimeStart, form.trialTimeEnd)) {
      nextErrors.trialTime = 'Giờ kết thúc phải sau giờ bắt đầu'
    }

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  function validatePhaseTwo(): boolean {
    const missingScore = scoreKeys.some((key) => !scores[key])
    const nextErrors: Record<string, string> = {}

    if (missingScore) {
      nextErrors.scores = 'Vui lòng chấm đủ tất cả tiêu chí trước khi sang bước tiếp theo'
    }
    if (!form.generalComment.trim()) {
      nextErrors.generalComment = 'Vui lòng nhập nhận xét chung'
    }

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  function validatePhaseThree(): boolean {
    const nextErrors: Record<string, string> = {}
    if (!form.caseResult) {
      nextErrors.caseResult = 'Vui lòng chọn thông tin chốt case'
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  function handleNext() {
    if (phase === 1 && !validatePhaseOne()) return
    if (phase === 2 && !validatePhaseTwo()) return
    setPhase((current) => Math.min(current + 1, 3))
  }

  async function handleSubmit() {
    if (!validatePhaseThree()) return

    setIsSubmitting(true)
    setSubmitError('')

    try {
      const headers = new Headers(authHeaders(token))
      headers.set('Content-Type', 'application/json')

      const response = await fetch('/api/user/checkout/forms', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...form,
          lmsCode: form.lmsCode || context?.teacherCode || '',
          scores,
        }),
      })
      const payload = await response.json()
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || 'Không thể gửi phiếu kết quả trải nghiệm')
      }
      toast.success('Gửi phiếu thành công!', { message: 'Dữ liệu đã được lưu vào cơ sở dữ liệu' })
      if (user?.email) {
        localStorage.removeItem(checkoutDraftKey(user.email))
      }
      setSubmittedData({
        id: Number(payload.data?.id || payload.data?.raw_id || 0),
        publicUrl: String(payload.data?.public_url || ''),
        studentName: form.studentName,
        track: form.track,
        subject: form.subject,
        center: form.center,
        totalScore: payload.data?.total_score != null ? `${Number(payload.data.total_score).toFixed(2)}/5.00` : (averageScore != null ? `${averageScore.toFixed(2)}/5.00` : '-'),
        caseResult: form.caseResult,
        note: form.note,
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Không thể gửi phiếu kết quả trải nghiệm')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageLayout background="white" maxWidth="7xl" padding="responsive" className="px-4 sm:px-6 lg:px-8">
      <PageLayoutContent spacing="xl" className="pb-24">
        <PageHeader
          title="Tạo Phiếu Kết Quả Trải Nghiệm"
          description="Điền thông tin trial, chấm điểm năng lực và gửi kết quả chốt case"
          actions={
            <Link
              href={manageHref}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#f3b4bd] bg-white px-4 text-sm font-semibold text-[#b00020] shadow-sm hover:bg-[#b00020]/5"
            >
              <ListChecks className="h-4 w-4" />
              Quản lý phiếu
            </Link>
          }
        />

        <section className="rounded-lg border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-gray-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-[#b00020]">
                <ClipboardCheck className="h-4 w-4" />
                Phiếu kết quả trải nghiệm
              </div>
              <h2 className="mt-1 text-xl font-bold text-gray-950">
                {phase === 1 && 'Phase 1: Thông tin trải nghiệm'}
                {phase === 2 && 'Phase 2: Đánh giá năng lực'}
                {phase === 3 && 'Phase 3: Thông tin chốt case'}
              </h2>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <PhaseProgress phase={phase} />
              {isDraftReady && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-500">
                  <CloudCheck className="h-3.5 w-3.5 text-[#087f80]" />
                  {draftSavedAt
                    ? `Đã tự động lưu ${draftSavedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Tự động lưu bản nháp đang bật'}
                </span>
              )}
            </div>
          </div>

          {phase === 1 && (
            <div className="space-y-6 px-4 py-5 sm:px-6">
              {contextError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  {contextError}
                </div>
              )}

              {draftRestoredAt && (
                <div className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-[#075f60]">
                  <CloudCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Đã khôi phục bản nháp lưu lúc{' '}
                    <strong>{draftRestoredAt.toLocaleString('vi-VN')}</strong>. Dữ liệu sẽ tiếp tục được tự động lưu khi bạn nhập.
                  </p>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <FieldLabel>Tên giáo viên Trial</FieldLabel>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      value={form.teacherName}
                      readOnly
                      className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm font-medium text-gray-800 outline-none"
                    />
                  </div>
                  <FieldError message={errors.teacherName} />
                </div>

                <div className="space-y-2">
                  <FieldLabel>Mã LMS</FieldLabel>
                  <input
                    value={form.lmsCode || context?.teacherCode || ''}
                    readOnly
                    disabled
                    className="h-11 w-full rounded-lg border border-gray-200 bg-gray-100 px-3 text-sm font-semibold text-gray-700 outline-none cursor-not-allowed"
                    placeholder="Tự động theo tài khoản"
                  />
                  <p className="text-[11px] text-gray-500">* Tự động điền theo tài khoản và không thể sửa</p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <FieldLabel>Cơ sở</FieldLabel>
                  <SearchableCenterSelect
                    value={form.center}
                    onChange={(val) => updateField('center', val)}
                    options={centerOptions}
                    disabled={isLoadingContext && centerOptions.length === 0}
                  />
                  <FieldError message={errors.center} />
                </div>

                <div className="space-y-2">
                  <FieldLabel>Tên tư vấn phụ trách</FieldLabel>
                  <input
                    value={form.salesOwner}
                    onChange={(event) => updateField('salesOwner', event.target.value)}
                    className="h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                    placeholder="Nhập tên tư vấn phụ trách case trial"
                  />
                  <p className="text-xs text-[#b00020]">GV chủ động hỏi tên tư vấn phụ trách case trial của mình</p>
                  <FieldError message={errors.salesOwner} />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <FieldLabel>Họ tên học viên</FieldLabel>
                  <input
                    value={form.studentName}
                    onChange={(event) => updateField('studentName', event.target.value)}
                    className="h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                    placeholder="Nhập họ tên học viên"
                  />
                  <FieldError message={errors.studentName} />
                </div>

                <div className="space-y-2">
                  <FieldLabel>Tuổi</FieldLabel>
                  <input
                    value={form.studentAge}
                    onChange={(event) => updateField('studentAge', event.target.value)}
                    className="h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                    placeholder="VD: 9 hoặc lớp 4"
                  />
                  <FieldError message={errors.studentAge} />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 md:gap-y-0">
                <div className="grid gap-2 md:row-span-3 md:grid-rows-subgrid md:gap-y-0 md:[&>*+*]:mt-2">
                  <FieldLabel>Ngày trải nghiệm (dd/mm/yyyy)</FieldLabel>
                  <div className="relative md:self-end">
                    <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="dd/mm/yyyy"
                      value={form.trialDate}
                      onChange={(event) => {
                        updateField('trialDate', event.target.value)
                      }}
                      className="block h-11 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-12 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                      <input
                        type="date"
                        aria-label="Chọn ngày từ lịch"
                        tabIndex={-1}
                        className="absolute inset-0 cursor-pointer opacity-0"
                        value={toIsoDate(form.trialDate)}
                        onChange={(event) => {
                          if (event.target.value) {
                            updateField('trialDate', toDdMmYyyy(event.target.value))
                          }
                        }}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-hidden="true"
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                      >
                        <Calendar className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <FieldError message={errors.trialDate} />
                </div>

                <div className="grid gap-2 md:row-span-3 md:grid-rows-subgrid md:gap-y-0 md:[&>*+*]:mt-2">
                  <FieldLabel>Khung giờ trải nghiệm</FieldLabel>
                  <TrialTimeRangeField
                    startTime={form.trialTimeStart}
                    endTime={form.trialTimeEnd}
                    onStartTimeChange={(value) => updateField('trialTimeStart', value)}
                    onEndTimeChange={(value) => updateField('trialTimeEnd', value)}
                    allowTimeEntry
                    hasError={Boolean(errors.trialTime)}
                  />
                  <FieldError message={errors.trialTime} />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Layers3 className="h-4 w-4 text-[#b00020]" />
                  <FieldLabel>Khối trải nghiệm</FieldLabel>
                </div>
                <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Khối trải nghiệm">
                  {TRACKS.map((track) => (
                    <RadioTile
                      key={track.value}
                      checked={form.track === track.value}
                      label={track.label}
                      description={track.description}
                      onSelect={() => selectTrack(track.value)}
                    />
                  ))}
                </div>
                <FieldError message={errors.track} />
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <BookOpenCheck className="h-4 w-4 text-[#b00020]" />
                  <FieldLabel required={Boolean(form.track)}>
                    {form.track ? `Môn trải nghiệm ${form.track}` : 'Môn trải nghiệm'}
                  </FieldLabel>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Môn trải nghiệm">
                  {form.track ? (
                    <>
                      {subjectOptions.map((subject) => (
                        <RadioTile
                          key={subject}
                          checked={!isCustomSubject && form.subject === subject}
                          label={subject}
                          onSelect={() => {
                            setIsCustomSubject(false)
                            updateField('subject', subject)
                            setScores({})
                          }}
                        />
                      ))}
                      <RadioTile
                        checked={isCustomSubject}
                        label="Khác"
                        description="Môn học đặc biệt (tự điền)"
                        onSelect={() => {
                          setIsCustomSubject(true)
                          updateField('subject', customSubjectInput)
                          setScores({})
                        }}
                      />
                    </>
                  ) : (
                    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-5 text-sm text-gray-500 sm:col-span-2 xl:col-span-3">
                      Chọn khối trải nghiệm để hiện danh sách môn phù hợp.
                    </div>
                  )}
                </div>
                {isCustomSubject && (
                  <div className="mt-3 rounded-lg border border-[#f3b4bd] bg-[#fff5f6] p-3.5 space-y-2">
                    <FieldLabel required>Tên môn trải nghiệm khác</FieldLabel>
                    <input
                      value={customSubjectInput}
                      onChange={(e) => {
                        const val = e.target.value
                        setCustomSubjectInput(val)
                        updateField('subject', val)
                      }}
                      placeholder="Nhập tên môn học trải nghiệm (VD: AI Discovery, Robotics Nâng Cao, v.v.)"
                      className="h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                    />
                    <p className="text-xs text-gray-600">
                      * Tiêu chí đánh giá sẽ tự động áp dụng theo tiêu chuẩn của khối <strong>{form.track}</strong> đã chọn.
                    </p>
                  </div>
                )}
                <FieldError message={errors.subject} />
              </div>
            </div>
          )}

          {phase === 2 && (
            <div className="space-y-6 bg-[#eef8f8] px-4 py-5 sm:px-6">
              <div className="rounded-lg border border-[#c6e5e5] bg-white px-4 py-3">
                <p className="text-sm font-bold text-[#075f60]">{rubric.title}</p>
                <p className="mt-1 text-xs text-gray-600">{rubric.note}</p>
              </div>

              {rubric.mode === 'matrix' ? (
                <MatrixRubric rubric={rubric} scores={scores} onScore={updateScore} />
              ) : (
                <LevelListRubric rubric={rubric} scores={scores} onScore={updateScore} />
              )}

              <FieldError message={errors.scores} />

              <div className="rounded-lg border border-gray-200 bg-white p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <FieldLabel>Nhận xét chung</FieldLabel>
                    <p className="mt-1 text-xs text-[#b00020]">
                      Cân nhắc đánh giá theo chân dung học viên và xác nhận lại với Leader nếu là trường hợp cần theo dõi.
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#fff7f8] px-4 py-2 text-sm font-semibold text-[#b00020]">
                    Điểm TB: {averageScore == null ? 'N/A' : `${averageScore.toFixed(2)}/5.00`}
                  </div>
                </div>
                <textarea
                  value={form.generalComment}
                  onChange={(event) => updateField('generalComment', event.target.value)}
                  className="mt-3 min-h-28 w-full rounded-lg border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 outline-none transition-colors focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10"
                  placeholder="Nhập nhận xét chung về học viên"
                />
                <FieldError message={errors.generalComment} />
              </div>
            </div>
          )}

          {phase === 3 && (
            <div className="space-y-6 bg-[#eef8f8] px-4 py-5 sm:px-6">
              <div className="rounded-lg border border-gray-200 bg-white px-5 py-5">
                <h3 className="text-2xl font-bold text-[#00464a]">Thông tin chốt case</h3>
                <p className="mt-4 text-sm italic text-[#d62020]">
                  Lưu ý: Đây là thông tin đề xuất lộ trình từ phía Teaching sau quá trình đánh giá trải nghiệm, không phải kết quả cuối cùng đến từ phía Tư vấn.
                </p>
              </div>

              <div className="rounded-lg border border-gray-200 bg-white px-5 py-5 shadow-sm">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#087f80] text-white shadow-sm">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <h4 className="mt-4 text-lg font-semibold text-gray-950">
                  Học viên có phù hợp với lộ trình học không?
                  <span className="ml-1 text-[#b00020]">*</span>
                </h4>
                <div className="mt-5 space-y-2 text-sm text-gray-600">
                  {ACTIVE_CASE_RESULT_OPTIONS.map((option) => (
                    <p key={option.value}>
                      <span className={cn('font-bold', option.className)}>{option.label}</span>: {option.description}
                    </p>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Thông tin chốt case">
                {ACTIVE_CASE_RESULT_OPTIONS.map((option) => (
                  <CaseResultTile
                    key={option.value}
                    option={option}
                    checked={form.caseResult === option.value}
                    onSelect={() => updateField('caseResult', option.value)}
                  />
                ))}
              </div>
              <FieldError message={errors.caseResult} />

              <div className="rounded-lg border border-gray-200 bg-white px-5 py-4 shadow-sm space-y-2">
                <label htmlFor="checkout-note" className="block text-sm font-semibold text-gray-900">
                  Định hướng thêm <span className="text-xs font-normal text-gray-500">(Không bắt buộc)</span>
                </label>
                <textarea
                  id="checkout-note"
                  rows={3}
                  value={form.note}
                  onChange={(e) => updateField('note', e.target.value)}
                  placeholder="Ghi chú định hướng thêm đối với các trường hợp như 4 tháng, 1:1, học bù, bảo lưu hoặc định hướng riêng từ GV/Sale..."
                  className="w-full rounded-lg border border-gray-300 p-3 text-sm placeholder:text-gray-400 focus:border-[#087f80] focus:outline-none focus:ring-1 focus:ring-[#087f80]"
                />
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {submitError}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-gray-200 px-4 py-4 sm:flex-row sm:justify-between sm:px-6">
            <button
              type="button"
              onClick={() => setPhase((current) => Math.max(current - 1, 1))}
              disabled={phase === 1 || isSubmitting}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </button>

            {phase < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#b00020] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#90001a]"
              >
                Tiếp tục
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#b00020] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#90001a] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                {isSubmitting ? 'Đang gửi...' : 'Gửi phiếu'}
              </button>
            )}
          </div>
        </section>

        {submittedData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-inner">
                  <CheckCircle2 className="h-10 w-10" />
                </div>
                <h3 className="mt-4 text-xl font-bold text-gray-900">Gửi phiếu đánh giá thành công!</h3>
                <p className="mt-1 text-sm text-gray-600">
                  Dữ liệu phiếu kết quả trải nghiệm đã được lưu thành công vào cơ sở dữ liệu Supabase.
                </p>
              </div>

              <div className="mt-6 rounded-xl border border-gray-100 bg-gray-50/80 p-4 text-sm space-y-2.5">
                <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                  <span className="text-gray-500 font-medium">Học viên</span>
                  <span className="font-bold text-gray-900">{submittedData.studentName}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                  <span className="text-gray-500 font-medium">Khối / Môn</span>
                  <span className="font-semibold text-gray-800">{submittedData.track} - {submittedData.subject}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                  <span className="text-gray-500 font-medium">Cơ sở</span>
                  <span className="font-semibold text-gray-800">{submittedData.center}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                  <span className="text-gray-500 font-medium">Điểm TB</span>
                  <span className="font-bold text-[#087f80] text-base">{submittedData.totalScore}</span>
                </div>
                <div className="flex justify-between items-center py-1">
                  <span className="text-gray-500 font-medium">Kết quả chốt case</span>
                  <span className={cn('font-bold',
                    submittedData.caseResult === 'Pass' && 'text-green-700',
                    submittedData.caseResult === 'Fail' && 'text-red-700',
                    submittedData.caseResult === '4 tháng' && 'text-orange-600',
                    submittedData.caseResult === '1:1' && 'text-amber-500'
                  )}>
                    {submittedData.caseResult}
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => router.push(manageHref)}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#b00020] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#90001a]"
                >
                  <ListChecks className="h-4 w-4" />
                  Đi đến danh sách quản lý
                </button>
                {submittedData.publicUrl && (
                  <button
                    type="button"
                    onClick={() => window.open(submittedData.publicUrl, '_blank')}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition-colors hover:bg-gray-50"
                  >
                    <ExternalLink className="h-4 w-4 text-[#087f80]" />
                    Xem phiếu đánh giá vừa gửi
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (user?.email) {
                      localStorage.removeItem(checkoutDraftKey(user.email))
                    }
                    setForm({
                      ...INITIAL_FORM,
                      teacherName: context?.teacherName || user?.displayName || normalizeEmailName(user?.email),
                      lmsCode: context?.teacherCode || '',
                      center: context?.defaultCenter || user?.assignedCenters?.[0]?.full_name || '',
                    })
                    setScores({})
                    setIsCustomSubject(false)
                    setCustomSubjectInput('')
                    setPhase(1)
                    setSubmittedData(null)
                    setDraftRestoredAt(null)
                    setDraftSavedAt(null)
                  }}
                  className="mt-1 py-1.5 text-center text-xs font-semibold text-gray-500 hover:text-gray-800 transition-colors"
                >
                  Tạo phiếu đánh giá mới cho học viên khác
                </button>
              </div>
            </div>
          </div>
        )}
      </PageLayoutContent>
    </PageLayout>
  )
}
