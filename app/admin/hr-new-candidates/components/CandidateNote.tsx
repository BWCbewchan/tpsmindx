'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal'
import { candidateNoteText } from '@/lib/new-candidates'
import { CandidateInterviewNoteEditor } from './CandidateInterviewNoteEditor'

export function CandidateNote({ value, name, onSave, disabled }: {
  value: string; name: string; onSave: (note: string) => Promise<void>; disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const preview = candidateNoteText(value)
  async function save() {
    setSaving(true)
    setError('')
    try {
      await onSave(draft)
      setOpen(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return <>
    <Button type="button" variant="ghost" disabled={disabled} title={preview || 'Thêm ghi chú'}
      aria-label={`Sửa ghi chú — ${name}`} className="h-auto min-h-11 max-w-48 justify-start px-2 font-normal"
      onClick={() => { setDraft(value); setError(''); setOpen(true) }}>
      <span className="truncate">{preview || 'Thêm ghi chú'}</span><Pencil className="ml-2 size-3 shrink-0 text-muted-foreground" />
    </Button>
    {open && createPortal(<Modal open size="3xl" onClose={() => { if (!saving) setOpen(false) }} disableEscapeKey={saving} disableBackdropClick={saving}>
      <ModalHeader><div><ModalTitle>Ghi chú phỏng vấn</ModalTitle><p className="mt-1 text-sm text-muted-foreground">{name}</p></div><ModalClose onClick={() => { if (!saving) setOpen(false) }} /></ModalHeader>
      <ModalBody>
        <CandidateInterviewNoteEditor value={draft} onChange={setDraft} disabled={saving} />
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </ModalBody>
      <ModalFooter>
        <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Hủy</Button>
        <Button loading={saving} disabled={draft === value} onClick={() => void save()}>Lưu ghi chú</Button>
      </ModalFooter>
    </Modal>, document.body)}
  </>
}
