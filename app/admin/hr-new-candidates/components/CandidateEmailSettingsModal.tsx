'use client'

import { useEffect, useState } from 'react'
import { Eye, RotateCcw, Save } from 'lucide-react'
import { authHeaders } from '@/lib/auth-headers'
import { toast } from '@/lib/app-toast'
import { NEW_CANDIDATES_API } from '@/lib/new-candidates'
import { RECRUITMENT_EMAIL_AREAS, RECRUITMENT_EMAIL_KINDS, type RecruitmentEmailArea, type RecruitmentEmailEditorData, type RecruitmentEmailKind } from '@/lib/new-candidate-email-settings'
import type { CandidateEmailContent } from '@/lib/new-candidate-email-templates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal'
import { SearchSelect } from '@/components/ui/search-select'
import { CandidateEmailRichEditor } from './CandidateEmailRichEditor'

export function CandidateEmailSettingsModal({ token, onClose }: { token: string | null; onClose: () => void }) {
  const [area, setArea] = useState<RecruitmentEmailArea>('north')
  const [kind, setKind] = useState<RecruitmentEmailKind>('interview')
  const [data, setData] = useState<RecruitmentEmailEditorData | null>(null)
  const [contactDraft, setContactDraft] = useState<RecruitmentEmailEditorData['contact'] | null>(null)
  const [templateDraft, setTemplateDraft] = useState<CandidateEmailContent | null | undefined>(undefined)
  const [editorKey, setEditorKey] = useState(0)
  const [preview, setPreview] = useState<CandidateEmailContent | null>(null)
  const [pending, setPending] = useState<'save' | 'preview' | null>(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const endpoint = `${NEW_CANDIDATES_API}/email-settings?area=${area}`
  const contact = contactDraft ?? data?.contact
  const initial = data?.templates[kind] ?? data?.defaults[kind]
  const template = templateDraft === null ? data?.defaults[kind] : templateDraft ?? initial
  const dirty = Boolean(contactDraft || templateDraft !== undefined)
  const canDiscard = () => !dirty || window.confirm('Bỏ các thay đổi chưa lưu?')

  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint, { headers: authHeaders(token), cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Không tải được mẫu email.')
        if (!controller.signal.aborted) setData(result)
      })
      .catch(cause => { if (!controller.signal.aborted) setLoadError((cause as Error).message) })
    return () => controller.abort()
  }, [endpoint, token, loadAttempt])

  function clearDraft() {
    setContactDraft(null)
    setTemplateDraft(undefined)
    setError('')
    setPreview(null)
    setEditorKey(value => value + 1)
  }

  function reload() {
    if (!canDiscard()) return
    clearDraft()
    setData(null)
    setLoadError('')
    setLoadAttempt(value => value + 1)
  }

  async function submit(action: 'save' | 'preview') {
    if (!contact || !data || pending) return
    setPending(action)
    setError('')
    if (action === 'preview') setPreview(null)
    try {
      const response = await fetch(endpoint, {
        method: action === 'save' ? 'PATCH' : 'POST',
        headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...contact, kind, template: templateDraft === undefined ? data.templates[kind] ?? null : templateDraft, version: data.version }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Không xử lý được mẫu email.')
      if (action === 'preview') setPreview(result)
      else {
        setData(result)
        clearDraft()
        toast.success('Đã lưu mẫu email tuyển dụng.')
      }
    } catch (cause) { setError((cause as Error).message) }
    finally { setPending(null) }
  }

  function changeContact(key: 'name' | 'email' | 'phone' | 'signaturePhone', value: string) {
    if (!contact) return
    setContactDraft({ ...contact, [key]: value })
    setPreview(null)
  }

  function changeTemplate(patch: Partial<CandidateEmailContent>) {
    if (!template) return
    setTemplateDraft(current => ({ ...(current ?? template), ...patch }))
    setPreview(null)
  }

  function close() { if (!pending && canDiscard()) onClose() }

  return <Modal open onClose={close} size="4xl" disableEscapeKey={Boolean(pending)} disableBackdropClick={Boolean(pending)}>
    <ModalHeader><ModalTitle>Mẫu email tuyển dụng</ModalTitle><ModalClose onClick={close} /></ModalHeader>
    <ModalBody>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium">Khu vực<SearchSelect label="Khu vực" value={area} options={[...RECRUITMENT_EMAIL_AREAS]} searchable={false} disabled={Boolean(pending)} onChange={value => {
            if (!canDiscard()) return
            clearDraft(); setData(null); setLoadError(''); setArea(value as RecruitmentEmailArea)
          }} /></label>
          <label className="space-y-1.5 text-sm font-medium">Loại mẫu<SearchSelect label="Loại mẫu" value={kind} options={[...RECRUITMENT_EMAIL_KINDS]} searchable={false} disabled={Boolean(pending)} onChange={value => {
            if (!canDiscard()) return
            clearDraft(); setKind(value as RecruitmentEmailKind)
          }} /></label>
        </div>
        {loadError && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{loadError}</p><Button variant="outline" size="sm" onClick={reload}>Tải lại</Button></div>}
        {!data && !loadError && <LoadingSpinner size="sm">Đang tải mẫu email…</LoadingSpinner>}
        {contact && template && <>
          <fieldset disabled={Boolean(pending)} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="px-1 text-sm font-semibold">Liên hệ chung &amp; CC cho khu vực</legend>
            <label className="space-y-1.5 text-sm">Tên HR<Input maxLength={120} value={contact.name} onChange={event => changeContact('name', event.target.value)} /></label>
            <label className="space-y-1.5 text-sm">Email CC hẹn PV<Input type="email" maxLength={254} value={contact.email} onChange={event => changeContact('email', event.target.value)} placeholder="hr@mindx.com.vn" /></label>
            <label className="space-y-1.5 text-sm">Số liên hệ<Input type="tel" maxLength={50} value={contact.phone} onChange={event => changeContact('phone', event.target.value)} /></label>
            <label className="space-y-1.5 text-sm">Số trong chữ ký<Input type="tel" maxLength={50} value={contact.signaturePhone} onChange={event => changeContact('signaturePhone', event.target.value)} /></label>
          </fieldset>
          <div className="space-y-3">
            <label className="block space-y-1.5 text-sm font-medium">Tiêu đề email<Input maxLength={200} disabled={Boolean(pending)} value={template.subject} onChange={event => changeTemplate({ subject: event.target.value })} /></label>
            <CandidateEmailRichEditor key={`${area}-${kind}-${editorKey}`} html={template.html} onChange={html => changeTemplate({ html })} disabled={Boolean(pending)} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Các trường tự điền lấy dữ liệu từ phiếu ứng viên khi gửi.</p>
              <Button variant="ghost" size="sm" disabled={Boolean(pending)} onClick={() => { setTemplateDraft(null); setPreview(null); setEditorKey(value => value + 1) }}><RotateCcw className="mr-2 size-4" />Dùng nội dung mặc định</Button>
            </div>
          </div>
        </>}
        {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p><Button variant="outline" size="sm" onClick={reload}>Tải lại mẫu</Button></div>}
        {preview && <section className="space-y-2 border-t border-border pt-4" aria-label="Xem trước email">
          <h3 className="text-sm font-semibold">Xem trước với dữ liệu mẫu</h3>
          <p className="break-words text-sm text-muted-foreground">{preview.subject}</p>
          <iframe title="Xem trước mẫu email" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.html} className="h-[45dvh] min-h-56 w-full rounded-lg border border-border bg-white" />
        </section>}
      </div>
    </ModalBody>
    <ModalFooter className="flex-wrap">
      <Button variant="outline" onClick={close} disabled={Boolean(pending)}>Đóng</Button>
      <Button variant="outline" onClick={() => void submit('preview')} loading={pending === 'preview'} disabled={!data || Boolean(pending)}><Eye className="mr-2 size-4" />Xem trước</Button>
      <Button onClick={() => void submit('save')} loading={pending === 'save'} disabled={!data || !dirty || Boolean(pending)}><Save className="mr-2 size-4" />Lưu mẫu</Button>
    </ModalFooter>
  </Modal>
}
