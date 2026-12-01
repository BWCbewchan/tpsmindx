'use client'

import { cn } from '@/lib/utils'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

export type FacilityEvaluationSelectOption = {
  value: string
  label: string
  description?: string
}

type FacilityEvaluationSelectProps = {
  value: string
  onChange: (value: string) => void
  options: FacilityEvaluationSelectOption[]
  placeholder: string
  disabled?: boolean
  ariaLabel: string
  icon?: ReactNode
  className?: string
  buttonClassName?: string
  emptyMessage?: string
}

export function FacilityEvaluationSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  ariaLabel,
  icon,
  className,
  buttonClassName,
  emptyMessage = 'Chưa có lựa chọn phù hợp',
}: FacilityEvaluationSelectProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const listboxId = useId()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value],
  )

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (!open) return
    const selectedIndex = options.findIndex((option) => option.value === value)
    const nextIndex = selectedIndex >= 0 ? selectedIndex : 0
    setActiveIndex(nextIndex)
    window.requestAnimationFrame(() => optionRefs.current[nextIndex]?.focus())
  }, [open, options, value])

  function selectOption(option: FacilityEvaluationSelectOption) {
    onChange(option.value)
    setOpen(false)
  }

  function moveActiveIndex(direction: 1 | -1) {
    if (options.length === 0) return
    const nextIndex = (activeIndex + direction + options.length) % options.length
    setActiveIndex(nextIndex)
    optionRefs.current[nextIndex]?.focus()
  }

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen(true)
          }
          if (event.key === 'Escape') setOpen(false)
        }}
        role="combobox"
        aria-label={ariaLabel}
        aria-controls={listboxId}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={cn(
          'group flex min-h-11 w-full items-center gap-3 rounded-xl border border-gray-300 bg-white px-3 py-2 text-left shadow-sm transition-all',
          'hover:border-[#a1001f]/40 hover:shadow-md focus:border-[#a1001f] focus:outline-none focus:ring-2 focus:ring-[#a1001f]/15',
          'disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400 disabled:shadow-none',
          buttonClassName,
        )}
      >
        {icon ? (
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#fff2f4] text-[#a1001f]',
              disabled && 'bg-gray-200 text-gray-400',
            )}
          >
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate text-sm font-semibold',
              selectedOption ? 'text-gray-950' : 'text-gray-500',
              disabled && 'text-gray-400',
            )}
          >
            {selectedOption?.label || placeholder}
          </span>
          {selectedOption?.description ? (
            <span className="mt-0.5 block truncate text-xs font-medium text-gray-500">
              {selectedOption.description}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-gray-500 transition-transform duration-200',
            open && 'rotate-180 text-[#a1001f]',
          )}
        />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl shadow-gray-950/10">
          <div id={listboxId} role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto">
            {options.length > 0 ? (
              options.map((option, index) => {
                const selected = option.value === value
                return (
                  <button
                    key={option.value}
                    ref={(element) => {
                      optionRefs.current[index] = element
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={index === activeIndex ? 0 : -1}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectOption(option)}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown') {
                        event.preventDefault()
                        moveActiveIndex(1)
                      }
                      if (event.key === 'ArrowUp') {
                        event.preventDefault()
                        moveActiveIndex(-1)
                      }
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        selectOption(option)
                      }
                      if (event.key === 'Escape' || event.key === 'Tab') setOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#a1001f]/20',
                      selected
                        ? 'bg-[#fff2f4] text-[#8d001b]'
                        : 'text-gray-800 hover:bg-gray-100',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{option.label}</span>
                      {option.description ? (
                        <span
                          className={cn(
                            'mt-0.5 block truncate text-xs font-medium',
                            selected ? 'text-[#a1001f]/75' : 'text-gray-500',
                          )}
                        >
                          {option.description}
                        </span>
                      ) : null}
                    </span>
                    {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
                  </button>
                )
              })
            ) : (
              <div className="px-3 py-3 text-sm font-medium text-gray-500">{emptyMessage}</div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
