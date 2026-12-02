import { ArrowLeft, BookOpen, ShieldAlert } from 'lucide-react'
import Link from 'next/link'

interface K12DocsAccessDeniedProps {
  title?: string
  description?: string
  fallbackHref?: string
  fallbackLabel?: string
}

export default function K12DocsAccessDenied({
  title = 'Chưa được cấp quyền truy cập',
  description = 'Tài khoản của bạn không có quyền xem tài liệu Quy trình, Quy định dành cho Leader/TE/TC. Nếu cần cấp quyền, vui lòng liên hệ quản trị viên hoặc HOTeaching.',
  fallbackHref = '/user/quy-trinh-quy-dinh',
  fallbackLabel = 'Xem Quy trình & Quy định Giáo viên',
}: K12DocsAccessDeniedProps) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-[#a1001f]">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">{description}</p>
        <div className="mt-6 space-y-2.5">
          <Link
            href={fallbackHref}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#a1001f] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8a001a]"
          >
            <BookOpen className="h-4 w-4" />
            {fallbackLabel}
          </Link>
          <Link
            href="/user/thong-tin-giao-vien"
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại trang cá nhân
          </Link>
        </div>
      </div>
    </div>
  )
}
