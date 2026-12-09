'use client'

import { PageContainer } from '@/components/PageContainer'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { toast } from '@/lib/app-toast'
import { canReviewSalaryRequests, checkHrefPermission } from '@/lib/menu-permissions'
import { useQueryState } from '@/lib/use-query-state'
import { SALARY_REQUEST_TABS, type SalaryRequestType } from '@/lib/salary-request-tabs'
import { Check, Eye, Minus, Plus, Search, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'

type RequestType = SalaryRequestType
type Deal = {
  id: number
  deal_type: RequestType
  submitter_email: string
  submitter_name: string
  manager_email?: string | null
  manager_name?: string | null
  request_area?: string | null
  assigned_tegl_email?: string | null
  teacher_name: string
  teacher_codename?: string | null
  teacher_email?: string | null
  class_code?: string | null
  bonus_amount?: number | null
  bonus_reason?: string | null
  deal_salary_amount?: number | null
  teacher_experience?: string | null
  teacher_certificates?: string | null
  status: string
  tegl_name?: string | null
  tegl_note?: string | null
  tegl_decided_at?: string | null
  tegl_plus_name?: string | null
  tegl_plus_note?: string | null
  tegl_plus_decided_at?: string | null
  admin_name?: string | null
  admin_note?: string | null
  created_at: string
}
const tabs = SALARY_REQUEST_TABS
const date = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN') : '—'
const money = (value?: number | null) => value == null ? '—' : value.toLocaleString('vi-VN') + 'đ'
const typeLabel = (type: RequestType) => tabs.find((tab) => tab.value === type)?.label || type
const isTeglApproved = (status: string) => ['tegl_approved', 'admin_approved', 'admin_rejected', 'tegl_plus_approved', 'tegl_plus_rejected'].includes(status)

function ReviewMark({ state, label }: { state: 'approved' | 'rejected' | 'waiting'; label: string }) {
  if (state === 'approved') return <span title={label + ': đã duyệt'} aria-label={label + ': đã duyệt'} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-4 w-4" /></span>
  if (state === 'rejected') return <span title={label + ': từ chối'} aria-label={label + ': từ chối'} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-100 text-rose-700"><X className="h-4 w-4" /></span>
  return <span title={label + ': chưa duyệt'} aria-label={label + ': chưa duyệt'} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Minus className="h-4 w-4" /></span>
}
function reviewState(deal: Deal, stage: 'tegl' | 'tegl_plus'): 'approved' | 'rejected' | 'waiting' {
  if (stage === 'tegl') return deal.status === 'tegl_rejected' ? 'rejected' : isTeglApproved(deal.status) ? 'approved' : 'waiting'
  if (deal.status === 'tegl_plus_rejected') return 'rejected'
  if (deal.status === 'tegl_plus_approved') return 'approved'
  return 'waiting'
}
function statusLabel(deal: Deal) {
  switch (deal.status) {
    case 'pending': return 'Chờ TEGL'
    case 'tegl_approved': return deal.assigned_tegl_email ? 'Chờ TEGL+' : 'Chờ Admin (luồng cũ)'
    case 'tegl_rejected': return 'TEGL từ chối'
    case 'tegl_plus_approved': return 'Đã duyệt cuối'
    case 'tegl_plus_rejected': return 'TEGL+ từ chối'
    case 'admin_approved': return 'Đã duyệt (luồng cũ)'
    case 'admin_rejected': return 'Đã từ chối (luồng cũ)'
    default: return deal.status
  }
}
function Detail({ label, value }: { label: string; value?: string | number | null }) {
  return <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"><dt className="text-xs font-semibold text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium text-slate-900">{value == null || value === '' ? '—' : value}</dd></div>
}

export default function SalaryManagementPage() {
  const { user, token, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const [activeType, setActiveType] = useQueryState<RequestType>('type', 'salary_reduction', { values: ['salary_reduction', 'salary_deal', 'bonus'], history: 'push' })
  const [deals, setDeals] = useState<Deal[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useQueryState<string>('search', '')
  const [selected, setSelected] = useState<Deal | null>(null)
  const [note, setNote] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const roleCodes = new Set((user?.userRoles || []).map((code: string) => code.toUpperCase()))
  const canManage = checkHrefPermission('/admin/deal-luong', user)
  const canRegister = checkHrefPermission('/admin/tao-deal-luong', user)
  const isTrackingOnly = !canReviewSalaryRequests(user)

  const load = useCallback(async () => {
    if (authLoading || !user || !canManage) {
      if (!authLoading) setLoading(false)
      return
    }
    setLoading(true)
    try {
      const response = await fetch('/api/salary-deals', { cache: 'no-store', headers: authHeaders(token) })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không tải được phiếu')
      setDeals(Array.isArray(data.data) ? data.data : [])
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Không tải được phiếu')
      setDeals([])
    } finally { setLoading(false) }
  }, [authLoading, canManage, token, user])
  useEffect(() => { void load() }, [load])

  const visible = useMemo(() => deals.filter((deal) => {
    if (deal.deal_type !== activeType) return false
    const query = search.trim().toLocaleLowerCase('vi')
    if (!query) return true
    return [deal.teacher_name, deal.teacher_codename, deal.class_code, deal.manager_name, deal.submitter_name]
      .some((value) => value?.toLocaleLowerCase('vi').includes(query))
  }), [deals, activeType, search])
  const counts = useMemo(() => Object.fromEntries(tabs.map((tab) => [tab.value, deals.filter((deal) => deal.deal_type === tab.value).length])), [deals])
  const canReview = (deal: Deal) => !isTrackingOnly && (
    (deal.status === 'pending' && roleCodes.has('TEGL') &&
      (!deal.assigned_tegl_email || deal.assigned_tegl_email.toLowerCase() === user?.email?.toLowerCase())) ||
    (deal.status === 'tegl_approved' && !deal.assigned_tegl_email && user?.role === 'super_admin'))

  async function review(action: 'approve' | 'reject') {
    if (!selected) return
    if (action === 'reject' && !note.trim()) return toast.error('Vui lòng nhập lý do từ chối')
    setReviewing(true)
    try {
      const response = await fetch('/api/salary-deals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ id: selected.id, action, note }),
      })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không xử lý được phiếu')
      toast.success(data.message)
      setSelected(null)
      setNote('')
      await load()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Không xử lý được phiếu')
    } finally { setReviewing(false) }
  }

  if (user && !canManage) return <PageContainer title="Quản lý đăng ký lương & thưởng"><p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Bạn chưa được cấp quyền xem danh sách phiếu.</p></PageContainer>

  return (
    <PageContainer
      title="Quản lý đăng ký lương & thưởng"
      description={isTrackingOnly
        ? 'Theo dõi các phiếu bạn đã gửi hoặc đứng tên quản lý: TEGL, TEGL+ đã duyệt hay chưa.'
        : 'Theo dõi phiếu theo loại và xem quyết định của TEGL khu vực, TEGL+.'}
      headerActions={canRegister ? <Button onClick={() => router.push('/admin/tao-deal-luong')} className="gap-2"><Plus className="h-4 w-4" />Đăng ký mới</Button> : undefined}
    >
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div role="tablist" aria-label="Loại phiếu lương và thưởng" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-3 pt-3">
          {tabs.map((tab) => <button key={tab.value} type="button" role="tab" aria-selected={activeType === tab.value} onClick={() => setActiveType(tab.value)}
            className={'whitespace-nowrap rounded-t-lg border-b-2 px-4 py-3 text-sm font-semibold transition ' + (activeType === tab.value ? 'border-[#a1001f] bg-rose-50 text-[#a1001f]' : 'border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-900')}>
            {tab.label}<span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{counts[tab.value] || 0}</span>
          </button>)}
        </div>
        <div className="flex items-center justify-between gap-3 p-4">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input aria-label="Tìm phiếu" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm tên giáo viên, Mã LMS, mã lớp..." className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#a1001f] focus:ring-2 focus:ring-[#a1001f]/10" />
          </div>
          <p className="hidden whitespace-nowrap text-xs text-slate-500 sm:block">{visible.length} phiếu</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr><th className="px-4 py-3">Mã / thời gian</th><th className="px-4 py-3">Quản lý</th><th className="px-4 py-3">Giáo viên</th><th className="px-4 py-3">Nội dung</th><th className="px-4 py-3 text-center">TEGL duyệt</th><th className="px-4 py-3 text-center">TEGL+ duyệt</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3"><span className="sr-only">Thao tác</span></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500">Đang tải phiếu...</td></tr> :
              visible.length === 0 ? <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500">Chưa có phiếu {typeLabel(activeType)}.</td></tr> :
              visible.map((deal) => (
                <tr key={deal.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3"><p className="font-semibold text-slate-900">#{deal.id}</p><p className="mt-1 whitespace-nowrap text-xs text-slate-500">{date(deal.created_at)}</p></td>
                  <td className="px-4 py-3"><p className="font-medium text-slate-900">{deal.manager_name || deal.submitter_name}</p><p className="text-xs text-slate-500">{deal.request_area || '—'}</p></td>
                  <td className="px-4 py-3"><p className="font-medium text-slate-900">{deal.teacher_name}</p><p className="text-xs text-slate-500">{deal.teacher_codename || '—'}</p></td>
                  <td className="px-4 py-3"><p className="font-medium text-slate-800">{deal.deal_type === 'salary_reduction' ? 'Giảm 1 bậc rate' : money(deal.deal_type === 'bonus' ? deal.bonus_amount : deal.deal_salary_amount)}</p><p className="text-xs text-slate-500">{deal.class_code || '—'}</p></td>
                  <td className="px-4 py-3 text-center"><ReviewMark state={reviewState(deal, 'tegl')} label="TEGL" /></td>
                  <td className="px-4 py-3 text-center"><ReviewMark state={reviewState(deal, 'tegl_plus')} label="TEGL+" /></td>
                  <td className="px-4 py-3"><span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">{statusLabel(deal)}</span></td>
                  <td className="px-4 py-3"><Button type="button" variant="outline" onClick={() => { setSelected(deal); setNote('') }} className="gap-2"><Eye className="h-4 w-4" />{canReview(deal) ? 'Duyệt đơn' : 'Chi tiết'}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(selected)} onClose={() => { setSelected(null); setNote('') }} title={selected ? 'Chi tiết phiếu #' + selected.id : 'Chi tiết phiếu'} size="4xl">
        {selected && <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <span className="font-bold text-slate-900">{typeLabel(selected.deal_type)}</span>
            <span className="text-slate-400">·</span><span>{statusLabel(selected)}</span>
            <span className="ml-auto text-xs text-slate-500">{date(selected.created_at)}</span>
          </div>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Detail label="Quản lý được chọn" value={selected.manager_name || selected.submitter_name} />
            <Detail label="Người gửi phiếu" value={selected.submitter_name} />
            <Detail label="Cơ sở / khu vực" value={selected.request_area} />
            <Detail label="TEGL nhận phiếu" value={selected.assigned_tegl_email} />
            <Detail label="Giáo viên" value={selected.teacher_name} />
            <Detail label="Mã LMS" value={selected.teacher_codename} />
            <Detail label="Gmail MindX" value={selected.teacher_email} />
            {selected.deal_type !== 'salary_deal' && <Detail label="Mã lớp" value={selected.class_code} />}
            {selected.deal_type === 'salary_reduction' && <Detail label="Áp dụng" value="Giảm 1 bậc rate chuẩn" />}
            {selected.deal_type === 'salary_deal' && <>
              <Detail label="Mức deal đề xuất" value={money(selected.deal_salary_amount)} />
              <Detail label="Kinh nghiệm" value={selected.teacher_experience} />
              <Detail label="Chứng chỉ / bằng cấp" value={selected.teacher_certificates} />
            </>}
            {selected.deal_type === 'bonus' && <>
              <Detail label="Mức bonus đề xuất" value={money(selected.bonus_amount)} />
              <Detail label="Lý do xin Bonus" value={selected.bonus_reason} />
            </>}
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-4"><div className="flex items-center gap-2"><ReviewMark state={reviewState(selected, 'tegl')} label="TEGL" /><strong className="text-sm">TEGL khu vực</strong></div><p className="mt-2 text-xs text-slate-500">{selected.tegl_name || 'Chưa duyệt'} · {date(selected.tegl_decided_at)}</p>{selected.tegl_note && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{selected.tegl_note}</p>}</div>
            <div className="rounded-lg border border-slate-200 p-4"><div className="flex items-center gap-2"><ReviewMark state={reviewState(selected, 'tegl_plus')} label="TEGL+" /><strong className="text-sm">TEGL+ duyệt cuối</strong></div><p className="mt-2 text-xs text-slate-500">{selected.tegl_plus_name || 'Chưa duyệt'} · {date(selected.tegl_plus_decided_at)}</p>{selected.tegl_plus_note && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{selected.tegl_plus_note}</p>}</div>
          </div>
          {canReview(selected) && <div className="space-y-3 rounded-lg border border-[#a1001f]/20 bg-rose-50/40 p-4">
            <h3 className="text-sm font-bold text-slate-900">{selected.assigned_tegl_email ? 'TEGL duyệt đơn' : selected.status === 'tegl_approved' ? 'Duyệt cuối theo luồng cũ' : 'TEGL duyệt đơn'}</h3>
            <p className="text-xs text-slate-600">{selected.assigned_tegl_email ? 'Kiểm tra thông tin phiếu trước khi chuyển đến TEGL+.' : 'Kiểm tra thông tin phiếu theo quy trình trước đây.'}</p>
            <label className="block text-sm font-semibold text-slate-700">Ghi chú / lý do từ chối
              <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#a1001f] focus:ring-2 focus:ring-[#a1001f]/10" placeholder="Bắt buộc khi từ chối" />
            </label>
            <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={reviewing} onClick={() => review('reject')} className="gap-2 text-rose-700"><X className="h-4 w-4" />Từ chối</Button><Button type="button" disabled={reviewing} onClick={() => review('approve')} className="gap-2"><Check className="h-4 w-4" />{reviewing ? 'Đang xử lý...' : selected.status === 'tegl_approved' ? 'Duyệt theo luồng cũ' : 'Duyệt và chuyển TEGL+'}</Button></div>
          </div>}
        </div>}
      </Modal>
    </PageContainer>
  )
}
