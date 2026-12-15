'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export function CandidateNote({ value, name, onSave, disabled }: { value: string; name: string; onSave: (note: string) => Promise<void>; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  return <Popover open={open} onOpenChange={next => { if (saving) return; setOpen(next); if (next) { setDraft(value); setError('') } }}>
    <PopoverTrigger asChild><Button type="button" variant="ghost" disabled={disabled} title={value || 'Thêm ghi chú'} aria-label={`Sửa ghi chú — ${name}`} className="h-auto min-h-11 max-w-48 justify-start px-2 font-normal">
      <span className="truncate">{value || 'Thêm ghi chú'}</span><Pencil className="ml-2 size-3 shrink-0 text-muted-foreground" />
    </Button></PopoverTrigger>
    <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-4"><p className="mb-3 text-sm font-semibold">Ghi chú · {name}</p>
      <Textarea autoFocus aria-label={`Ghi chú — ${name}`} value={draft} onChange={e => setDraft(e.target.value)} rows={5} maxLength={10000} disabled={saving} />
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-3 flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Hủy</Button><Button loading={saving} onClick={async () => {
        setSaving(true); setError(''); try { await onSave(draft); setOpen(false) } catch (e) { setError((e as Error).message) } finally { setSaving(false) }
      }}>Lưu</Button></div>
    </PopoverContent>
  </Popover>
}
