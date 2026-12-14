'use client';
import { useQueryState, isQueryUserEdit, resetQueryPage } from '@/lib/use-query-state';

import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  WandSparkles,
  Plus,
  Loader2,
  X,
  ArrowDownAZ,
  ArrowUpZA,
  Trash2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import {
  buildGenName,
  formatGenDisplayLabel,
  getGenDedupeKey,
  type GenType,
} from '@/lib/hr-gen-utils';
import { GenEntry, GenTrainingProgressStatus } from '../types';

interface GenSidebarProps {
  isOpen: boolean;
  onToggle: () => void;
  genEntries: GenEntry[];
  activeGenKey: string;
  onSelectGen: (entry: GenEntry) => void;
  // For Planner tab specific actions
  showCreateGen?: boolean;
  newGenType?: GenType;
  onNewGenTypeChange?: (val: GenType) => void;
  newGenNumber?: string;
  onNewGenNumberChange?: (val: string) => void;
  onAutoCreateGen?: () => void;
  onCreateGen?: () => void;
  creatingGen?: boolean;
  suggestedNextGen?: string;
  // Delete action (HR & super_admin only)
  canDeleteGen?: boolean;
  onRequestDeleteGen?: (entry: GenEntry) => void;
}

const GEN_PAGE_SIZE = 5;

const GEN_TYPE_OPTIONS: SearchableSelectOption[] = [
  { value: 'GEN', label: 'GEN', searchText: 'gen' },
  { value: 'TINH', label: 'Tỉnh', searchText: 'tinh tỉnh' },
];

function normalizeSearchStr(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function sortGenEntries(a: GenEntry, b: GenEntry, order: 'asc' | 'desc') {
  const labelA = formatGenDisplayLabel(a.genCode);
  const labelB = formatGenDisplayLabel(b.genCode);
  const compareByCode = labelA.localeCompare(labelB, 'vi', { numeric: true });
  if (compareByCode !== 0) {
    return order === 'desc' ? -compareByCode : compareByCode;
  }
  return a.regionCode.localeCompare(b.regionCode, 'vi');
}

function buildPageTabs(totalPages: number, currentPage: number): Array<number | 'gap'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set([1, totalPages, currentPage, currentPage - 1, currentPage + 1]);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }

  const sortedPages = Array.from(pages)
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);

  return sortedPages.reduce<Array<number | 'gap'>>((acc, page, index) => {
    if (index > 0 && page - sortedPages[index - 1] > 1) acc.push('gap');
    acc.push(page);
    return acc;
  }, []);
}

const PROGRESS_STYLES: Record<GenTrainingProgressStatus, string> = {
  not_open: 'border-slate-200 bg-slate-50 text-slate-600',
  in_progress: 'border-sky-200 bg-sky-50 text-sky-700',
  completed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

export default function GenSidebar({
  isOpen,
  onToggle,
  genEntries,
  activeGenKey,
  onSelectGen,
  showCreateGen,
  newGenType = 'GEN',
  onNewGenTypeChange,
  newGenNumber = '',
  onNewGenNumberChange,
  onAutoCreateGen,
  onCreateGen,
  creatingGen,
  suggestedNextGen,
  canDeleteGen = false,
  onRequestDeleteGen,
}: GenSidebarProps) {
  const [genSearchInput, setGenSearchInput] = useQueryState<string>('genSearch', '');
  const [genSortOrder, setGenSortOrder] = useQueryState<'asc' | 'desc'>('genOrder', 'desc', { values: ['asc', 'desc'] });
  const [genPage, setGenPage] = useQueryState<number>('genPage', 1);
  const [recentGenKeys, setRecentGenKeys] = useState<string[]>([]);

  useEffect(() => {
    void (isQueryUserEdit() && resetQueryPage(setGenPage));
  }, [genSearchInput, genSortOrder, genEntries.length]);

  useEffect(() => {
    if (!activeGenKey) return;
    setRecentGenKeys((previous) => [
      activeGenKey,
      ...previous.filter((key) => key !== activeGenKey),
    ].slice(0, 8));
    void (isQueryUserEdit() && resetQueryPage(setGenPage));
  }, [activeGenKey]);

  const existingDedupeKeys = useMemo(
    () => new Set(genEntries.map((entry) => getGenDedupeKey(entry.genCode))),
    [genEntries],
  );

  const previewNewGenName = useMemo(
    () => buildGenName(newGenType, newGenNumber),
    [newGenType, newGenNumber],
  );

  const isDuplicateDraft = Boolean(
    previewNewGenName && existingDedupeKeys.has(getGenDedupeKey(previewNewGenName)),
  );

  const filteredGens = useMemo(() => {
    const normalized = normalizeSearchStr(genSearchInput);
    const candidates = normalized
      ? genEntries.filter((entry) => {
          const displayLabel = formatGenDisplayLabel(entry.genCode);
          return normalizeSearchStr(`${displayLabel} ${entry.genCode} ${entry.regionLabel}`).includes(normalized);
        })
      : genEntries;

    return [...candidates].sort((a, b) => {
      const recentA = recentGenKeys.indexOf(a.key);
      const recentB = recentGenKeys.indexOf(b.key);
      if (recentA !== recentB) {
        if (recentA === -1) return 1;
        if (recentB === -1) return -1;
        return recentA - recentB;
      }
      return sortGenEntries(a, b, genSortOrder);
    });
  }, [genEntries, genSearchInput, genSortOrder, recentGenKeys]);

  const genPageCount = Math.max(1, Math.ceil(filteredGens.length / GEN_PAGE_SIZE));
  const currentGenPage = Math.min(genPage, genPageCount);
  const pagedGens = filteredGens.slice(
    (currentGenPage - 1) * GEN_PAGE_SIZE,
    currentGenPage * GEN_PAGE_SIZE,
  );
  const pageTabs = buildPageTabs(genPageCount, currentGenPage);

  const handleSelectEntry = (entry: GenEntry) => {
    setRecentGenKeys((previous) => [
      entry.key,
      ...previous.filter((key) => key !== entry.key),
    ].slice(0, 8));
    setGenPage(1);
    onSelectGen(entry);
  };

  return (
    <AnimatePresence mode="wait">
      {isOpen ? (
        <motion.aside
          key="sidebar-open"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: 'easeInOut' }}
          className="relative flex w-full shrink-0 flex-col xl:w-80"
        >
          <div className="flex h-full w-full flex-col space-y-4">
            {/* Create GEN / Tỉnh Section */}
            {showCreateGen && (
              <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-gray-900">Tạo GEN / Tỉnh mới</p>
                  <button
                    type="button"
                    onClick={onToggle}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-400 hover:bg-gray-50 hover:text-gray-900 transition-all duration-300 hover:rotate-90 hover:shadow-sm"
                    title="Đóng bộ lọc"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <SearchableSelect
                      value={newGenType}
                      onChange={(val) => onNewGenTypeChange?.(val as GenType)}
                      options={GEN_TYPE_OPTIONS}
                      placeholder="Loại"
                      searchPlaceholder="Tìm loại..."
                      disabled={creatingGen}
                      className="w-24 shrink-0"
                      menuMinWidth={160}
                      ariaLabel="Chọn loại GEN hoặc Tỉnh"
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={newGenNumber}
                      onChange={(e) => onNewGenNumberChange?.(e.target.value.replace(/\D/g, ''))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !creatingGen && !isDuplicateDraft) {
                          e.preventDefault();
                          onCreateGen?.();
                        }
                      }}
                      placeholder="Nhập số..."
                      aria-label="Nhập số GEN hoặc Tỉnh"
                      className={`h-10 w-full min-w-0 flex-1 rounded-xl border bg-white px-3 text-sm font-semibold outline-none focus:ring-4 ${
                        isDuplicateDraft
                          ? 'border-red-400 text-red-700 focus:border-red-500 focus:ring-red-500/10'
                          : 'border-gray-300 text-gray-900 focus:border-[#a1001f] focus:ring-[#a1001f]/10'
                      }`}
                    />
                  </div>

                  {isDuplicateDraft && previewNewGenName && (
                    <p className="text-[11px] font-semibold text-red-600">
                      {previewNewGenName} đã tồn tại — vui lòng chọn số khác.
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onAutoCreateGen}
                      disabled={creatingGen}
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-60"
                      title={`Tự động tạo ${suggestedNextGen}`}
                    >
                      {creatingGen ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      ) : (
                        <WandSparkles className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">Tạo nhanh {suggestedNextGen}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onCreateGen}
                      disabled={creatingGen || !previewNewGenName || isDuplicateDraft}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl bg-[#a1001f] px-3.5 text-xs font-bold text-white transition-colors hover:bg-[#880019] disabled:cursor-not-allowed disabled:opacity-50"
                      title={previewNewGenName ? `Tạo ${previewNewGenName}` : 'Nhập số để tạo'}
                    >
                      {creatingGen ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>Tạo</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* GEN List Section */}
            <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm flex flex-col flex-1 min-h-0">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-gray-900">Bộ lọc GEN / Tỉnh</p>
                <div className="flex items-center gap-2">
                  <span className="whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gray-400">
                    {genEntries.length} mục
                  </span>
                  <button
                    type="button"
                    onClick={onToggle}
                    className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2 text-[10px] font-bold text-gray-500 transition hover:border-[#a1001f]/30 hover:bg-[#a1001f]/5 hover:text-[#a1001f]"
                    title="Thu gọn bộ lọc GEN"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
                    Thu gọn
                  </button>
                </div>
              </div>
              <div className="mb-2 space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <input
                    value={genSearchInput}
                    onChange={(e) => setGenSearchInput(e.target.value)}
                    placeholder="Tìm GEN hoặc Tỉnh..."
                    className="w-full rounded-xl border border-gray-300 bg-white py-2 pl-9 pr-14 text-sm outline-none focus:border-[#a1001f] focus:ring-4 focus:ring-[#a1001f]/10"
                  />
                  <button
                    type="button"
                    onClick={() => setGenSortOrder((order) => (order === 'asc' ? 'desc' : 'asc'))}
                    title={genSortOrder === 'asc' ? 'Cũ nhất trước' : 'Mới nhất trước'}
                    className="absolute right-1.5 top-1/2 inline-flex h-8 min-w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-[#a1001f] px-2 text-[10px] font-black uppercase text-white shadow-sm transition hover:bg-[#87001a]"
                  >
                    {genSortOrder === 'asc' ? <ArrowDownAZ className="h-4 w-4" /> : <ArrowUpZA className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1 pr-1">
                {pagedGens.map((entry) => {
                  const isActive = activeGenKey === entry.key;
                  const progress = entry.trainingProgress;
                  const displayLabel = formatGenDisplayLabel(entry.genCode);

                  return (
                    <div
                      key={entry.key}
                      className={`group/gen flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all ${
                        isActive
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-700 shadow-sm'
                          : 'border-transparent bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectEntry(entry)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-sm font-extrabold ${isActive ? 'text-emerald-700' : 'text-gray-900'}`}>
                            {displayLabel}
                          </span>
                          {entry.isTeacher4Plus && (
                            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none text-amber-700">
                              T4+
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[10px] font-medium text-gray-400 mt-0.5">{entry.regionLabel}</p>
                        {progress && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${PROGRESS_STYLES[progress.status]}`}>
                              {progress.label}
                            </span>
                            <span className="text-[10px] font-semibold text-gray-400">
                              {progress.helper}
                            </span>
                          </div>
                        )}
                      </button>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-gray-400">
                            {entry.count} UV
                          </span>
                          {canDeleteGen && entry.id && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestDeleteGen?.(entry);
                              }}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-lg border border-transparent text-gray-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 ${
                                isActive
                                  ? 'opacity-75 hover:opacity-100'
                                  : 'opacity-0 group-hover/gen:opacity-100 max-lg:opacity-60'
                              }`}
                              title={`Xóa ${displayLabel}`}
                              aria-label={`Xóa ${displayLabel}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {progress?.sessionCount ? (
                          <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-black text-gray-500">
                            {progress.sessionCount} buổi
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {filteredGens.length === 0 && (
                  <p className="py-8 text-center text-xs text-gray-400 font-medium italic">Không tìm thấy GEN / Tỉnh phù hợp</p>
                )}
              </div>

              {filteredGens.length > GEN_PAGE_SIZE && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
                  <p className="text-[10px] font-bold uppercase text-gray-400">
                    {((currentGenPage - 1) * GEN_PAGE_SIZE) + 1}-{Math.min(currentGenPage * GEN_PAGE_SIZE, filteredGens.length)} / {filteredGens.length}
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setGenPage((page) => Math.max(1, page - 1))}
                      disabled={currentGenPage <= 1}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                      title="Trang trước"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    {pageTabs.map((page, index) =>
                      page === 'gap' ? (
                        <span key={`gap-${index}`} className="px-1 text-[10px] font-bold text-gray-300">...</span>
                      ) : (
                        <button
                          key={page}
                          type="button"
                          onClick={() => setGenPage(page)}
                          className={`h-7 min-w-7 rounded-lg px-2 text-[11px] font-black transition ${
                            page === currentGenPage
                              ? 'bg-[#a1001f] text-white shadow-sm'
                              : 'border border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                          }`}
                        >
                          {page}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      onClick={() => setGenPage((page) => Math.min(genPageCount, page + 1))}
                      disabled={currentGenPage >= genPageCount}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                      title="Trang sau"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </motion.aside>
      ) : (
        <motion.div
          key="sidebar-closed"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          className="flex flex-col gap-3"
        >
          {/* Minimized toggle placeholder */}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
