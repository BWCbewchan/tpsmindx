import K12DocsAccessDenied from '@/components/k12-docs/K12DocsAccessDenied'
import K12DocsClient from '@/components/k12-docs/K12DocsClient'
import { buildLoginRedirectPath } from '@/lib/auth-redirect'
import { loadK12Docs } from '@/lib/k12-docs'
import { checkHrefPermission } from '@/lib/menu-permissions'
import { getServerSessionAccess } from '@/lib/server-page-auth'
import { redirect } from 'next/navigation'

interface PageProps {
  searchParams: Promise<{ doc?: string | string[] }>
}

export default async function Page2({ searchParams }: PageProps) {
  const sessionAccess = await getServerSessionAccess()
  if (!sessionAccess.authenticated) {
    redirect(buildLoginRedirectPath('/admin/page2', 'http://localhost'))
  }
  if (sessionAccess.isCandidate) {
    redirect('/candidate-portal')
  }
  if (
    !sessionAccess.access.isActive ||
    !checkHrefPermission('/admin/page2', sessionAccess.access)
  ) {
    return (
      <K12DocsAccessDenied
        description="Tài khoản của bạn chưa được cấp quyền xem màn hình quản trị Quy trình, Quy định K12."
      />
    )
  }

  const params = await searchParams
  const docs = await loadK12Docs({ includeDraft: true })
  const rawDoc = params.doc
  const selectedSlug = Array.isArray(rawDoc)
    ? rawDoc[0]
    : rawDoc || docs.defaultSlug

  return (
    <K12DocsClient
      basePath="/admin/page2"
      pageTitle="Quy Trình, Quy Định K12 Teaching"
      tree={docs.tree}
      documents={docs.documents}
      selectedSlug={selectedSlug}
      defaultSlug={docs.defaultSlug}
    />
  )
}
