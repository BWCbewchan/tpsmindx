'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Modal, ModalHeader, ModalTitle, ModalBody, ModalFooter } from '@/components/ui/modal'
import { CANDIDATE_STATUSES, RECRUITMENT_STEPS, candidateNoteText, candidateStatus, toggleRecruitmentStep, type RecruitmentProgress, type RecruitmentStep } from '@/lib/new-candidates'
import { CandidateInterviewNoteEditor } from './CandidateInterviewNoteEditor'
import { cn } from '@/lib/utils'

export function CandidateStatusBadge({ value }: { value: RecruitmentProgress }) {
  const status = CANDIDATE_STATUSES[candidateStatus(value)]
  return <Badge variant={status.variant} className="whitespace-nowrap">{status.label}</Badge>
}

export function CandidateProgress({ value, onChange, disabled, name, note, onMissingNote }: {
  value: RecruitmentProgress; onChange: (next: RecruitmentProgress & { note?: string }) => Promise<void> | void; disabled?: boolean; name: string; note: string; onMissingNote?: () => void
}) {
  const [pending, setPending] = useState<RecruitmentStep | null>(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const step = RECRUITMENT_STEPS.find(item => item.key === pending)
  const next = pending ? toggleRecruitmentStep(value, pending, !value[pending]) : value
  const needsNote = Boolean(pending && ['passed', 'failed'].includes(pending) && !value[pending] && !candidateNoteText(note))
  return <>
    <div className="flex gap-2" role="group" aria-label={`Quy trình tuyển dụng — ${name}`}>
      {RECRUITMENT_STEPS.map(item => <Button key={item.key} type="button" variant="outline" role="checkbox" aria-checked={value[item.key]}
        aria-label={`${item.label} — ${name}`} disabled={disabled || saving} onClick={() => {
          if ((item.key === 'passed' || item.key === 'failed') && !value[item.key] && !candidateNoteText(note) && onMissingNote) {
            onMissingNote()
            return
          }
          setDraft(note)
          setPending(item.key)
        }}
        className={cn('h-auto min-h-11 min-w-12 flex-col gap-1 px-2 py-2 text-xs', value[item.key] && (item.key === 'failed' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/30 bg-primary/5 text-primary'))}>
        <span className={cn('flex size-4 items-center justify-center rounded border', value[item.key] ? 'border-current bg-current' : 'border-border bg-background')}>
          {value[item.key] && <Check className="size-3 text-primary-foreground" aria-hidden="true" />}
        </span>{item.label}
      </Button>)}
    </div>
    {pending && createPortal(<Modal open onClose={() => { if (!saving) setPending(null) }} size={needsNote ? '3xl' : 'md'} disableBackdropClick={saving} disableEscapeKey={saving}>
      <ModalHeader><ModalTitle>Xác nhận cập nhật tiến trình</ModalTitle></ModalHeader>
      <ModalBody><p className="text-sm">Bạn có chắc muốn {pending && value[pending] ? 'bỏ chọn' : 'chọn'} <strong>{step?.label}</strong> cho <strong>{name || 'ứng viên này'}</strong>?</p>
        <p className="mt-3 text-sm text-muted-foreground">Các bước liên quan sẽ được cập nhật đồng bộ. Pass và Fail không thể cùng được chọn.</p>
        {needsNote && <div className="mt-4 space-y-2">
          <p className="text-sm font-medium">Ghi chú phỏng vấn <span className="text-destructive">*</span></p>
          <CandidateInterviewNoteEditor value={draft} onChange={setDraft} disabled={saving} />
        </div>}
        <div className="mt-4"><CandidateStatusBadge value={next} /></div>
      </ModalBody>
      <ModalFooter><Button type="button" variant="outline" disabled={saving} onClick={() => setPending(null)}>Hủy</Button>
        <Button type="button" loading={saving} disabled={needsNote && !candidateNoteText(draft)} onClick={async () => { setSaving(true); try { await onChange(needsNote ? { ...next, note: draft } : next); setPending(null) } catch { /* Caller keeps the error visible and the current value unchanged. */ } finally { setSaving(false) } }}>Xác nhận</Button>
      </ModalFooter>
    </Modal>, document.body)}
  </>
}
