import type { Metadata } from 'next'
import { CalendarX2 } from 'lucide-react'
import { loadPublicTrainingScheduleByToken } from '@/lib/hr-public-training-schedule'
import PublicTrainingScheduleView from './PublicTrainingScheduleView'

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ token: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params
  const data = await loadPublicTrainingScheduleByToken(token)
  return {
    title: data ? `Lịch training ${data.gen.label} | MindX X-Teacher` : 'Liên kết lịch training | MindX',
    description: data
      ? `Lịch training chính thức, thông tin Leader/TE và danh sách ứng viên ${data.gen.label}`
      : 'Trang thông tin lịch training MindX',
    robots: {
      index: false,
      follow: false,
    },
  }
}

export default async function PublicTrainingSchedulePage({ params }: PageProps) {
  const { token } = await params
  const data = await loadPublicTrainingScheduleByToken(token)

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf9f7] px-4 py-16">
        <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#a1001f]/10 text-[#a1001f]">
            <CalendarX2 className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-black text-stone-900">Liên kết không tồn tại hoặc đã tắt</h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-500">
            Đường link lịch training này không hợp lệ, đã hết hiệu lực hoặc vừa được HR đổi sang đường link mới. Vui lòng liên hệ bộ phận Tuyển dụng MindX để nhận link cập nhật.
          </p>
        </div>
      </main>
    )
  }

  return <PublicTrainingScheduleView data={data} />
}
