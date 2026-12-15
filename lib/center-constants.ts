import type { BadgeProps } from '@/components/ui/badge'

export const CENTER_MANAGEMENT_PATH = '/admin/quan-ly-co-so' as const
export const CENTER_API_PATH = '/api/app-auth/centers' as const

export const CENTER_STATUS = {
  ACTIVE: 'Active',
  DEACTIVE: 'Deactive',
} as const

export type CenterStatus = (typeof CENTER_STATUS)[keyof typeof CENTER_STATUS]

export const CENTER_STATUS_OPTIONS: ReadonlyArray<{
  value: 'all' | CenterStatus
  label: string
}> = [
  { value: 'all', label: 'Tất cả' },
  { value: CENTER_STATUS.ACTIVE, label: 'Đang hoạt động' },
  { value: CENTER_STATUS.DEACTIVE, label: 'Tạm ngưng' },
]

export const CENTER_ADDRESS_FILTER_OPTIONS = [
  { value: 'all', label: 'Tất cả địa chỉ' },
  { value: 'with_address', label: 'Đã có địa chỉ' },
  { value: 'missing_address', label: 'Chưa có địa chỉ' },
] as const

export type CenterAddressFilter =
  (typeof CENTER_ADDRESS_FILTER_OPTIONS)[number]['value']

export const UNTAGGED_FILTER_VALUE = '__untagged__' as const

export const CENTER_TAG_PRESETS = [
  'HCM1',
  'HCM2',
  'HCM3',
  'HCM4',
  'HN1',
  'HN2',
  'ONLINE',
  'Tỉnh phía Nam',
  'Tỉnh Bắc',
  'Tỉnh Trung',
  'Mini Hub Bắc',
  'Mini Hub Nam',
] as const

export const CENTER_REGION_PRESETS = [
  'HCM 1',
  'HCM 2',
  'HCM 3',
  'HCM 4',
  'HN 1',
  'HN 2',
  'ONLINE',
  'TỈNH NAM',
  'TỈNH BẮC',
  'TỈNH TRUNG',
  'MiniBU',
  'HO',
] as const

/**
 * Ánh xạ mặc định từ Tag khu vực sang mã region đang dùng trong hệ thống
 * để đảm bảo tương thích phân quyền (center-access, salary-deals, lịch làm việc...).
 */
export const TAG_TO_DEFAULT_REGION: Record<string, string> = {
  HCM1: 'HCM 1',
  HCM2: 'HCM 2',
  HCM3: 'HCM 3',
  HCM4: 'HCM 4',
  HN1: 'HN 1',
  HN2: 'HN 2',
  ONLINE: 'ONLINE',
  'Tỉnh phía Nam': 'TỈNH NAM',
  'Tỉnh Bắc': 'TỈNH BẮC',
  'Tỉnh Trung': 'TỈNH TRUNG',
  'Mini Hub Bắc': 'MiniBU',
  'Mini Hub Nam': 'MiniBU',
}

export function resolveDefaultRegionFromTag(tag?: string | null): string {
  const cleaned = String(tag ?? '').trim()
  if (!cleaned) return ''
  if (TAG_TO_DEFAULT_REGION[cleaned]) return TAG_TO_DEFAULT_REGION[cleaned]
  const upper = cleaned.toUpperCase()
  for (const [presetTag, region] of Object.entries(TAG_TO_DEFAULT_REGION)) {
    if (presetTag.toUpperCase() === upper) return region
  }
  return cleaned
}

export function getTagBadgeVariant(
  tag?: string | null,
): NonNullable<BadgeProps['variant']> {
  const normalized = String(tag ?? '').trim().toUpperCase()
  if (!normalized) return 'slate'
  if (normalized.startsWith('HCM')) return 'info'
  if (normalized.startsWith('HN')) return 'purple'
  if (normalized === 'ONLINE') return 'emerald'
  if (normalized.startsWith('TỈNH') || normalized.startsWith('TINH')) return 'warning'
  if (normalized.includes('MINI HUB')) return 'pink'
  return 'violet'
}

export function normalizeCenterStatus(value: unknown): CenterStatus {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (normalized === 'deactive' || normalized === 'inactive' || normalized === 'false') {
    return CENTER_STATUS.DEACTIVE
  }
  return CENTER_STATUS.ACTIVE
}

export interface ManagedCenter {
  id: number
  short_code: string
  full_name: string
  display_name: string
  region: string
  tag: string | null
  status: CenterStatus
  address: string | null
  full_address: string | null
  map_link: string | null
  map_url: string | null
  email: string | null
  hotline: string | null
  updated_at: string | null
  manager_count: number
}

export interface CenterSummaryStats {
  total: number
  active: number
  deactive: number
  tagged: number
  untagged: number
}
