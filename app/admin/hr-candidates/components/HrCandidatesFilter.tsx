'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ExternalLink, RefreshCw, Search } from 'lucide-react';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils';

interface HrCandidatesFilterProps {
  searchInput: string;
  setSearchInput: (val: string) => void;
  statusFilter: string;
  setStatusFilter: (val: string) => void;
  genFilter: string;
  setGenFilter: (val: string) => void;
  genSort: 'none' | 'asc' | 'desc';
  setGenSort: (val: 'none' | 'asc' | 'desc') => void;
  availableGens: string[];
  refreshing: boolean;
  onRefresh: () => void;
  publicFormHref: string;
}

const STATUS_OPTIONS: SearchableSelectOption[] = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'unassigned', label: 'Chưa có GEN' },
  { value: 'assigned', label: 'Đã có GEN' },
  { value: 'new', label: 'Mới' },
  { value: 'in_training', label: 'Đang đào tạo' },
  { value: 'passed', label: 'Đạt' },
  { value: 'failed', label: 'Không đạt' },
  { value: 'dropped', label: 'Bỏ học' },
];

const GEN_SORT_OPTIONS: SearchableSelectOption[] = [
  { value: 'none', label: 'Sắp xếp GEN' },
  { value: 'asc', label: 'GEN tăng dần' },
  { value: 'desc', label: 'GEN giảm dần' },
];

export default function HrCandidatesFilter({
  searchInput,
  setSearchInput,
  statusFilter,
  setStatusFilter,
  genFilter,
  setGenFilter,
  genSort,
  setGenSort,
  availableGens,
  refreshing,
  onRefresh,
  publicFormHref,
}: HrCandidatesFilterProps) {
  const genOptions = useMemo<SearchableSelectOption[]>(() => {
    const sorted = [...availableGens].sort((a, b) =>
      formatGenDisplayLabel(b).localeCompare(formatGenDisplayLabel(a), 'vi', { numeric: true }),
    );
    return [
      { value: 'all', label: 'Lọc theo GEN' },
      { value: '__unassigned__', label: '-- Chưa có GEN --', searchText: 'chua co gen chua xep' },
      ...sorted.map((gen) => {
        const label = formatGenDisplayLabel(gen);
        return {
          value: gen,
          label,
          searchText: `${label} ${gen}`,
        };
      }),
    ];
  }, [availableGens]);

  return (
    <div className="border-b border-gray-200 bg-gray-50/30 p-4 sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        {/* Search */}
        <div className="relative flex-1 max-w-full lg:max-w-md">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
            <Search className="h-4 w-4 text-gray-400" />
          </div>
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên, email, SĐT..."
            className="block h-10 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-gray-900 shadow-sm outline-none transition focus:border-[#a1001f] focus:ring-4 focus:ring-[#a1001f]/10"
          />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchableSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_OPTIONS}
            placeholder="Tất cả trạng thái"
            searchPlaceholder="Tìm trạng thái..."
            className="w-full sm:w-[175px]"
            menuMinWidth={200}
            ariaLabel="Lọc theo trạng thái"
          />

          <SearchableSelect
            value={genFilter}
            onChange={setGenFilter}
            options={genOptions}
            placeholder="Lọc theo GEN"
            searchPlaceholder="Tìm GEN hoặc Tỉnh..."
            emptyText="Không tìm thấy GEN / Tỉnh"
            className="w-full sm:w-[175px]"
            menuMinWidth={220}
            ariaLabel="Lọc theo GEN hoặc Tỉnh"
          />

          <SearchableSelect
            value={genSort}
            onChange={(val) => setGenSort(val as 'none' | 'asc' | 'desc')}
            options={GEN_SORT_OPTIONS}
            placeholder="Sắp xếp GEN"
            searchPlaceholder="Tìm kiểu sắp xếp..."
            className="w-full sm:w-[165px]"
            menuMinWidth={190}
            ariaLabel="Sắp xếp theo GEN"
          />

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#f3b4bd] bg-white px-4 text-sm font-semibold text-[#a1001f] shadow-sm transition hover:bg-[#a1001f]/5 active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Làm mới</span>
          </button>

          <Link
            href={publicFormHref}
            target="_blank"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#a1001f] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#880019] active:scale-95 disabled:opacity-50"
          >
            <ExternalLink className="h-4 w-4" />
            <span className="hidden sm:inline">Form ứng viên</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
