export const DEFAULT_TA_ONBOARDING_BANNER_CUTOFF_AT = '2026-12-11T10:46:00+07:00'

export const ONBOARDING_TA_PROGRESS_UPDATED_EVENT = 'onboarding-ta-progress-updated'

export type OnboardingLessonSummary = {
  id: number
  lessonNumber: number
  title: string
  complete: boolean
  accessible: boolean
  completedAt: string | null
}

export type OnboardingBannerVideo = {
  id: number
  title: string
  video_link: string
  lesson_number: number | null
  duration_minutes: number | null
  duration_seconds: number | null
}

export type TaOnboardingBannerTarget =
  | {
      kind: 'video'
      href: string
      lessonNumber: number
      video: OnboardingBannerVideo | null
    }
  | {
      kind: 'exam'
      href: string
      examTitle: string
    }

export type TaOnboardingBannerPayload = {
  success: true
  isTA: boolean
  isNewAccount: boolean
  showBanner: boolean
  completed: boolean
  completedVideos: number
  totalVideos: number
  videosCompleted: boolean
  examCompleted: boolean
  examStatus: 'not_started' | 'in_progress' | 'graded'
  target: TaOnboardingBannerTarget | null
}

export function resolveTaBannerCutoffIso(envValue?: string | null): string {
  const candidate = String(envValue || '').trim()
  if (candidate && !Number.isNaN(new Date(candidate).getTime())) {
    return candidate
  }
  return DEFAULT_TA_ONBOARDING_BANNER_CUTOFF_AT
}

export function hasTaRole(roles: Array<string | null | undefined>): boolean {
  return roles.some((role) => /(^|[^A-Za-z])TA([^A-Za-z]|$)/i.test(String(role || '')))
}

function toVietnamYmd(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value || ''
  const month = parts.find((p) => p.type === 'month')?.value || ''
  const day = parts.find((p) => p.type === 'day')?.value || ''
  return `${year}-${month}-${day}`
}

function validCalendarYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Parse a teacher `joined_date` string (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or ISO)
 * into a calendar date `YYYY-MM-DD`. Returns null if empty or unparseable.
 */
export function parseCalendarDateYmd(raw?: string | null): string | null {
  const text = String(raw ?? '').trim()
  if (!text) return null

  const isoDateMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/)
  if (isoDateMatch) {
    return validCalendarYmd(Number(isoDateMatch[1]), Number(isoDateMatch[2]), Number(isoDateMatch[3]))
  }

  const slashOrDashMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (slashOrDashMatch) {
    const first = Number(slashOrDashMatch[1])
    const second = Number(slashOrDashMatch[2])
    const year = Number(slashOrDashMatch[3])
    if (first > 12) return validCalendarYmd(year, second, first)
    if (second > 12) return validCalendarYmd(year, first, second)
    // Default Vietnamese DD/MM/YYYY convention
    return validCalendarYmd(year, second, first)
  }

  return null
}

/**
 * Determine whether a TA account was newly created at/after the rollout cutoff.
 * Any account already present before the cutoff (in `teachers`, `app_users`, or with an
 * earlier `joined_date` before the cutoff day) returns false.
 */
export function isNewTaAccountSinceCutoff(params: {
  hasTeacherRow: boolean
  teacherCreatedAtUtc?: string | null
  hasAppUserRow: boolean
  appUserCreatedAtUtc?: string | null
  teacherJoinedDate?: string | null
  cutoffIso?: string
}): boolean {
  const cutoffDate = new Date(resolveTaBannerCutoffIso(params.cutoffIso))
  const cutoffMs = cutoffDate.getTime()
  if (Number.isNaN(cutoffMs)) return false

  if (!params.hasTeacherRow && !params.hasAppUserRow) {
    return false
  }

  const timestamps: number[] = []

  if (params.hasTeacherRow) {
    if (!params.teacherCreatedAtUtc) return false
    const ms = new Date(params.teacherCreatedAtUtc).getTime()
    if (Number.isNaN(ms)) return false
    timestamps.push(ms)
  }

  if (params.hasAppUserRow) {
    if (!params.appUserCreatedAtUtc) return false
    const ms = new Date(params.appUserCreatedAtUtc).getTime()
    if (Number.isNaN(ms)) return false
    timestamps.push(ms)
  }

  if (timestamps.length === 0) return false

  // Earliest DB creation timestamp must be at or after the rollout cutoff.
  const earliestCreatedMs = Math.min(...timestamps)
  if (earliestCreatedMs < cutoffMs) {
    return false
  }

  // Guard against pre-existing teachers lazily synced from Google Sheets on first login.
  const joinedYmd = parseCalendarDateYmd(params.teacherJoinedDate)
  if (joinedYmd) {
    const cutoffYmd = toVietnamYmd(cutoffDate)
    if (joinedYmd < cutoffYmd) {
      return false
    }
  }

  return true
}

export function resolveTaBannerPayload(params: {
  isTA: boolean
  isNewAccount: boolean
  lessons: OnboardingLessonSummary[]
  unlocked: boolean
  examStatus: 'not_started' | 'in_progress' | 'graded'
  nextVideo: OnboardingBannerVideo | null
  examTitle?: string | null
}): TaOnboardingBannerPayload {
  const totalVideos = 4
  const completedVideos = params.unlocked
    ? totalVideos
    : Math.min(totalVideos, params.lessons.filter((lesson) => lesson.complete).length)
  const videosCompleted = Boolean(params.unlocked)
  const examCompleted = params.examStatus === 'graded'
  const completed = videosCompleted && examCompleted

  if (!params.isTA || !params.isNewAccount || completed) {
    return {
      success: true,
      isTA: params.isTA,
      isNewAccount: params.isNewAccount,
      showBanner: false,
      completed,
      completedVideos,
      totalVideos,
      videosCompleted,
      examCompleted,
      examStatus: params.examStatus,
      target: null,
    }
  }

  if (!videosCompleted) {
    const nextLesson =
      params.lessons.find((lesson) => !lesson.complete && lesson.accessible) ||
      params.lessons.find((lesson) => !lesson.complete) ||
      null
    const lessonNumber = nextLesson?.lessonNumber ?? Math.min(totalVideos, completedVideos + 1)
    const video = params.nextVideo
    return {
      success: true,
      isTA: true,
      isNewAccount: true,
      showBanner: true,
      completed: false,
      completedVideos,
      totalVideos,
      videosCompleted: false,
      examCompleted,
      examStatus: params.examStatus,
      target: {
        kind: 'video',
        href: video?.id && video.video_link
          ? `/user/dao-tao-dau-vao/lesson?id=${video.id}`
          : '/user/dao-tao-dau-vao?tab=lessons',
        lessonNumber,
        video: video?.id && video.video_link ? video : null,
      },
    }
  }

  return {
    success: true,
    isTA: true,
    isNewAccount: true,
    showBanner: true,
    completed: false,
    completedVideos: totalVideos,
    totalVideos,
    videosCompleted: true,
    examCompleted: false,
    examStatus: params.examStatus,
    target: {
      kind: 'exam',
      href: '/user/dao-tao-dau-vao?tab=exam',
      examTitle: String(params.examTitle || '').trim() || 'Kiểm tra lý thuyết sư phạm',
    },
  }
}
