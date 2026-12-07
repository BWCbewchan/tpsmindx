'use client'

import { useAuth } from '@/lib/auth-context'
import { canSwitchInterface } from '@/lib/teacher-session-routing'
import {
  appendSafeAuthRedirect,
  buildLoginRedirectPath,
  getBrowserPath,
} from '@/lib/auth-redirect'
import { filterManagementPermissions } from '@/lib/admin-permission-routes'
import { checkHrefPermission } from '@/lib/menu-permissions'
import { authHeaders } from '@/lib/auth-headers'
import { isUnauthorizedStatus, parseJsonSafe } from '@/lib/auth-error-handling'
import { ArrowLeft, Mail, MessageCircle, RefreshCw, ShieldAlert } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

interface AppLayoutProps {
  children: React.ReactNode
  requireAuth?: boolean
  requireAdmin?: boolean
  redirectPath?: string
}

const ADMIN_PERM_REFRESH_MS = 45_000
const TEACHER_VERIFY_MIN_MS = 15 * 60_000

export default function AppLayout({
  children,
  requireAuth = true,
  requireAdmin = false,
  redirectPath = '/login',
}: AppLayoutProps) {
  const PROFILE_CHECK_DONE_EMAIL_KEY = 'tps_profile_check_done_email'
  const { user, token, isLoading, refreshPermissions, logout, updateUser } =
    useAuth()
  /** Không tin role/permissions trong localStorage — chỉ render /admin sau khi /api/check-admin + Bearer hợp lệ. */
  const [adminAccessState, setAdminAccessState] = useState<
    'idle' | 'checking' | 'allowed' | 'denied' | 'unavailable'
  >('idle')
  const router = useRouter()
  const pathname = usePathname()
  const getCurrentRequestedPath = useCallback(() => {
    if (typeof window === 'undefined') return pathname
    return getBrowserPath(window.location)
  }, [pathname])
  const getLoginRedirectPath = useCallback(() => {
    if (redirectPath !== '/login' || typeof window === 'undefined') {
      return redirectPath
    }
    return buildLoginRedirectPath(
      getCurrentRequestedPath(),
      window.location.origin,
    )
  }, [getCurrentRequestedPath, redirectPath])
  const getDatasourceRedirectPath = useCallback(() => {
    if (typeof window === 'undefined') return '/checkdatasource'
    return appendSafeAuthRedirect(
      '/checkdatasource',
      getCurrentRequestedPath(),
      window.location.origin,
    )
  }, [getCurrentRequestedPath])

  const hasRedirected = useRef(false)
  const latestUserRef = useRef(user)
  useEffect(() => {
    latestUserRef.current = user
  }, [user])
  const lastAdminPermRefreshAt = useRef(0)
  const lastTeacherVerifyAt = useRef(0)
  const [noPermission, setNoPermission] = useState(false)
  const managementOnly = Boolean(user?.isAdmin) && !canSwitchInterface(user)
  useEffect(() => {
    if (!isLoading && managementOnly && pathname.startsWith('/user')) {
      router.replace('/admin/dashboard')
    }
  }, [isLoading, managementOnly, pathname, router])

  /** Server session is authoritative; localStorage is kept only for backward compatibility. */
  const teacherMissingFromDatabase = Boolean(
    user &&
      user.role === 'teacher' &&
      !user.isAdmin &&
      pathname.startsWith('/user') &&
      user.teacherSync &&
      !user.teacherSync.foundInDatabase && !user.teacherSync.awaitingProfile,
  )

  const needsTeacherDbCheck = useMemo(() => {
    if (
      !user ||
      user.role !== 'teacher' ||
      user.isAdmin ||
      !pathname.startsWith('/user')
    ) {
      return false
    }
    return user.teacherSync === undefined
  }, [user, pathname])

  const [teacherGateBlocking, setTeacherGateBlocking] = useState(false)

  useEffect(() => {
    if (teacherMissingFromDatabase) {
      setTeacherGateBlocking(true)
      try {
        localStorage.removeItem(PROFILE_CHECK_DONE_EMAIL_KEY)
      } catch {
        // Compatibility cache only.
      }
      router.replace(getDatasourceRedirectPath())
      return
    }
    if (!needsTeacherDbCheck) {
      setTeacherGateBlocking(false)
      return
    }
    setTeacherGateBlocking(true)
    let cancelled = false
    const controller = new AbortController()
    const deadline = window.setTimeout(() => controller.abort(), 15000)
    const cur = (user!.email || '').trim().toLowerCase()
    ;(async () => {
      try {
        const res = await fetch(
          `/api/checkdatasource/status?email=${encodeURIComponent(user!.email)}&brief=1`,
          { cache: 'no-store', headers: authHeaders(token), signal: controller.signal },
        )
        const data = ((await parseJsonSafe(res)) ?? {}) as {
          success?: boolean
          awaitingProfile?: boolean
          exists?: boolean
          dbUnavailable?: boolean
        }
        if (cancelled) return
        if (res.ok && data.success && data.awaitingProfile) {
          setTeacherGateBlocking(false)
          return
        }
        if (res.ok && data.success && data.exists === true) {
          try {
            localStorage.setItem(PROFILE_CHECK_DONE_EMAIL_KEY, cur)
          } catch {
            /* ignore */
          }
          setTeacherGateBlocking(false)
          return
        }
        if (res.ok && data.success && data.dbUnavailable) {
          router.replace(getDatasourceRedirectPath())
          return
        }
        router.replace(getDatasourceRedirectPath())
      } catch {
        if (cancelled) return
        if (controller.signal.aborted) {
          router.replace(getDatasourceRedirectPath())
          return
        }
        router.replace(getDatasourceRedirectPath())
      } finally {
        window.clearTimeout(deadline)
      }
    })()
    return () => {
      cancelled = true
      window.clearTimeout(deadline)
      controller.abort()
    }
  }, [
    teacherMissingFromDatabase,
    needsTeacherDbCheck,
    user?.email,
    router,
    token,
    getDatasourceRedirectPath,
  ])

  useEffect(() => {
    if (isLoading) return
    if (!requireAdmin || !user?.email) {
      setAdminAccessState('idle')
      return
    }
    if (!pathname.startsWith('/admin')) {
      setAdminAccessState('idle')
      return
    }

    // Đã xác thực trong phiên này — không gọi lại API khi chỉ đổi route con
    if (adminAccessState === 'allowed' || adminAccessState === 'unavailable') return

    const verifyEmail = user.email.trim().toLowerCase()
    let cancelled = false
    setAdminAccessState('checking')
    ;(async () => {
      try {
        const bearer = token?.trim()
        const res = await fetch('/api/check-admin', {
          cache: 'no-store',
          headers: bearer ? authHeaders(bearer) : {},
        })
        const data = ((await parseJsonSafe(res)) ?? {}) as {
          success?: boolean
          isAdmin?: boolean
          role?: string
          permissions?: string[]
          userRoles?: Array<string | { role_code?: string }>
          assignedCenters?: Array<{
            id: number
            full_name: string
            short_code: string | null
          }>
        }

        if (cancelled) return

        if (!res.ok) {
          if (isUnauthorizedStatus(res.status)) {
            setAdminAccessState('denied')
            if (!hasRedirected.current) {
              hasRedirected.current = true
              logout(getLoginRedirectPath())
            }
          } else {
            // Lỗi DB/mạng không phải là bằng chứng người dùng mất quyền.
            setAdminAccessState('unavailable')
          }
          return
        }

        if (data.success !== true || !data.isAdmin) {
          setAdminAccessState('denied')
          if (!hasRedirected.current) {
            hasRedirected.current = true
            router.replace('/user/thong-tin-giao-vien')
          }
          return
        }

        const cur = latestUserRef.current
        if (!cur || cur.email.trim().toLowerCase() !== verifyEmail) {
          return
        }

        const role = (data.role || 'teacher') as
          | 'teacher'
          | 'manager'
          | 'super_admin'
          | 'admin'
          | 'hr'
        const userRolesFlat = (data.userRoles || []).map((r) =>
          typeof r === 'string'
            ? r
            : String((r as { role_code?: string }).role_code ?? ''),
        )

        updateUser(
          {
            ...cur,
            role,
            isAdmin: true,
            permissions: data.permissions || [],
            userRoles: userRolesFlat,
            assignedCenters: data.assignedCenters || [],
          },
          bearer || '',
        )
        setAdminAccessState('allowed')
        hasRedirected.current = false
      } catch (error) {
        if (cancelled) return
        console.warn('[AppLayout] Admin access check failed', error)
        setAdminAccessState('unavailable')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    isLoading,
    requireAdmin,
    user?.email,
    token,
    pathname,
    adminAccessState, // cần để early-return khi 'allowed' hoạt động đúng
    logout,
    router,
    redirectPath,
    updateUser,
    getLoginRedirectPath,
  ])

  // Admin: làm mới quyền khi vào /admin — không gọi /api/check-admin mỗi lần đổi route con (throttle)
  useEffect(() => {
    if (!user || !pathname.startsWith('/admin')) return
    if (adminAccessState !== 'allowed') return
    const now = Date.now()
    if (
      lastAdminPermRefreshAt.current !== 0 &&
      now - lastAdminPermRefreshAt.current < ADMIN_PERM_REFRESH_MS
    ) {
      return
    }
    lastAdminPermRefreshAt.current = now
    void refreshPermissions()
  }, [pathname, user, refreshPermissions, adminAccessState])

  useEffect(() => {
    if (isLoading) return

    if (
      requireAdmin &&
      pathname.startsWith('/admin') &&
      user &&
      adminAccessState !== 'allowed'
    ) {
      return
    }

    // Redirect to login if authentication required but not authenticated
    if (requireAuth && !user && !hasRedirected.current) {
      hasRedirected.current = true
      router.replace(getLoginRedirectPath())
      return
    }

    if (requireAdmin && user && pathname.startsWith('/admin')) {
      if (pathname === '/admin/dashboard' && !checkHrefPermission(pathname, user)) {
        const landing = filterManagementPermissions(user.permissions || []).find(
          (path) => path.startsWith('/admin/') && checkHrefPermission(path, user),
        )
        if (landing) { router.replace(landing); return }
      }
      setNoPermission(!checkHrefPermission(pathname, user))
      return
    }

    // Teacher /user gate: xử lý bởi effect teacherGateBlocking + API brief=1 (không redirect /checkdatasource đồng bộ ở đây).

    // Reset redirect flag when user logs in
    if (user) {
      hasRedirected.current = false
    }
    setNoPermission(false)
  }, [
    user,
    isLoading,
    router,
    requireAuth,
    requireAdmin,
    redirectPath,
    pathname,
    adminAccessState,
    getLoginRedirectPath,
  ])

  // Xác minh định kỳ thay vì gọi lại ở mọi lần chuyển trang con. API nghiệp vụ
  // vẫn tự xác thực session, nên route navigation không cần tạo thêm một
  // request kiểm tra teachers mỗi lần người dùng mở bài viết.
  useEffect(() => {
    const verifyTeacherStillExists = async () => {
      if (!user || user.role !== 'teacher') return
      if (!pathname.startsWith('/user')) return
      if (needsTeacherDbCheck || teacherGateBlocking) return

      try {
        const response = await fetch(
          `/api/checkdatasource/status?email=${encodeURIComponent(user.email)}&brief=1`,
          { cache: 'no-store', headers: authHeaders(token) },
        )
        const data = ((await parseJsonSafe(response)) ?? {}) as {
          success?: boolean
          awaitingProfile?: boolean
          exists?: boolean
          dbUnavailable?: boolean
        }
        if (
          response.ok &&
          data.success &&
          data.exists === false &&
          !data.awaitingProfile &&
          !data.dbUnavailable
        ) {
          localStorage.removeItem(PROFILE_CHECK_DONE_EMAIL_KEY)
          router.replace('/checkdatasource')
        }
      } catch {
        // DB/network error — don't kick the user out
      }
    }

    const now = Date.now()
    if (
      lastTeacherVerifyAt.current !== 0 &&
      now - lastTeacherVerifyAt.current < TEACHER_VERIFY_MIN_MS
    ) {
      return
    }
    lastTeacherVerifyAt.current = now
    void verifyTeacherStillExists()
  }, [
    user,
    token,
    pathname,
    router,
    needsTeacherDbCheck,
    teacherGateBlocking,
  ])

  // Show nothing while checking authentication - let page-level skeleton handle it
  if (isLoading || (managementOnly && pathname.startsWith('/user'))) {
    return null
  }

  if (
    requireAdmin
    && pathname.startsWith('/admin')
    && user
    && adminAccessState === 'unavailable'
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center">
          <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <RefreshCw className="h-10 w-10 text-amber-700" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">
            Chưa thể kiểm tra quyền
          </h2>
          <p className="text-gray-600 mb-8">
            Kết nối dữ liệu đang bận. Vai trò của bạn không bị thay đổi; vui lòng thử lại sau ít phút.
          </p>
          <button
            type="button"
            onClick={() => setAdminAccessState('idle')}
            className="flex items-center justify-center gap-2 w-full py-3 bg-[#a1001f] text-white rounded-lg font-bold hover:bg-[#c41230] transition-colors shadow-md"
          >
            <RefreshCw className="h-4 w-4" /> Thử lại
          </button>
        </div>
      </div>
    )
  }

  const adminGateBlocking =
    requireAdmin &&
    pathname.startsWith('/admin') &&
    user &&
    adminAccessState !== 'allowed'

  if (adminGateBlocking) {
    return null
  }

  // GV: đang kiểm tra DB trước khi render /user (tránh nháy /checkdatasource)
  if (teacherMissingFromDatabase || teacherGateBlocking) {
    return <p role="status" className="p-6 text-sm text-gray-600">Đang kiểm tra hồ sơ giáo viên…</p>
  }

  // Fallback UI for unassigned admin roles
  if (noPermission || (requireAdmin && user && !checkHrefPermission(pathname, user))) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center animate-in fade-in zoom-in duration-300">
          <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <ShieldAlert className="h-10 w-10 text-red-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">
            Chưa được cấp quyền
          </h2>
          <p className="text-gray-600 mb-8">
            Tài khoản của bạn chưa được cấp quyền truy cập màn hình này.
            Vui lòng liên hệ quản trị viên để được hỗ trợ.
          </p>

          <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mb-8 text-left">
            <h3 className="text-sm font-bold text-blue-900 mb-2 flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              Hướng dẫn xử lý:
            </h3>
            <p className="text-sm text-blue-800 leading-relaxed">
              Vui lòng <strong>liên hệ HOTeaching</strong> để được cấp quyền
              truy cập vào các module tương ứng.
            </p>
          </div>

          <div className="space-y-3">
            <a
              href="mailto:hoteaching@mindx.edu.vn"
              className="flex items-center justify-center gap-2 w-full py-3 bg-[#a1001f] text-white rounded-lg font-bold hover:bg-[#c41230] transition-colors shadow-md"
            >
              <Mail className="h-4 w-4" /> Gửi mail hỗ trợ
            </a>
            <button
              onClick={() => router.replace('/user/thong-tin-giao-vien')}
              className="flex items-center justify-center gap-2 w-full py-3 border border-gray-300 text-gray-700 rounded-lg font-bold hover:bg-gray-50 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" /> Quay lại trang cá nhân
            </button>
          </div>

          <p className="mt-8 text-xs text-gray-400">
            Teaching Portal System (TPS) &bull; MindX Technology School
          </p>
        </div>
      </div>
    )
  }

  // Don't render if authentication checks fail
  if (requireAuth && !user) {
    return null
  }

  if (requireAdmin && user && pathname.startsWith('/admin')) {
    const isCheckingButHasAdmin = user.isAdmin && (adminAccessState === 'checking' || adminAccessState === 'idle')
    if (adminAccessState !== 'allowed' && !isCheckingButHasAdmin) {
      return null
    }
    /** Đã đồng bộ từ /api/check-admin; không tin bản ghi localStorage cũ. */
    if (adminAccessState === 'allowed' && !user.isAdmin) {
      return null
    }
  }

  return <>{children}</>
}
