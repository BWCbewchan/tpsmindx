export const LECTURE_REVIEW_TABS = [
  {
    id: 'register',
    label: 'Đăng ký',
    href: '/admin/dang-ky-duyet-giang',
  },
  {
    id: 'applications',
    label: 'Phiếu duyệt giảng',
    href: '/admin/quan-ly-dang-ky-duyet-giang',
  },
] as const

export type LectureReviewTabId = (typeof LECTURE_REVIEW_TABS)[number]['id']

export function isLectureReviewPath(pathname?: string | null): boolean {
  if (!pathname) return false
  const normalized = pathname.split(/[?#]/)[0].replace(/\/+$/, '')
  return LECTURE_REVIEW_TABS.some(
    (tab) => normalized === tab.href || normalized.startsWith(`${tab.href}/`),
  )
}
