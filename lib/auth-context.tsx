'use client'

import { toast } from '@/lib/app-toast'
import { filterManagementPermissions } from '@/lib/admin-permission-routes'
import { authHeaders } from '@/lib/auth-headers'
import { isUnauthorizedStatus } from '@/lib/auth-error-handling'
import { logger } from '@/lib/logger'
import type { TeacherSyncState } from '@/lib/teacher-session-routing'
import { usePathname, useRouter } from 'next/navigation'
import { mutate as globalMutate } from 'swr'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from 'react'

interface User {
  email: string
  displayName: string
  role: 'teacher' | 'manager' | 'super_admin' | 'admin' | 'hr'
  localId: string
  isAdmin?: boolean
  isAppUser?: boolean
  permissions?: string[]
  userRoles?: string[]
  canReviewCheckCong?: boolean
  assignedCenters?: Array<{
    id: number
    full_name: string
    short_code: string | null
    email?: string
  }>
  teacherSync?: TeacherSyncState
}

interface AuthContextType {
  user: User | null
  token: string | null
  isLoading: boolean
  logout: (redirectPath?: string) => Promise<void>
  updateUser: (user: User, token: string) => void
  refreshPermissions: () => Promise<void>
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  isLoading: true,
  logout: async () => {},
  updateUser: () => {},
  refreshPermissions: async () => {},
})

export const useAuth = () => useContext(AuthContext)

function parseJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null

    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      '=',
    )
    const decoded = atob(padded)
    return JSON.parse(decoded) as Record<string, unknown>
  } catch {
    return null
  }
}

function isTokenExpired(token: string): boolean {
  const payload = parseJwtPayload(token)
  if (!payload) return true

  const exp = payload.exp
  if (typeof exp !== 'number') return true

  return Date.now() >= exp * 1000
}

function isStoredUserShapeValid(value: unknown): value is User {
  if (!value || typeof value !== 'object') return false
  const user = value as Record<string, unknown>

  return (
    typeof user.email === 'string' &&
    user.email.trim().length > 0 &&
    typeof user.displayName === 'string' &&
    typeof user.localId === 'string' &&
    typeof user.role === 'string'
  )
}

function sanitizeUserPermissions(user: User): User {
  return {
    ...user,
    permissions: filterManagementPermissions(user.permissions || []),
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const router = useRouter()
  const pathname = usePathname()
  const studentPortal = pathname === '/hoc-vien' || pathname?.startsWith('/hoc-vien/') ||
    (typeof window !== 'undefined' && window.location.hostname.startsWith('student.'))
  const publicTrainingSchedule = pathname?.startsWith('/public/lich-training') ?? false

  useEffect(() => {
    if (studentPortal || publicTrainingSchedule) {
      setIsLoading(false)
      return
    }
    let cancelled = false

    const bootstrapAuth = async () => {
      let cachedUser: User | null = null

    try {
      logger.info('Initializing auth context...')

      const storedUser = localStorage.getItem('user')

      localStorage.removeItem('token')
      localStorage.removeItem('refreshToken')

      if (storedUser) {
        try {
          const parsedUser = JSON.parse(storedUser)
          if (isStoredUserShapeValid(parsedUser)) {
            cachedUser = sanitizeUserPermissions(parsedUser)
            if (!cancelled) {
              setUser(cachedUser)
            }
            logger.success('Auth restored from localStorage user cache')
          } else {
            localStorage.removeItem('user')
          }
        } catch {
          localStorage.removeItem('user')
        }
      }

      const response = await fetch('/api/auth/me', { cache: 'no-store' })
      if (cancelled) return

      if (response.ok) {
        const data = await response.json()
        if (data?.success) {
          const nextUser: User = sanitizeUserPermissions({
            email: data.email ?? cachedUser?.email ?? '',
            displayName:
              cachedUser?.displayName ??
              (data.email ? String(data.email).split('@')[0] : '') ??
              data.email ??
              '',
            role: (data.role ?? cachedUser?.role ?? 'teacher') as User['role'],
            localId: cachedUser?.localId ?? data.email ?? '',
            isAdmin: Boolean(data.isAdmin ?? cachedUser?.isAdmin),
            isAppUser: Boolean(data.isAppUser ?? cachedUser?.isAppUser),
            permissions: Array.isArray(data.permissions)
              ? data.permissions
              : cachedUser?.permissions ?? [],
            userRoles: Array.isArray(data.userRoles)
              ? data.userRoles
              : cachedUser?.userRoles ?? [],
            canReviewCheckCong: Boolean(data.canReviewCheckCong),
            assignedCenters: Array.isArray(data.assignedCenters)
              ? data.assignedCenters
              : cachedUser?.assignedCenters ?? [],
            teacherSync:
              data.teacherSync &&
              typeof data.teacherSync.foundInDatabase === 'boolean' &&
              typeof data.teacherSync.dbUnavailable === 'boolean'
                ? {
                    foundInDatabase: data.teacherSync.foundInDatabase,
                    awaitingProfile: data.teacherSync.awaitingProfile === true,
                    dbUnavailable: data.teacherSync.dbUnavailable,
                  }
                : cachedUser?.teacherSync,
          })

          setUser(nextUser)
          localStorage.setItem('user', JSON.stringify(nextUser))
          logger.success('Auth restored from session cookie')
        } else {
          localStorage.removeItem('user')
          setUser(null)
          setToken(null)
          logger.info('Auth session verification failed')
        }
      } else if (isUnauthorizedStatus(response.status)) {
        localStorage.removeItem('user')
        setUser(null)
        setToken(null)
        logger.info('No active auth session')
      } else {
        // DB/network failure is temporary. Keep the last verified UI identity;
        // protected routes still verify permissions on the server.
        logger.error('Auth session verification temporarily unavailable', {
          status: response.status,
        })
      }
    } catch (error: any) {
      logger.error('Error initializing auth', { error: error.message })
      // Preserve cached identity on transient network errors. A real expired
      // session is handled by the explicit unauthorized branch above.
    } finally {
      if (!cancelled) {
        setIsLoading(false)
      }
    }
    }

    void bootstrapAuth()

    return () => {
      cancelled = true
    }
  }, [studentPortal, publicTrainingSchedule])

  const logout = useCallback(async (redirectPath = '/login') => {
    try {
      logger.info('Logging out user')

      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})

      localStorage.removeItem('user')
      localStorage.removeItem('token')
      localStorage.removeItem('refreshToken')
      setUser(null)
      setToken(null)
      await globalMutate(() => true, undefined, { revalidate: false })

      toast.success('Đăng xuất thành công!', { icon: '👋' })
      logger.success('User logged out successfully')

      router.replace(redirectPath)
    } catch (error: any) {
      logger.error('Error during logout', { error: error.message })
      toast.error('Có lỗi khi đăng xuất')
    }
  }, [router])

  const updateUser = useCallback((newUser: User, newToken: string) => {
    try {
      logger.info('Updating user in auth context')

      const safeUser = sanitizeUserPermissions(newUser)
      localStorage.setItem('user', JSON.stringify(safeUser))
      localStorage.removeItem('token')
      localStorage.removeItem('refreshToken')
      const previousEmail = user?.email?.trim().toLowerCase() || ''
      const nextEmail = safeUser.email?.trim().toLowerCase() || ''
      setUser(safeUser)
      setToken(newToken)
      if (previousEmail && nextEmail && previousEmail !== nextEmail) {
        void globalMutate(() => true, undefined, { revalidate: false })
      }

      logger.success('Auth context updated successfully')
    } catch (error: any) {
      logger.error('Error updating user', { error: error.message })
      toast.error('Có lỗi khi cập nhật thông tin')
    }
  }, [user?.email])

  const refreshPermissions = useCallback(async () => {
    if (!user) return

    try {
      const requestInit: RequestInit = token
        ? { headers: authHeaders(token) }
        : {}
      const response = await fetch('/api/check-admin', {
        ...requestInit,
      })
      const data = await response.json()

      if (data.success && data.permissions) {
        // Compare with current permissions to avoid unnecessary updates
        const currentPerms = JSON.stringify(
          [...(user.permissions || [])].sort(),
        )
        const newPerms = JSON.stringify([...data.permissions].sort())
        const currentRole = user.role
        const newRole = data.role
        const currentUserRoles = JSON.stringify(
          [...(user.userRoles || [])].sort(),
        )
        const nextUserRoles = JSON.stringify([...(data.userRoles || [])].sort())
        const nextAssignedCenters = Array.isArray(data.assignedCenters)
          ? data.assignedCenters
          : user.assignedCenters || []
        const currentCenters = JSON.stringify(user.assignedCenters || [])
        const nextCenters = JSON.stringify(nextAssignedCenters)

        if (
          currentPerms !== newPerms ||
          currentRole !== newRole ||
          user.isAdmin !== data.isAdmin ||
          currentUserRoles !== nextUserRoles ||
          user.canReviewCheckCong !== Boolean(data.canReviewCheckCong) ||
          currentCenters !== nextCenters
        ) {
          const updatedUser = {
            ...user,
            role: newRole,
            permissions: data.permissions,
            userRoles: data.userRoles || [],
            canReviewCheckCong: Boolean(data.canReviewCheckCong),
            assignedCenters: nextAssignedCenters,
            isAdmin: data.isAdmin,
          }

          setUser(updatedUser)
          localStorage.setItem('user', JSON.stringify(updatedUser))
          logger.success('Permissions refreshed successfully')
        }
      }
    } catch (error: any) {
      logger.error('Error refreshing permissions', { error: error.message })
    }
  }, [user, token])

  // Refresh role changes in open tabs, including revocations while the page is idle.
  useEffect(() => {
    if (!user) return
    // Mỗi tab mở đều poll → giữ nhịp thưa để chịu tải khi đông người dùng; focus bị throttle.
    let lastRefreshAt = Date.now()
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastRefreshAt < 60_000) return
      lastRefreshAt = now
      void refreshPermissions()
    }
    const interval = window.setInterval(refresh, 180_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
    }
  }, [user, refreshPermissions])

  const contextValue = useMemo(
    () => ({
      user,
      token,
      isLoading,
      logout,
      updateUser,
      refreshPermissions,
    }),
    [user, token, isLoading, logout, updateUser, refreshPermissions],
  )

  return (
    <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
  )
}
