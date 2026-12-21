'use client'

import { useEffect, useState } from 'react'
import { Mail, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { Modal, ModalHeader, ModalTitle, ModalClose, ModalBody, ModalFooter } from '@/components/ui/modal'
import { CANDIDATE_EMAIL_TYPES, NEW_CANDIDATES_API, type CandidateEmailType, type NewCandidate } from '@/lib/new-candidates'
import { authHeaders } from '@/lib/auth-headers'
import { toast } from '@/lib/app-toast'

type Preview = { type: CandidateEmailType; recipients: string[]; cc?: string[]; sender: { name: string; email: string }; contact?: { name: string; email?: string; phone: string; area: string }; error: string; message: string; ready: boolean; version: number; templateVersion: number; content?: { subject: string; html: string }; interviewerContent?: { subject: string; html: string } }

export function CandidateEmailModal({ candidate, token, onClose }: { candidate: NewCandidate; token: string | null; onClose: () => void }) {
  const [type, setType] = useState<CandidateEmailType>('interview')
  const [loadedPreview, setPreview] = useState<Preview | null>(null)
  const preview = loadedPreview?.type === type ? loadedPreview : null
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(''); setPreview(null)
    fetch(`${NEW_CANDIDATES_API}/${candidate.id}/email?type=${type}`, { headers: authHeaders(token), signal: controller.signal, cache: 'no-store' })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Không thể tải thông tin email.'); return data as Preview })
      .then(data => { if (!controller.signal.aborted) setPreview(data) }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [candidate.id, token, type, attempt])
  async function send() {
    if (!preview?.ready || sending) return
    setSending(true); setError('')
    try {
      const response = await fetch(`${NEW_CANDIDATES_API}/${candidate.id}/email`, { method: 'POST', headers: { ...authHeaders(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ type, version: preview.version, templateVersion: preview.templateVersion, requestId: crypto.randomUUID() }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Không thể gửi email.')
      toast.success('Đã gửi email thành công.'); onClose()
    } catch (e) { setError((e as Error).message) } finally { setSending(false) }
  }
  return <Modal open onClose={() => { if (!sending) onClose() }} size="4xl" disableBackdropClick={sending} disableEscapeKey={sending}>
    <ModalHeader><ModalTitle>Gửi Gmail · {candidate.full_name}</ModalTitle><ModalClose onClick={() => { if (!sending) onClose() }} /></ModalHeader>
    <ModalBody><div className="space-y-4">
      <SearchSelect label="Loại email" value={type} onChange={value => setType(value as CandidateEmailType)} options={[...CANDIDATE_EMAIL_TYPES]} disabled={sending} searchable={false} />
      <p className="text-sm text-muted-foreground">{type === 'interview' ? 'Thư hẹn phỏng vấn gửi riêng cho ứng viên và người phỏng vấn, đồng thời CC cho HR phụ trách khu vực.' : 'Thư kết quả chỉ gửi đến ứng viên.'}</p>
      {loading ? <LoadingSpinner size="sm">Đang kiểm tra người nhận...</LoadingSpinner> : preview && <>
        <div className="grid gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">
          <div><p className="mb-2 text-sm font-semibold">Từ · {preview.sender.name}</p><p className="break-all text-sm text-muted-foreground">{preview.sender.email}</p></div>
          <div className="space-y-1"><p className="mb-2 text-sm font-semibold">Người nhận</p>{preview.recipients.length ? preview.recipients.map((email, index) => <p key={email} className="flex items-center gap-2 break-all text-sm"><Mail className="size-4 shrink-0 text-muted-foreground" />{index === 0 ? 'Ứng viên' : 'Người phỏng vấn'} · {email}</p>) : <p className="text-sm text-muted-foreground">Chưa đủ thông tin email.</p>}
            {Boolean(preview.cc?.length) && preview.cc!.map(email => <p key={`cc-${email}`} className="flex items-center gap-2 break-all text-sm text-muted-foreground"><Mail className="size-4 shrink-0 text-primary" />CC HR ({preview.contact?.name || 'HR phụ trách'}) · {email}</p>)}
          </div>
        </div>
        {preview.contact && <p className="text-xs text-muted-foreground">HR phụ trách: {preview.contact.name} · {preview.contact.phone}</p>}
        {preview.error && <p role="alert" className="text-sm text-destructive">{preview.error}</p>}
        {preview.message && <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">{preview.message}</p>}
        {preview.content && <div className="space-y-3"><p className="text-sm font-semibold">Thư ứng viên · {preview.content.subject}</p><iframe title="Nội dung email ứng viên" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.content.html} className="h-[50dvh] min-h-72 w-full rounded-lg border border-border bg-white" /></div>}
        {preview.interviewerContent && <div className="space-y-3"><p className="text-sm font-semibold">Thư người phỏng vấn · {preview.interviewerContent.subject}</p><iframe title="Nội dung email người phỏng vấn" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.interviewerContent.html} className="h-[50dvh] min-h-72 w-full rounded-lg border border-border bg-white" /></div>}
      </>}
      {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p><Button variant="outline" disabled={sending} onClick={() => setAttempt(value => value + 1)}>Thử lại</Button></div>}
    </div></ModalBody>
    <ModalFooter><Button variant="outline" onClick={onClose} disabled={sending}>Đóng</Button><Button onClick={() => void send()} loading={sending} disabled={loading || !preview?.ready}><Send className="mr-2 size-4" />Xác nhận gửi</Button></ModalFooter>
  </Modal>
}
