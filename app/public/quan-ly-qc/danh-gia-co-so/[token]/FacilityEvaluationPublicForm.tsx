'use client'

import { Button } from '@/components/ui/button'
import { CenterCombobox } from '@/components/facility-evaluation/CenterCombobox'
import { FacilityEvaluationSelect } from '@/components/facility-evaluation/FacilityEvaluationSelect'
import { Modal } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import {
  FACILITY_EVALUATION_CRITERIA,
  FACILITY_EVALUATION_RECIPIENT_ROLE_CODES,
  FACILITY_EVALUATION_SCORE_VALUES,
  formatVietnamMonthLabel,
} from '@/lib/facility-evaluation'
import { cn } from '@/lib/utils'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Loader2,
  RefreshCw,
  Send,
  UserRoundCheck,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type CenterOption = {
  id: number
  fullName: string
  displayName: string
  shortCode: string | null
  region: string | null
}

type LeaderOption = {
  id: string
  centerId: number
  code: string
  fullName: string
  email: string | null
  roleCode: string
  roleName: string
  areas: string[]
}

type PublicFormPayload = {
  success?: boolean
  code?: 'FORM_DISABLED' | 'FORM_NOT_FOUND'
  error?: string
  formMonth?: string
  centers?: CenterOption[]
  leaders?: LeaderOption[]
}

type FatalFormError = {
  title: string
  message: string
}

const recipientRoleOptions = FACILITY_EVALUATION_RECIPIENT_ROLE_CODES.map((role) => ({
  value: role,
  label: role,
  description: 'Vai trò người đánh giá',
}))

function fatalFormError(payload?: PublicFormPayload): FatalFormError {
  if (payload?.code === 'FORM_DISABLED') {
    return {
      title: 'Phiếu đánh giá đã tạm dừng',
      message:
        'Form này hiện không nhận thêm phản hồi. Vui lòng liên hệ người phụ trách nếu bạn cần hỗ trợ.',
    }
  }

  if (payload?.code === 'FORM_NOT_FOUND') {
    return {
      title: 'Không tìm thấy phiếu đánh giá',
      message: 'Đường link không hợp lệ hoặc phiếu đánh giá không còn tồn tại.',
    }
  }

  return {
    title: 'Không thể mở phiếu đánh giá',
    message: payload?.error || 'Hệ thống chưa thể tải form. Vui lòng thử lại sau.',
  }
}

const initialScores = () =>
  Object.fromEntries(
    FACILITY_EVALUATION_CRITERIA.map((criterion) => [criterion.key, 0]),
  ) as Record<string, number>

function centerMetaText(center: CenterOption | null): string {
  if (!center) return 'Chọn cơ sở để tiếp tục'

  const shortCode = String(center.shortCode ?? '').trim()
  const region = String(center.region ?? '').trim()
  const displayName = String(center.displayName ?? '').trim()
  const fallback = displayName && displayName !== center.fullName ? displayName : ''

  return [shortCode, region].filter(Boolean).join(' · ') || fallback || 'Đã chọn cơ sở'
}

function ScoreRadio({
  criterionKey,
  value,
  checked,
  onChange,
}: {
  criterionKey: string
  value: number
  checked: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className="grid cursor-pointer justify-items-center gap-1.5">
      <span className="text-xs font-bold text-gray-600">{value}</span>
      <span
        className={cn(
          'relative flex h-6 w-6 items-center justify-center rounded-full border-2 transition-all',
          checked
            ? 'border-[#b00020] bg-[#b00020] shadow-sm'
            : 'border-gray-300 bg-white hover:border-[#b00020]/60 hover:bg-[#fff7f8]',
        )}
      >
        <input
          type="radio"
          name={`facility-public-score-${criterionKey}`}
          checked={checked}
          onChange={() => onChange(value)}
          className="sr-only"
          aria-label={`${value} điểm`}
        />
        {checked && (
          <span className="h-3.5 w-3.5 rounded-full border-[3px] border-white bg-[#b00020]" />
        )}
      </span>
    </label>
  )
}

export function FacilityEvaluationPublicForm({ token }: { token: string }) {
  const pageTopRef = useRef<HTMLElement | null>(null)
  const [formMonth, setFormMonth] = useState('')
  const [centers, setCenters] = useState<CenterOption[]>([])
  const [leaders, setLeaders] = useState<LeaderOption[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [successMessage, setSuccessMessage] = useState('')
  const [error, setError] = useState('')
  const [fatalError, setFatalError] = useState<FatalFormError | null>(null)

  const [selectedCenterId, setSelectedCenterId] = useState('')
  const [selectedRecipientRole, setSelectedRecipientRole] = useState('')
  const [selectedLeaderId, setSelectedLeaderId] = useState('')
  const [scores, setScores] = useState<Record<string, number>>(initialScores)
  const [improvementNote, setImprovementNote] = useState('')

  const selectedCenter = useMemo(
    () => centers.find((center) => String(center.id) === selectedCenterId) ?? null,
    [centers, selectedCenterId],
  )
  const filteredLeaders = useMemo(
    () => leaders.filter((leader) => String(leader.centerId) === selectedCenterId),
    [leaders, selectedCenterId],
  )
  const selectedLeader = useMemo(
    () => filteredLeaders.find((leader) => leader.id === selectedLeaderId) ?? null,
    [filteredLeaders, selectedLeaderId],
  )
  const leaderOptions = useMemo(
    () =>
      filteredLeaders.map((leader) => ({
        value: leader.id,
        label: leader.fullName,
        description:
          leader.roleName && leader.roleName !== leader.roleCode
            ? `${leader.roleCode} · ${leader.roleName}`
            : leader.roleCode,
      })),
    [filteredLeaders],
  )

  const scoreValues = FACILITY_EVALUATION_CRITERIA.map(
    (criterion) => Number(scores[criterion.key]) || 0,
  )
  const missingScoreCount = scoreValues.filter((score) => score < 1 || score > 5).length
  const monthLabel = formMonth ? formatVietnamMonthLabel(formMonth) : ''

  const canSubmit = Boolean(
    selectedCenter &&
      selectedLeader &&
      selectedRecipientRole &&
      improvementNote.trim() &&
      missingScoreCount === 0,
  )

  const resetFormFields = useCallback(() => {
    setSelectedCenterId('')
    setSelectedRecipientRole('')
    setSelectedLeaderId('')
    setScores(initialScores())
    setImprovementNote('')
  }, [])

  const scrollToFormTop = useCallback(() => {
    pageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      document.documentElement.scrollTo({ top: 0, behavior: 'smooth' })
      document.body.scrollTo({ top: 0, behavior: 'smooth' })
    }, 0)
  }, [])

  const loadForm = useCallback(async () => {
    try {
      setLoading(true)
      setError('')
      setFatalError(null)
      const response = await fetch(
        `/api/public/quan-ly-qc/facility-evaluations/${encodeURIComponent(token)}`,
      )
      const data = (await response.json().catch(() => ({}))) as PublicFormPayload
      if (!response.ok || data.success === false) {
        setFatalError(fatalFormError(data))
        return
      }

      const nextCenters = data.centers || []
      setFormMonth(data.formMonth || '')
      setCenters(nextCenters)
      setLeaders(data.leaders || [])
      setSelectedCenterId((current) =>
        nextCenters.some((center) => String(center.id) === current) ? current : '',
      )
    } catch (loadError) {
      setFatalError(
        fatalFormError({
          error:
            loadError instanceof Error
              ? loadError.message
              : 'Không thể tải form đánh giá cơ sở',
        }),
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadForm()
  }, [loadForm])

  useEffect(() => {
    if (!successMessage) return undefined

    const timeoutId = window.setTimeout(() => {
      setSuccessMessage('')
    }, 2000)

    return () => window.clearTimeout(timeoutId)
  }, [successMessage])

  useEffect(() => {
    if (
      selectedLeaderId &&
      !filteredLeaders.some((leader) => leader.id === selectedLeaderId)
    ) {
      setSelectedLeaderId('')
    }
  }, [filteredLeaders, selectedLeaderId])

  async function submitForm() {
    if (!canSubmit) {
      setError('Vui lòng nhập đủ thông tin trước khi gửi form')
      setSuccessMessage('')
      return
    }

    try {
      setSubmitting(true)
      setError('')
      setSuccessMessage('')
      const response = await fetch(
        `/api/public/quan-ly-qc/facility-evaluations/${encodeURIComponent(token)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            centerId: selectedCenter?.id,
            recipientRole: selectedRecipientRole,
            leaderId: selectedLeader?.id,
            scores,
            improvementNote,
          }),
        },
      )
      const result = (await response.json().catch(() => ({}))) as PublicFormPayload
      if (!response.ok || result.success === false) {
        if (result.code === 'FORM_DISABLED' || result.code === 'FORM_NOT_FOUND') {
          setFatalError(fatalFormError(result))
          return
        }
        throw new Error(result.error || 'Không thể gửi form đánh giá cơ sở')
      }
      resetFormFields()
      setSuccessMessage('Đã gửi đánh giá. Form đã được làm mới để bạn có thể gửi tiếp.')
      scrollToFormTop()
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Không thể gửi form đánh giá cơ sở',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gray-50 px-4">
        <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-sm font-semibold text-gray-700 shadow-sm">
          <Loader2 className="h-4 w-4 animate-spin text-[#a1001f]" />
          Đang tải form đánh giá...
        </div>
      </div>
    )
  }

  if (fatalError) {
    return (
      <main className="min-h-dvh bg-gray-50">
        <Modal
          open
          onClose={() => undefined}
          disableBackdropClick
          disableEscapeKey
          size="sm"
          backdropClassName="bg-slate-950/55 backdrop-blur-sm"
          containerClassName="overflow-hidden border border-gray-200"
        >
          <div className="px-6 pb-6 pt-7 text-center sm:px-8 sm:pb-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fff2f4] text-[#a1001f]">
              <AlertCircle className="h-7 w-7" />
            </div>
            <h1 className="mt-5 text-xl font-black text-gray-950">{fatalError.title}</h1>
            <p className="mt-2 text-sm leading-6 text-gray-600">{fatalError.message}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadForm()}
              className="mt-6 w-full"
            >
              <RefreshCw className="h-4 w-4" />
              Kiểm tra lại
            </Button>
          </div>
        </Modal>
      </main>
    )
  }

  return (
    <main ref={pageTopRef} className="min-h-dvh bg-gray-50 px-4 py-5 sm:px-6 lg:px-8">
      {successMessage && (
        <div
          className="fixed right-4 top-4 z-50 w-[calc(100%-2rem)] max-w-sm animate-in fade-in-0 slide-in-from-right-4 duration-200"
          role="status"
          aria-live="polite"
        >
          <div className="rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-900 shadow-xl shadow-emerald-950/10">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMessage}</span>
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-4xl space-y-4">
        <header className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-[#a1001f]" />
                <h1 className="text-lg font-black text-gray-950 sm:text-xl">
                  Đánh giá cơ sở
                </h1>
              </div>
              <p className="mt-1 text-sm text-gray-600">
                {monthLabel ? `Phiếu đánh giá ${monthLabel}` : 'Phiếu đánh giá'}
              </p>
            </div>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          </div>
        )}

        <section className="space-y-4">
          <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 rounded-t-2xl border-b border-gray-100 bg-gray-50/80 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-gray-950">
                <Building2 className="h-4 w-4 text-[#a1001f]" />
                Thông tin cơ sở
              </div>
              {monthLabel && (
                <span className="shrink-0 rounded-full bg-gray-900 px-3 py-1 text-xs font-bold text-white">
                  {monthLabel}
                </span>
              )}
            </div>

            <div className="p-4">
              <div>
                <label className="sr-only">Cơ sở trực thuộc</label>
                <CenterCombobox
                  centers={centers}
                  selectedCenterId={selectedCenterId}
                  onChange={setSelectedCenterId}
                  placeholder="Chọn cơ sở"
                  className="mt-0"
                  buttonClassName="h-auto min-h-[72px] rounded-xl border-gray-200 bg-white px-3 py-3 shadow-sm hover:border-[#a1001f]/30"
                  contentClassName="overflow-visible whitespace-normal"
                  renderButtonContent={(center, placeholder) => (
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#fff7f8] text-[#a1001f]">
                        <Building2 className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-black text-gray-950">
                          {center?.fullName || placeholder}
                        </span>
                        <span className="mt-1 block truncate text-xs font-medium text-gray-500">
                          {centerMetaText(center as CenterOption | null)}
                        </span>
                      </span>
                    </span>
                  )}
                />
              </div>

              <div className="mt-4 grid gap-4 border-t border-gray-100 pt-4 md:grid-cols-2">
                <div>
                  <label className="text-xs font-black uppercase tracking-wide text-gray-500">
                    Vai trò người đánh giá
                  </label>
                  <FacilityEvaluationSelect
                    value={selectedRecipientRole}
                    onChange={setSelectedRecipientRole}
                    options={recipientRoleOptions}
                    placeholder={selectedCenterId ? 'Chọn vai trò' : 'Chọn cơ sở trước'}
                    disabled={!selectedCenterId}
                    ariaLabel="Vai trò người đánh giá"
                    icon={<UserRoundCheck className="h-4 w-4" />}
                    className="mt-2"
                  />
                  {selectedCenter && filteredLeaders.length === 0 && (
                    <p className="mt-1 text-xs font-semibold text-red-600">
                      Chưa tìm thấy RL/CL/AL/TC/TE được phân quyền tại cơ sở này.
                    </p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-black uppercase tracking-wide text-gray-500">
                    Leader khu vực
                  </label>
                  <FacilityEvaluationSelect
                    value={selectedLeaderId}
                    onChange={setSelectedLeaderId}
                    options={leaderOptions}
                    placeholder={selectedCenterId ? 'Chọn một leader' : 'Chọn cơ sở trước'}
                    disabled={!selectedCenterId}
                    ariaLabel="Leader khu vực"
                    icon={<UserRoundCheck className="h-4 w-4" />}
                    className="mt-2"
                    emptyMessage="Cơ sở này chưa được gán leader"
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-100 bg-gray-50/70 px-4 py-3">
                <div className="flex items-center gap-2">
                  <UserRoundCheck className="h-4 w-4 text-[#a1001f]" />
                  <span className="text-sm font-black uppercase tracking-wide text-gray-950">
                    Tiêu chí đánh giá
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 p-3 sm:p-4">
                {FACILITY_EVALUATION_CRITERIA.map((criterion, index) => {
                  const selected = Number(scores[criterion.key]) || 0
                  return (
                    <div
                      key={criterion.key}
                      className="grid gap-3 rounded-xl border border-gray-200 bg-white p-3 lg:grid-cols-[minmax(0,1fr)_280px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#a1001f] text-xs font-black text-white">
                            {index + 1}
                          </span>
                          <p className="text-sm font-bold leading-snug text-gray-950">
                            {criterion.label}
                          </p>
                        </div>
                      </div>

                      <div
                        className="grid grid-cols-5 gap-2"
                        role="radiogroup"
                        aria-label={`Điểm ${criterion.label}`}
                      >
                        {FACILITY_EVALUATION_SCORE_VALUES.map((value) => (
                          <ScoreRadio
                            key={value}
                            criterionKey={criterion.key}
                            value={value}
                            checked={selected === value}
                            onChange={(nextValue) =>
                              setScores((current) => ({
                                ...current,
                                [criterion.key]: nextValue,
                              }))
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <label className="text-sm font-bold text-gray-950">
                6. Điều bạn muốn leader thay đổi sớm nhất
              </label>
              <Textarea
                value={improvementNote}
                onChange={(event) => setImprovementNote(event.target.value)}
                placeholder="Nhập góp ý cụ thể..."
                className="mt-2 min-h-28"
              />
            </div>
          </section>
        </section>

        <footer className="sticky bottom-0 -mx-4 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
          <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm font-semibold text-gray-700">
              {missingScoreCount > 0
                ? `${missingScoreCount} tiêu chí chưa chọn`
                : 'Đã chọn đủ 5 tiêu chí'}
            </div>
            <Button
              type="button"
              variant="mindx"
              onClick={submitForm}
              disabled={!canSubmit || submitting}
              className="h-10 px-5"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {submitting ? 'Đang gửi...' : 'Gửi đánh giá'}
            </Button>
          </div>
        </footer>
      </div>
    </main>
  )
}
