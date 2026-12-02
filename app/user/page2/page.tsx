import K12DocsAccessDenied from '@/components/k12-docs/K12DocsAccessDenied'
import K12DocsClient from '@/components/k12-docs/K12DocsClient'
import { buildLoginRedirectPath } from '@/lib/auth-redirect'
import { checkTeacherExistsByEmailDetailed } from '@/lib/db-helpers'
import { loadK12Docs } from '@/lib/k12-docs'
import { getServerSessionAccess } from '@/lib/server-page-auth'
import { redirect } from 'next/navigation'

interface PageProps {
  searchParams: Promise<{ doc?: string | string[] }>
}

export default async function UserPage2({ searchParams }: PageProps) {
  const sessionAccess = await getServerSessionAccess()
  if (!sessionAccess.authenticated) {
    redirect(buildLoginRedirectPath('/user/quy-trinh-quy-dinh', 'http://localhost'))
  }
  if (sessionAccess.isCandidate) {
    redirect('/candidate-portal')
  }
  if (!sessionAccess.access.isActive) {
    return (
      <K12DocsAccessDenied
        title="Tài khoản đã bị vô hiệu hóa"
        description="Tài khoản của bạn hiện không hoạt động. Vui lòng liên hệ quản trị viên để được hỗ trợ."
        fallbackHref="/login"
        fallbackLabel="Quay lại trang đăng nhập"
      />
    )
  }

  if (sessionAccess.access.role === 'teacher' && !sessionAccess.access.isAdmin) {
    const teacherCheck = await checkTeacherExistsByEmailDetailed(
      sessionAccess.session.email,
    )
    if (!teacherCheck.exists && !teacherCheck.dbUnavailable) {
      redirect('/checkdatasource?next=%2Fuser%2Fquy-trinh-quy-dinh')
    }
  }

  const params = await searchParams
  const docs = await loadK12Docs()
  const rawDoc = params.doc
  const selectedSlug = Array.isArray(rawDoc)
    ? rawDoc[0]
    : rawDoc || docs.defaultSlug

  return (
    <K12DocsClient
      basePath="/user/quy-trinh-quy-dinh"
      pageTitle="Quy Trình, Quy Định K12 Teaching"
      tree={docs.tree}
      documents={docs.documents}
      selectedSlug={selectedSlug}
      defaultSlug={docs.defaultSlug}
    />
  )
}
