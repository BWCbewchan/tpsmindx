import K12DocsAccessDenied from '@/components/k12-docs/K12DocsAccessDenied'
import { buildLoginRedirectPath } from '@/lib/auth-redirect'
import {
  canAccessK12LeaderDocs,
  checkHrefPermission,
  K12_LEADER_ADMIN_PATH,
} from '@/lib/menu-permissions'
import { getServerSessionAccess } from '@/lib/server-page-auth'
import { redirect } from 'next/navigation'

interface PageProps {
  searchParams: Promise<{ doc?: string | string[] }>
}

export default async function UserQuyTrinhQuyDinhLeaderPage({
  searchParams,
}: PageProps) {
  const params = await searchParams
  const rawDoc = params.doc
  const docParam = Array.isArray(rawDoc) ? rawDoc[0] : rawDoc
  const targetAdminPath = docParam
    ? `${K12_LEADER_ADMIN_PATH}?doc=${encodeURIComponent(docParam)}`
    : K12_LEADER_ADMIN_PATH

  const sessionAccess = await getServerSessionAccess()
  if (!sessionAccess.authenticated) {
    redirect(buildLoginRedirectPath(targetAdminPath, 'http://localhost'))
  }
  if (sessionAccess.isCandidate) {
    redirect('/candidate-portal')
  }

  if (
    sessionAccess.access.isActive &&
    sessionAccess.access.isAdmin &&
    canAccessK12LeaderDocs(sessionAccess.access) &&
    checkHrefPermission(K12_LEADER_ADMIN_PATH, sessionAccess.access)
  ) {
    redirect(targetAdminPath)
  }

  return <K12DocsAccessDenied />
}
