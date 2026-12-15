'use client'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/ui/modal'
import { PageLayout, PageLayoutContent } from '@/components/ui/page-layout'
import { Icon } from '@/components/ui/primitives'
import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { formatReviewDateTime } from '@/lib/format-date'
import {
  LECTURE_REVIEW_CRITERIA,
  LECTURE_REVIEW_MAX_SCORE,
  LECTURE_REVIEW_PASS_THRESHOLD,
  LECTURE_REVIEW_SECTIONS,
  calculateLectureReviewTotalScore,
  isLectureReviewPassed,
  type LectureReviewAnswer,
} from '@/lib/lecture-review-criteria'
import { cn } from '@/lib/utils'
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileSignature,
  FileText,
  GraduationCap,
  Loader2,
  Monitor,
  School,
  User,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'

type ApplicationDetail = {
  id: number
  candidate_name: string
  lms_code: string
  reviewer_name: string
  review_date: string
  review_time?: string | null
  scoring_status?: string | null
  evaluation_score?: number | string | null
  training_status?: string | null
  evaluation_format?: string | null
  evaluation_details?: any
  evaluation_general_feedback?: string | null
  evaluated_at?: string | null
  evaluated_by_name?: string | null
  canScore: boolean
}

function formatDateDisplay(value?: string | null, timeValue?: string | null): string {
  return formatReviewDateTime(value, timeValue)
}

function FieldLabel({
  children,
  required = false,
}: {
  children: ReactNode
  required?: boolean
}) {
  return (
    <label className="text-xs font-bold uppercase tracking-wider text-gray-700">
      {children}
      {required && <span className="ml-1 text-[#b00020]">*</span>}
    </label>
  )
}

const LEVEL_SCORE_STYLES: Record<
  number,
  {
    buttonChecked: string
    buttonHover: string
    circleChecked: string
    labelChecked: string
    badge: string
  }
> = {
  1: {
    buttonChecked: 'border-red-400 bg-red-50/70 border-l-4 border-l-red-600 shadow-2xs',
    buttonHover: 'hover:border-red-300 hover:bg-red-50/30',
    circleChecked: 'border-red-600 bg-red-600 text-white shadow-sm ring-4 ring-red-500/20',
    labelChecked: 'text-red-700',
    badge: 'border-red-200 bg-red-50 text-red-700',
  },
  2: {
    buttonChecked: 'border-orange-400 bg-orange-50/70 border-l-4 border-l-orange-500 shadow-2xs',
    buttonHover: 'hover:border-orange-300 hover:bg-orange-50/30',
    circleChecked: 'border-orange-500 bg-orange-500 text-white shadow-sm ring-4 ring-orange-500/20',
    labelChecked: 'text-orange-700',
    badge: 'border-orange-200 bg-orange-50 text-orange-700',
  },
  3: {
    buttonChecked: 'border-amber-400 bg-amber-50/70 border-l-4 border-l-amber-500 shadow-2xs',
    buttonHover: 'hover:border-amber-300 hover:bg-amber-50/30',
    circleChecked: 'border-amber-500 bg-amber-500 text-white shadow-sm ring-4 ring-amber-500/20',
    labelChecked: 'text-amber-800',
    badge: 'border-amber-300 bg-amber-50 text-amber-800',
  },
  4: {
    buttonChecked: 'border-lime-400 bg-lime-50/70 border-l-4 border-l-lime-600 shadow-2xs',
    buttonHover: 'hover:border-lime-300 hover:bg-lime-50/30',
    circleChecked: 'border-lime-600 bg-lime-600 text-white shadow-sm ring-4 ring-lime-500/20',
    labelChecked: 'text-lime-800',
    badge: 'border-lime-300 bg-lime-50 text-lime-800',
  },
  5: {
    buttonChecked: 'border-emerald-500 bg-emerald-50/70 border-l-4 border-l-emerald-600 shadow-2xs',
    buttonHover: 'hover:border-emerald-300 hover:bg-emerald-50/30',
    circleChecked: 'border-emerald-600 bg-emerald-600 text-white shadow-sm ring-4 ring-emerald-500/20',
    labelChecked: 'text-emerald-800',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
}

export function LectureReviewScoringPageClient({
  applicationId,
}: {
  applicationId: string
}) {
  const { token, isLoading: authLoading } = useAuth()
  const router = useRouter()

  const [appData, setAppData] = useState<ApplicationDetail | null>(null)
  const [format, setFormat] = useState<'online' | 'offline'>('offline')
  const [answers, setAnswers] = useState<Record<number, LectureReviewAnswer>>({})
  const [generalFeedback, setGeneralFeedback] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [showValidationErrors, setShowValidationErrors] = useState(false)
  const [missingScoreModalOpen, setMissingScoreModalOpen] = useState(false)

  // Fetch scoring application details
  useEffect(() => {
    if (authLoading) return
    const controller = new AbortController()
    setLoading(true)
    setError('')

    fetch(`/api/lecture-review-applications/${applicationId}/score`, {
      headers: authHeaders(token),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json()
        if (!response.ok || !payload.success) {
          throw new Error(payload.error || 'Không thể tải dữ liệu phiếu chấm điểm')
        }
        return payload.data as ApplicationDetail
      })
      .then((data) => {
        setAppData(data)
        if (data.evaluation_format === 'online') {
          setFormat('online')
        } else {
          setFormat('offline')
        }
        if (data.evaluation_general_feedback) {
          setGeneralFeedback(data.evaluation_general_feedback)
        }
        const existingDetails = data.evaluation_details
        if (existingDetails && typeof existingDetails === 'object' && existingDetails.scores) {
          setAnswers(existingDetails.scores)
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : 'Lỗi khi tải bảng điểm')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [applicationId, authLoading, token])

  // Real-time calculation of total score and completion
  const totalScore = useMemo(
    () => calculateLectureReviewTotalScore(answers),
    [answers],
  )
  const isPass = isLectureReviewPassed(totalScore)
  const missingCriteria = useMemo(
    () =>
      LECTURE_REVIEW_CRITERIA.filter((c) => {
        const sc = Number(answers[c.id]?.score)
        return !Number.isFinite(sc) || sc < 1 || sc > 5
      }),
    [answers],
  )
  const selectedCount = LECTURE_REVIEW_CRITERIA.length - missingCriteria.length
  const missingCount = missingCriteria.length
  const progressPercent = Math.round(
    (selectedCount / LECTURE_REVIEW_CRITERIA.length) * 100,
  )

  // Handle select level
  const handleSelectLevel = (criterionId: number, score: 1 | 2 | 3 | 4 | 5) => {
    if (!appData?.canScore) return
    setAnswers((prev) => ({
      ...prev,
      [criterionId]: {
        ...prev[criterionId],
        score,
      },
    }))
  }

  // Handle criterion note change
  const handleNoteChange = (criterionId: number, note: string) => {
    if (!appData?.canScore) return
    setAnswers((prev) => ({
      ...prev,
      [criterionId]: {
        score: prev[criterionId]?.score || 0,
        note,
      },
    }))
  }

  const scrollToCriterion = (criterionId: number) => {
    const wasModalOpen = missingScoreModalOpen
    if (wasModalOpen) {
      setMissingScoreModalOpen(false)
    }
    if (typeof document === 'undefined') return
    const runScroll = () => {
      document
        .getElementById(`criterion-${criterionId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    if (wasModalOpen) {
      setTimeout(runScroll, 80)
    } else {
      runScroll()
    }
  }

  // Handle Save
  const handleSave = async () => {
    if (!appData) return

    if (!appData.canScore) {
      toast.error('Không có quyền', {
        message: 'Bạn không có quyền lưu điểm cho phiếu đánh giá này.',
      })
      return
    }

    if (missingCriteria.length > 0) {
      setShowValidationErrors(true)
      setMissingScoreModalOpen(true)
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch(
        `/api/lecture-review-applications/${applicationId}/score`,
        {
          method: 'POST',
          headers: {
            ...authHeaders(token),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            format,
            scores: answers,
            generalFeedback,
          }),
        },
      )

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Lỗi khi lưu bảng điểm')
      }

      toast.success('Lưu bảng điểm thành công!', {
        message: `Tổng điểm: ${((totalScore / 125) * 10).toFixed(1)}/10đ (${totalScore}/${LECTURE_REVIEW_MAX_SCORE}đ) (${isPass ? 'Đạt duyệt giảng' : 'Chưa đạt duyệt giảng'
          })`,
      })

      // Update appData state
      setAppData((prev) =>
        prev
          ? {
            ...prev,
            scoring_status: 'Đã chấm',
            evaluation_score: totalScore,
            training_status: isPass ? 'Đạt duyệt giảng' : 'Chưa đạt',
          }
          : null,
      )

      // Navigate back to list after short delay
      setTimeout(() => {
        router.push('/admin/quan-ly-dang-ky-duyet-giang')
      }, 700)
    } catch (err) {
      toast.error('Không thể lưu bảng điểm', {
        message: err instanceof Error ? err.message : 'Vui lòng thử lại sau',
      })
    } finally {
      setIsSaving(false)
    }
  }

  if (loading) {
    return (
      <PageLayout background="white" maxWidth="7xl" padding="responsive" className="px-4 sm:px-6 lg:px-8">
        <PageLayoutContent spacing="xl" className="pb-16">
          <div className="flex min-h-[400px] flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[#b00020]" />
            <p className="text-sm font-semibold text-gray-600">Đang tải bảng điểm duyệt giảng...</p>
          </div>
        </PageLayoutContent>
      </PageLayout>
    )
  }

  if (error || !appData) {
    return (
      <PageLayout background="white" maxWidth="7xl" padding="responsive" className="px-4 sm:px-6 lg:px-8">
        <PageLayoutContent spacing="xl" className="pb-16">
          <div className="flex min-h-[400px] flex-col items-center justify-center gap-4 rounded-xl border border-red-200 bg-red-50 p-6 sm:p-8 text-center">
            <AlertCircle className="h-10 w-10 text-red-600" />
            <div>
              <h2 className="text-lg font-bold text-red-900">Không thể tải thông tin phiếu</h2>
              <p className="mt-1 text-sm text-red-700">{error || 'Không tìm thấy phiếu duyệt giảng yêu cầu'}</p>
            </div>
            <Link
              href="/admin/quan-ly-dang-ky-duyet-giang"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-5 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 transition"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại danh sách
            </Link>
          </div>
        </PageLayoutContent>
      </PageLayout>
    )
  }

  return (
    <PageLayout background="white" maxWidth="7xl" padding="responsive" className="px-4 sm:px-6 lg:px-8">
      <PageLayoutContent spacing="xl" className="pb-16">
        {/* PAGE HEADER */}
        <PageHeader
          title="Bảng Đánh Giá Năng Lực Giảng Dạy Giáo Viên"
          description="[Tập huấn] Tiêu chuẩn đánh giá duyệt giảng MindX · Thang điểm 5 mức độ (1 - 5 điểm)"
          actions={
            <Link
              href="/admin/quan-ly-dang-ky-duyet-giang"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 transition"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại danh sách
            </Link>
          }
        />

        {/* BỐ CỤC 2 CỘT: PHIẾU CHẤM ĐIỂM (TRÁI) + SIDEBAR TIẾN ĐỘ & MA TRẬN TIÊU CHÍ (PHẢI) */}
        <div className="flex flex-col lg:flex-row items-start gap-6">
          <section className="w-full min-w-0 flex-1 rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          {/* HEADER PHIẾU */}
          <div className="border-b border-gray-200 bg-gray-50/70 px-4 py-4 sm:px-6">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#b00020]">
              <ClipboardCheck className="h-4 w-4" />
              Phiếu đánh giá duyệt giảng
            </div>
            <h2 className="mt-1 text-lg font-bold text-gray-950">
              Ứng viên: {appData.candidate_name}
            </h2>
          </div>

          <div className="p-4 sm:p-6 space-y-6">
            {!appData.canScore && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs font-semibold text-amber-900 shadow-2xs">
                <Eye className="h-4 w-4 shrink-0 text-amber-700" />
                <span>Bạn chỉ có quyền được xem bảng điểm này</span>
              </div>
            )}

            {/* CÁC PHẦN TIÊU CHÍ (LEVEL LIST RUBRIC) */}
            <div className="space-y-6">
              {LECTURE_REVIEW_SECTIONS.map((section) => {
                const criteriaInSection = LECTURE_REVIEW_CRITERIA.filter(
                  (c) => c.sectionNumber === section.number,
                )
                const sectionCompletedCount = criteriaInSection.filter(
                  (c) => (answers[c.id]?.score || 0) > 0,
                ).length

                return (
                  <div
                    key={section.number}
                    className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-2xs"
                  >
                    {/* SECTION HEADER */}
                    <div className="flex flex-col gap-2 border-b border-gray-200 bg-gray-50 px-4 py-3 sm:px-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#b00020] text-xs font-bold text-white shadow-2xs mt-0.5 sm:mt-0">
                          {section.number}
                        </span>
                        <div>
                          <h3 className="text-sm font-bold uppercase tracking-wide text-gray-900">
                            {section.title}
                            <span className="ml-1 text-[#b00020]" title="Bắt buộc chấm đủ tất cả tiêu chí trong phần này">*</span>
                          </h3>
                          <p className="mt-0.5 text-xs text-gray-500">{section.description}</p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center self-start sm:self-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                          showValidationErrors && sectionCompletedCount < criteriaInSection.length
                            ? 'bg-rose-50 border-rose-300 text-rose-700'
                            : 'bg-white border-gray-200 text-gray-700',
                        )}
                      >
                        {sectionCompletedCount}/{criteriaInSection.length} tiêu chí đã chấm
                      </span>
                    </div>

                    {/* CRITERIA LIST */}
                    <div className="divide-y divide-gray-100">
                      {criteriaInSection.map((criterion) => {
                        const selectedScore = answers[criterion.id]?.score
                        const isMissingScore =
                          !selectedScore || selectedScore < 1 || selectedScore > 5
                        const hasMissingError = showValidationErrors && isMissingScore
                        const selectedLevel = criterion.levels.find(
                          (lvl) => lvl.score === selectedScore,
                        )

                        return (
                          <div
                            id={`criterion-${criterion.id}`}
                            key={criterion.id}
                            className={cn(
                              'p-4 sm:p-5 space-y-3 transition-colors',
                              hasMissingError && 'bg-rose-50/40 ring-1 ring-inset ring-rose-300',
                            )}
                          >
                            {/* CRITERION HEADER */}
                            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-gray-100 px-1.5 font-mono text-xs font-bold text-gray-700">
                                  #{criterion.id}
                                </span>
                                <h4 className="text-sm sm:text-base font-bold text-gray-900">
                                  {criterion.name}
                                  <span className="ml-1 text-[#b00020]">*</span>
                                </h4>
                              </div>

                              <div className="self-start sm:self-auto">
                                {selectedScore ? (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold shadow-2xs',
                                      LEVEL_SCORE_STYLES[selectedScore]?.badge || 'border-gray-200 bg-gray-50 text-gray-700',
                                    )}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Mức {selectedScore} ({selectedScore}đ) · {selectedLevel?.label}
                                  </span>
                                ) : (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                                      hasMissingError
                                        ? 'bg-rose-100 text-rose-700 border border-rose-300 font-bold'
                                        : 'bg-gray-100 text-gray-500',
                                    )}
                                  >
                                    {hasMissingError ? 'Bắt buộc chọn điểm' : 'Chưa chấm'}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* GUIDANCE IF AVAILABLE */}
                            {criterion.guidance && criterion.guidance.length > 0 && (
                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 space-y-1 text-xs text-gray-700">
                                {criterion.guidance.map((guide, gIdx) => (
                                  <p key={gIdx} className="leading-relaxed">
                                    {guide}
                                  </p>
                                ))}
                              </div>
                            )}

                            {/* 5 LEVELS LIST (LEVEL LIST RUBRIC VỚI MÀU SẮC PHÂN CẤP TỪ 1 ĐẾN 5) */}
                            <div
                              className="space-y-2"
                              role="radiogroup"
                              aria-label={`Tiêu chí ${criterion.id}: ${criterion.name}`}
                            >
                              {criterion.levels.map((level) => {
                                const checked = selectedScore === level.score
                                const levelStyle = LEVEL_SCORE_STYLES[level.score]

                                return (
                                  <button
                                    key={level.score}
                                    type="button"
                                    role="radio"
                                    aria-checked={checked}
                                    disabled={!appData.canScore}
                                    onClick={() => handleSelectLevel(criterion.id, level.score)}
                                    className={cn(
                                      'grid w-full grid-cols-[40px_minmax(0,1fr)] items-start gap-3 px-3.5 py-3 text-left transition-all border rounded-lg',
                                      checked
                                        ? levelStyle?.buttonChecked
                                        : cn('border-gray-200 bg-white hover:border-gray-300', levelStyle?.buttonHover),
                                      !appData.canScore && 'cursor-default opacity-85',
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'mt-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold transition-all',
                                        checked
                                          ? levelStyle?.circleChecked
                                          : 'border-gray-300 bg-white text-gray-500',
                                      )}
                                    >
                                      {level.score}
                                    </span>
                                    <span className="min-w-0">
                                      <span
                                        className={cn(
                                          'text-xs font-bold uppercase tracking-wider',
                                          checked ? levelStyle?.labelChecked : 'text-gray-500',
                                        )}
                                      >
                                        Mức {level.score} ({level.score} điểm) · {level.label}
                                      </span>
                                      <span
                                        className={cn(
                                          'mt-0.5 block text-xs sm:text-sm leading-relaxed',
                                          checked ? 'font-medium text-gray-950' : 'text-gray-700',
                                        )}
                                      >
                                        {level.detail}
                                      </span>
                                    </span>
                                  </button>
                                )
                              })}
                            </div>

                            {/* CRITERION NOTE */}
                            <div className="pt-0.5">
                              <input
                                type="text"
                                value={answers[criterion.id]?.note || ''}
                                readOnly={!appData.canScore}
                                onChange={(e) => handleNoteChange(criterion.id, e.target.value)}
                                placeholder={appData.canScore ? 'Ghi chú cụ thể cho tiêu chí này (tùy chọn)...' : 'Không có ghi chú'}
                                className={cn(
                                  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 outline-none transition focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10',
                                  !appData.canScore && 'bg-gray-50 cursor-default',
                                )}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* NHẬN XÉT CHUNG CỦA GIÁM KHẢO */}
            <div className="rounded-lg border border-gray-200 bg-white p-4 sm:p-5 shadow-2xs space-y-2.5">
              <div>
                <FieldLabel>Nhận xét &amp; Góp ý chung của Giám khảo</FieldLabel>
                <p className="mt-0.5 text-xs text-gray-500">
                  Ghi nhận tổng quan về phong thái, điểm cần phát huy và các điểm cần cải thiện trước khi nhận lớp chính thức.
                </p>
              </div>
              <textarea
                value={generalFeedback}
                onChange={(e) => setGeneralFeedback(e.target.value)}
                readOnly={!appData.canScore}
                rows={4}
                className={cn(
                  'w-full rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-900 outline-none transition focus:border-[#b00020] focus:ring-2 focus:ring-[#b00020]/10',
                  !appData.canScore && 'bg-gray-50 cursor-default',
                )}
                placeholder={appData.canScore ? 'Nhập nhận xét tổng quan về buổi dạy thử của giáo viên...' : 'Chưa có nhận xét tổng quan'}
              />
            </div>
          </div>
        </section>

          {/* SIDEBAR TIẾN ĐỘ & MA TRẬN TIÊU CHÍ (BÊN PHẢI) */}
          <aside className="w-full lg:w-72 shrink-0 lg:sticky lg:top-4">
            <div className="lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto hide-scrollbar space-y-3 pb-1">
              {/* Card 1: Thông tin ứng viên / phiếu */}
              <div className="bg-white rounded-lg shadow-sm border border-neutral-200 p-4">
                <h2 className="text-base font-bold text-neutral-900 mb-1.5 leading-snug line-clamp-2">
                  Ứng viên: {appData.candidate_name}
                </h2>
                <p className="text-sm text-neutral-600 flex items-start gap-1.5 leading-snug">
                  <Icon icon={GraduationCap} size="xs" className="mt-1 shrink-0" />
                  <span>Mã LMS: {appData.lms_code || '-'}</span>
                </p>
                {appData.reviewer_name && (
                  <p className="mt-1 text-sm text-neutral-500 flex items-start gap-1.5 leading-snug">
                    <Icon icon={User} size="xs" className="mt-1 shrink-0" />
                    <span>Giám khảo: {appData.reviewer_name}</span>
                  </p>
                )}
                <p className="mt-1 text-sm text-neutral-500 flex items-start gap-1.5 leading-snug">
                  <Icon icon={Calendar} size="xs" className="mt-1 shrink-0" />
                  <span>
                    Ngày đánh giá: {formatDateDisplay(appData.review_date, appData.review_time)}
                  </span>
                </p>

                <div className="mt-2.5 pt-2.5 border-t border-neutral-100 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-600">
                    Hình thức đánh giá<span className="ml-1 text-primary">*</span>
                  </p>
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="radiogroup"
                    aria-label="Hình thức đánh giá"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'offline'}
                      onClick={() => setFormat('offline')}
                      disabled={!appData.canScore}
                      className={cn(
                        'flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition shadow-2xs cursor-pointer',
                        format === 'offline'
                          ? 'border-primary bg-rose-50 text-primary'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50',
                        !appData.canScore && 'cursor-not-allowed opacity-80',
                      )}
                    >
                      <Icon icon={School} size="xs" />
                      Offline
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'online'}
                      onClick={() => setFormat('online')}
                      disabled={!appData.canScore}
                      className={cn(
                        'flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition shadow-2xs cursor-pointer',
                        format === 'online'
                          ? 'border-primary bg-rose-50 text-primary'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50',
                        !appData.canScore && 'cursor-not-allowed opacity-80',
                      )}
                    >
                      <Icon icon={Monitor} size="xs" />
                      Online
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 2: Tiến độ & Ma trận tiêu chí */}
              <div className="bg-white rounded-lg shadow-sm border border-neutral-200 p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-neutral-700">
                    Tiến độ
                  </span>
                  <span className="text-base font-bold text-primary">
                    {progressPercent}%
                  </span>
                </div>
                <div className="w-full bg-neutral-200 rounded-full h-1.5 mb-1.5">
                  <div
                    className="bg-primary h-1.5 rounded-full transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-neutral-600 text-center">
                  {selectedCount}/{LECTURE_REVIEW_CRITERIA.length} tiêu chí đã chấm
                </p>

                <div className="mt-3 pt-3 border-t border-neutral-100">
                  <p className="text-[10px] font-semibold text-neutral-500 mb-1.5 uppercase tracking-wide">
                    Ma trận tiêu chí
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {LECTURE_REVIEW_CRITERIA.map((criterion) => {
                      const sc = Number(answers[criterion.id]?.score)
                      const isAnswered =
                        Number.isFinite(sc) && sc >= 1 && sc <= 5
                      const isMissingAfterSubmit =
                        showValidationErrors && !isAnswered

                      return (
                        <button
                          key={criterion.id}
                          type="button"
                          onClick={() => scrollToCriterion(criterion.id)}
                          className={cn(
                            'flex items-center justify-center text-[10px] font-bold h-[22px] rounded transition-all duration-200 cursor-pointer',
                            isAnswered
                              ? 'bg-primary text-primary-foreground shadow-sm ring-1 ring-mindx-red-dark'
                              : isMissingAfterSubmit
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-300 hover:bg-rose-100'
                                : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200',
                          )}
                          title={`#${criterion.id} ${criterion.name}: ${
                            isAnswered ? `Mức ${sc} (${sc}đ)` : 'Chưa chấm'
                          }`}
                          aria-label={`Đi tới tiêu chí #${criterion.id}`}
                        >
                          {criterion.id}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Card 3: Thông tin đánh giá */}
              <div className="bg-white rounded-lg shadow-sm border border-neutral-200 p-4">
                <h3 className="text-xs font-semibold text-neutral-700 mb-3">
                  Thông tin đánh giá
                </h3>
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 bg-rose-50 rounded-lg flex items-center justify-center shrink-0">
                      <Icon icon={FileText} size="sm" className="text-primary" />
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-500">Số tiêu chí</p>
                      <p className="text-base font-bold text-neutral-900">
                        {LECTURE_REVIEW_CRITERIA.length}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 bg-rose-50 rounded-lg flex items-center justify-center shrink-0">
                      <Icon icon={Award} size="sm" className="text-rose-700" />
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-500">
                        Tổng điểm hiện tại
                      </p>
                      <p className="text-base font-bold text-neutral-900">
                        {((totalScore / LECTURE_REVIEW_MAX_SCORE) * 10).toFixed(1)}/10đ{' '}
                        <span className="text-xs font-normal text-neutral-500">
                          ({totalScore}/{LECTURE_REVIEW_MAX_SCORE}đ)
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 bg-rose-50 rounded-lg flex items-center justify-center shrink-0">
                      <Icon
                        icon={CheckCircle2}
                        size="sm"
                        className="text-rose-800"
                      />
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-500">
                        Điểm đạt yêu cầu
                      </p>
                      <p className="text-base font-bold text-neutral-900">
                        ≥ {LECTURE_REVIEW_PASS_THRESHOLD}/{LECTURE_REVIEW_MAX_SCORE}đ{' '}
                        <span
                          className={cn(
                            'text-xs font-semibold',
                            isPass ? 'text-emerald-700' : 'text-rose-700',
                          )}
                        >
                          ({isPass ? 'Đạt' : 'Chưa đạt'})
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 4: Cảnh báo & Nút thao tác */}
              <div className="space-y-2.5">
                {missingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (missingCriteria[0]) {
                        scrollToCriterion(missingCriteria[0].id)
                      }
                    }}
                    className="w-full text-left bg-amber-50 border-2 border-amber-300 rounded-lg p-3 hover:bg-amber-100/70 transition cursor-pointer"
                  >
                    <div className="flex items-start gap-2 text-amber-700">
                      <Icon
                        icon={AlertCircle}
                        size="sm"
                        className="mt-0.5 text-amber-700"
                      />
                      <span className="text-xs font-medium">
                        Còn {missingCount} tiêu chí chưa chấm
                      </span>
                    </div>
                  </button>
                ) : (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                    <div className="flex items-center gap-2 text-emerald-700">
                      <Icon
                        icon={CheckCircle2}
                        size="sm"
                        className="text-emerald-700"
                      />
                      <span className="text-xs font-semibold">
                        Đã chấm đủ {LECTURE_REVIEW_CRITERIA.length}/
                        {LECTURE_REVIEW_CRITERIA.length} tiêu chí
                      </span>
                    </div>
                  </div>
                )}

                {appData.canScore ? (
                  <Button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSave}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 font-semibold shadow-md h-auto bg-primary text-primary-foreground hover:bg-mindx-red-dark"
                  >
                    <Icon
                      icon={isSaving ? Loader2 : FileSignature}
                      size="sm"
                      className={isSaving ? 'animate-spin' : undefined}
                    />
                    {isSaving ? 'Đang lưu...' : 'Lưu bảng điểm'}
                  </Button>
                ) : (
                  <div className="flex items-center justify-center gap-2 rounded-lg bg-neutral-100 border border-neutral-200 px-4 py-2.5 text-xs font-bold text-neutral-600">
                    <Icon icon={Eye} size="sm" className="text-neutral-500" />
                    <span>Chế độ chỉ xem điểm</span>
                  </div>
                )}

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => router.push('/admin/quan-ly-dang-ky-duyet-giang')}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 font-medium text-neutral-700 h-auto border-neutral-300 hover:bg-neutral-50"
                >
                  <Icon icon={ArrowLeft} size="sm" />
                  Quay lại danh sách
                </Button>
              </div>
            </div>
          </aside>
        </div>

        <Modal
          open={missingScoreModalOpen}
          onClose={() => setMissingScoreModalOpen(false)}
          size="md"
        >
          <ModalHeader>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
                <AlertCircle className="h-5 w-5" />
              </div>
              <ModalTitle>Chưa chấm đủ điểm các tiêu chí</ModalTitle>
            </div>
            <ModalClose onClick={() => setMissingScoreModalOpen(false)} />
          </ModalHeader>
          <ModalBody className="space-y-3">
            <p className="text-sm text-gray-700 leading-relaxed">
              Hiện tại còn{' '}
              <strong className="text-rose-700">
                {missingCriteria.length}/{LECTURE_REVIEW_CRITERIA.length} tiêu chí
              </strong>{' '}
              chưa được chọn điểm. Vui lòng hoàn tất chấm điểm cho tất cả các phần trước khi lưu bảng điểm.
            </p>
            <div className="max-h-60 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-1.5">
              {missingCriteria.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => scrollToCriterion(c.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left text-xs transition hover:border-rose-300 hover:bg-rose-50/40"
                >
                  <span className="font-semibold text-gray-900 truncate">
                    <span className="mr-1.5 font-mono text-rose-700">#{c.id}</span>
                    {c.name}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-rose-600">
                    Phần {c.sectionNumber} · Đi tới
                  </span>
                </button>
              ))}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMissingScoreModalOpen(false)}
            >
              Đóng
            </Button>
            {missingCriteria[0] && (
              <Button
                type="button"
                onClick={() => scrollToCriterion(missingCriteria[0].id)}
              >
                Đi tới tiêu chí #{missingCriteria[0].id}
              </Button>
            )}
          </ModalFooter>
        </Modal>
      </PageLayoutContent>
    </PageLayout>
  )
}
