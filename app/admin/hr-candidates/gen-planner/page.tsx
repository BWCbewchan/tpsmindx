'use client'
import { useQueryState, isQueryUserEdit, resetQueryPage } from '@/lib/use-query-state'



import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from '@/lib/app-toast'
import { motion, AnimatePresence } from 'framer-motion'
import GenTrackingTab from '../components/GenTrackingTab'
import GenSchedulingTab from '../components/GenSchedulingTab'
import GenOverviewTab from '../components/GenOverviewTab'
import GenSidebar from '../components/GenSidebar'
import DeleteGenModal from '../components/DeleteGenModal'
import ExportTrainingScheduleModal from '../components/ExportTrainingScheduleModal'
import {
  ArrowLeft,
  ClipboardList,
  Loader2,
  Plus,
  RefreshCw,
  Share2,
  WandSparkles,
  LayoutGrid,
  Calendar,
  Eye,
  Menu,
  X,
} from 'lucide-react'

import { PageContainer } from '@/components/PageContainer'
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import {
  buildGenName,
  GEN_REGION_OPTIONS,
  formatDesiredCampusDisplay,
  formatGenDisplayLabel,
  getGenDedupeKey,
  hasHrOrSuperAdminRole,
  normalizeGenNumberInput,
  parseGenName,
  suggestNextGenNumber,
  type GenType,
} from '@/lib/hr-gen-utils'
import { HrCandidateRow, HrPagination, GenEntry } from '../types'

const PAGE_SIZE = 50

const emptyPagination: HrPagination = {
  page: 1,
  pageSize: PAGE_SIZE,
  total: 0,
  totalPages: 1,
}

type PlannerRegionFilter = 'all' | 'south' | 'north'

function sortGenEntries(a: GenEntry, b: GenEntry, order: 'asc' | 'desc') {
  const compareByCode = a.genCode.localeCompare(b.genCode, 'vi', {
    numeric: true,
  })
  if (compareByCode !== 0) {
    return order === 'desc' ? -compareByCode : compareByCode
  }
  return a.regionCode.localeCompare(b.regionCode, 'vi')
}

function normalizeGenCountKey(genName: string) {
  return getGenDedupeKey(genName)
}

type TrainingScheduleSummaryRow = {
  genId?: number | null
  gen?: string | null
  session?: number | null
  date?: string | null
  startTime?: string | null
  endTime?: string | null
}

function parseScheduleDateTime(dateValue?: string | null, timeValue?: string | null, fallbackTime = '18:30') {
  const datePart = typeof dateValue === 'string' ? dateValue.slice(0, 10) : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null

  const rawTime = typeof timeValue === 'string' ? timeValue.slice(0, 5) : ''
  const timePart = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : fallbackTime
  const parsed = new Date(`${datePart}T${timePart}:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function formatProgressDate(value: Date | null) {
  if (!value) return ''
  return value.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
}

function buildGenTrainingProgress(schedules: TrainingScheduleSummaryRow[]) {
  const sessions = schedules
    .map((schedule) => {
      const start = parseScheduleDateTime(schedule.date, schedule.startTime, '18:30')
      if (!start) return null
      const end = parseScheduleDateTime(schedule.date, schedule.endTime, '21:00') ?? new Date(start)
      if (end.getTime() <= start.getTime()) end.setDate(end.getDate() + 1)

      return {
        session: Number(schedule.session) || 1,
        start,
        end,
      }
    })
    .filter((item): item is { session: number; start: Date; end: Date } => Boolean(item))
    .sort((a, b) => a.start.getTime() - b.start.getTime())

  if (sessions.length === 0) {
    return {
      status: 'not_open' as const,
      label: 'Chưa mở',
      helper: 'Chưa có lịch buổi 1',
      sessionCount: 0,
      firstStartAt: null,
      lastEndAt: null,
    }
  }

  const firstSession =
    sessions
      .filter((session) => session.session === 1)
      .sort((a, b) => a.start.getTime() - b.start.getTime())[0] ?? sessions[0]
  const latestSession = sessions.reduce((latest, current) =>
    current.end.getTime() > latest.end.getTime() ? current : latest,
  )

  const now = new Date()
  if (now.getTime() < firstSession.start.getTime()) {
    return {
      status: 'not_open' as const,
      label: 'Chưa mở',
      helper: `Mở ${formatProgressDate(firstSession.start)}`,
      sessionCount: sessions.length,
      firstStartAt: firstSession.start.toISOString(),
      lastEndAt: latestSession.end.toISOString(),
    }
  }

  if (now.getTime() > latestSession.end.getTime()) {
    return {
      status: 'completed' as const,
      label: 'Đã hoàn thành',
      helper: `Xong ${formatProgressDate(latestSession.end)}`,
      sessionCount: sessions.length,
      firstStartAt: firstSession.start.toISOString(),
      lastEndAt: latestSession.end.toISOString(),
    }
  }

  return {
    status: 'in_progress' as const,
    label: 'Đang diễn ra',
    helper: `Đến ${formatProgressDate(latestSession.end)}`,
    sessionCount: sessions.length,
    firstStartAt: firstSession.start.toISOString(),
    lastEndAt: latestSession.end.toISOString(),
  }
}

function PlannerTableSkeletonRows() {
  return (
    <>
      {Array.from({ length: 8 }).map((_, index) => (
        <tr key={index} className="animate-pulse">
          <td className="px-4 py-3">
            <div className="h-4 w-4 rounded bg-gray-200" />
          </td>
          <td className="px-3 py-3">
            <div className="h-6 w-20 rounded-lg bg-gray-200" />
          </td>
          <td className="px-3 py-3">
            <div className="h-4 w-40 rounded bg-gray-200" />
            <div className="mt-2 h-3 w-56 rounded bg-gray-100" />
          </td>
          <td className="px-3 py-3">
            <div className="h-4 w-48 rounded bg-gray-100" />
          </td>
          <td className="px-3 py-3">
            <div className="h-4 w-36 rounded bg-gray-100" />
          </td>
          <td className="px-3 py-3">
            <div className="h-6 w-20 rounded-full bg-gray-100" />
          </td>
        </tr>
      ))}
    </>
  )
}

// --- Sub-component: Candidate hover popup cell ---
function CandidatePopupCell({
  row,
}: {
  row: HrCandidateRow
}) {
  const [visible, setVisible] = useState(false)
  const [popupPos, setPopupPos] = useState<{ top: number; left: number; openAbove: boolean } | null>(null)
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showPopup = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) {
      const estimatedHeight = 250
      const openAbove = window.innerHeight - rect.bottom < estimatedHeight && rect.top > estimatedHeight
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - 396)
      setPopupPos({
        top: openAbove ? rect.top - 8 : rect.bottom + 8,
        left,
        openAbove,
      })
    }
    setVisible(true)
  }

  const scheduleHide = () => {
    hideTimer.current = setTimeout(() => setVisible(false), 150)
  }

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    },
    [],
  )

  return (
    <div
      ref={triggerRef}
      className="relative max-w-[200px] cursor-pointer"
      onMouseEnter={showPopup}
      onMouseLeave={scheduleHide}
    >
      <p className="truncate text-sm font-semibold text-gray-900" title={row.full_name || 'Chưa có tên'}>
        {row.full_name || 'Chưa có tên'}
      </p>

      {/* Portal popup card so hovering never triggers table scrollbars */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {visible && popupPos && (
              <motion.div
                initial={{ opacity: 0, y: popupPos.openAbove ? 6 : -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: popupPos.openAbove ? 6 : -6 }}
                transition={{ duration: 0.15 }}
                style={{
                  position: 'fixed',
                  top: popupPos.top,
                  left: popupPos.left,
                  transform: popupPos.openAbove ? 'translateY(-100%)' : undefined,
                }}
                onMouseEnter={showPopup}
                onMouseLeave={scheduleHide}
                className="z-[1500] w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white p-3 shadow-2xl ring-1 ring-black/5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-bold text-gray-900">{row.full_name || 'Chưa có tên'}</p>
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    row.gen_name ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'
                  }`}>
                    {row.gen_name ? formatGenDisplayLabel(row.gen_name) : 'Chưa xếp GEN'}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Mã ứng viên</p>
                    <p className="mt-1 font-bold text-[#a1001f]">{row.candidate_code || 'Chưa có'}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Email</p>
                    <p className="mt-1 font-medium text-gray-800 break-all">{row.email || 'Không có'}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">SĐT</p>
                    <p className="mt-1 font-medium text-gray-800">{row.phone || 'Không có'}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Khu vực</p>
                    <p className="mt-1 font-medium text-gray-800">KV {row.region_code || 'N/A'}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Cơ sở</p>
                    <p className="mt-1 font-medium text-gray-800">{row.desired_campus || 'Không có'}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Trạng thái</p>
                    <p className="mt-1 font-medium text-gray-800">{row.status}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Nguồn</p>
                    <p className="mt-1 font-medium text-gray-800">{row.source === 'csv' ? 'CSV' : 'Thủ công'}</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  )
}
type ActiveTab = 'planner' | 'tracking' | 'scheduling' | 'overview'

export default function HrGenPlannerPage() {
  const { user, token } = useAuth()
  const canDeleteGen = hasHrOrSuperAdminRole(user)
  const searchParams = useSearchParams()

  const [activeTab, setActiveTab] = useQueryState<ActiveTab>('tab', 'planner', { values: ["planner","tracking","scheduling","overview"], history: 'push' })

  const [rows, setRows] = useState<HrCandidateRow[]>([])
  const [pagination, setPagination] = useState<HrPagination>(emptyPagination)
  const [regionTotalCandidates, setRegionTotalCandidates] = useState(0)
  const [regionAssignedCandidates, setRegionAssignedCandidates] = useState(0)
  const [regionUnassignedCandidates, setRegionUnassignedCandidates] =
    useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [searchInput, setSearchInput] = useQueryState<string>('search', '')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useQueryState<'all' | 'assigned' | 'unassigned'>('status', 'all', { values: ["all","assigned","unassigned"] })
  const [sourceGenFilter, setSourceGenFilter] = useQueryState<string>('gen', 'all')
  const [sourceGenRegionFilter, setSourceGenRegionFilter] = useQueryState<'all' | '1' | '2' | '3' | '4' | '5'>('sourceRegion', 'all', { values: ["all","1","2","3","4","5"] })
  const [regionFilter, setRegionFilter] = useQueryState<PlannerRegionFilter>('region', 'all', { values: ["all","south","north"] })
  const [page, setPage] = useQueryState<number>('page', 1)

  const [availableGenEntries, setAvailableGenEntries] = useState<GenEntry[]>([])
  const [targetGen, setTargetGen] = useState('')
  const [targetGenId, setTargetGenId] = useState<number | null>(null)
  const [newGenType, setNewGenType] = useState<GenType>('HCM')
  const [newGenNumber, setNewGenNumber] = useState('')
  const [isCreatingTargetGen, setIsCreatingTargetGen] = useState(false)
  const [deletingGen, setDeletingGen] = useState<GenEntry | null>(null)
  const [exportModalOpen, setExportModalOpen] = useState(false)

  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  const [activeGenKey, setActiveGenKey] = useQueryState<string>('activeGen', '')
  const [activeGenInfo, setActiveGenInfo] = useState<{
    genCode: string
    regionCode: string
  } | null>(null)

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [creatingGen, setCreatingGen] = useState(false)
  const [assigning, setAssigning] = useState(false)



  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim())
      void (isQueryUserEdit() && resetQueryPage(setPage))
      setSelectedKeys(new Set())
    }, 250)

    return () => clearTimeout(timer)
  }, [searchInput])

  const fetchBoardData = useCallback(
    async (forceRefresh = false) => {
      if (!user?.email) return

      if (forceRefresh) setRefreshing(true)
      else setLoading(true)

      try {
        const candidateParams = new URLSearchParams({
          page: String(page),
          pageSize: String(PAGE_SIZE),
          status: statusFilter,
        })

        if (search) candidateParams.set('search', search)
        if (sourceGenFilter !== 'all') candidateParams.set('gen', sourceGenFilter)
        if (regionFilter !== 'all') candidateParams.set('region', regionFilter)

        const genCountParams = new URLSearchParams({
          page: '1',
          pageSize: '1',
          status: statusFilter,
        })
        if (search) genCountParams.set('search', search)
        if (regionFilter !== 'all') genCountParams.set('region', regionFilter)

        const scheduleParams = new URLSearchParams()
        if (regionFilter !== 'all') scheduleParams.set('region', regionFilter)
        const scheduleQuery = scheduleParams.toString()

        const scheduleRequest = fetch(
          `/api/hr/training-schedules${scheduleQuery ? `?${scheduleQuery}` : ''}`,
          {
            cache: 'no-store',
            headers: authHeaders(token),
          },
        )
          .then(async (res) => {
            const data = await res.json().catch(() => ({}))
            return res.ok ? data : { schedules: [] }
          })
          .catch(() => ({ schedules: [] }))

        const [candidateRes, genCountRes, genRes, scheduleData] = await Promise.all([
          fetch(`/api/hr/candidates?${candidateParams.toString()}`, { cache: 'no-store', headers: authHeaders(token) }),
          fetch(`/api/hr/candidates?${genCountParams.toString()}`, { cache: 'no-store', headers: authHeaders(token) }),
          fetch('/api/hr/gens', { cache: 'no-store', headers: authHeaders(token) }),
          scheduleRequest,
        ])

        const candidateData = await candidateRes.json()
        const genCountData = await genCountRes.json()
        const genData = await genRes.json()

        if (!candidateRes.ok) throw new Error(candidateData.error || 'Không thể tải dữ liệu ứng viên.')
        if (!genCountRes.ok) throw new Error(genCountData.error || 'Không thể tải thống kê GEN.')
        if (!genRes.ok) throw new Error(genData.error || 'Không thể tải danh mục GEN.')

        setRows(candidateData.rows || [])
        setPagination(candidateData.pagination || emptyPagination)

        const summary = candidateData.summary || {}
        setRegionTotalCandidates(summary.total ?? 0)
        setRegionAssignedCandidates(summary.assigned ?? 0)
        setRegionUnassignedCandidates(summary.unassigned ?? 0)

        // Build GenEntry list từ catalog + summary.byGen
        const rawByGen: Record<string, number> = genCountData.summary?.byGen || {}
        const byGen = Object.fromEntries(
          Object.entries(rawByGen).map(([genName, count]) => [
            normalizeGenCountKey(genName),
            count,
          ]),
        )
        const scheduleRows = Array.isArray(scheduleData.schedules)
          ? (scheduleData.schedules as TrainingScheduleSummaryRow[])
          : []
        const schedulesByGenId = new Map<number, TrainingScheduleSummaryRow[]>()
        const schedulesByGenCode = new Map<string, TrainingScheduleSummaryRow[]>()
        for (const schedule of scheduleRows) {
          const genId = Number(schedule.genId)
          if (Number.isInteger(genId) && genId > 0) {
            const current = schedulesByGenId.get(genId) ?? []
            current.push(schedule)
            schedulesByGenId.set(genId, current)
          }

          const genCode = normalizeGenCountKey(schedule.gen || '')
          if (genCode) {
            const current = schedulesByGenCode.get(genCode) ?? []
            current.push(schedule)
            schedulesByGenCode.set(genCode, current)
          }
        }

        const catalog: Array<{
          id: number
          gen_name: string
          candidate_count?: number
          session_count?: number
        }> = genData.catalog || []
        const entries: GenEntry[] = catalog.map((g) => {
          const parsedGen = parseGenName(g.gen_name)
          const genKey = normalizeGenCountKey(g.gen_name)
          const trainingProgress = buildGenTrainingProgress(
            schedulesByGenId.get(g.id) ?? schedulesByGenCode.get(genKey) ?? [],
          )
          const entryRegionCode =
            parsedGen.type === 'HCM' ? 'south' : parsedGen.type === 'HN' ? 'north' : 'all'
          const entryRegionLabel =
            parsedGen.type === 'HCM'
              ? 'Miền Nam (HCM)'
              : parsedGen.type === 'HN'
                ? 'Miền Bắc (HN)'
                : parsedGen.type === 'TINH'
                  ? 'Tỉnh'
                  : 'Tất cả khu vực'

          return {
            key: `all::${g.gen_name}`,
            id: g.id,
            genCode: g.gen_name,
            count: byGen[genKey] || 0,
            totalCandidates: typeof g.candidate_count === 'number' ? g.candidate_count : (byGen[genKey] || 0),
            totalSessions: typeof g.session_count === 'number' ? g.session_count : trainingProgress.sessionCount,
            regionCode: entryRegionCode,
            regionLabel: entryRegionLabel,
            isTeacher4Plus: false,
            note: '',
            trainingProgress,
            latestTrainingAt: trainingProgress.lastEndAt,
          }
        })
        setAvailableGenEntries(entries)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Lỗi không xác định')
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [user?.email, token, page, statusFilter, search, sourceGenFilter, regionFilter],
  )

  useEffect(() => {
    fetchBoardData(false)
  }, [fetchBoardData])

  useEffect(() => {
    const handleSchedulesUpdated = () => {
      fetchBoardData(true)
    }

    window.addEventListener('hr-training-schedules-updated', handleSchedulesUpdated)
    return () => {
      window.removeEventListener('hr-training-schedules-updated', handleSchedulesUpdated)
    }
  }, [fetchBoardData])

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.has(String(row.id))),
    [rows, selectedKeys],
  )

  const activeGenEntry = useMemo(
    () => availableGenEntries.find((entry) => entry.key === activeGenKey) ?? null,
    [activeGenKey, availableGenEntries],
  )

  useEffect(() => {
    if (
      availableGenEntries.length > 0 && sourceGenFilter !== 'all' &&
      !availableGenEntries.some(
        (entry) =>
          entry.genCode === sourceGenFilter &&
          (sourceGenRegionFilter === 'all' ||
            entry.regionCode === sourceGenRegionFilter),
      )
    ) {
      setSourceGenFilter('all')
      setSourceGenRegionFilter('all')
      void (isQueryUserEdit() && resetQueryPage(setPage))
      setSelectedKeys(new Set())
    }
  }, [availableGenEntries, sourceGenFilter, sourceGenRegionFilter])

  const regionOptions: Array<{ value: PlannerRegionFilter; label: string }> = [
    { value: 'all', label: 'Tất cả khu vực' },
    { value: 'south', label: 'Miền Nam (HCM + Tỉnh Nam)' },
    { value: 'north', label: 'Miền Bắc (Hà Nội + Tỉnh Bắc + Tỉnh Trung)' },
  ]

  const statusSelectOptions: SearchableSelectOption[] = [
    { value: 'all', label: 'Tất cả trạng thái' },
    { value: 'unassigned', label: 'Chưa xếp GEN' },
    { value: 'assigned', label: 'Đã có GEN' },
  ]

  const genTypeSelectOptions = [...GEN_REGION_OPTIONS]

  const targetGenSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    const sorted = [...availableGenEntries].sort((a, b) =>
      formatGenDisplayLabel(b.genCode).localeCompare(formatGenDisplayLabel(a.genCode), 'vi', {
        numeric: true,
      }),
    )
    return [
      { value: '', label: 'Chọn HCM / HN / Tỉnh đích' },
      { value: '__new__', label: '+ Tạo GEN mới (HCM / HN / Tỉnh)', searchText: 'tao gen hcm hn tinh moi' },
      ...sorted.map((entry) => {
        const displayLabel = formatGenDisplayLabel(entry.genCode)
        return {
          value: entry.genCode,
          label: displayLabel,
          subtext: `${entry.count} ứng viên`,
          searchText: `${displayLabel} ${entry.genCode}`,
        }
      }),
    ]
  }, [availableGenEntries])

  const regionLabelMap: Record<PlannerRegionFilter, string> = {
    all: 'Tất cả khu vực',
    south: 'Miền Nam',
    north: 'Miền Bắc',
  }

  const summaryScope = activeGenEntry
    ? {
        totalLabel: `Tổng UV (${formatGenDisplayLabel(activeGenEntry.genCode)})`,
        total: activeGenEntry.count,
        unassigned: 0,
        assigned: activeGenEntry.count,
        genCount: 1,
        genCountLabel: 'GEN / Tỉnh đang chọn',
      }
    : {
        totalLabel: 'Tổng ứng viên',
        total: regionTotalCandidates,
        unassigned: regionUnassignedCandidates,
        assigned: regionAssignedCandidates,
        genCount: availableGenEntries.length,
        genCountLabel: 'Tổng GEN / Tỉnh',
      }

  const hasActiveFilters =
    Boolean(search) ||
    statusFilter !== 'all' ||
    sourceGenFilter !== 'all' ||
    sourceGenRegionFilter !== 'all' ||
    regionFilter !== 'all'

  const formatDateTime = (value: string | null) => {
    if (!value) return 'Chưa có'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    return date.toLocaleString('vi-VN')
  }

  const allSelected = rows.length > 0 && selectedKeys.size === rows.length

  const suggestedNextNumber = useMemo(
    () =>
      suggestNextGenNumber(
        availableGenEntries.map((entry) => entry.genCode),
        newGenType,
      ),
    [availableGenEntries, newGenType],
  )

  const suggestedNextGen = useMemo(
    () => buildGenName(newGenType, suggestedNextNumber) ?? buildGenName(newGenType, 1) ?? '',
    [newGenType, suggestedNextNumber],
  )

  const existingGenDedupeKeys = useMemo(
    () => new Set(availableGenEntries.map((entry) => getGenDedupeKey(entry.genCode))),
    [availableGenEntries],
  )

  const stickyDraftName = useMemo(
    () => buildGenName(newGenType, newGenNumber),
    [newGenType, newGenNumber],
  )

  const isStickyDraftDuplicate = Boolean(
    stickyDraftName && existingGenDedupeKeys.has(getGenDedupeKey(stickyDraftName)),
  )

  const handleToggleSelect = (candidateKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(candidateKey)) next.delete(candidateKey)
      else next.add(candidateKey)
      return next
    })
  }

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set())
      return
    }
    setSelectedKeys(new Set(rows.map((row) => String(row.id))))
  }

  const submitCreateGen = async (genType: GenType, rawNumber: string | number, isAuto = false) => {
    if (!user?.email) return

    const parsedNumber = normalizeGenNumberInput(rawNumber)
    if (parsedNumber === null) {
      toast.error('Vui lòng nhập số nguyên dương hợp lệ.')
      return
    }

    const candidateName = buildGenName(genType, parsedNumber)
    if (!candidateName) {
      toast.error('Tên GEN/Tỉnh không hợp lệ.')
      return
    }

    if (existingGenDedupeKeys.has(getGenDedupeKey(candidateName))) {
      toast.error(`${candidateName} đã tồn tại. Vui lòng chọn loại hoặc số khác.`)
      return
    }

    setCreatingGen(true)
    try {
      const response = await fetch('/api/hr/gens', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({
          requestEmail: user.email,
          genType,
          genNumber: parsedNumber,
          genName: candidateName,
        }),
      })

      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Không thể tạo GEN/Tỉnh mới.')

      const createdLabel = formatGenDisplayLabel(data.gen || candidateName)
      toast.success(
        isAuto ? `Đã tự động tạo ${createdLabel}.` : `Đã thêm ${createdLabel}.`,
      )
      setNewGenNumber('')
      setTargetGen(data.gen)
      setTargetGenId(data.id ?? null)
      setIsCreatingTargetGen(false)
      await fetchBoardData(true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi không xác định')
    } finally {
      setCreatingGen(false)
    }
  }

  const handleCreateGen = async () => {
    await submitCreateGen(newGenType, newGenNumber, false)
  }

  const handleAutoCreateGen = async () => {
    await submitCreateGen(newGenType, suggestedNextNumber, true)
  }

  const handleGenDeleted = (deletedGen: GenEntry) => {
    if (activeGenKey === deletedGen.key) {
      setActiveGenKey('')
      setActiveGenInfo(null)
      setSourceGenFilter('all')
      setSourceGenRegionFilter('all')
    }
    if (targetGen === deletedGen.genCode || targetGenId === deletedGen.id) {
      setTargetGen('')
      setTargetGenId(null)
    }
    void fetchBoardData(true)
  }

  const handleSelectGen = (entry: GenEntry) => {
    const isTogglingOff = activeGenKey === entry.key

    if (isTogglingOff) {
      setActiveGenKey('')
      setActiveGenInfo(null)
      setSourceGenFilter('all')
      setSourceGenRegionFilter('all')
      setTargetGen('')
      setTargetGenId(null)
      setIsCreatingTargetGen(false)
      if (activeTab === 'planner') setStatusFilter('all')
    } else {
      setActiveGenKey(entry.key)
      setActiveGenInfo({ genCode: entry.genCode, regionCode: entry.regionCode })
      setTargetGen(entry.genCode)
      setTargetGenId(entry.id ?? null)
      setIsCreatingTargetGen(false)
      if (selectedRows.length === 0) {
        setSourceGenFilter(entry.genCode)
        setSourceGenRegionFilter(
          (['1', '2', '3', '4', '5'].includes(entry.regionCode) ? entry.regionCode : 'all') as 'all' | '1' | '2' | '3' | '4' | '5',
        )
      }
      if (activeTab === 'planner') setStatusFilter('all')
    }

    if (selectedRows.length === 0) {
      setPage(1)
      setSelectedKeys(new Set())
    }
  }

  const handleBulkAssign = async () => {
    if (!user?.email) return
    if (selectedRows.length === 0) {
      toast.error('Vui lòng chọn ứng viên để gán GEN.')
      return
    }
    if (!targetGen.trim()) {
      toast.error('Vui lòng chọn GEN đào tạo.')
      return
    }

    const resolvedTargetGenId =
      targetGenId ??
      availableGenEntries.find((entry) => entry.genCode === targetGen)?.id ??
      null

    const needsTransfer = selectedRows.some((row) => row.gen_id !== null)
    if (needsTransfer && !resolvedTargetGenId) {
      toast.error('Vui lòng chọn GEN đích có sẵn từ bộ lọc GEN để chuyển GEN.')
      return
    }
    if (
      resolvedTargetGenId &&
      selectedRows.every((row) => row.gen_id === resolvedTargetGenId)
    ) {
      toast.error('Ứng viên đã ở GEN được chọn.')
      return
    }

    setAssigning(true)
    try {
      const assignRequests = selectedRows.map((row) => {
        if (row.gen_id === resolvedTargetGenId) {
          return Promise.resolve(new Response(null, { status: 204 }))
        }

        if (row.gen_id !== null && resolvedTargetGenId) {
          return fetch('/api/hr/onboarding/transfer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              candidate_id: row.id,
              to_gen_id: resolvedTargetGenId,
              reason: 'Chuyển GEN từ GEN Planner',
            }),
          })
        }

        return fetch('/api/hr/candidates', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(token),
          },
          body: JSON.stringify({
            candidateId: row.id,
            genId: resolvedTargetGenId,
            assignedGen: targetGen,
          }),
        })
      })

      const responses = await Promise.allSettled(assignRequests)
      let successCount = 0
      let failCount = 0

      for (const item of responses) {
        if (item.status === 'fulfilled') {
          if (item.value.ok) successCount += 1
          else failCount += 1
        } else {
          failCount += 1
        }
      }

      if (successCount > 0) {
        toast.success(`${needsTransfer ? 'Đã chuyển/gán' : 'Đã gán'} ${successCount} ứng viên vào ${formatGenDisplayLabel(targetGen)}.`)
      }
      if (failCount > 0) toast.error(`${failCount} ứng viên xử lý GEN thất bại.`)

      setSelectedKeys(new Set())
      await fetchBoardData(true)
    } finally {
      setAssigning(false)
    }
  }

  const handleResetFilters = () => {
    setSearchInput('')
    setSearch('')
    setStatusFilter('all')
    setSourceGenFilter('all')
    setSourceGenRegionFilter('all')
    setTargetGen('')
    setTargetGenId(null)
    setIsCreatingTargetGen(false)
    setRegionFilter('all')
    setPage(1)
    setSelectedKeys(new Set())
  }

  const handleStatusCardFilter = (
    status: 'all' | 'assigned' | 'unassigned',
  ) => {
    setStatusFilter(status)
    setPage(1)
    setSelectedKeys(new Set())
  }

  const handleResetSourceGen = () => {
    setSourceGenFilter('all')
    setSourceGenRegionFilter('all')
    setTargetGen('')
    setTargetGenId(null)
    setIsCreatingTargetGen(false)
    setPage(1)
    setSelectedKeys(new Set())
  }

  const handleStatusReset = () => {
    setStatusFilter('all')
    setPage(1)
    setSelectedKeys(new Set())
  }

  return (
    <PageContainer
      title="Kế Hoạch & Thiết Lập GEN"
      description="Trung tâm sắp xếp ứng viên vào GEN, phân bổ tài nguyên và kiểm soát tiến độ đào tạo."
      maxWidth="full"
      padding="md"
    >
      <div className="min-w-0 max-w-full space-y-5 pb-16 sm:space-y-6">
        {/* ── Top bar: back link + tabs ── */}
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 xl:contents">
            <Link
              href="/admin/hr-candidates"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 sm:px-4 sm:text-sm xl:order-1"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Quay lại</span>
              <span className="hidden sm:inline">trang danh sách</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2 xl:order-3">
              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#a1001f] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#87001a] sm:px-4 sm:text-sm"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                Xuất lịch training
              </button>
              <Link
                href="/admin/hr-candidates/input-assessment"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-[#f3b4bd] bg-white px-3.5 py-2 text-xs font-bold text-[#a1001f] shadow-sm transition-colors hover:bg-[#a1001f]/5 sm:px-4 sm:text-sm"
              >
                <ClipboardList className="h-4 w-4 shrink-0" />
                Cấu hình bảng điểm
              </Link>
            </div>
          </div>

          {/* Tab switcher */}
          <div className="grid w-full grid-cols-2 gap-1 rounded-2xl border border-gray-200 bg-white p-1 shadow-sm sm:inline-flex sm:w-auto sm:flex-wrap xl:order-2">
            <button
              type="button"
              onClick={() => setActiveTab('planner')}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-3.5 sm:text-sm ${
                activeTab === 'planner'
                  ? 'bg-[#a1001f] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              GEN Planner
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tracking')}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-3.5 sm:text-sm ${
                activeTab === 'tracking'
                  ? 'bg-[#a1001f] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <ClipboardList className="h-4 w-4 shrink-0" />
              Theo dõi đào tạo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('scheduling')}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-3.5 sm:text-sm ${
                activeTab === 'scheduling'
                  ? 'bg-[#a1001f] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Calendar className="h-4 w-4 shrink-0" />
              Xếp lịch training
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-3.5 sm:text-sm ${
                activeTab === 'overview'
                  ? 'bg-[#a1001f] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Eye className="h-4 w-4 shrink-0" />
              Lịch training
            </button>
          </div>
        </div>

        <div className="relative flex min-w-0 flex-col gap-5 xl:flex-row xl:items-start xl:gap-6">
          <AnimatePresence mode="wait">
            {!isSidebarOpen && (
              <motion.div
                key="open-sidebar-btn"
                initial={{ opacity: 0, x: -20, width: 0 }}
                animate={{ opacity: 1, x: 0, width: 'auto' }}
                exit={{ opacity: 0, x: -20, width: 0 }}
                transition={{ duration: 0.3 }}
                className="shrink-0 pt-1"
              >
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  className="group flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 shadow-md transition-all duration-300 hover:shadow-lg hover:scale-105 hover:bg-linear-to-br hover:from-[#a1001f] hover:to-[#c41230] hover:text-white hover:border-[#a1001f]"
                  title="Mở bộ lọc GEN"
                >
                  <Menu className="h-5 w-5 transition-transform group-hover:rotate-180 duration-300" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <GenSidebar
            isOpen={isSidebarOpen}
            onToggle={() => setIsSidebarOpen(!isSidebarOpen)}
            genEntries={availableGenEntries}
            activeGenKey={activeGenKey}
            onSelectGen={handleSelectGen}
            showCreateGen={activeTab === 'planner'}
            newGenType={newGenType}
            onNewGenTypeChange={setNewGenType}
            newGenNumber={newGenNumber}
            onNewGenNumberChange={setNewGenNumber}
            onAutoCreateGen={handleAutoCreateGen}
            onCreateGen={handleCreateGen}
            creatingGen={creatingGen}
            suggestedNextGen={suggestedNextGen}
            canDeleteGen={canDeleteGen}
            onRequestDeleteGen={(entry) => setDeletingGen(entry)}
          />

          <div className="min-w-0 flex-1 space-y-6">
            {/* ══ TAB: GEN Planner ══════════════════════════════════════════ */}
            {activeTab === 'planner' && (
              <>
                <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => {
                      handleStatusCardFilter('all')
                      handleResetSourceGen()
                    }}
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left shadow-sm transition-all ${
                      statusFilter === 'all' &&
                      sourceGenFilter === 'all' &&
                      sourceGenRegionFilter === 'all'
                        ? 'border-gray-400 bg-gray-50 ring-2 ring-gray-300'
                        : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow'
                    }`}
                  >
                    <p className="truncate text-[11px] font-bold uppercase tracking-wide text-gray-500">
                      {summaryScope.totalLabel}
                    </p>
                    <p className="mt-2 text-2xl font-black text-gray-900">
                      {summaryScope.total}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusCardFilter(
                        statusFilter === 'unassigned' ? 'all' : 'unassigned',
                      )
                    }
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left shadow-sm transition-all ${
                      statusFilter === 'unassigned'
                        ? 'border-red-400 bg-red-50 ring-2 ring-red-200'
                        : 'border-red-200 bg-red-50/40 hover:border-red-300 hover:shadow'
                    }`}
                  >
                    <p className="truncate text-[11px] font-bold uppercase tracking-wide text-red-600">
                      {activeGenEntry ? 'Chưa xếp trong GEN' : 'Chưa xếp GEN'}
                    </p>
                    <p className="mt-2 text-2xl font-black text-red-700">
                      {summaryScope.unassigned}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusCardFilter(
                        statusFilter === 'assigned' ? 'all' : 'assigned',
                      )
                    }
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left shadow-sm transition-all ${
                      statusFilter === 'assigned'
                        ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200'
                        : 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300 hover:shadow'
                    }`}
                  >
                    <p className="truncate text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                      {activeGenEntry ? 'Đã có trong GEN' : 'Đã có GEN'}
                    </p>
                    <p className="mt-2 text-2xl font-black text-emerald-800">
                      {summaryScope.assigned}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetSourceGen}
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left shadow-sm transition-all ${
                      sourceGenFilter === 'all' &&
                      sourceGenRegionFilter === 'all'
                        ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-200'
                        : 'border-blue-200 bg-blue-50/40 hover:border-blue-300 hover:shadow'
                    }`}
                    title="Nhấn để bỏ lọc nguồn GEN và xem toàn bộ mã GEN"
                  >
                    <p className="truncate text-[11px] font-bold uppercase tracking-wide text-blue-700">
                      {summaryScope.genCountLabel}
                    </p>
                    <p className="mt-2 text-2xl font-black text-blue-800">
                      {summaryScope.genCount}
                    </p>
                  </button>
                </section>

                <section className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                  <div className="border-b border-gray-200 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50/80 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span className="rounded-full bg-white px-2 py-1 text-gray-700 ring-1 ring-gray-200">
                          Khu vực: {regionLabelMap[regionFilter]}
                        </span>
                        <span className="rounded-full bg-white px-2 py-1 text-gray-700 ring-1 ring-gray-200">
                          Nguồn GEN đào tạo:{' '}
                          {sourceGenFilter === 'all'
                            ? 'Tất cả'
                            : sourceGenRegionFilter !== 'all'
                              ? `${formatGenDisplayLabel(sourceGenFilter)} (KV ${sourceGenRegionFilter})`
                              : formatGenDisplayLabel(sourceGenFilter)}
                        </span>
                        <span className="rounded-full bg-white px-2 py-1 text-gray-700 ring-1 ring-gray-200">
                          Trạng thái:{' '}
                          {statusFilter === 'all'
                            ? 'Tất cả'
                            : statusFilter === 'unassigned'
                              ? 'Chưa xếp GEN'
                              : 'Đã có GEN'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        disabled={!hasActiveFilters}
                        className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Xóa bộ lọc
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Tìm tên, email, mã UV..."
                        className="h-10 min-w-[200px] flex-1 rounded-xl border border-gray-300 bg-white px-3 text-sm outline-none focus:border-[#a1001f] focus:ring-4 focus:ring-[#a1001f]/10"
                      />

                      <SearchableSelect
                        value={statusFilter}
                        onChange={(val) => {
                          setStatusFilter(val as 'all' | 'assigned' | 'unassigned')
                          setPage(1)
                          setSelectedKeys(new Set())
                        }}
                        options={statusSelectOptions}
                        placeholder="Tất cả trạng thái"
                        searchPlaceholder="Tìm trạng thái..."
                        className="w-full sm:w-[175px]"
                        menuMinWidth={200}
                        ariaLabel="Lọc theo trạng thái"
                      />

                      <SearchableSelect
                        value={regionFilter}
                        onChange={(val) => {
                          setRegionFilter(val as PlannerRegionFilter)
                          setPage(1)
                          setSelectedKeys(new Set())
                        }}
                        options={regionOptions}
                        placeholder="Tất cả khu vực"
                        searchPlaceholder="Tìm khu vực..."
                        className="w-full sm:w-[240px]"
                        menuMinWidth={280}
                        ariaLabel="Lọc theo khu vực"
                      />

                      <button
                        type="button"
                        onClick={() => fetchBoardData(true)}
                        disabled={refreshing}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#f3b4bd] bg-white text-[#a1001f] transition-colors hover:bg-[#a1001f]/5 disabled:opacity-60"
                        title="Làm mới"
                      >
                        <RefreshCw
                          className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="w-full overflow-x-auto overflow-y-hidden">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="border-b border-gray-200 bg-gray-50">
                        <tr>
                          <th className="w-11 px-4 py-3">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={handleToggleSelectAll}
                              className="h-4 w-4 rounded border-gray-300 text-blue-600"
                            />
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-xs font-bold uppercase tracking-wider text-gray-500">
                            Mã UV
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-xs font-bold uppercase tracking-wider text-gray-500">
                            Ứng viên
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-xs font-bold uppercase tracking-wider text-gray-500">
                            Email
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-xs font-bold uppercase tracking-wider text-gray-500">
                            Cơ sở mong muốn
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-right text-xs font-bold uppercase tracking-wider text-gray-500">
                            GEN hiện tại
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {loading ? (
                          <PlannerTableSkeletonRows />
                        ) : rows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-14 text-center text-sm text-gray-500">
                              Không có ứng viên phù hợp trường lọc hiện tại.
                            </td>
                          </tr>
                        ) : (
                          rows.map((row) => (
                            <tr key={row.id} className="transition-colors hover:bg-gray-50">
                              <td className="px-4 py-3">
                                <input
                                  type="checkbox"
                                  checked={selectedKeys.has(String(row.id))}
                                  onChange={() => handleToggleSelect(String(row.id))}
                                  className="h-4 w-4 rounded border-gray-300 text-blue-600"
                                />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <span className="inline-flex whitespace-nowrap rounded-lg border border-gray-200 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-800">
                                  {row.candidate_code || 'Chưa có mã'}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <CandidatePopupCell row={row} />
                              </td>
                              <td className="px-3 py-3 text-sm text-gray-600">
                                <span className="block max-w-[220px] truncate" title={row.email || 'Không có email'}>
                                  {row.email || 'Không có email'}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-sm text-gray-700">
                                <span
                                  className="block max-w-[230px] truncate font-medium"
                                  title={row.desired_campus || undefined}
                                >
                                  {formatDesiredCampusDisplay(row.desired_campus, row.region_code) || '—'}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right">
                                {row.gen_name ? (
                                  <span className="inline-flex whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                                    {formatGenDisplayLabel(row.gen_name)}
                                  </span>
                                ) : (
                                  <span className="inline-flex whitespace-nowrap rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
                                    Chưa xếp GEN
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-col gap-2.5 border-t border-gray-200 bg-gray-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-gray-600">
                      Đang hiển thị {rows.length} / {pagination.total} ứng viên
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                        disabled={pagination.page <= 1}
                        className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
                      >
                        Trang trước
                      </button>
                      <span className="text-xs font-semibold text-gray-700">
                        {pagination.page} / {pagination.totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPage((prev) =>
                            Math.min(pagination.totalPages, prev + 1),
                          )
                        }
                        disabled={pagination.page >= pagination.totalPages}
                        className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
                      >
                        Trang sau
                      </button>
                    </div>
                  </div>
                </section>

                {selectedRows.length > 0 && (
                  <div className="sticky bottom-4 z-20 rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <p className="text-sm font-semibold text-gray-900">
                        Đã chọn{' '}
                        <span className="text-blue-600">
                          {selectedRows.length}
                        </span>{' '}
                        ứng viên. Mục tiêu:{' '}
                        <span className="text-emerald-700">
                          {targetGen ? formatGenDisplayLabel(targetGen) : 'Chưa chọn GEN / Tỉnh'}
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <SearchableSelect
                          value={isCreatingTargetGen ? '__new__' : targetGen}
                          onChange={(nextVal) => {
                            if (nextVal === '__new__') {
                              setIsCreatingTargetGen(true)
                              setTargetGen('')
                              setTargetGenId(null)
                              setNewGenNumber('')
                              return
                            }

                            const selectedGen = availableGenEntries.find(
                              (entry) => entry.genCode === nextVal,
                            )
                            setIsCreatingTargetGen(false)
                            setTargetGen(nextVal)
                            setTargetGenId(selectedGen?.id ?? null)
                            if (selectedGen) {
                              setActiveGenKey(selectedGen.key)
                              setActiveGenInfo({
                                genCode: selectedGen.genCode,
                                regionCode: selectedGen.regionCode,
                              })
                            }
                          }}
                          options={targetGenSelectOptions}
                          placeholder="Chọn GEN / Tỉnh đích"
                          searchPlaceholder="Tìm GEN hoặc Tỉnh đích..."
                          className="min-w-[200px]"
                          menuMinWidth={240}
                          ariaLabel="Chọn GEN hoặc Tỉnh đích"
                        />
                        {isCreatingTargetGen && (
                          <>
                            <SearchableSelect
                              value={newGenType}
                              onChange={(val) => setNewGenType(val as GenType)}
                              options={genTypeSelectOptions}
                              placeholder="Loại"
                              searchPlaceholder="Tìm loại..."
                              disabled={creatingGen}
                              className="w-24 shrink-0"
                              menuMinWidth={150}
                              ariaLabel="Chọn khu vực GEN"
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              value={newGenNumber}
                              onChange={(event) => setNewGenNumber(event.target.value.replace(/\D/g, ''))}
                              placeholder={`Số (gợi ý ${suggestedNextNumber})`}
                              className={`h-10 w-36 rounded-xl border bg-white px-3 text-sm font-semibold outline-none focus:ring-4 ${
                                isStickyDraftDuplicate
                                  ? 'border-red-400 text-red-700 focus:border-red-500 focus:ring-red-500/10'
                                  : 'border-gray-300 text-gray-700 focus:border-[#a1001f] focus:ring-[#a1001f]/10'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                submitCreateGen(
                                  newGenType,
                                  newGenNumber || suggestedNextNumber,
                                  !newGenNumber.trim(),
                                )
                              }
                              disabled={creatingGen || isStickyDraftDuplicate}
                              className="inline-flex h-10 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm font-bold text-amber-700 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                              title={isStickyDraftDuplicate ? `${stickyDraftName} đã tồn tại` : 'Tạo GEN/Tỉnh mới và chọn làm đích'}
                            >
                              {creatingGen ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Plus className="h-4 w-4" />
                              )}
                              Tạo mới
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedKeys(new Set())}
                          className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                        >
                          Bỏ chọn
                        </button>
                        <button
                          type="button"
                          onClick={handleBulkAssign}
                          disabled={assigning || !targetGen}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#a1001f] px-4 py-2 text-sm font-bold text-white hover:bg-[#880019] disabled:opacity-60"
                        >
                          {assigning ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : null}
                          {selectedRows.some((row) => row.gen_id !== null)
                            ? `Chuyển sang ${targetGen ? formatGenDisplayLabel(targetGen) : 'GEN'}`
                            : `Gán vào ${targetGen ? formatGenDisplayLabel(targetGen) : 'GEN'}`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* ══ TAB: Theo dõi đào tạo ══════════════════════════════════════ */}
            {activeTab === 'tracking' && (
              <GenTrackingTab
                genEntries={availableGenEntries}
                regionFilter={regionFilter}
                activeGenKey={activeGenKey}
                activeGenInfo={activeGenEntry ? {genCode: activeGenEntry.genCode, regionCode: activeGenEntry.regionCode} : activeGenInfo}
                onSelectGen={handleSelectGen}
              />
            )}
            {/* ══ TAB: Scheduling ══════════════════════════════════════════ */}
            {activeTab === 'scheduling' && (
              <GenSchedulingTab
                genEntries={availableGenEntries}
                regionFilter={regionFilter}
                activeGenKey={activeGenKey}
                activeGenInfo={activeGenEntry ? {genCode: activeGenEntry.genCode, regionCode: activeGenEntry.regionCode} : activeGenInfo}
                onSelectGen={handleSelectGen}
              />
            )}
            {/* ══ TAB: Overview ════════════════════════════════════════════ */}
            {activeTab === 'overview' && (
              <GenOverviewTab
                genEntries={availableGenEntries}
                regionFilter={regionFilter}
                activeGenKey={activeGenKey}
                activeGenInfo={activeGenEntry ? {genCode: activeGenEntry.genCode, regionCode: activeGenEntry.regionCode} : activeGenInfo}
                onSelectGen={handleSelectGen}
              />
            )}
          </div>
        </div>
      </div>

      {canDeleteGen && (
        <DeleteGenModal
          gen={deletingGen}
          token={token}
          onClose={() => setDeletingGen(null)}
          onDeleted={handleGenDeleted}
          onBlockedRefresh={() => fetchBoardData(true)}
        />
      )}

      <ExportTrainingScheduleModal
        open={exportModalOpen}
        token={token}
        initialGenId={activeGenEntry?.id ?? null}
        onClose={() => setExportModalOpen(false)}
      />
    </PageContainer>
  )
}
