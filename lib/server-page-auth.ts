import { cache } from 'react'
import { cookies } from 'next/headers'
import {
  resolveAppUserAccessForEmail,
  type AppUserAccess,
} from '@/lib/app-user-access'
import { withRequestCache } from '@/lib/request-cache'
import {
  TPS_SESSION_COOKIE,
  verifySessionCookieValue,
  type VerifiedEdgeSession,
} from '@/lib/session-cookie'

export type ServerPageSessionAccess =
  | {
      authenticated: false
      session: null
      access: null
      isCandidate: false
    }
  | {
      authenticated: true
      session: VerifiedEdgeSession
      access: AppUserAccess
      isCandidate: boolean
    }

function isCandidateSession(session: VerifiedEdgeSession): boolean {
  return (
    session.role === 'candidate' ||
    Boolean(session.candidateId) ||
    /^candidate-\d+@candidate\.local$/i.test(session.email.trim())
  )
}

/**
 * Authoritative per-request server session + live DB access resolver for Server Components.
 * Deduplicated within a React render pass via React.cache + AsyncLocalStorage.
 */
export const getServerSessionAccess = cache(
  async (): Promise<ServerPageSessionAccess> => {
    const cookieStore = await cookies()
    const raw = cookieStore.get(TPS_SESSION_COOKIE)?.value
    if (!raw) {
      return {
        authenticated: false,
        session: null,
        access: null,
        isCandidate: false,
      }
    }

    const session = await verifySessionCookieValue(raw)
    if (!session) {
      return {
        authenticated: false,
        session: null,
        access: null,
        isCandidate: false,
      }
    }

    if (isCandidateSession(session)) {
      return {
        authenticated: true,
        session,
        access: {
          found: false,
          email: session.email,
          role: 'candidate',
          isAdmin: false,
          permissions: [],
          userRoles: [],
          isAppUser: false,
          isActive: true,
          canReviewCheckCong: false,
          assignedCenters: [],
        },
        isCandidate: true,
      }
    }

    const access = await withRequestCache(() =>
      resolveAppUserAccessForEmail(session.email),
    )

    return {
      authenticated: true,
      session,
      access,
      isCandidate: false,
    }
  },
)
