import K12DocsAccessDenied from '@/components/k12-docs/K12DocsAccessDenied'
import K12DocsClient from '@/components/k12-docs/K12DocsClient'
import { buildLoginRedirectPath } from '@/lib/auth-redirect'
import { loadK12LeaderDocs } from '@/lib/k12-leader-docs'
import {
  canAccessK12LeaderDocs,
  K12_LEADER_USER_PATH,
} from '@/lib/menu-permissions'
import { getServerSessionAccess } from '@/lib/server-page-auth'
import { redirect } from 'next/navigation'

interface PageProps {
  searchParams: Promise<{ doc?: string | string[] }>
}

export default async function UserQuyTrinhQuyDinhLeaderPage({
  searchParams,
}: PageProps) {
  const sessionAccess = await getServerSessionAccess()
  if (!sessionAccess.authenticated) {
    redirect(buildLoginRedirectPath(K12_LEADER_USER_PATH, 'http://localhost'))
  }
  if (sessionAccess.isCandidate) {
    redirect('/candidate-portal')
  }
  if (
    !sessionAccess.access.isActive ||
    !canAccessK12LeaderDocs(sessionAccess.access)
  ) {
    return <K12DocsAccessDenied />
  }

  const params = await searchParams
  const docs = await loadK12LeaderDocs({ includeDraft: false })
  const rawDoc = params.doc
  const selectedSlug = Array.isArray(rawDoc)
    ? rawDoc[0]
    : rawDoc || docs.defaultSlug

  return (
    <K12DocsClient
      basePath={K12_LEADER_USER_PATH}
      pageTitle="Quy Trình, Quy Định K12 Teaching - Leader/TE/TC"
      tree={docs.tree}
      documents={docs.documents}
      selectedSlug={selectedSlug}
      defaultSlug={docs.defaultSlug}
    />
  )
}
