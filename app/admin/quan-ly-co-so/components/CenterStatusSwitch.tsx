'use client'

import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface CenterStatusSwitchProps {
  checked: boolean
  disabled?: boolean
  loading?: boolean
  label: string
  onToggle: () => void
  showText?: boolean
}

export function CenterStatusSwitch({
  checked,
  disabled = false,
  loading = false,
  label,
  onToggle,
  showText = true,
}: CenterStatusSwitchProps) {
  return (
    <div className="inline-flex items-center gap-2.5">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled || loading}
        onClick={onToggle}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-fast',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          'disabled:cursor-not-allowed disabled:opacity-60',
          checked ? 'bg-success' : 'bg-neutral-300',
        )}
      >
        <span
          className={cn(
            'pointer-events-none flex h-5 w-5 items-center justify-center rounded-full bg-background shadow-sm transition-transform duration-fast',
            checked ? 'translate-x-5' : 'translate-x-0',
          )}
        >
          {loading && (
            <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
          )}
        </span>
      </button>
      {showText && (
        <span
          className={cn(
            'text-xs font-semibold whitespace-nowrap',
            checked ? 'text-success' : 'text-muted-foreground',
          )}
        >
          {checked ? 'Active' : 'Deactive'}
        </span>
      )}
    </div>
  )
}
