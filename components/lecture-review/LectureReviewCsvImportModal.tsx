'use client'

import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'
import type {
  ClassifiedDuplicateRow,
  CsvImportPreviewResult,
  ParsedLectureReviewCsvRow,
} from '@/lib/lecture-review-csv-import'
import { cn } from '@/lib/utils'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Info,
  Loader2,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

interface PreviewResponseData extends CsvImportPreviewResult {
  fileName: string
  dbTotalCount: number
}

type PartialActionMode = 'insert' | 'overwrite'

interface LectureReviewCsvImportModalProps {
  open: boolean
  token: string | null
  onClose: () => void
  onImported: () => void
}

function fmtVal(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

export function LectureReviewCsvImportModal({
  open,
  token,
  onClose,
  onImported,
}: LectureReviewCsvImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewResponseData | null>(null)
  const [selectedValidKeys, setSelectedValidKeys] = useState<Set<string>>(new Set())
  const [selectedPartialKeys, setSelectedPartialKeys] = useState<Set<string>>(new Set())
  const [partialModes, setPartialModes] = useState<Record<string, PartialActionMode>>({})
  const [showExactDetails, setShowExactDetails] = useState(false)
  const [showInvalidDetails, setShowInvalidDetails] = useState(true)

  const rowsToCommit = useMemo(() => {
    if (!preview) return []
    const valid = preview.validRows
      .filter((r) => selectedValidKeys.has(r.rowKey))
      .map((r) => ({ ...r, action: 'insert' as const, targetDbId: null }))

    const partial = preview.partialDuplicates
      .filter((r) => selectedPartialKeys.has(r.rowKey))
      .map((r) => {
        const defaultMode: PartialActionMode = r.targetDbId ? 'overwrite' : 'insert'
        const mode = partialModes[r.rowKey] || defaultMode
        const effectiveAction: PartialActionMode =
          mode === 'overwrite' && r.targetDbId ? 'overwrite' : 'insert'
        return {
          ...r,
          action: effectiveAction,
          targetDbId: effectiveAction === 'overwrite' ? r.targetDbId : null,
        }
      })

    return [...valid, ...partial]
  }, [preview, selectedValidKeys, selectedPartialKeys, partialModes])

  const insertCount = useMemo(
    () => rowsToCommit.filter((r) => r.action === 'insert').length,
    [rowsToCommit],
  )
  const overwriteCount = useMemo(
    () => rowsToCommit.filter((r) => r.action === 'overwrite').length,
    [rowsToCommit],
  )
  const totalSelectedCount = rowsToCommit.length

  if (!open) return null

  function resetState() {
    setErrorMessage(null)
    setPreview(null)
    setSelectedValidKeys(new Set())
    setSelectedPartialKeys(new Set())
    setPartialModes({})
    setShowExactDetails(false)
    setShowInvalidDetails(true)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function handleClose() {
    if (loadingPreview || committing) return
    resetState()
    onClose()
  }

  async function handleFileSelected(file: File | null) {
    if (!file) return
    setErrorMessage(null)
    if (!/\.csv$/i.test(file.name)) {
      const msg = 'Vui lòng chọn file định dạng .csv'
      setErrorMessage(msg)
      toast.error(msg)
      return
    }
    setLoadingPreview(true)
    try {
      const csvText = await file.text()
      if (!csvText.trim()) {
        throw new Error('Nội dung file CSV đang trống')
      }
      const response = await fetch('/api/lecture-review-applications/import/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({
          fileName: file.name,
          csvText,
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || `Không thể đọc dữ liệu từ file CSV (HTTP ${response.status})`)
      }
      const data = payload.data as PreviewResponseData
      setPreview(data)
      // Mặc định chọn tất cả dòng mới hợp lệ, bỏ tick tất cả dòng trùng không hoàn toàn
      setSelectedValidKeys(new Set(data.validRows.map((r) => r.rowKey)))
      setSelectedPartialKeys(new Set())
      const initModes: Record<string, PartialActionMode> = {}
      for (const row of data.partialDuplicates) {
        initModes[row.rowKey] = row.targetDbId ? 'overwrite' : 'insert'
      }
      setPartialModes(initModes)
      setShowExactDetails(false)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Lỗi đọc file CSV'
      setErrorMessage(msg)
      toast.error(msg)
    } finally {
      setLoadingPreview(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  function toggleKey(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    key: string,
  ) {
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function selectPartialMode(rowKey: string, mode: PartialActionMode) {
    setPartialModes((prev) => ({ ...prev, [rowKey]: mode }))
    setSelectedPartialKeys((prev) => {
      if (prev.has(rowKey)) return prev
      const next = new Set(prev)
      next.add(rowKey)
      return next
    })
  }

  async function handleCommit() {
    if (rowsToCommit.length === 0) {
      toast.error('Chưa có dòng dữ liệu nào được chọn để lưu')
      return
    }
    setCommitting(true)
    try {
      const response = await fetch('/api/lecture-review-applications/import/commit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({ rows: rowsToCommit }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Không thể lưu dữ liệu vào hệ thống')
      }
      toast.success(
        payload.message || `Đã xử lý ${totalSelectedCount} phiếu duyệt giảng thành công!`,
      )
      resetState()
      onImported()
      onClose()
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Lỗi khi lưu dữ liệu Import CSV')
    } finally {
      setCommitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/55 p-2 backdrop-blur-xs sm:p-5"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 sm:h-10 sm:w-10 sm:rounded-2xl">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 sm:text-lg">
                Import CSV Phiếu Duyệt Giảng
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                Đối chiếu trùng theo <strong>Họ tên ứng viên + Mã LMS + Ngày duyệt giảng</strong> · Tự động chuẩn hóa 3T thành trống trước khi lưu.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loadingPreview || committing}
            aria-label="Đóng"
            className="shrink-0 rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv,application/vnd.ms-excel,text/plain"
            className="sr-only"
            onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
          />

          {errorMessage ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 sm:text-sm">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span className="flex-1">{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-rose-500 hover:text-rose-700"
                aria-label="Đóng thông báo lỗi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}

          {!preview ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  handleFileSelected(e.dataTransfer.files?.[0] || null)
                }}
                onClick={() => !loadingPreview && fileInputRef.current?.click()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition',
                  dragging
                    ? 'border-sky-500 bg-sky-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-sky-400 hover:bg-sky-50/40',
                )}
              >
                {loadingPreview ? (
                  <>
                    <Loader2 className="mb-3 h-9 w-9 animate-spin text-sky-600" />
                    <p className="text-sm font-bold text-slate-800">
                      Đang phân tích file CSV và đối chiếu với cơ sở dữ liệu...
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-sky-600 shadow-sm">
                      <Upload className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-800">
                      Kéo thả file CSV vào đây hoặc bấm để chọn tệp
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Hỗ trợ file .csv (tối đa 10 MB) · Bắt buộc có cột Họ và tên ứng viên, Mã LMS, Ngày đăng ký duyệt giảng
                    </p>
                  </>
                )}
              </div>

              <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                <p className="font-bold text-slate-800">Quy tắc đối chiếu trùng:</p>
                <p>• Trước hết kiểm tra trùng theo <strong>Họ tên ứng viên + Mã LMS + Ngày đăng ký duyệt giảng</strong>.</p>
                <p>• <strong>Trùng hoàn toàn</strong> (tất cả các trường còn lại đều trùng khớp): không thêm vào, hệ thống tự động lược bỏ và báo số lượng.</p>
                <p>• <strong>Trùng không hoàn toàn</strong> (có điểm dữ liệu chưa khớp): hiển thị rõ dữ liệu đang có vs CSV để bạn tick chọn và quyết định <strong>Ghi đè</strong> hoặc <strong>Thêm mới</strong>.</p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* File info */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Tệp: <strong className="text-slate-800">{preview.fileName}</strong> · Tổng{' '}
                  <strong className="text-slate-800">{preview.summary.totalRows}</strong> dòng dữ liệu (đối chiếu với{' '}
                  <strong className="text-slate-800">{preview.dbTotalCount}</strong> phiếu hiện có trong DB)
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loadingPreview || committing}
                  className="font-bold text-sky-700 underline underline-offset-2 hover:text-sky-900"
                >
                  Chọn file CSV khác
                </button>
              </div>

              {/* Summary cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <SummaryCard
                  label="Hợp lệ (Mới)"
                  value={preview.summary.validCount}
                  sub={`Đang chọn: ${selectedValidKeys.size}`}
                  tone="emerald"
                />
                <SummaryCard
                  label="Trùng không hoàn toàn"
                  value={preview.summary.partialDuplicateCount}
                  sub={`Đã tick xử lý: ${selectedPartialKeys.size}`}
                  tone="sky"
                />
                <SummaryCard
                  label="Trùng hoàn toàn (Không thêm)"
                  value={preview.summary.exactDuplicateCount}
                  sub={`${preview.summary.exactDbCount} DB · ${preview.summary.exactCsvCount} CSV`}
                  tone="amber"
                />
                <SummaryCard
                  label="Lỗi định dạng"
                  value={preview.summary.invalidCount}
                  sub="Không thể nhập"
                  tone={preview.summary.invalidCount > 0 ? 'rose' : 'slate'}
                />
              </div>

              {/* Exact duplicates warning banner */}
              {preview.exactDuplicates.length > 0 ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <p className="text-xs font-semibold text-amber-900 sm:text-sm">
                        Có <strong>{preview.exactDuplicates.length}</strong> dữ liệu trùng hoàn toàn (
                        {preview.summary.exactDbCount > 0
                          ? `${preview.summary.exactDbCount} trùng với DB`
                          : ''}
                        {preview.summary.exactDbCount > 0 && preview.summary.exactCsvCount > 0
                          ? ', '
                          : ''}
                        {preview.summary.exactCsvCount > 0
                          ? `${preview.summary.exactCsvCount} trùng lặp trong CSV`
                          : ''}
                        ) — tất cả thông tin đều khớp nên hệ thống <strong>không thêm vào</strong>.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowExactDetails((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100"
                    >
                      {showExactDetails ? 'Ẩn chi tiết' : 'Xem danh sách đã bỏ'}
                      {showExactDetails ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {showExactDetails ? (
                    <div className="mt-3 overflow-x-auto rounded-xl border border-amber-200 bg-white">
                      <table className="min-w-full divide-y divide-amber-100 text-xs">
                        <thead className="bg-amber-50/60 text-left font-bold text-amber-900">
                          <tr>
                            <th className="px-3 py-2">Dòng</th>
                            <th className="px-3 py-2">Họ tên ứng viên</th>
                            <th className="px-3 py-2">Mã LMS</th>
                            <th className="px-3 py-2">Ngày duyệt</th>
                            <th className="px-3 py-2">Chi tiết</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {preview.exactDuplicates.map((row) => (
                            <tr key={row.rowKey}>
                              <td className="px-3 py-2 font-mono text-slate-500">#{row.csvRowNumber}</td>
                              <td className="px-3 py-2 font-medium">{row.candidateName}</td>
                              <td className="px-3 py-2 font-mono font-semibold">{row.lmsCode}</td>
                              <td className="px-3 py-2">{row.reviewDateDisplay}</td>
                              <td className="px-3 py-2 text-amber-800">{row.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Partial duplicates table with field diffs + Overwrite / Insert mode */}
              {preview.partialDuplicates.length > 0 ? (
                <section className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Dữ liệu trùng không hoàn toàn ({preview.partialDuplicates.length} dòng) — Cần xác nhận
                        </h3>
                        <p className="text-xs text-slate-600">
                          Trùng Họ tên + Mã LMS + Ngày duyệt giảng nhưng có điểm chưa khớp. Tick vào dòng muốn xử lý và chọn <strong>Ghi đè</strong> hoặc <strong>Thêm mới</strong>.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPartialKeys(
                            new Set(preview.partialDuplicates.map((r) => r.rowKey)),
                          )
                        }
                        className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100"
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedPartialKeys(new Set())}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>

                  {/* Mobile cards (< md) */}
                  <div className="space-y-3 md:hidden">
                    {preview.partialDuplicates.map((row: ClassifiedDuplicateRow) => {
                      const checked = selectedPartialKeys.has(row.rowKey)
                      const canOverwrite = Boolean(row.targetDbId)
                      const mode: PartialActionMode =
                        partialModes[row.rowKey] || (canOverwrite ? 'overwrite' : 'insert')
                      const primaryMatch = row.matches[0]

                      return (
                        <div
                          key={`m-${row.rowKey}`}
                          className={cn(
                            'rounded-xl border bg-white p-3.5 transition-colors',
                            checked ? 'border-sky-400 bg-sky-50/40' : 'border-sky-200',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleKey(setSelectedPartialKeys, row.rowKey)}
                                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-[#b00020] focus:ring-[#b00020]"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold text-slate-900">
                                  #{row.csvRowNumber} · {row.candidateName}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  {row.lmsCode} · {row.reviewDateDisplay}
                                </p>
                              </div>
                            </label>
                            {primaryMatch ? (
                              <span
                                className={cn(
                                  'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold',
                                  primaryMatch.source === 'db'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-amber-100 text-amber-800',
                                )}
                              >
                                {primaryMatch.refLabel}
                              </span>
                            ) : null}
                          </div>

                          <div className="mt-2.5 space-y-1.5">
                            {row.diffs.map((diff) => (
                              <div
                                key={`m-${row.rowKey}-${diff.field}`}
                                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2 py-1 text-[11px]"
                              >
                                <span className="font-bold text-slate-700">{diff.label}:</span>
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700 line-through">
                                  {diff.existingValue}
                                </span>
                                <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800">
                                  {diff.incomingValue}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 flex items-center justify-end">
                            <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 sm:w-auto">
                              <button
                                type="button"
                                disabled={!canOverwrite}
                                onClick={() => selectPartialMode(row.rowKey, 'overwrite')}
                                className={cn(
                                  'flex-1 rounded-lg px-3 py-1.5 text-[11px] font-bold transition sm:flex-initial',
                                  !canOverwrite
                                    ? 'cursor-not-allowed text-slate-400 opacity-50'
                                    : checked && mode === 'overwrite'
                                      ? 'bg-amber-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:bg-white hover:text-slate-900',
                                )}
                              >
                                Ghi đè
                              </button>
                              <button
                                type="button"
                                onClick={() => selectPartialMode(row.rowKey, 'insert')}
                                className={cn(
                                  'flex-1 rounded-lg px-3 py-1.5 text-[11px] font-bold transition sm:flex-initial',
                                  checked && mode === 'insert'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-white hover:text-slate-900',
                                )}
                              >
                                Thêm mới
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Desktop table (md+) */}
                  <div className="hidden overflow-x-auto rounded-xl border border-sky-200 bg-white md:block">
                    <table className="min-w-full divide-y divide-slate-100 text-xs">
                      <thead className="bg-sky-50/70 text-left font-bold text-slate-700">
                        <tr>
                          <th className="w-12 px-3 py-2.5 text-center">Chọn</th>
                          <th className="px-3 py-2.5">Dòng</th>
                          <th className="px-3 py-2.5">Ứng viên / Mã LMS / Ngày</th>
                          <th className="px-3 py-2.5">Dữ liệu đang có → Dữ liệu CSV (Điểm chưa khớp)</th>
                          <th className="px-3 py-2.5">Hình thức</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {preview.partialDuplicates.map((row: ClassifiedDuplicateRow) => {
                          const checked = selectedPartialKeys.has(row.rowKey)
                          const canOverwrite = Boolean(row.targetDbId)
                          const mode: PartialActionMode =
                            partialModes[row.rowKey] || (canOverwrite ? 'overwrite' : 'insert')
                          const primaryMatch = row.matches[0]

                          return (
                            <tr
                              key={row.rowKey}
                              className={cn(
                                'align-top transition-colors',
                                checked ? 'bg-sky-50/50' : 'hover:bg-slate-50',
                              )}
                            >
                              <td className="px-3 py-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleKey(setSelectedPartialKeys, row.rowKey)}
                                  aria-label={`Chọn dòng ${row.csvRowNumber}`}
                                  className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#b00020] focus:ring-[#b00020]"
                                />
                              </td>
                              <td className="px-3 py-3 font-mono text-slate-500">
                                #{row.csvRowNumber}
                              </td>
                              <td className="px-3 py-3">
                                <p className="font-bold text-slate-900">{row.candidateName}</p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  {row.lmsCode} · {row.reviewDateDisplay}
                                </p>
                                {primaryMatch ? (
                                  <span
                                    className={cn(
                                      'mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold',
                                      primaryMatch.source === 'db'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-amber-100 text-amber-800',
                                    )}
                                  >
                                    Khớp với {primaryMatch.refLabel}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-3">
                                <div className="space-y-1">
                                  {row.diffs.map((diff) => (
                                    <div
                                      key={`${row.rowKey}-${diff.field}`}
                                      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2 py-1 text-[11px]"
                                    >
                                      <span className="font-bold text-slate-700">{diff.label}:</span>
                                      <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700 line-through">
                                        {diff.existingValue}
                                      </span>
                                      <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800">
                                        {diff.incomingValue}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
                                  <button
                                    type="button"
                                    disabled={!canOverwrite}
                                    onClick={() => selectPartialMode(row.rowKey, 'overwrite')}
                                    title={
                                      canOverwrite
                                        ? `Cập nhật lại bản ghi DB #${row.targetDbId}`
                                        : 'Chỉ hỗ trợ ghi đè khi trùng với bản ghi đã có trong DB'
                                    }
                                    className={cn(
                                      'rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition',
                                      !canOverwrite
                                        ? 'cursor-not-allowed text-slate-400 opacity-50'
                                        : checked && mode === 'overwrite'
                                          ? 'bg-amber-600 text-white shadow-xs'
                                          : 'text-slate-600 hover:bg-white hover:text-slate-900',
                                    )}
                                  >
                                    Ghi đè
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => selectPartialMode(row.rowKey, 'insert')}
                                    title="Giữ nguyên bản ghi cũ và thêm mới 1 phiếu"
                                    className={cn(
                                      'rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition',
                                      checked && mode === 'insert'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white hover:text-slate-900',
                                    )}
                                  >
                                    Thêm mới
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              {/* Invalid rows */}
              {preview.invalidRows.length > 0 ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-800 sm:text-sm">
                      <XCircle className="h-4 w-4 shrink-0" />
                      {preview.invalidRows.length} dòng bị lỗi dữ liệu (không thể thêm)
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInvalidDetails((v) => !v)}
                      className="text-xs font-bold text-rose-700 underline"
                    >
                      {showInvalidDetails ? 'Ẩn' : 'Xem chi tiết'}
                    </button>
                  </div>
                  {showInvalidDetails ? (
                    <ul className="mt-2 space-y-1 text-xs text-rose-900">
                      {preview.invalidRows.map((row) => (
                        <li key={`inv-${row.csvRowNumber}`}>
                          <strong>Dòng #{row.csvRowNumber}</strong> ({row.candidateName || row.lmsCode || 'trống'}):{' '}
                          {row.errors.join(', ')}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {/* Valid new rows preview table */}
              <section className="rounded-2xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Data Preview — Dữ liệu mới hợp lệ ({selectedValidKeys.size}/{preview.validRows.length} dòng sẽ thêm)
                    </h3>
                  </div>
                  {preview.validRows.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedValidKeys(new Set(preview.validRows.map((r) => r.rowKey)))
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedValidKeys(new Set())}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  ) : null}
                </div>

                {preview.validRows.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">
                    Không có dòng dữ liệu mới hoàn toàn nào trong file này.
                  </p>
                ) : (
                  <div className="max-h-80 overflow-auto">
                    <table className="min-w-full divide-y divide-slate-100 text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-left font-bold text-slate-600">
                        <tr>
                          <th className="w-10 px-3 py-2.5 text-center">✓</th>
                          <th className="px-3 py-2.5">Dòng</th>
                          <th className="px-3 py-2.5">Leader</th>
                          <th className="px-3 py-2.5">Cơ sở</th>
                          <th className="px-3 py-2.5">Ứng viên</th>
                          <th className="px-3 py-2.5">Mã LMS</th>
                          <th className="px-3 py-2.5">Giám khảo</th>
                          <th className="px-3 py-2.5">Ngày duyệt</th>
                          <th className="px-3 py-2.5">Chấm</th>
                          <th className="px-3 py-2.5 text-center">DG</th>
                          <th className="px-3 py-2.5 text-center">LT</th>
                          <th className="px-3 py-2.5 text-center">TK</th>
                          <th className="px-3 py-2.5 text-center">Bài</th>
                          <th className="px-3 py-2.5">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {preview.validRows.map((row: ParsedLectureReviewCsvRow) => {
                          const checked = selectedValidKeys.has(row.rowKey)
                          return (
                            <tr
                              key={row.rowKey}
                              className={cn(checked ? 'bg-white' : 'bg-slate-50/70 opacity-60')}
                            >
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleKey(setSelectedValidKeys, row.rowKey)}
                                  className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 text-[#b00020] focus:ring-[#b00020]"
                                />
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-400">#{row.csvRowNumber}</td>
                              <td className="whitespace-nowrap px-3 py-2">{row.leaderName || '—'}</td>
                              <td className="max-w-44 truncate px-3 py-2" title={row.centerName}>
                                {row.centerName || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">
                                {row.candidateName}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">{row.lmsCode}</td>
                              <td className="whitespace-nowrap px-3 py-2">{row.reviewerName || '—'}</td>
                              <td className="whitespace-nowrap px-3 py-2 font-medium">
                                {row.reviewDateDisplay}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">{row.scoringStatus || '—'}</td>
                              <td className="px-3 py-2 text-center font-mono">
                                {fmtVal(row.evaluationScore)}
                              </td>
                              <td className="px-3 py-2 text-center font-mono">
                                {fmtVal(row.theoryScore)}
                              </td>
                              <td className="px-3 py-2 text-center font-mono">
                                {fmtVal(row.finalScore)}
                              </td>
                              <td className="px-3 py-2 text-center font-mono">
                                {fmtVal(row.totalLesson)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">
                                {row.trainingStatus || '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="text-xs text-slate-600">
            {preview ? (
              <span>
                Sẽ{' '}
                <strong className="text-emerald-700">thêm mới {insertCount} phiếu</strong>
                {overwriteCount > 0 ? (
                  <>
                    {' '}và <strong className="text-amber-700">ghi đè {overwriteCount} phiếu</strong>
                  </>
                ) : null}
              </span>
            ) : (
              <span>Dữ liệu hiện có trong DB được giữ nguyên trừ các dòng bạn chủ động chọn Ghi đè</span>
            )}
          </div>
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              onClick={handleClose}
              disabled={loadingPreview || committing}
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 sm:flex-initial"
            >
              Hủy
            </button>
            {preview ? (
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || totalSelectedCount === 0}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#b00020] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#92001a] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial"
              >
                {committing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang lưu...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Xác nhận lưu ({totalSelectedCount} phiếu)
                  </>
                )}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function SummaryCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: number
  sub: string
  tone: 'emerald' | 'sky' | 'amber' | 'rose' | 'slate'
}) {
  const styles = {
    emerald: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
    sky: 'border-sky-200 bg-sky-50/70 text-sky-900',
    amber: 'border-amber-200 bg-amber-50/70 text-amber-900',
    rose: 'border-rose-200 bg-rose-50/70 text-rose-900',
    slate: 'border-slate-200 bg-slate-50/70 text-slate-700',
  }[tone]

  return (
    <div className={cn('rounded-2xl border px-3.5 py-3', styles)}>
      <p className="text-[11px] font-semibold opacity-80">{label}</p>
      <p className="mt-0.5 text-xl font-extrabold">{value}</p>
      <p className="mt-0.5 text-[11px] opacity-75">{sub}</p>
    </div>
  )
}
