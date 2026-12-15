'use client'

import { useId, useState, useEffect } from 'react'
import Select from 'react-select'
import { cn } from '@/lib/utils'
import { matchesSelectSearch, type SearchSelectOption } from '@/lib/select-search'

export type { SearchSelectOption } from '@/lib/select-search'

/** Searchable reference selector with keyboard support and a portal above modal content. */
export function SearchSelect({ value, onChange, options, label, placeholder = 'Chọn...', disabled, searchable = true, className }: {
  value: string; onChange: (value: string) => void; options: SearchSelectOption[]; label: string
  placeholder?: string; disabled?: boolean; searchable?: boolean; className?: string
}) {
  const id = useId()
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  useEffect(() => setPortal(document.body), [])
  return <Select<SearchSelectOption>
    instanceId={id} inputId={`react-select-${id}-input`} aria-label={label} unstyled
    value={options.find(option => option.value === value) || null}
    onChange={option => onChange(option?.value || '')}
    options={options} isDisabled={disabled} isSearchable={searchable}
    filterOption={(option, query) => matchesSelectSearch(option.data, query)}
    placeholder={placeholder} menuPortalTarget={portal} menuPosition="fixed"
    menuPlacement="auto" maxMenuHeight={260}
    className={cn('min-w-0 text-sm', className)}
    styles={{ menuPortal: base => ({ ...base, zIndex: 1500 }) }}
    classNames={{
      control: state => cn('min-h-10 rounded-lg border bg-background px-3 shadow-sm', state.isFocused ? 'border-primary ring-2 ring-ring/20' : 'border-border', state.isDisabled && 'bg-muted opacity-70'),
      valueContainer: () => 'gap-1 py-2', input: () => 'text-foreground',
      singleValue: () => 'text-foreground', placeholder: () => 'text-muted-foreground',
      menu: () => 'mt-1 overflow-hidden rounded-lg border border-border bg-background p-1 shadow-lg',
      option: state => cn('cursor-pointer rounded-md px-3 py-2', state.isSelected ? 'bg-primary/10 text-primary' : state.isFocused ? 'bg-muted text-foreground' : 'text-foreground'),
      dropdownIndicator: () => 'ml-2 text-muted-foreground', noOptionsMessage: () => 'px-3 py-4 text-muted-foreground',
    }}
    formatOptionLabel={(option, meta) => <span className="block min-w-0"><span className="block truncate font-medium">{option.label}</span>{meta.context === 'menu' && option.subtext && <span className="block truncate text-xs text-muted-foreground">{option.subtext}</span>}</span>}
    noOptionsMessage={() => 'Không có kết quả phù hợp'}
  />
}
