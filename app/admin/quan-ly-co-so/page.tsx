'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Filter,
  Mail,
  MapPin,
  PauseCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Tag,
  Users,
  X,
} from 'lucide-react'
import { Box, Flex, Heading, Stack, Text } from '@/components/ui/primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { PageLayout, PageLayoutContent } from '@/components/ui/page-layout'
import { StatCard, StatGrid } from '@/components/ui/stat-card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/lib/app-toast'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import {
  CENTER_ADDRESS_FILTER_OPTIONS,
  CENTER_API_PATH,
  CENTER_STATUS,
  CENTER_STATUS_OPTIONS,
  CENTER_TAG_PRESETS,
  UNTAGGED_FILTER_VALUE,
  getTagBadgeVariant,
  type CenterAddressFilter,
  type CenterStatus,
  type CenterSummaryStats,
  type ManagedCenter,
} from '@/lib/center-constants'
import { useQueryState } from '@/lib/use-query-state'
import { cn } from '@/lib/utils'
import { CenterFormModal, type CenterFormValues } from './components/CenterFormModal'
import { CenterStatusSwitch } from './components/CenterStatusSwitch'

function removeVietnameseTones(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

export default function CenterManagementPage() {
  const { user, token } = useAuth()
  const [centers, setCenters] = useState<ManagedCenter[]>([])
  const [availableTags, setAvailableTags] = useState<string[]>([])
  const [availableRegions, setAvailableRegions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [togglingIds, setTogglingIds] = useState<Set<number>>(new Set())

  // URL-synced filters
  const [search, setSearch] = useQueryState<string>('search', '')
  const [statusFilter, setStatusFilter] = useQueryState<'all' | CenterStatus>(
    'status',
    'all',
    { values: ['all', CENTER_STATUS.ACTIVE, CENTER_STATUS.DEACTIVE] },
  )
  const [tagFilter, setTagFilter] = useQueryState<string>('tag', 'all')
  const [regionFilter, setRegionFilter] = useQueryState<string>('region', 'all')
  const [addressFilter, setAddressFilter] = useQueryState<CenterAddressFilter>(
    'address',
    'all',
    { values: ['all', 'with_address', 'missing_address'] },
  )

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create')
  const [editingCenter, setEditingCenter] = useState<ManagedCenter | null>(null)

  const isSuperAdmin = user?.role === 'super_admin'

  const fetchCenters = useCallback(
    async (silent = false) => {
      if (!isSuperAdmin) return
      try {
        if (silent) {
          setRefreshing(true)
        } else {
          setLoading(true)
        }
        const res = await fetch(CENTER_API_PATH, {
          cache: 'no-store',
          headers: authHeaders(token),
        })
        const data = await res.json()
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Không thể tải danh sách cơ sở')
        }
        setCenters(Array.isArray(data.centers) ? data.centers : [])
        if (Array.isArray(data.filters?.tags)) {
          setAvailableTags(data.filters.tags)
        }
        if (Array.isArray(data.filters?.regions)) {
          setAvailableRegions(data.filters.regions)
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Lỗi tải danh sách cơ sở',
        )
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [isSuperAdmin, token],
  )

  useEffect(() => {
    if (isSuperAdmin) {
      void fetchCenters(false)
    }
  }, [isSuperAdmin, fetchCenters])

  const summary = useMemo<CenterSummaryStats>(() => {
    let active = 0
    let deactive = 0
    let tagged = 0
    for (const c of centers) {
      if (c.status === CENTER_STATUS.ACTIVE) active++
      else deactive++
      if (c.tag && c.tag.trim()) tagged++
    }
    return {
      total: centers.length,
      active,
      deactive,
      tagged,
      untagged: centers.length - tagged,
    }
  }, [centers])

  // Tag distribution counts (ordered by preset order first, then any custom tags)
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>()
    let untaggedCount = 0
    for (const center of centers) {
      const t = center.tag?.trim()
      if (!t) {
        untaggedCount++
      } else {
        counts.set(t, (counts.get(t) ?? 0) + 1)
      }
    }
    const presetOrder = new Map<string, number>(
      CENTER_TAG_PRESETS.map((t, i) => [t, i]),
    )
    const entries = Array.from(counts.entries()).sort(([a], [b]) => {
      const ia = presetOrder.get(a) ?? 999
      const ib = presetOrder.get(b) ?? 999
      if (ia !== ib) return ia - ib
      return a.localeCompare(b, 'vi')
    })
    return { entries, untaggedCount }
  }, [centers])

  const regionOptions = useMemo(() => {
    const set = new Set<string>(availableRegions)
    for (const c of centers) {
      if (c.region?.trim()) set.add(c.region.trim())
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [availableRegions, centers])

  const filteredCenters = useMemo(() => {
    const normalizedQuery = removeVietnameseTones(search.trim())

    return centers.filter((center) => {
      if (statusFilter !== 'all' && center.status !== statusFilter) {
        return false
      }

      if (tagFilter === UNTAGGED_FILTER_VALUE) {
        if (center.tag && center.tag.trim()) return false
      } else if (tagFilter !== 'all') {
        if ((center.tag || '').trim().toLowerCase() !== tagFilter.toLowerCase()) {
          return false
        }
      }

      if (regionFilter !== 'all') {
        if ((center.region || '').trim() !== regionFilter) {
          return false
        }
      }

      const hasAddress = Boolean((center.address || center.full_address || '').trim())
      if (addressFilter === 'with_address' && !hasAddress) return false
      if (addressFilter === 'missing_address' && hasAddress) return false

      if (normalizedQuery) {
        const haystack = removeVietnameseTones(
          [
            center.short_code,
            center.full_name,
            center.display_name,
            center.address,
            center.full_address,
            center.tag,
            center.region,
            center.email,
            center.hotline,
          ]
            .filter(Boolean)
            .join(' '),
        )
        if (!haystack.includes(normalizedQuery)) return false
      }

      return true
    })
  }, [centers, search, statusFilter, tagFilter, regionFilter, addressFilter])

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (search.trim()) count++
    if (statusFilter !== 'all') count++
    if (tagFilter !== 'all') count++
    if (regionFilter !== 'all') count++
    if (addressFilter !== 'all') count++
    return count
  }, [search, statusFilter, tagFilter, regionFilter, addressFilter])

  const clearAllFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setTagFilter('all')
    setRegionFilter('all')
    setAddressFilter('all')
  }

  const openCreateModal = () => {
    setModalMode('create')
    setEditingCenter(null)
    setModalOpen(true)
  }

  const openEditModal = (center: ManagedCenter) => {
    setModalMode('edit')
    setEditingCenter(center)
    setModalOpen(true)
  }

  const handleToggleStatus = async (center: ManagedCenter) => {
    if (togglingIds.has(center.id)) return
    const nextStatus: CenterStatus =
      center.status === CENTER_STATUS.ACTIVE
        ? CENTER_STATUS.DEACTIVE
        : CENTER_STATUS.ACTIVE

    setTogglingIds((prev) => new Set(prev).add(center.id))
    // Optimistic update
    setCenters((prev) =>
      prev.map((item) =>
        item.id === center.id ? { ...item, status: nextStatus } : item,
      ),
    )

    try {
      const res = await fetch(CENTER_API_PATH, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({ id: center.id, status: nextStatus }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái cơ sở')
      }
      if (data.center) {
        setCenters((prev) =>
          prev.map((item) => (item.id === center.id ? data.center : item)),
        )
      }
      toast.success(
        `${center.display_name || center.full_name}: đã chuyển sang ${nextStatus === CENTER_STATUS.ACTIVE ? 'Đang hoạt động' : 'Tạm ngưng'}`,
      )
    } catch (err) {
      // Revert optimistic update on failure
      setCenters((prev) =>
        prev.map((item) =>
          item.id === center.id ? { ...item, status: center.status } : item,
        ),
      )
      toast.error(
        err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái cơ sở',
      )
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev)
        next.delete(center.id)
        return next
      })
    }
  }

  const handleSaveCenter = async (values: CenterFormValues) => {
    setSaving(true)
    try {
      const isEdit = modalMode === 'edit' && values.id != null
      const res = await fetch(CENTER_API_PATH, {
        method: isEdit ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify(values),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(
          data.error ||
            (isEdit ? 'Không thể cập nhật cơ sở' : 'Không thể thêm cơ sở mới'),
        )
      }
      toast.success(
        isEdit
          ? `Đã cập nhật cơ sở "${values.display_name || values.full_name}"`
          : `Đã thêm cơ sở "${values.display_name || values.full_name}"`,
      )
      setModalOpen(false)
      setEditingCenter(null)
      await fetchCenters(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi lưu thông tin cơ sở')
    } finally {
      setSaving(false)
    }
  }

  if (!isSuperAdmin) {
    return (
      <PageLayout maxWidth="7xl" background="gray" padding="md">
        <Card className="mt-8">
          <CardContent className="py-12">
            <EmptyState
              icon={Shield}
              title="Không có quyền truy cập"
              description="Chỉ tài khoản Super Admin mới có quyền quản lý danh sách cơ sở."
            />
          </CardContent>
        </Card>
      </PageLayout>
    )
  }

  return (
    <PageLayout maxWidth="7xl" background="gray" padding="md">
      <PageLayoutContent spacing="lg">
        {/* Page Header */}
        <Flex
          align="center"
          justify="between"
          wrap="wrap"
          gap="md"
        >
          <Flex align="center" gap="md">
            <Box className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Building2 className="h-6 w-6" />
            </Box>
            <Stack gap="xs">
              <Heading
                level="h1"
                className="text-xl sm:text-2xl tracking-tight text-foreground"
              >
                Quản lý cơ sở
              </Heading>
              <Text size="sm" color="secondary">
                Quản lý danh sách cơ sở, địa chỉ, gắn tag khu vực và bật/tắt trạng thái hoạt động.
              </Text>
            </Stack>
          </Flex>

          <Flex align="center" gap="sm" wrap="wrap">
            <Button
              variant="outline"
              size="default"
              onClick={() => void fetchCenters(true)}
              disabled={refreshing || loading}
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              Làm mới
            </Button>
            <Button variant="mindx" size="default" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Thêm cơ sở
            </Button>
          </Flex>
        </Flex>

        {/* Overview KPI Cards */}
        <StatGrid cols={4}>
          <StatCard
            label="Tổng số cơ sở"
            value={summary.total}
            icon={Building2}
            variant="default"
          />
          <StatCard
            label="Đang hoạt động (Active)"
            value={summary.active}
            icon={CheckCircle2}
            variant="success"
          />
          <StatCard
            label="Đang tạm ngưng (Deactive)"
            value={summary.deactive}
            icon={PauseCircle}
            variant="danger"
          />
          <StatCard
            label="Đã gắn Tag khu vực"
            value={`${summary.tagged}/${summary.total}`}
            icon={Tag}
            variant="blue"
          />
        </StatGrid>

        {/* Filter & Search Toolbar */}
        <Card padding="md">
          <CardContent className="space-y-4">
            {/* Row 1: Search + Select Filters */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              {/* Search input */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm theo mã cơ sở, tên, địa chỉ, tag khu vực, email..."
                  aria-label="Tìm kiếm cơ sở"
                  className="pl-9 pr-9"
                />
                {search && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSearch('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>

              {/* Status segmented buttons */}
              <div
                className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5"
                role="group"
                aria-label="Lọc theo trạng thái"
              >
                {CENTER_STATUS_OPTIONS.map((option) => {
                  const active = statusFilter === option.value
                  return (
                    <Button
                      key={option.value}
                      type="button"
                      size="xs"
                      variant={active ? 'default' : 'ghost'}
                      onClick={() => setStatusFilter(option.value)}
                      className="rounded-md"
                    >
                      {option.label}
                    </Button>
                  )
                })}
              </div>

              {/* Region filter */}
              <select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                aria-label="Lọc theo khu vực hệ thống"
                className={cn(
                  'h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                )}
              >
                <option value="all">Tất cả khu vực (Region)</option>
                {regionOptions.map((region) => (
                  <option key={region} value={region}>
                    {region}
                  </option>
                ))}
              </select>

              {/* Address filter */}
              <select
                value={addressFilter}
                onChange={(e) =>
                  setAddressFilter(e.target.value as CenterAddressFilter)
                }
                aria-label="Lọc theo tình trạng địa chỉ"
                className={cn(
                  'h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                )}
              >
                {CENTER_ADDRESS_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Row 2: Quick Tag Filter Pills */}
            <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-start">
              <div className="flex shrink-0 items-center gap-1.5 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Filter className="h-3.5 w-3.5" />
                Tag khu vực:
              </div>
              <div className="flex flex-1 flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant={tagFilter === 'all' ? 'default' : 'outline'}
                  onClick={() => setTagFilter('all')}
                  className="rounded-full"
                >
                  Tất cả ({centers.length})
                </Button>
                {tagCounts.entries.map(([tag, count]) => {
                  const selected =
                    tagFilter.toLowerCase() === tag.toLowerCase()
                  return (
                    <Button
                      key={tag}
                      type="button"
                      size="xs"
                      variant={selected ? 'default' : 'outline'}
                      onClick={() => setTagFilter(selected ? 'all' : tag)}
                      className="rounded-full"
                    >
                      {tag}
                      <span
                        className={cn(
                          'ml-0.5 rounded-full px-1.5 py-0 text-[10px] font-semibold',
                          selected
                            ? 'bg-primary-foreground/20 text-primary-foreground'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {count}
                      </span>
                    </Button>
                  )
                })}
                {tagCounts.untaggedCount > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant={
                      tagFilter === UNTAGGED_FILTER_VALUE
                        ? 'destructive'
                        : 'outline'
                    }
                    onClick={() =>
                      setTagFilter(
                        tagFilter === UNTAGGED_FILTER_VALUE
                          ? 'all'
                          : UNTAGGED_FILTER_VALUE,
                      )
                    }
                    className="rounded-full"
                  >
                    Chưa gắn tag ({tagCounts.untaggedCount})
                  </Button>
                )}
              </div>
            </div>

            {/* Active filter status bar */}
            <Flex
              align="center"
              justify="between"
              wrap="wrap"
              gap="sm"
              className="border-t border-border pt-3"
            >
              <Text size="sm" color="secondary">
                Hiển thị{' '}
                <strong className="font-semibold text-foreground">
                  {filteredCenters.length}
                </strong>{' '}
                / {centers.length} cơ sở
                {activeFilterCount > 0 && (
                  <span className="ml-2 text-xs text-primary font-medium">
                    ({activeFilterCount} bộ lọc đang áp dụng)
                  </span>
                )}
              </Text>

              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={clearAllFilters}
                  className="text-primary hover:text-primary"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Đặt lại bộ lọc
                </Button>
              )}
            </Flex>
          </CardContent>
        </Card>

        {/* Main Data Card */}
        <Card padding="none" className="overflow-hidden">
          {loading ? (
            <Box className="flex items-center justify-center py-20">
              <LoadingSpinner size="md">Đang tải danh sách cơ sở...</LoadingSpinner>
            </Box>
          ) : filteredCenters.length === 0 ? (
            <EmptyState
              icon={Building2}
              title={
                centers.length === 0
                  ? 'Chưa có cơ sở nào'
                  : 'Không tìm thấy cơ sở phù hợp'
              }
              description={
                centers.length === 0
                  ? 'Nhấn "Thêm cơ sở" để khởi tạo cơ sở đầu tiên trên hệ thống.'
                  : 'Thử điều chỉnh từ khóa tìm kiếm hoặc xóa bộ lọc đang áp dụng.'
              }
              action={
                centers.length === 0 ? (
                  <Button variant="mindx" onClick={openCreateModal}>
                    <Plus className="h-4 w-4" />
                    Thêm cơ sở
                  </Button>
                ) : (
                  <Button variant="outline" onClick={clearAllFilters}>
                    <RotateCcw className="h-4 w-4" />
                    Xóa tất cả bộ lọc
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:rounded-none">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[130px]">Mã cơ sở</TableHead>
                      <TableHead className="min-w-[230px]">Tên cơ sở</TableHead>
                      <TableHead className="w-[155px]">Tag khu vực</TableHead>
                      <TableHead className="min-w-[260px]">Địa chỉ</TableHead>
                      <TableHead className="w-[150px]">Trạng thái</TableHead>
                      <TableHead className="w-[100px] text-right">Thao tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredCenters.map((center) => {
                      const isActive = center.status === CENTER_STATUS.ACTIVE
                      const isToggling = togglingIds.has(center.id)
                      const addressText = (
                        center.address ||
                        center.full_address ||
                        ''
                      ).trim()
                      const mapHref = (
                        center.map_link ||
                        center.map_url ||
                        ''
                      ).trim()
                      const showDisplayName =
                        center.display_name &&
                        center.display_name.trim().toLowerCase() !==
                          center.full_name.trim().toLowerCase()

                      return (
                        <TableRow
                          key={center.id}
                          className={cn(!isActive && 'bg-muted/35 opacity-80')}
                        >
                          {/* Mã cơ sở */}
                          <TableCell className="align-top">
                            <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-1 font-mono text-xs font-semibold text-foreground">
                              {center.short_code}
                            </span>
                          </TableCell>

                          {/* Tên cơ sở + metadata */}
                          <TableCell className="align-top">
                            <div className="space-y-1">
                              <div className="font-semibold text-foreground leading-snug">
                                {center.full_name}
                              </div>
                              {showDisplayName && (
                                <div className="text-xs text-muted-foreground">
                                  Hiển thị: {center.display_name}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                                {center.email && (
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="h-3 w-3 shrink-0" />
                                    <span className="truncate max-w-[210px]">
                                      {center.email}
                                    </span>
                                  </span>
                                )}
                                {center.hotline && (
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="h-3 w-3 shrink-0" />
                                    {center.hotline}
                                  </span>
                                )}
                                {center.manager_count > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title="Số tài khoản quản lý được gán trực tiếp cơ sở này"
                                  >
                                    <Users className="h-3 w-3 shrink-0" />
                                    {center.manager_count} quản lý
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* Tag khu vực */}
                          <TableCell className="align-top">
                            <div className="flex flex-col items-start gap-1">
                              {center.tag ? (
                                <Badge
                                  variant={getTagBadgeVariant(center.tag)}
                                  size="sm"
                                  shape="pill"
                                  icon={Tag}
                                >
                                  {center.tag}
                                </Badge>
                              ) : (
                                <Badge variant="slate" size="sm" shape="pill">
                                  Chưa gắn tag
                                </Badge>
                              )}
                              {center.region && (
                                <span className="text-[11px] text-muted-foreground">
                                  Region: {center.region}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          {/* Địa chỉ */}
                          <TableCell className="align-top">
                            {addressText ? (
                              <div className="space-y-1">
                                <p
                                  className="line-clamp-2 text-sm text-foreground leading-relaxed"
                                  title={addressText}
                                >
                                  {addressText}
                                </p>
                                {mapHref && (
                                  <a
                                    href={mapHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-medium text-info hover:underline"
                                  >
                                    <MapPin className="h-3 w-3" />
                                    Xem bản đồ
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs italic text-muted-foreground">
                                Chưa cập nhật địa chỉ
                              </span>
                            )}
                          </TableCell>

                          {/* Trạng thái toggle */}
                          <TableCell className="align-top">
                            <CenterStatusSwitch
                              checked={isActive}
                              loading={isToggling}
                              label={`Chuyển trạng thái cơ sở ${center.full_name}`}
                              onToggle={() => void handleToggleStatus(center)}
                            />
                          </TableCell>

                          {/* Thao tác */}
                          <TableCell className="align-top text-right">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditModal(center)}
                              aria-label={`Chỉnh sửa cơ sở ${center.full_name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Sửa
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card List */}
              <div className="divide-y divide-border md:hidden">
                {filteredCenters.map((center) => {
                  const isActive = center.status === CENTER_STATUS.ACTIVE
                  const isToggling = togglingIds.has(center.id)
                  const addressText = (
                    center.address ||
                    center.full_address ||
                    ''
                  ).trim()
                  const mapHref = (
                    center.map_link ||
                    center.map_url ||
                    ''
                  ).trim()

                  return (
                    <div
                      key={center.id}
                      className={cn(
                        'p-4 space-y-3',
                        !isActive && 'bg-muted/35 opacity-85',
                      )}
                    >
                      <Flex align="start" justify="between" gap="sm">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                              {center.short_code}
                            </span>
                            {center.tag ? (
                              <Badge
                                variant={getTagBadgeVariant(center.tag)}
                                size="xs"
                                shape="pill"
                              >
                                {center.tag}
                              </Badge>
                            ) : (
                              <Badge variant="slate" size="xs" shape="pill">
                                Chưa gắn tag
                              </Badge>
                            )}
                          </div>
                          <h3 className="font-semibold text-foreground leading-snug">
                            {center.full_name}
                          </h3>
                          {center.region && (
                            <p className="text-xs text-muted-foreground">
                              Region: {center.region}
                            </p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => openEditModal(center)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Sửa
                        </Button>
                      </Flex>

                      <div className="text-xs text-muted-foreground space-y-1">
                        <div className="flex items-start gap-1.5">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            {addressText || 'Chưa cập nhật địa chỉ'}
                          </span>
                        </div>
                        {mapHref && (
                          <a
                            href={mapHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-info hover:underline pl-5"
                          >
                            Xem trên Google Maps
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <Flex
                        align="center"
                        justify="between"
                        className="border-t border-border pt-2.5"
                      >
                        <span className="text-xs text-muted-foreground">
                          Trạng thái hoạt động
                        </span>
                        <CenterStatusSwitch
                          checked={isActive}
                          loading={isToggling}
                          label={`Chuyển trạng thái cơ sở ${center.full_name}`}
                          onToggle={() => void handleToggleStatus(center)}
                        />
                      </Flex>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </Card>

        {/* Add / Edit Modal */}
        <CenterFormModal
          open={modalOpen}
          mode={modalMode}
          initialCenter={editingCenter}
          availableTags={availableTags}
          availableRegions={availableRegions}
          saving={saving}
          onClose={() => {
            if (!saving) {
              setModalOpen(false)
              setEditingCenter(null)
            }
          }}
          onSubmit={handleSaveCenter}
        />
      </PageLayoutContent>
    </PageLayout>
  )
}
