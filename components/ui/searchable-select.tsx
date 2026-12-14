'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SearchableSelectOption {
  value: string;
  label: string;
  subtext?: string;
  searchText?: string;
}

export interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  buttonClassName?: string;
  menuMinWidth?: number;
  ariaLabel?: string;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  searchPlaceholder = 'Nhập để tìm nhanh...',
  emptyText = 'Không tìm thấy dữ liệu phù hợp',
  disabled = false,
  searchable = true,
  className,
  buttonClassName,
  menuMinWidth,
  ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
    maxListHeight: number;
  } | null>(null);

  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return options;
    return options.filter((opt) => {
      const haystack = normalizeSearchText(
        opt.searchText || `${opt.label} ${opt.subtext || ''}`,
      );
      return haystack.includes(q);
    });
  }, [options, query]);

  const hasSubtext = useMemo(
    () => options.some((opt) => Boolean(opt.subtext)),
    [options],
  );

  const fixedListHeight = useMemo(() => {
    const rowHeight = hasSubtext ? 58 : 40;
    const naturalHeight = Math.max(options.length, 1) * rowHeight + 8;
    return Math.min(260, Math.max(88, naturalHeight));
  }, [options.length, hasSubtext]);

  const updatePosition = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const desiredWidth = Math.max(rect.width, menuMinWidth ?? 0);
    const width = Math.min(desiredWidth, viewportWidth - 16);
    const left = Math.min(Math.max(8, rect.left), viewportWidth - width - 8);

    const headerOffset = searchable ? 64 : 16;
    const listHeight = Math.min(fixedListHeight, Math.max(120, viewportHeight - headerOffset - 32));
    const totalHeight = listHeight + headerOffset;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < totalHeight && spaceAbove > spaceBelow;

    setCoords({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
      openUpward,
      maxListHeight: listHeight,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, fixedListHeight]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setHighlightedIndex(0);
      return;
    }

    const selectedIdx = filteredOptions.findIndex((o) => o.value === value);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);

    const focusTimer = window.setTimeout(() => {
      if (searchable) {
        searchInputRef.current?.focus();
      }
    }, 10);

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (highlightedIndex >= filteredOptions.length) {
      setHighlightedIndex(0);
    }
  }, [filteredOptions.length, highlightedIndex]);

  const handleSelectOption = (optValue: string) => {
    onChange(optValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      const next = (highlightedIndex + 1) % filteredOptions.length;
      setHighlightedIndex(next);
      optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      const next = (highlightedIndex - 1 + filteredOptions.length) % filteredOptions.length;
      setHighlightedIndex(next);
      optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      if (filteredOptions[highlightedIndex]) {
        event.preventDefault();
        handleSelectOption(filteredOptions[highlightedIndex].value);
      }
    }
  };

  const popover =
    open && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-[1500] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_18px_50px_-18px_rgba(15,23,42,0.35)] ring-1 ring-black/5"
            onClick={(e) => e.stopPropagation()}
          >
            {searchable && (
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={searchPlaceholder}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#a1001f] focus:bg-white focus:ring-2 focus:ring-[#a1001f]/15"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            <div
              id={listboxId}
              role="listbox"
              style={{ height: coords.maxListHeight }}
              className="space-y-0.5 overflow-y-auto overscroll-contain pr-0.5 custom-scrollbar"
            >
              {filteredOptions.length > 0 ? (
                filteredOptions.map((option, index) => {
                  const isSelected = option.value === value;
                  const isHighlighted = index === highlightedIndex;
                  return (
                    <button
                      key={`${option.value}::${index}`}
                      ref={(el) => {
                        optionRefs.current[index] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(index)}
                      onClick={() => handleSelectOption(option.value)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition',
                        isSelected
                          ? 'bg-[#a1001f]/10 text-[#a1001f]'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900'
                            : 'text-slate-700 hover:bg-slate-50',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-sm', isSelected ? 'font-bold' : 'font-semibold')}>
                          {option.label}
                        </span>
                        {option.subtext ? (
                          <span
                            className={cn(
                              'mt-0.5 block truncate text-xs font-normal',
                              isSelected ? 'text-[#a1001f]/80' : 'text-slate-500',
                            )}
                          >
                            {option.subtext}
                          </span>
                        ) : null}
                      </span>
                      {isSelected ? <Check className="h-4 w-4 shrink-0 text-[#a1001f]" /> : null}
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-6 text-center text-xs font-medium text-slate-500">
                  {emptyText}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className={cn('relative', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel}
        aria-controls={listboxId}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (disabled) return;
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!disabled) setOpen(true);
          }
        }}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-sm outline-none transition',
          open
            ? 'border-[#a1001f] ring-4 ring-[#a1001f]/10'
            : 'border-slate-300 hover:border-slate-400',
          selectedOption ? 'font-semibold text-slate-900' : 'font-normal text-slate-400',
          disabled && 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-70',
          buttonClassName,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
            open && 'rotate-180 text-[#a1001f]',
          )}
        />
      </button>
      {popover}
    </div>
  );
}
