'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  Share2,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal'
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select'
import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'
import type { GenType } from '@/lib/hr-gen-utils'

type PublicLinkInfo = {
  token: string
  isActive: boolean
  path: string
  url: string
  updatedAt: string | null
}

type ExportGenItem = {
  id: number
  rawName: string
  label: string
  type: GenType
  number: number | null
  candidateCount: number
  sessionCount: number
  firstSessionDate: string | null
  publicLink: PublicLinkInfo | null
}

type RegionTab = 'ALL' | 'HCM' | 'HN' | 'TINH' | 'GEN'

const REGION_TABS: Array<{ value: RegionTab; label: string }> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'HCM', label: 'HCM' },
  { value: 'HN', label: 'HN' },
  { value: 'TINH', label: 'Tỉnh' },
  { value: 'GEN', label: 'GEN cũ' },
]

interface ExportTrainingScheduleModalProps {
  open: boolean
  token: string | null
  initialGenId?: number | null
  onClose: () => void
}

export default function ExportTrainingScheduleModal({
  open,
  token,
  initialGenId,
  onClose,
}: ExportTrainingScheduleModalProps) {
  const [gens, setGens] = useState<ExportGenItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [regionTab, setRegionTab] = useState<RegionTab>('ALL')
  const [selectedGenId, setSelectedGenId] = useState<string>('')
  const [busyAction, setBusyAction] = useState<'create' | 'rotate' | 'toggle' | null>(null)
  const [copied, setCopied] = useState(false)

  const loadGens = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const res = await fetch('/api/hr/training-schedules/public-link', {
        headers: authHeaders(token),
        cache: 'no-store',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách GEN.')
      const list = Array.isArray(data.gens) ? (data.gens as ExportGenItem[]) : []
      setGens(list)

      if (initialGenId && list.some(item => item.id === initialGenId)) {
        const matched = list.find(item => item.id === initialGenId)!
        setSelectedGenId(String(matched.id))
        setRegionTab(matched.type)
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Không thể tải danh sách GEN.')
    } finally {
      setLoading(false)
    }
  }, [token, initialGenId])

  useEffect(() => {
    if (!open) return
    setCopied(false)
    void loadGens()
  }, [open, loadGens])

  const countsByTab = useMemo(() => {
    const counts: Record<RegionTab, number> = { ALL: gens.length, HCM: 0, HN: 0, TINH: 0, GEN: 0 }
    for (const item of gens) {
      counts[item.type] = (counts[item.type] ?? 0) + 1
    }
    return counts
  }, [gens])

  const filteredGens = useMemo(() => {
    const source = regionTab === 'ALL' ? gens : gens.filter(item => item.type === regionTab)
    return [...source].sort((a, b) => {
      // Prioritize GENs that have schedules or candidates, then newest number/label first.
      const aActivity = (a.sessionCount > 0 ? 2 : 0) + (a.candidateCount > 0 ? 1 : 0)
      const bActivity = (b.sessionCount > 0 ? 2 : 0) + (b.candidateCount > 0 ? 1 : 0)
      if (aActivity !== bActivity) return bActivity - aActivity
      return b.label.localeCompare(a.label, 'vi', { numeric: true })
    })
  }, [gens, regionTab])

  const genOptions = useMemo<SearchableSelectOption[]>(() => {
    const labelCounts = new Map<string, number>()
    for (const item of filteredGens) {
      labelCounts.set(item.label, (labelCounts.get(item.label) ?? 0) + 1)
    }
    return filteredGens.map(item => {
      const parts = [`${item.candidateCount} UV`, `${item.sessionCount} buổi`]
      if (item.publicLink?.isActive) parts.push('Đã có link')
      if ((labelCounts.get(item.label) ?? 0) > 1) parts.push(`Mã: ${item.rawName}`)
      return {
        value: String(item.id),
        label: item.label,
        subtext: parts.join(' · '),
        searchText: `${item.label} ${item.rawName} ${item.type}`,
      }
    })
  }, [filteredGens])

  const selectedGen = useMemo(
    () => gens.find(item => String(item.id) === selectedGenId) ?? null,
    [gens, selectedGenId],
  )

  const handleTabChange = (nextTab: RegionTab) => {
    setRegionTab(nextTab)
    setCopied(false)
    if (selectedGen && nextTab !== 'ALL' && selectedGen.type !== nextTab) {
      setSelectedGenId('')
    }
  }

  const runLinkAction = async (action: 'create' | 'rotate' | 'disable' | 'enable') => {
    if (!selectedGen || busyAction) return
    setBusyAction(action === 'disable' || action === 'enable' ? 'toggle' : action)
    setCopied(false)
    try {
      const res = await fetch('/api/hr/training-schedules/public-link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({ genId: selectedGen.id, action }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Không thể xử lý link công khai.')
      const updatedLink = data.link as PublicLinkInfo
      setGens(prev =>
        prev.map(item => (item.id === selectedGen.id ? { ...item, publicLink: updatedLink } : item)),
      )
      if (action === 'create') toast.success(`Đã xuất link lịch training cho ${selectedGen.label}.`)
      else if (action === 'rotate') toast.success('Đã tạo link mới. Link cũ không còn hiệu lực.')
      else if (action === 'disable') toast.success('Đã tắt quyền truy cập link công khai.')
      else toast.success('Đã bật lại link công khai.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi không xác định')
    } finally {
      setBusyAction(null)
    }
  }

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      toast.success('Đã sao chép đường link công khai.')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Không thể sao chép đường link.')
    }
  }

  if (!open) return null

  const activeLink = selectedGen?.publicLink ?? null

  return (
    <Modal open={open} onClose={() => { if (!busyAction) onClose() }} size="2xl">
      <ModalHeader>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#a1001f]/10 text-[#a1001f]">
            <Share2 className="h-5 w-5" />
          </span>
          <div>
            <ModalTitle>Xuất lịch training công khai</ModalTitle>
            <p className="mt-0.5 text-xs text-gray-500">
              Chọn đúng GEN (HCM / HN / Tỉnh) để tạo link công khai chỉ hiển thị dữ liệu của GEN đó.
            </p>
          </div>
        </div>
        <ModalClose onClick={() => { if (!busyAction) onClose() }} />
      </ModalHeader>

      <ModalBody className="space-y-3.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#a1001f]" />
            Đang tải danh sách GEN...
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => void loadGens()}
              className="mt-2 font-bold underline"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <>
            {/* Khu vực filter tabs */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                1. Chọn nhóm khu vực GEN
              </label>
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-gray-200 bg-gray-50 p-1">
                {REGION_TABS.map(tab => {
                  const count = countsByTab[tab.value]
                  const active = regionTab === tab.value
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => handleTabChange(tab.value)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-[#a1001f] text-white shadow-sm'
                          : 'text-gray-600 hover:bg-white hover:text-gray-900'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                          active ? 'bg-white/20 text-white' : 'bg-gray-200/80 text-gray-600'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* GEN dropdown */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                2. Chọn GEN cần xuất link
              </label>
              <SearchableSelect
                value={selectedGenId}
                onChange={val => {
                  setSelectedGenId(val)
                  setCopied(false)
                }}
                options={genOptions}
                placeholder={
                  filteredGens.length > 0
                    ? `Chọn GEN (${regionTab === 'ALL' ? 'HCM / HN / Tỉnh / GEN' : regionTab})...`
                    : 'Chưa có GEN nào thuộc nhóm này'
                }
                searchPlaceholder="Tìm số GEN (VD: HCM 255, HN 12, Tỉnh 22)..."
                emptyText="Không tìm thấy GEN phù hợp"
                disabled={Boolean(busyAction) || filteredGens.length === 0}
                ariaLabel="Chọn GEN cần xuất lịch training"
              />
            </div>

            {/* Selected GEN preview + export action */}
            {selectedGen && (
              <div className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">GEN đã chọn</p>
                    <h3 className="text-base font-black text-gray-900">{selectedGen.label}</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-blue-700">
                      <Calendar className="h-3.5 w-3.5" />
                      {selectedGen.sessionCount} buổi training
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                      <Users className="h-3.5 w-3.5" />
                      {selectedGen.candidateCount} ứng viên
                    </span>
                  </div>
                </div>

                {selectedGen.sessionCount === 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      GEN này chưa xếp buổi lịch training nào. Bạn vẫn có thể tạo link trước — khi xếp lịch ở tab{' '}
                      <strong>Xếp lịch training</strong>, trang công khai sẽ tự động cập nhật.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-3">
                  <div className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
                    <p className="font-bold text-gray-900">1. Lịch training</p>
                    <p className="text-gray-500">Lịch tháng, địa điểm, Maps/Meet</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
                    <p className="font-bold text-gray-900">2. Thông tin leader</p>
                    <p className="text-gray-500">Danh bạ TEGL, Leader, TC, TE</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
                    <p className="font-bold text-gray-900">3. Thông tin ứng viên</p>
                    <p className="text-gray-500">Chỉ ứng viên thuộc {selectedGen.label}</p>
                  </div>
                </div>

                {activeLink ? (
                  <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        <ShieldCheck className={`h-4 w-4 ${activeLink.isActive ? 'text-emerald-600' : 'text-gray-400'}`} />
                        {activeLink.isActive ? 'Link công khai đang hoạt động' : 'Link công khai đang tạm tắt'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void runLinkAction('rotate')}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-[#a1001f] disabled:opacity-50"
                          title="Đổi sang link mới và vô hiệu hóa link cũ"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'rotate' ? 'animate-spin' : ''}`} />
                          Tạo link mới
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void runLinkAction(activeLink.isActive ? 'disable' : 'enable')}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-[#a1001f] disabled:opacity-50"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {activeLink.isActive ? 'Tạm tắt' : 'Bật lại'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        readOnly
                        value={activeLink.url}
                        onFocus={e => e.currentTarget.select()}
                        aria-label="Đường link công khai lịch training"
                        className="h-10 min-w-0 flex-1 rounded-xl border border-gray-200 bg-gray-50 px-3 font-mono text-xs text-gray-800 outline-none"
                      />
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(activeLink.url)}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#a1001f] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#87001a]"
                        >
                          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                          {copied ? 'Đã copy' : 'Sao chép'}
                        </button>
                        {activeLink.isActive && (
                          <a
                            href={activeLink.path}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3.5 text-xs font-bold text-gray-700 transition hover:bg-gray-50"
                          >
                            <ExternalLink className="h-4 w-4" />
                            Mở trang
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void runLinkAction('create')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#a1001f] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#87001a] disabled:opacity-60"
                  >
                    {busyAction === 'create' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Tạo link công khai cho {selectedGen.label}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          onClick={onClose}
          disabled={Boolean(busyAction)}
          className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
        >
          Đóng
        </button>
      </ModalFooter>
    </Modal>
  )
}
