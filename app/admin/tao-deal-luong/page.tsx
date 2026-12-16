'use client'

import { PageContainer } from '@/components/PageContainer'
import { SearchableSelect, type SearchableSelectOption } from '@/components/lecture-review/SearchableSelect'
import { Button } from '@/components/ui/button'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { toast } from '@/lib/app-toast'
import { checkHrefPermission } from '@/lib/menu-permissions'
import { SALARY_RANK_TABLE } from '@/lib/salary-rank-table'
import { ArrowRight, CheckCircle2, Info, Loader2, Mail, Search, Send, UserRound } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'

type RequestType = '' | 'salary_reduction' | 'salary_deal' | 'bonus'
type Leader = { email: string; full_name: string; role_code: string; area: string | null }
type Teacher = { code: string; full_name: string; work_email: string; center_name?: string | null }
type TeacherSearch = { field: 'lms' | 'name'; query: string }
type FormValues = {
  teacher_name: string
  teacher_codename: string
  teacher_email: string
  class_code: string
  deal_salary_amount: string
  teacher_experience: string
  teacher_certificates: string
  bonus_amount: string
  bonus_reason: string
  payroll_month: string
}
const emptyForm: FormValues = {
  teacher_name: '', teacher_codename: '', teacher_email: '', class_code: '',
  deal_salary_amount: '', teacher_experience: '', teacher_certificates: '',
  bonus_amount: '', bonus_reason: '', payroll_month: '',
}
const fieldClass = 'h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-400 focus:border-[#b00020] focus:ring-4 focus:ring-[#b00020]/10'
const iconFieldClass = fieldClass.replace('px-4', 'pl-10 pr-10')
const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#b00020] focus:ring-4 focus:ring-[#b00020]/10'
const typeLabels: Record<Exclude<RequestType, ''>, string> = {
  salary_reduction: 'Hạ lương', salary_deal: 'Deal lương', bonus: 'Bonus',
}
const typeOptions: SearchableSelectOption[] = Object.entries(typeLabels).map(([value, label]) => ({ value, label }))
const money = (value: number) => `${value.toLocaleString('en-US')} đ`

function FieldLabel({ htmlFor, children, required = true }: { htmlFor?: string; children: ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 flex items-center gap-1 text-sm font-bold text-slate-800">
      {children}
      {required ? <span className="text-[#b00020]">*</span> : null}
    </label>
  )
}

function Notice({ tone, title, children }: { tone: 'amber' | 'sky' | 'emerald'; title: string; children: ReactNode }) {
  const tones = {
    amber: 'border-amber-300 bg-amber-50 text-amber-950',
    sky: 'border-sky-300 bg-sky-50 text-sky-950',
    emerald: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  }
  return (
    <div className={`mb-5 rounded-xl border px-5 py-4 ${tones[tone]}`}>
      <p className="flex items-center gap-2 text-base font-bold sm:text-lg"><Info className="h-5 w-5 shrink-0" /> {title}</p>
      <div className="mt-2.5 text-[15px] leading-7 sm:text-base [&_strong]:font-bold">{children}</div>
    </div>
  )
}

function SalaryRankTable() {
  return (
    <div className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-sm font-bold text-slate-900">Bảng bậc lương (rank) tham chiếu</p>
        <p className="mt-0.5 text-xs text-slate-600">Theo Quy định đánh giá lương. Hạ lương chỉ áp dụng xuống <strong className="font-bold text-slate-900">bậc liền kề</strong> trong bảng.</p>
      </div>
      <div className="max-h-96 overflow-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <thead className="sticky top-0 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-700 shadow-[0_1px_0_#e2e8f0]">
            <tr>
              <th className="border-r border-slate-200 px-4 py-3">Bậc</th>
              <th className="border-r border-slate-200 px-4 py-3">Mức lương giáo viên</th>
              <th className="border-r border-slate-200 px-4 py-3">Mức quản lý học viên</th>
              <th className="border-r border-slate-200 px-4 py-3">Mức lương trợ giảng (75%)</th>
              <th className="px-4 py-3">Mức quản lý học viên trợ giảng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {SALARY_RANK_TABLE.map((row) => (
              <tr key={row.rank} className="hover:bg-slate-50">
                <td className="border-r border-slate-200 px-4 py-2.5 font-bold text-slate-900">{row.rank}</td>
                <td className="border-r border-slate-200 px-4 py-2.5 text-slate-800">{money(row.teacherRate)}</td>
                <td className="border-r border-slate-200 px-4 py-2.5 text-slate-700">{row.studentLoad}</td>
                <td className="border-r border-slate-200 px-4 py-2.5 text-slate-800">{money(row.assistantRate)}</td>
                <td className="px-4 py-2.5 text-slate-700">{row.assistantStudentLoad}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function TeacherDropdown({ teachers, onSelect }: { teachers: Teacher[]; onSelect: (teacher: Teacher) => void }) {
  return (
    <div className="absolute left-0 right-0 top-full z-[70] mt-2 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_18px_50px_-18px_rgba(15,23,42,0.35)]">
      {teachers.map((teacher) => (
        <button
          key={teacher.code}
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(teacher)}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-50"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#b00020]/8 text-[#a3001d]"><UserRound className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-slate-900">{teacher.full_name}</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">{teacher.code}{teacher.center_name ? ` · ${teacher.center_name}` : ''}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export default function SalaryRegistrationPage() {
  const { user, token, isLoading: authLoading } = useAuth()
  const searchParams = useSearchParams()
  const [leaders, setLeaders] = useState<Leader[]>([])
  const [managerEmail, setManagerEmail] = useState('')
  const [requestType, setRequestType] = useState<RequestType>('')
  const [form, setForm] = useState<FormValues>(emptyForm)
  const [loading, setLoading] = useState(true)
  const [leaderLoadError, setLeaderLoadError] = useState('')
  const [leaderReload, setLeaderReload] = useState(0)
  const [saving, setSaving] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [teacherResults, setTeacherResults] = useState<Teacher[]>([])
  const [teacherSearch, setTeacherSearch] = useState<TeacherSearch | null>(null)
  const [dropdownField, setDropdownField] = useState<TeacherSearch['field'] | null>(null)
  const [teacherSearchError, setTeacherSearchError] = useState('')
  const [notFoundQuery, setNotFoundQuery] = useState('')
  const [submittedDeal, setSubmittedDeal] = useState<{ id: number; type: Exclude<RequestType, ''> } | null>(null)

  useEffect(() => {
    const type = searchParams.get('type')
    if (type === 'salary_reduction' || type === 'salary_deal' || type === 'bonus') setRequestType(type)
  }, [searchParams])

  useEffect(() => {
    if (authLoading) return
    const controller = new AbortController()
    setLoading(true)
    setLeaderLoadError('')
    fetch('/api/salary-deals/leaders', { cache: 'no-store', headers: authHeaders(token), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok || !data.success) throw new Error(data.error || 'Không tải được danh sách quản lý')
        if (!Array.isArray(data.leaders) || data.leaders.length === 0) {
          throw new Error('Chưa có quản lý phù hợp trong danh sách. Vui lòng tải lại hoặc liên hệ quản trị.')
        }
        return data.leaders as Leader[]
      })
      .then((items) => {
        if (controller.signal.aborted) return
        setLeaders(items)
        setManagerEmail((current) => items.some((item) => item.email === current)
          ? current
          : items.find((item) => item.email.toLowerCase() === user?.email?.trim().toLowerCase())?.email || '')
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setLeaderLoadError(cause instanceof Error ? cause.message : 'Không tải được danh sách quản lý')
          setLeaders([])
          setManagerEmail('')
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [authLoading, token, user?.email, leaderReload])

  const update = (key: keyof FormValues, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const canAccess = checkHrefPermission('/admin/tao-deal-luong', user)

  // Giống phiếu Đăng ký duyệt giảng: tìm theo Mã LMS hoặc họ tên; khớp chính xác Mã LMS thì tự điền.
  useEffect(() => {
    const query = teacherSearch?.query.trim() || ''
    if (authLoading || query.length < 2) {
      setTeacherResults([])
      setTeacherSearchError('')
      setNotFoundQuery('')
      setLookingUp(false)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setLookingUp(true)
      setTeacherSearchError('')
      fetch(`/api/salary-deals/teachers?q=${encodeURIComponent(query)}`, {
        cache: 'no-store', headers: authHeaders(token), signal: controller.signal,
      })
        .then(async (response) => {
          const data = await response.json()
          if (!response.ok || !data.success) throw new Error(data.error || 'Không thể tra cứu giáo viên')
          return data.teachers as Teacher[]
        })
        .then((teachers) => {
          if (controller.signal.aborted) return
          setTeacherResults(teachers)
          setNotFoundQuery(teachers.length ? '' : query)
          if (teacherSearch?.field === 'lms') {
            const exact = teachers.find((teacher) => teacher.code.toLowerCase() === query.toLowerCase())
            if (exact) {
              setForm((current) => current.teacher_codename.trim().toLowerCase() === query.toLowerCase()
                ? { ...current, teacher_codename: exact.code, teacher_name: exact.full_name, teacher_email: exact.work_email }
                : current)
            }
          }
        })
        .catch((cause) => {
          if (!controller.signal.aborted) {
            setTeacherResults([])
            setTeacherSearchError(cause instanceof Error ? cause.message : 'Không thể tra cứu giáo viên')
          }
        })
        .finally(() => { if (!controller.signal.aborted) setLookingUp(false) })
    }, 250)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [authLoading, teacherSearch, token])

  function selectTeacher(teacher: Teacher) {
    setForm((current) => ({ ...current, teacher_codename: teacher.code, teacher_name: teacher.full_name, teacher_email: teacher.work_email }))
    setTeacherSearch(null)
    setDropdownField(null)
    setTeacherResults([])
    setTeacherSearchError('')
    setNotFoundQuery('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!managerEmail) return toast.error(leaderLoadError || 'Vui lòng chọn tên quản lý')
    if (!requestType) return toast.error('Vui lòng chọn mục đăng ký')
    if (requestType === 'salary_deal' && !form.deal_salary_amount) return toast.error('Vui lòng chọn bậc và rate đề xuất')
    setSaving(true)
    try {
      const response = await fetch('/api/salary-deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({
          deal_type: requestType,
          manager_email: managerEmail,
          ...form,
          bonus_amount: form.bonus_amount ? Number(form.bonus_amount) : null,
          deal_salary_amount: form.deal_salary_amount ? Number(form.deal_salary_amount) : null,
        }),
      })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không gửi được phiếu')
      setSubmittedDeal({ id: data.data.id, type: requestType })
      setForm(emptyForm)
      setTeacherSearch(null)
      setDropdownField(null)
      setTeacherResults([])
      setRequestType('')
      toast.success('Phiếu đã được chuyển đến TEGL phụ trách cơ sở')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Không gửi được phiếu')
    } finally { setSaving(false) }
  }

  if (user && !canAccess) {
    return <PageContainer title="Đăng ký lương và thưởng"><p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Bạn chưa được cấp quyền đăng ký.</p></PageContainer>
  }

  const canTrack = checkHrefPermission('/admin/deal-luong', user)
  const dropdownFor = (field: TeacherSearch['field']) => dropdownField === field && teacherSearch?.field === field && teacherResults.length > 0
    ? <TeacherDropdown teachers={teacherResults} onSelect={selectTeacher} />
    : null
  const spinnerFor = (field: TeacherSearch['field']) => lookingUp && teacherSearch?.field === field
    ? <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#b00020]" />
    : null

  return (
    <PageContainer
      title="Đăng ký lương và thưởng"
      description="Gửi phiếu Hạ lương, Deal lương hoặc Bonus đến TEGL phụ trách cơ sở của giáo viên."
      headerActions={canTrack ? (
        <Link
          href="/admin/deal-luong"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#b00020]/20 bg-white px-4 text-sm font-bold text-[#a3001d] shadow-sm transition hover:border-[#b00020]/40 hover:bg-[#fff7f8]"
        >
          Quản lý đăng ký
          <ArrowRight className="h-4 w-4" />
        </Link>
      ) : undefined}
    >
      {submittedDeal && (
        <div role="status" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div><p className="font-semibold">Đã gửi phiếu #{submittedDeal.id}</p><p className="mt-1">TEGL phụ trách cơ sở của giáo viên sẽ nhận thông báo và xem chi tiết để xác nhận.</p></div>
          </div>
          {canTrack ? (
            <Link
              href={`/admin/deal-luong?type=${submittedDeal.type}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
            >
              Theo dõi trạng thái xác nhận
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
      )}
      <form onSubmit={submit} className="space-y-5">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#a1001f] text-sm font-bold text-white">01</span>
            <div><h2 className="text-base font-bold text-slate-900">Thông tin đăng ký</h2><p className="text-xs text-slate-500">Chọn người quản lý và loại phiếu cần gửi</p></div>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel>Tên quản lý</FieldLabel>
              <SearchableSelect
                value={managerEmail}
                onChange={setManagerEmail}
                options={leaders.map((leader) => ({ value: leader.email, label: leader.full_name }))}
                placeholder={loading ? 'Đang tải danh sách quản lý...' : 'Chọn Leader / TC / TE'}
                searchPlaceholder="Tìm theo tên quản lý..."
                disabled={loading || Boolean(leaderLoadError)}
              />
              {leaderLoadError ? (
                <div className="mt-2 flex items-center gap-2 text-xs text-rose-700" role="alert">
                  <span>{leaderLoadError}</span>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setLeaderReload((current) => current + 1)}>Tải lại</button>
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">Tự chọn theo tài khoản đang đăng nhập; có thể đổi sang quản lý khác.</p>
              )}
            </div>
            <div>
              <FieldLabel>Mục đăng ký</FieldLabel>
              <SearchableSelect
                value={requestType}
                onChange={(value) => { setRequestType(value as RequestType); setSubmittedDeal(null) }}
                options={typeOptions}
                placeholder="Chọn một mục"
                searchPlaceholder="Tìm mục đăng ký..."
              />
            </div>
          </div>
        </section>

        {requestType && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#a1001f] text-sm font-bold text-white">02</span>
              <div><h2 className="text-base font-bold text-slate-900">{typeLabels[requestType]}</h2><p className="text-xs text-slate-500">Điền thông tin giáo viên và nội dung đề xuất</p></div>
            </div>
            {requestType === 'salary_reduction' && (
              <>
                <Notice tone="amber" title="Lưu ý khi hạ lương">
                  <ul className="list-disc space-y-1 pl-6">
                    <li>Chỉ giảm <strong>đúng một bậc rate chuẩn liền kề</strong> cho lớp đăng ký, ví dụ <strong>T4 xuống T3</strong>; <strong>không giảm nhiều bậc</strong>.</li>
                    <li>Chỉ áp dụng khung <strong>rate chuẩn T0–T20</strong>; <strong>không xử lý mức lương deal lẻ</strong> như 80.000 hoặc 110.000 đồng.</li>
                    <li>Nhập <strong>mã lớp đúng theo LMS</strong> để xác định lớp áp dụng.</li>
                  </ul>
                </Notice>
                <SalaryRankTable />
              </>
            )}
            {requestType === 'salary_deal' && (
              <Notice tone="sky" title="Lưu ý khi deal lương">
                <p>Điền <strong>kinh nghiệm làm việc</strong> và <strong>mức lương đề xuất</strong>; nếu có chứng chỉ hoặc bằng cấp, đính kèm đường dẫn <strong>đã cấp quyền xem</strong>.</p>
              </Notice>
            )}
            {requestType === 'bonus' && (
              <Notice tone="emerald" title="Lưu ý khi xin Bonus">
                <ul className="list-disc space-y-1 pl-6">
                  <li>Điền thông tin <strong>chính xác và đầy đủ</strong>.</li>
                  <li>Phiếu <strong>sai, thiếu thông tin hoặc không đúng quy định</strong> sẽ <strong>không được ghi nhận, xử lý</strong>.</li>
                  <li>Kiểm tra <strong>mã lớp, mức thưởng và lý do</strong> trước khi gửi để tránh sai sót nhập liệu.</li>
                  <li>Hệ thống <strong>không chịu trách nhiệm</strong> với sai sót do nhập liệu không chính xác.</li>
                </ul>
              </Notice>
            )}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="relative">
                <FieldLabel htmlFor="salary-teacher-code">Mã LMS</FieldLabel>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="salary-teacher-code"
                    className={iconFieldClass}
                    value={form.teacher_codename}
                    onFocus={() => {
                      setDropdownField('lms')
                      if (form.teacher_codename) setTeacherSearch({ field: 'lms', query: form.teacher_codename })
                    }}
                    onBlur={() => setDropdownField((current) => current === 'lms' ? null : current)}
                    onChange={(event) => {
                      const value = event.target.value
                      setForm((current) => ({ ...current, teacher_codename: value, teacher_name: '', teacher_email: '' }))
                      setTeacherResults([])
                      setNotFoundQuery('')
                      setTeacherSearchError('')
                      setDropdownField('lms')
                      setTeacherSearch({ field: 'lms', query: value })
                    }}
                    placeholder="VD: daitk"
                    autoComplete="off"
                    required
                  />
                  {spinnerFor('lms')}
                </div>
                {dropdownFor('lms')}
                {teacherSearchError && teacherSearch?.field === 'lms' ? <p className="mt-1.5 text-xs text-rose-700" role="alert">{teacherSearchError}</p> : null}
                {!teacherSearchError && notFoundQuery && notFoundQuery === form.teacher_codename.trim() ? (
                  <p className="mt-1.5 text-xs text-amber-700">Không tìm thấy giáo viên với Mã LMS này. Kiểm tra lại hoặc điền thông tin thủ công.</p>
                ) : null}
              </div>
              <div className="relative">
                <FieldLabel htmlFor="salary-teacher-name">Họ và tên giáo viên</FieldLabel>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="salary-teacher-name"
                    className={iconFieldClass}
                    value={form.teacher_name}
                    onFocus={() => {
                      setDropdownField('name')
                      if (form.teacher_name) setTeacherSearch({ field: 'name', query: form.teacher_name })
                    }}
                    onBlur={() => setDropdownField((current) => current === 'name' ? null : current)}
                    onChange={(event) => {
                      const value = event.target.value
                      update('teacher_name', value)
                      setDropdownField('name')
                      setTeacherSearch(value ? { field: 'name', query: value } : null)
                      if (!value) setTeacherResults([])
                    }}
                    placeholder="Nhập họ tên để tìm giáo viên"
                    autoComplete="off"
                    required
                  />
                  {spinnerFor('name')}
                </div>
                {dropdownFor('name')}
              </div>
              <div>
                <FieldLabel htmlFor="salary-teacher-email">Gmail MindX</FieldLabel>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input id="salary-teacher-email" type="email" className={iconFieldClass} value={form.teacher_email} onChange={(event) => update('teacher_email', event.target.value)} placeholder="Tự điền theo Mã LMS" pattern=".+@mindx\.(net|com|edu)\.vn" required />
                </div>
              </div>
              {requestType !== 'salary_deal' && (
                <div>
                  <FieldLabel htmlFor="salary-payroll-month">Tháng công áp dụng</FieldLabel>
                  <input id="salary-payroll-month" type="month" className={fieldClass} value={form.payroll_month} onChange={(event) => update('payroll_month', event.target.value)} required />
                  <p className="mt-1.5 text-xs text-slate-500">Chỉ áp dụng cho lớp này trong tháng đã chọn. Bonus cộng theo từng buổi đã xác nhận.</p>
                </div>
              )}
              {requestType !== 'salary_deal' && (
                <div>
                  <FieldLabel htmlFor="salary-class-code">Mã lớp</FieldLabel>
                  <input id="salary-class-code" className={fieldClass} value={form.class_code} onChange={(event) => update('class_code', event.target.value)} placeholder="BH-C4K-GB41" required />
                </div>
              )}
              {requestType === 'salary_deal' && (
                <>
                  <div>
                    <FieldLabel>Bậc và rate đề xuất</FieldLabel>
                    <SearchableSelect value={form.deal_salary_amount} onChange={(value) => update('deal_salary_amount', value)} options={SALARY_RANK_TABLE.map((row) => ({ value: String(row.teacherRate), label: `${row.rank} · ${money(row.teacherRate)}/giờ` }))} placeholder="Chọn bậc rate chuẩn" searchPlaceholder="Tìm bậc hoặc mức tiền..." />
                    <p className="mt-1.5 text-xs text-slate-500">TEGL+ xác nhận sẽ cập nhật bậc và rate mới vào hồ sơ TPS.</p>
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel htmlFor="salary-experience">Kinh nghiệm làm việc của giáo viên</FieldLabel>
                    <textarea id="salary-experience" rows={4} className={textareaClass} value={form.teacher_experience} onChange={(event) => update('teacher_experience', event.target.value)} required />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel htmlFor="salary-certificates" required={false}>Chứng chỉ sư phạm và bằng cấp liên quan</FieldLabel>
                    <input id="salary-certificates" type="url" className={fieldClass} value={form.teacher_certificates} onChange={(event) => update('teacher_certificates', event.target.value)} placeholder="https://drive.google.com/..." />
                    <span className="mt-1.5 block text-xs text-slate-500">Nếu đính kèm, hãy cấp quyền xem đường dẫn cho người xác nhận.</span>
                  </div>
                </>
              )}
              {requestType === 'bonus' && (
                <>
                  <div>
                    <FieldLabel htmlFor="salary-bonus-amount">Bonus mỗi buổi đã xác nhận (VNĐ)</FieldLabel>
                    <input id="salary-bonus-amount" type="number" min="1" step="1" className={fieldClass} value={form.bonus_amount} onChange={(event) => update('bonus_amount', event.target.value)} placeholder="20000" required />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel htmlFor="salary-bonus-reason">Chi tiết lý do xin Bonus</FieldLabel>
                    <textarea id="salary-bonus-reason" rows={4} className={textareaClass} value={form.bonus_reason} onChange={(event) => update('bonus_reason', event.target.value)} required />
                  </div>
                </>
              )}
            </div>
            <div className="mt-6 flex flex-col items-start justify-between gap-4 border-t border-slate-100 pt-5 sm:flex-row sm:items-center">
              <p className="flex items-center gap-2 text-xs text-slate-500"><ArrowRight className="h-4 w-4" />Phiếu sẽ được chuyển đến TEGL phụ trách cơ sở của giáo viên sau khi gửi.</p>
              <Button type="submit" disabled={saving || lookingUp} className="gap-2"><Send className="h-4 w-4" />{saving ? 'Đang gửi...' : 'Gửi phiếu đăng ký'}</Button>
            </div>
          </section>
        )}
      </form>
    </PageContainer>
  )
}
