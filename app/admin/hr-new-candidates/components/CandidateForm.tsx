'use client'

import { useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { vi } from 'date-fns/locale'
import { CalendarDays, FileText, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CandidateInterviewNoteEditor } from './CandidateInterviewNoteEditor'
import { FormField } from '@/components/ui/form-field'
import { SearchSelect, type SearchSelectOption } from '@/components/ui/search-select'
import { AnimatedCalendar } from '@/components/ui/calender'
import { Time24Select } from '@/components/leave-request/Time24Select'
import { Modal, ModalHeader, ModalTitle, ModalClose, ModalBody, ModalFooter } from '@/components/ui/modal'
import { CandidateProgress, CandidateStatusBadge } from './CandidateProgress'
import { CANDIDATE_ACTIONS, CANDIDATE_EDIT_FIELDS, CANDIDATE_GENDERS, CANDIDATE_SUBJECTS, emptyCandidate, requiresInterviewNote, validateCandidate, type CandidateFields, type CandidateReferences, type NewCandidate } from '@/lib/new-candidates'

const CALENDAR_LOCALE = {
  weekdays: ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'],
  weekdaysShort: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
  months: Array.from({ length: 12 }, (_, i) => `Tháng ${i + 1}`), monthsShort: Array.from({ length: 12 }, (_, i) => `T${i + 1}`),
  today: 'Hôm nay', clear: 'Xóa', close: 'Đóng', selectTime: 'Chọn giờ', backToCalendar: 'Trở về lịch', selected: 'đã chọn', weekNumber: 'Tuần',
}

function DateField({ label, value, onChange, disabled, required }: { label: string; value: string; onChange: (value: string) => void; disabled: boolean; required?: boolean }) {
  return <FormField label={label} required={required}><AnimatedCalendar aria-label={label} mode="single" value={value ? parseISO(value) : undefined}
    onChange={date => onChange(date ? format(date, 'yyyy-MM-dd') : '')} disabled={disabled} locale={vi} localeStrings={CALENDAR_LOCALE}
    placeholder="Chọn ngày" formatStr="dd/MM/yyyy" weekStartsOn={1} className="h-10 w-full" showClearButton={!required} /></FormField>
}

export function CandidateForm({ candidate, references, canManage, calendarConfigured, onClose, onSave }: {
  candidate: NewCandidate | null; references: CandidateReferences; canManage: boolean; calendarConfigured: boolean
  onClose: () => void; onSave: (fields: Partial<CandidateFields>) => Promise<void>
}) {
  const [draft, setDraft] = useState<CandidateFields>(() => candidate ? Object.fromEntries(CANDIDATE_EDIT_FIELDS.map(key => [key, candidate[key]])) as CandidateFields : emptyCandidate())
  const [saving, setSaving] = useState(false)
  const noteField = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const disabled = !canManage || saving
  const set = <K extends keyof CandidateFields>(key: K, value: CandidateFields[K]) => setDraft(current => ({ ...current, [key]: value }))
  const leaders = references.leaders.map(item => ({ value: item.code, label: item.full_name, subtext: `${item.role_code} · ${item.email || 'Chưa có email'}` }))
  const centers: SearchSelectOption[] = references.centers.map(item => ({ value: String(item.id), label: item.display_name || item.full_name, subtext: [item.short_code, item.region].filter(Boolean).join(' · '), searchTerms: [item.full_name, item.display_name || '', item.short_code || ''] }))
  if (candidate?.interviewer_code && !leaders.some(item => item.value === candidate.interviewer_code)) leaders.push({ value: candidate.interviewer_code, label: candidate.interviewer_name, subtext: 'Người phỏng vấn đã lưu' })
  if (candidate && !centers.some(item => item.value === String(candidate.center_id))) centers.push({ value: String(candidate.center_id), label: candidate.center_name, subtext: '' })
  function focusNote() {
    setError('Vui lòng nhập ghi chú phỏng vấn trước khi chọn Pass hoặc Fail.')
    noteField.current?.scrollIntoView({ block: 'nearest' })
    noteField.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus()
  }
  async function save() {
    setError('')
    try {
      const valid = validateCandidate(draft)
      if (candidate && requiresInterviewNote(valid, candidate)) { focusNote(); return }
      const patch = candidate ? Object.fromEntries(CANDIDATE_EDIT_FIELDS.filter(key => valid[key] !== candidate[key]).map(key => [key, valid[key]])) : valid
      if (!Object.keys(patch).length) { onClose(); return }
      setSaving(true)
      await onSave(patch)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể lưu phiếu.') } finally { setSaving(false) }
  }
  return <Modal open onClose={() => { if (!saving) onClose() }} size="4xl" disableBackdropClick disableEscapeKey containerClassName="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-h-[90dvh]">
    <ModalHeader><div className="min-w-0"><ModalTitle>{candidate ? 'Thông tin ứng viên' : 'Tạo phiếu ứng viên mới'}</ModalTitle><p className="mt-1 text-sm text-muted-foreground">{candidate ? candidate.full_name : 'Lưu hồ sơ và theo dõi từng bước tuyển dụng.'}</p></div><ModalClose onClick={() => { if (!saving) onClose() }} /></ModalHeader>
    <ModalBody className="min-h-0 max-h-none flex-1"><form id="candidate-form" onSubmit={event => { event.preventDefault(); void save() }} className="space-y-6">
      {error && <p role="alert" className="rounded-lg bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {!canManage && <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Bạn có thể cập nhật quy trình tuyển dụng và ghi chú.</p>}
      <section aria-label="Thông tin ứng viên" className="space-y-4">
        <h3 className="flex items-center gap-2 font-semibold"><UserRound className="size-4 text-primary" />Thông tin ứng viên</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label="Họ và tên" required><Input aria-label="Họ và tên" value={draft.full_name} disabled={disabled} required maxLength={200} onChange={e => set('full_name', e.target.value)} placeholder="Nhập tên ứng viên" /></FormField>
          <FormField label="Email ứng viên" required><Input aria-label="Email ứng viên" type="email" value={draft.email} disabled={disabled} required maxLength={254} onChange={e => set('email', e.target.value)} placeholder="ungvien@gmail.com" /></FormField>
          <FormField label="Số điện thoại"><Input aria-label="Số điện thoại" type="tel" autoComplete="tel" value={draft.phone} disabled={disabled} maxLength={32} onChange={e => set('phone', e.target.value)} placeholder="VD: 090 123 4567" /></FormField>
          <DateField label="Ngày ứng tuyển" value={draft.application_date} onChange={value => set('application_date', value)} disabled={disabled} required />
          <FormField label="Link CV"><Input aria-label="Link CV" type="url" value={draft.cv_url} disabled={disabled} maxLength={2000} onChange={e => set('cv_url', e.target.value)} placeholder="https://drive.google.com/..." />{candidate?.cv_url && <a className="text-xs text-primary underline" href={candidate.cv_url} target="_blank" rel="noopener noreferrer">Mở CV đã lưu</a>}</FormField>
          <FormField label="Năm sinh"><Input aria-label="Năm sinh" type="number" min={1900} max={new Date().getFullYear()} value={draft.birth_year ?? ''} disabled={disabled} onChange={e => set('birth_year', e.target.value === '' ? null : Number(e.target.value))} placeholder="VD: 2000" /></FormField>
          <FormField label="Giới tính"><SearchSelect label="Giới tính" value={draft.gender} disabled={disabled} onChange={value => set('gender', value)} options={[{ value: '', label: 'Chưa chọn' }, ...CANDIDATE_GENDERS.map(value => ({ value, label: value }))]} searchable={false} /></FormField>
          <FormField label="Bộ môn" required><SearchSelect label="Bộ môn" value={draft.subject} disabled={disabled} onChange={value => set('subject', value)} options={CANDIDATE_SUBJECTS.map(value => ({ value, label: value }))} searchable={false} /></FormField>
          <FormField label="Cơ sở" required className="lg:col-span-2"><SearchSelect label="Cơ sở" value={String(draft.center_id)} disabled={disabled} onChange={value => set('center_id', Number(value))} options={centers} placeholder="Tìm tên hoặc mã cơ sở (VD: LBB)" /></FormField>
        </div>
      </section>
      <section aria-label="Lịch phỏng vấn" className="space-y-4 border-t border-border pt-5">
        <h3 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-primary" />Hẹn phỏng vấn <span className="ml-auto text-xs font-normal text-muted-foreground">Giờ Việt Nam · 24h</span></h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Người phỏng vấn"><SearchSelect label="Người phỏng vấn" value={draft.interviewer_code} disabled={disabled} onChange={value => set('interviewer_code', value)} options={[{ value: '', label: 'Chưa phân công' }, ...leaders]} placeholder="Tìm tên, email hoặc vai trò" /></FormField>
          <FormField label="Link Meet"><Input aria-label="Link Meet" type="url" value={draft.meet_url} disabled={disabled} maxLength={2000} onChange={e => set('meet_url', e.target.value)} placeholder="https://meet.google.com/..." />
            {canManage && calendarConfigured && <p className="text-xs text-muted-foreground">Để trống để tự tạo Meet khi lưu ngày và giờ phỏng vấn.</p>}
          </FormField>
          <DateField label="Ngày phỏng vấn" value={draft.interview_date} onChange={value => set('interview_date', value)} disabled={disabled} />
          <FormField label="Thời gian phỏng vấn"><Time24Select id="candidate-interview-time" groupAriaLabel="Thời gian phỏng vấn" value={draft.interview_time || null} onChange={value => set('interview_time', value || '')} disabled={disabled} className="h-10 min-h-10 w-full border-border sm:max-w-none [&>input]:h-full [&>input]:py-0 [&>input]:shadow-none [&>input:focus-visible]:shadow-none" /></FormField>
        </div>
      </section>
      {candidate && <section aria-label="Tiến trình tuyển dụng" className="space-y-4 border-t border-border pt-5">
        <h3 className="flex items-center gap-2 font-semibold"><FileText className="size-4 text-primary" />Quy trình tuyển dụng</h3>
        <div className="flex flex-wrap items-center gap-4"><CandidateProgress name={draft.full_name} value={draft} note={draft.note} onMissingNote={focusNote} disabled={saving} onChange={progress => setDraft(current => ({ ...current, ...progress }))} /><CandidateStatusBadge value={draft} /></div>
        <FormField label="Hành động"><SearchSelect label="Hành động" value={draft.action} disabled={disabled} onChange={value => set('action', value)} options={CANDIDATE_ACTIONS.map(value => ({ value, label: value || 'Chưa chọn hành động' }))} searchable={false} /></FormField>
        <div ref={noteField}><FormField label="Ghi chú phỏng vấn" required={draft.passed || draft.failed} helperText="Cần ghi chú trước khi xác nhận Pass hoặc Fail."><CandidateInterviewNoteEditor value={draft.note} disabled={saving} onChange={value => set('note', value)} /></FormField></div>
      </section>}
      {candidate && <p className="break-words border-t border-border pt-4 text-xs text-muted-foreground">Tạo bởi {candidate.created_by_email} · Cập nhật bởi {candidate.updated_by_email}</p>}
    </form></ModalBody>
    <ModalFooter><Button type="button" variant="outline" onClick={onClose} disabled={saving}>Đóng</Button><Button type="submit" form="candidate-form" loading={saving}>{candidate ? 'Lưu thay đổi' : 'Tạo phiếu'}</Button></ModalFooter>
  </Modal>
}
