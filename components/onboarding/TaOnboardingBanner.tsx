'use client'

import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import {
  ONBOARDING_TA_PROGRESS_UPDATED_EVENT,
  type TaOnboardingBannerPayload,
} from '@/lib/onboarding-ta-banner'
import { setVideo } from '@/lib/redux/features/trainingSlice'
import { useAppDispatch } from '@/lib/redux/hooks'
import { useSidebar } from '@/lib/sidebar-context'
import { commitQueryUrl } from '@/lib/use-query-state'
import { ArrowRight, ClipboardCheck, PlayCircle } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

export function TaOnboardingBanner() {
  const { user, token } = useAuth()
  const { navMode } = useSidebar()
  const dispatch = useAppDispatch()
  const pathname = usePathname()
  const router = useRouter()

  const [banner, setBanner] = useState<TaOnboardingBannerPayload | null>(null)
  const fetchedEmailRef = useRef<string | null>(null)
  const showBannerRef = useRef(false)

  useEffect(() => {
    showBannerRef.current = Boolean(banner?.showBanner)
  }, [banner])

  const loadBannerState = useCallback(async () => {
    if (!user?.email) {
      setBanner(null)
      return
    }
    try {
      const response = await fetch('/api/user/onboarding-ta-priority', {
        headers: authHeaders(token),
        cache: 'no-store',
      })
      const data = (await response.json()) as TaOnboardingBannerPayload | { success?: false }
      if (response.ok && data && 'success' in data && data.success) {
        setBanner(data as TaOnboardingBannerPayload)
      }
    } catch {
      // Non-blocking banner check
    }
  }, [token, user?.email])

  // Initial fetch per signed-in account
  useEffect(() => {
    const email = user?.email?.trim().toLowerCase() || null
    if (!email) {
      fetchedEmailRef.current = null
      setBanner(null)
      return
    }
    if (fetchedEmailRef.current !== email) {
      fetchedEmailRef.current = email
      void loadBannerState()
    }
  }, [user?.email, loadBannerState])

  // Refresh when progress updates (video finished or theory exam started/submitted)
  useEffect(() => {
    const handleProgressUpdate = () => {
      void loadBannerState()
    }
    window.addEventListener(ONBOARDING_TA_PROGRESS_UPDATED_EVENT, handleProgressUpdate)
    return () => {
      window.removeEventListener(ONBOARDING_TA_PROGRESS_UPDATED_EVENT, handleProgressUpdate)
    }
  }, [loadBannerState])

  // Refresh across route transitions only while banner is active (tracks video/exam completion)
  const prevPathRef = useRef(pathname)
  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname
      if (showBannerRef.current) {
        void loadBannerState()
      }
    }
  }, [pathname, loadBannerState])

  // Hide inside fullscreen video lesson player
  if (pathname.startsWith('/user/dao-tao-dau-vao/lesson')) {
    return null
  }

  if (!banner?.showBanner || !banner.target) {
    return null
  }

  const target = banner.target
  const isExamStage = target.kind === 'exam'

  const handleNavigate = () => {
    if (target.kind === 'video') {
      if (target.video?.video_link) {
        const video = target.video
        dispatch(
          setVideo({
            id: video.id,
            link: video.video_link,
            title: video.title,
            duration:
              video.duration_minutes ||
              Math.ceil(Number(video.duration_seconds || 0) / 60) ||
              1,
            segments: [
              {
                id: video.id,
                url: video.video_link,
                duration_minutes: video.duration_minutes || 0,
                duration_seconds: video.duration_seconds ?? null,
              },
            ],
          }),
        )
        router.push(`/user/dao-tao-dau-vao/lesson?id=${video.id}`)
        return
      }
      if (pathname === '/user/dao-tao-dau-vao') {
        const nextUrl = new URL(window.location.href)
        nextUrl.searchParams.set('tab', 'lessons')
        commitQueryUrl(nextUrl, 'push')
      } else {
        router.push('/user/dao-tao-dau-vao?tab=lessons')
      }
      return
    }

    if (pathname === '/user/dao-tao-dau-vao') {
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.set('tab', 'exam')
      commitQueryUrl(nextUrl, 'push')
    } else {
      router.push('/user/dao-tao-dau-vao?tab=exam')
    }
  }

  const messageText = isExamStage
    ? banner.examStatus === 'in_progress'
      ? 'Bạn đang làm dở bài kiểm tra lý thuyết đào tạo đầu vào (4/4 video đã hoàn thành). Hãy quay lại hoàn tất trước khi hết giờ.'
      : 'Bạn đã xem đủ 4/4 video đào tạo đầu vào. Hãy làm bài kiểm tra lý thuyết (60 phút) để hoàn thành lộ trình.'
    : `Đào tạo đầu vào cho TA mới: Đã hoàn thành ${banner.completedVideos}/${banner.totalVideos} video. Hãy xem tiếp Bài ${target.lessonNumber}${target.video?.title ? ` (${target.video.title})` : ''} và làm bài kiểm tra lý thuyết.`

  const ctaLabel = isExamStage
    ? banner.examStatus === 'in_progress'
      ? 'Tiếp tục làm bài kiểm tra'
      : 'Làm bài kiểm tra ngay'
    : target.video
      ? `Xem Bài ${target.lessonNumber}`
      : 'Xem video đào tạo'

  return (
    <div
      role="status"
      aria-label="Thông báo đào tạo đầu vào TA"
      className={`mb-3 px-2 sm:px-0 ${navMode === 'sidebar' ? 'lg:mr-14' : ''}`}
    >
      <div className="flex flex-col gap-2.5 rounded-xl border border-[#a1001f]/25 bg-gradient-to-r from-[#fff5f7] via-white to-[#fff5f7] px-3.5 py-2.5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#a1001f]/10 text-[#a1001f]">
            {isExamStage ? (
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PlayCircle className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex shrink-0 items-center rounded-full bg-[#a1001f] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                {isExamStage
                  ? '4/4 Video · Chờ kiểm tra'
                  : `${banner.completedVideos}/${banner.totalVideos} Video`}
              </span>
              <p className="text-xs font-medium leading-snug text-slate-800 sm:text-sm">
                {messageText}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleNavigate}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#a1001f] px-3.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#820019] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a1001f] focus-visible:ring-offset-2 sm:text-sm"
        >
          <span>{ctaLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
