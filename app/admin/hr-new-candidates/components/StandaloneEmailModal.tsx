'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { ClipboardCopy, Loader2, Mail, RotateCcw, Send, Trash2, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal'
import { SearchSelect } from '@/components/ui/search-select'
import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'
import { HR_STANDALONE_EMAIL_LIMIT, HR_STANDALONE_EMAIL_TYPES, parseHrEmailRecipients, trainingEmailDay, type HrStandaloneEmailType } from '@/lib/hr-standalone-email'
import { NEW_CANDIDATES_API } from '@/lib/new-candidates'

const endpoint = `${NEW_CANDIDATES_API}/standalone-email`
const areas = [{ value: 'north', label: 'HR Miền Bắc' }, { value: 'south', label: 'HR Miền Nam' }]

type Preview = { recipient: string; recipientCount?: number; subject: string; html: string; revision: string }
type Delivery = { recipient: string; status: 'sent' | 'failed' | 'unknown' }
type GenCandidate = { id: number; fullName: string; email: string; status: string; candidateCode: string }
type GenOption = { id: number; label: string; candidateCount?: number }

export function StandaloneEmailModal({ token, onClose }: { token: string | null; onClose: () => void }) {
  const [type, setType] = useState<HrStandaloneEmailType | ''>('')
  const [area, setArea] = useState('')
  const [genId, setGenId] = useState('')
  const [referenceUrl, setReferenceUrl] = useState('')
  const [recipientEmails, setRecipientEmails] = useState<string[]>([])
  const [draftInput, setDraftInput] = useState('')
  const [invalidEntries, setInvalidEntries] = useState<string[]>([])
  const [genCandidates, setGenCandidates] = useState<GenCandidate[]>([])
  const [genSkippedCount, setGenSkippedCount] = useState(0)
  const [loadingGenEmails, setLoadingGenEmails] = useState(false)
  const [genLoadError, setGenLoadError] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null)
  const [results, setResults] = useState<Delivery[] | null>(null)
  const [error, setError] = useState('')
  const chipInputRef = useRef<HTMLInputElement>(null)

  const day = type ? trainingEmailDay(type) : null
  const isResult = type === 'training_result'
  const requiresGen = Boolean(day || isResult)

  const candidateMetaByEmail = useMemo(() => {
    const map = new Map<string, GenCandidate>()
    for (const item of genCandidates) map.set(item.email, item)
    return map
  }, [genCandidates])

  // Include any valid email currently typed in the inline input so Preview works even before hitting Enter.
  const draftParsed = useMemo(() => parseHrEmailRecipients(draftInput), [draftInput])
  const allRecipients = useMemo(
    () => [...new Set([...recipientEmails, ...draftParsed.recipients])],
    [recipientEmails, draftParsed.recipients],
  )
  const allInvalid = useMemo(
    () => [...new Set([...invalidEntries, ...draftParsed.invalid])],
    [invalidEntries, draftParsed.invalid],
  )

  const removedFromGenCount = useMemo(() => {
    if (!genCandidates.length) return 0
    const current = new Set(allRecipients)
    return genCandidates.filter(item => !current.has(item.email)).length
  }, [genCandidates, allRecipients])

  const canPreview = Boolean(
    type && area && (!requiresGen || genId) && (!isResult || referenceUrl.trim()) &&
    allRecipients.length > 0 && allInvalid.length === 0 && allRecipients.length <= HR_STANDALONE_EMAIL_LIMIT && !loadingGenEmails,
  )

  const { data, error: gensError, isLoading: loadingGens, mutate: loadGens } = useSWR<{ gens: GenOption[] }>(
    requiresGen ? [endpoint, token] : null,
    async () => {
      const response = await fetch(endpoint, { headers: authHeaders(token), cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Không tải được danh sách GEN.')
      return body
    },
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )

  function resetPreview() {
    setPreview(null)
    setRequestId('')
    setResults(null)
    setError('')
  }

  useEffect(() => {
    if (!requiresGen || !genId) {
      setGenCandidates([])
      setGenSkippedCount(0)
      setGenLoadError('')
      setLoadingGenEmails(false)
      return
    }
    const controller = new AbortController()
    setLoadingGenEmails(true)
    setGenLoadError('')
    fetch(`${endpoint}?genId=${encodeURIComponent(genId)}`, {
      headers: authHeaders(token),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error || 'Không tải được danh sách email của GEN.')
        return body as { candidates: GenCandidate[]; skippedWithoutEmail?: number }
      })
      .then(body => {
        if (controller.signal.aborted) return
        const loaded = Array.isArray(body.candidates) ? body.candidates : []
        setGenCandidates(loaded)
        setGenSkippedCount(Number(body.skippedWithoutEmail || 0))
        setRecipientEmails(loaded.map(item => item.email))
        setDraftInput('')
        setInvalidEntries([])
        resetPreview()
      })
      .catch(cause => {
        if (!controller.signal.aborted) {
          setGenLoadError(cause instanceof Error ? cause.message : 'Không tải được danh sách email của GEN.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingGenEmails(false)
      })
    return () => controller.abort()
  }, [requiresGen, genId, token])

  function commitRawEmails(raw: string) {
    const parsed = parseHrEmailRecipients(raw)
    if (!parsed.recipients.length && !parsed.invalid.length) {
      setDraftInput('')
      return
    }
    if (parsed.recipients.length) {
      setRecipientEmails(current => [...new Set([...current, ...parsed.recipients])])
      resetPreview()
    }
    if (parsed.invalid.length) {
      setInvalidEntries(current => [...new Set([...current, ...parsed.invalid])])
      resetPreview()
    }
    setDraftInput('')
  }

  function removeEmail(email: string) {
    setRecipientEmails(current => current.filter(item => item !== email))
    resetPreview()
  }

  function restoreGenEmails() {
    if (!genCandidates.length) return
    setRecipientEmails(current => [...new Set([...genCandidates.map(item => item.email), ...current])])
    resetPreview()
  }

  function clearRecipients() {
    setRecipientEmails([])
    setDraftInput('')
    setInvalidEntries([])
    resetPreview()
  }

  async function submit(action: 'preview' | 'send') {
    if (draftInput.trim()) commitRawEmails(draftInput)
    setBusy(action)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action, type, area, genId, referenceUrl: requiresGen ? referenceUrl : '',
          recipients: allRecipients.join('\n'), requestId, revision: preview?.revision,
        }),
      })
      const body = await response.json()
      if (!response.ok) {
        if (response.status === 409 && action === 'send') setPreview(null)
        throw new Error(body.error || 'Không thể xử lý email.')
      }
      if (action === 'preview') {
        setPreview(body)
        if (!requestId) setRequestId(crypto.randomUUID())
      } else {
        const latest = body.results as Delivery[]
        setResults(latest)
        const sent = latest.filter(item => item.status === 'sent').length
        if (sent === latest.length) toast.success(`Đã gửi ${sent} email.`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể xử lý email.')
    } finally {
      setBusy(null)
    }
  }

  async function copyRecipients() {
    try {
      await navigator.clipboard.writeText(allRecipients.join(', '))
      toast.success(`Đã sao chép ${allRecipients.length} địa chỉ email.`)
    } catch {
      toast.error('Không thể sao chép danh sách email.')
    }
  }

  const sentCount = results?.filter(item => item.status === 'sent').length ?? 0
  const failedCount = results?.filter(item => item.status === 'failed').length ?? 0
  const unknownCount = results?.filter(item => item.status === 'unknown').length ?? 0
  const close = () => { if (!busy) onClose() }

  return <Modal open size="5xl" onClose={close} disableBackdropClick disableEscapeKey={Boolean(busy)}
    containerClassName="flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden sm:max-h-[90dvh]">
    <ModalHeader>
      <div className="flex items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Mail className="size-5" /></span>
        <div><ModalTitle>Gửi email ngoài luồng</ModalTitle><p className="mt-1 text-sm text-muted-foreground">TPS HR Teaching · hr-teaching@mindx.edu.vn</p></div>
      </div><ModalClose onClick={close} />
    </ModalHeader>
    <ModalBody className="min-h-0 max-h-none flex-1">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section aria-label="Mẫu email và người nhận" className="space-y-4">
          <FormField label="Mẫu email" required><SearchSelect label="Mẫu email" value={type} searchable={false} options={[...HR_STANDALONE_EMAIL_TYPES]}
            onChange={value => {
              const nextType = value as HrStandaloneEmailType
              const nextRequiresGen = Boolean(trainingEmailDay(nextType) || nextType === 'training_result')
              setType(nextType)
              setReferenceUrl('')
              if (!nextRequiresGen) {
                setGenId('')
                setGenCandidates([])
                setGenSkippedCount(0)
              }
              resetPreview()
            }} disabled={Boolean(busy)} /></FormField>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <FormField label="Chữ ký HR" required><SearchSelect label="Chữ ký HR" value={area} options={areas} searchable={false}
              onChange={value => { setArea(value); resetPreview() }} disabled={Boolean(busy)} /></FormField>
            {requiresGen && <FormField label="GEN đào tạo" required>
              <SearchSelect label="GEN đào tạo" value={genId}
                options={data?.gens.map(gen => ({
                  value: String(gen.id),
                  label: gen.label,
                  subtext: typeof gen.candidateCount === 'number' ? `${gen.candidateCount} ứng viên` : undefined,
                })) ?? []}
                placeholder={loadingGens ? 'Đang tải GEN…' : 'Chọn GEN để tự điền email'} disabled={Boolean(busy) || loadingGens}
                onChange={value => { setGenId(value); resetPreview() }} />
              {gensError && <Button variant="ghost" onClick={() => void loadGens()}>Tải lại GEN</Button>}
            </FormField>}
          </div>
          {requiresGen && <FormField label={isResult ? 'Link kết quả training' : 'Link tài liệu chuẩn bị'} required={isResult}>
            <Input type="url" aria-label={isResult ? 'Link kết quả training' : 'Link tài liệu chuẩn bị'} placeholder="https://…" maxLength={2000}
              value={referenceUrl} disabled={Boolean(busy)} onChange={event => { setReferenceUrl(event.target.value); resetPreview() }} />
            {day && <p className="text-xs text-muted-foreground">Ngày, giờ, địa điểm và người đào tạo lấy từ lịch Day {day} của GEN.</p>}
          </FormField>}
          <FormField label="Email người nhận" required>
            {requiresGen && genId && (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  {loadingGenEmails ? <><Loader2 className="size-3.5 animate-spin" />Đang tải danh sách Gmail của GEN…</>
                    : genLoadError ? <span className="text-destructive">{genLoadError}</span>
                    : genCandidates.length > 0
                      ? <><Users className="size-3.5 text-primary" />Đã nạp {genCandidates.length} Gmail từ GEN{genSkippedCount > 0 ? ` (${genSkippedCount} UV chưa có email hợp lệ)` : ''}. Di chuột vào Gmail và bấm × để bỏ người không tham gia.</>
                      : <><Users className="size-3.5" />GEN này chưa có ứng viên có email. Bạn có thể dán hoặc nhập email bên dưới.</>}
                </span>
                {removedFromGenCount > 0 && !loadingGenEmails && (
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={Boolean(busy)} onClick={restoreGenEmails}>
                    <RotateCcw className="mr-1 size-3" />Khôi phục {removedFromGenCount} người
                  </Button>
                )}
              </div>
            )}

            <div
              role="region"
              aria-label="Danh sách email người nhận"
              onClick={() => chipInputRef.current?.focus()}
              className="flex min-h-32 max-h-56 cursor-text flex-wrap content-start gap-1.5 overflow-y-auto rounded-lg border border-input bg-background p-2.5 text-sm shadow-xs transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15"
            >
              {recipientEmails.map(email => {
                const meta = candidateMetaByEmail.get(email)
                return (
                  <span
                    key={email}
                    title={meta?.fullName ? `${meta.fullName} · ${email}` : email}
                    className="group inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/60 py-1 pl-2.5 pr-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    <span className="truncate">{email}</span>
                    {meta?.fullName && <span className="hidden max-w-28 truncate text-[11px] font-normal text-muted-foreground sm:inline">({meta.fullName})</span>}
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      aria-label={`Xóa ${email}`}
                      title={`Xóa ${email}`}
                      onClick={event => { event.stopPropagation(); removeEmail(email) }}
                      className="ml-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/15 hover:text-destructive focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 disabled:pointer-events-none"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                )
              })}
              <input
                ref={chipInputRef}
                type="text"
                aria-label="Email người nhận"
                aria-describedby="standalone-email-help"
                value={draftInput}
                disabled={Boolean(busy)}
                placeholder={recipientEmails.length ? 'Thêm hoặc dán thêm email…' : 'Nhập hoặc dán nhiều email (VD: a@gmail.com, b@gmail.com)'}
                onChange={event => { setDraftInput(event.target.value); resetPreview() }}
                onKeyDown={event => {
                  if (['Enter', ',', ';', 'Tab'].includes(event.key) && draftInput.trim()) {
                    event.preventDefault()
                    commitRawEmails(draftInput)
                  } else if (event.key === 'Backspace' && !draftInput && recipientEmails.length) {
                    event.preventDefault()
                    removeEmail(recipientEmails[recipientEmails.length - 1])
                  }
                }}
                onPaste={event => {
                  const pasted = event.clipboardData.getData('text')
                  if (/[\s,;\n\r]/.test(pasted) || pasted.includes('@')) {
                    event.preventDefault()
                    commitRawEmails(`${draftInput} ${pasted}`)
                  }
                }}
                onBlur={() => { if (draftInput.trim()) commitRawEmails(draftInput) }}
                className="min-w-44 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
              />
            </div>

            <p id="standalone-email-help" className="text-xs text-muted-foreground">Dán nhiều email từ Excel, Sheets hoặc Gmail (phân cách bằng xuống dòng, dấu phẩy hoặc chấm phẩy). Di chuột vào từng email để bấm × xóa khỏi danh sách. Mỗi người nhận một thư riêng.</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span aria-live="polite" className={`text-sm font-medium ${allRecipients.length > HR_STANDALONE_EMAIL_LIMIT ? 'text-destructive' : ''}`}>
                {allRecipients.length}/{HR_STANDALONE_EMAIL_LIMIT} địa chỉ
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {allRecipients.length > 0 && (
                  <Button type="button" size="sm" variant="ghost" disabled={Boolean(busy)} onClick={clearRecipients}>
                    <Trash2 className="mr-1.5 size-3.5" />Xóa hết
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" disabled={!allRecipients.length || Boolean(busy)} onClick={() => void copyRecipients()}>
                  <ClipboardCopy className="mr-1.5 size-4" />Sao chép
                </Button>
              </div>
            </div>
            {allInvalid.length > 0 && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <span className="break-all">Email không hợp lệ · {allInvalid.slice(0, 4).join(', ')}{allInvalid.length > 4 ? ` và ${allInvalid.length - 4} mục khác` : ''}</span>
                {invalidEntries.length > 0 && (
                  <button type="button" className="shrink-0 font-semibold underline" onClick={() => { setInvalidEntries([]); resetPreview() }}>Bỏ mục lỗi</button>
                )}
              </div>
            )}
          </FormField>
        </section>
        <section aria-label="Xem trước email" className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted/25">
          {preview ? <>
            <div className="space-y-1 border-b border-border bg-background p-4">
              <p className="text-xs text-muted-foreground">
                Bản xem trước gửi đến {preview.recipient}{preview.recipientCount && preview.recipientCount > 1 ? ` (trong tổng ${preview.recipientCount} người nhận)` : ''}
              </p>
              <p className="break-words text-sm font-semibold">{preview.subject}</p>
            </div>
            <iframe sandbox="" srcDoc={preview.html} title="Nội dung email xem trước" className="h-[26rem] w-full bg-white" />
          </> : <div className="flex min-h-48 flex-col items-center justify-center gap-2 p-5 text-center text-sm text-muted-foreground">
            <Mail className="size-6" /><span>Chọn mẫu và nhập người nhận để xem trước.</span>
          </div>}
        </section>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {results && <div role="status" className="mt-4 rounded-lg border border-border p-3 text-sm">
        <p className="font-semibold">Đã gửi {sentCount}/{results.length} email</p>
        {failedCount > 0 && <p className="mt-1 break-words">Gửi thất bại · {results.filter(item => item.status === 'failed').map(item => item.recipient).join(', ')}</p>}
        {unknownCount > 0 && <p className="mt-1 break-words text-destructive">Kiểm tra Giám sát Email để xác minh kết quả · {results.filter(item => item.status === 'unknown').map(item => item.recipient).join(', ')}</p>}
      </div>}
    </ModalBody>
    <ModalFooter>
      <Button variant="outline" disabled={Boolean(busy)} onClick={close}>Đóng</Button>
      {!preview ? <Button loading={busy === 'preview'} disabled={!canPreview || Boolean(busy)} onClick={() => void submit('preview')}>Xem trước email</Button>
        : <Button loading={busy === 'send'} disabled={Boolean(busy) || Boolean(results && !failedCount)} onClick={() => void submit('send')}>
          <Send className="mr-2 size-4" />{results ? `Gửi lại ${failedCount} thư lỗi` : `Gửi ${allRecipients.length} email`}
        </Button>}
    </ModalFooter>
  </Modal>
}
