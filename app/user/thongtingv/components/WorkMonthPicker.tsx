import { CalendarDays, Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export default function WorkMonthPicker({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const now = new Date()
  const years = new Map<number, number[]>()
  for (let offset = 0; offset < 18; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    const year = date.getFullYear()
    if (!years.has(year)) years.set(year, [])
    years.get(year)!.unshift(date.getMonth() + 1)
  }

  function select(period: string) {
    onChange(period)
    setOpen(false)
  }
  const [year, month] = value.split('-')
  const label = value === 'all' ? 'Tất cả các tháng' : `Tháng ${Number(month)}/${year}`
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Chọn kỳ công, ${label}`} className="inline-flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:border-[#a1001f] focus-visible:outline-2 focus-visible:outline-[#a1001f] sm:w-48">
          <CalendarDays size={17} className="text-[#a1001f]" />
          {label}
          <ChevronDown size={15} className="ml-auto text-gray-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Chọn kỳ công" align="end" collisionPadding={12} className="max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-24px)] overflow-y-auto p-3">
        <button type="button" aria-pressed={value === 'all'} onClick={() => select('all')} className="flex min-h-10 w-full items-center justify-between rounded-md px-2 text-sm font-semibold hover:bg-gray-50 aria-pressed:bg-rose-50 aria-pressed:text-[#a1001f]">
          Tất cả các tháng {value === 'all' && <Check size={16} />}
        </button>
        {Array.from(years, ([year, months]) => (
          <fieldset key={year} className="mt-3">
            <legend className="mb-1 px-2 text-sm font-bold text-gray-700">{year}</legend>
            <div className="grid grid-cols-3 gap-1">
              {months.map(month => {
                const key = `${year}-${String(month).padStart(2, '0')}`
                return <button key={key} type="button" aria-label={`Tháng ${month} năm ${year}`} aria-pressed={value === key} onClick={() => select(key)} className="min-h-10 rounded-md text-sm text-gray-700 hover:bg-gray-100 aria-pressed:bg-[#a1001f] aria-pressed:text-white">Tháng {month}</button>
              })}
            </div>
          </fieldset>
        ))}
      </PopoverContent>
    </Popover>
  )
}
