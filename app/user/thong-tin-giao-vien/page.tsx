'use client'

import TeacherInformationPage from '../thongtingv/page'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { ArrowRight, BookOpenCheck } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'

export default function TeacherInformationWithOnboarding() {
  const { token } = useAuth()
  const [isTA, setIsTA] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/user/onboarding-ta-priority', { headers: authHeaders(token) })
      .then((response) => response.json())
      .then((data) => { if (active && data.success) setIsTA(Boolean(data.isTA)) })
      .catch(() => undefined)
    return () => { active = false }
  }, [token])

  return <>
    {isTA && <section className="mx-4 mt-5 max-w-7xl rounded-xl border border-[#a1001f]/25 bg-[#fff7f8] p-5 shadow-sm sm:mx-auto sm:p-6" aria-label="Ưu tiên đào tạo đầu vào">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3"><BookOpenCheck className="mt-1 h-6 w-6 shrink-0 text-[#a1001f]" /><div><p className="text-xs font-bold uppercase tracking-wide text-[#a1001f]">Ưu tiên cho TA</p><h2 className="mt-1 text-lg font-bold text-slate-950">Hoàn thành Đào tạo đầu vào</h2><p className="mt-1 text-sm text-slate-600">Xem 4 video lesson, sau đó làm bài kiểm tra lý thuyết 60 phút.</p></div></div>
        <Link href="/user/dao-tao-dau-vao" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#a1001f] px-4 py-2 text-sm font-bold text-white hover:bg-[#820019]">Vào Đào tạo đầu vào <ArrowRight className="h-4 w-4" /></Link>
      </div>
    </section>}
    <TeacherInformationPage />
  </>
}
