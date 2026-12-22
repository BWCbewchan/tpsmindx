'use client';

import { Button } from '@/components/ui/button';
import type { TeacherClassHomeworkResponse, TeacherDeniseSubmission } from '@/lib/homework';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCode2,
  Loader2,
  RefreshCcw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import useSWR from 'swr';

const fieldClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#a1001f] focus:outline-none focus:ring-2 focus:ring-[#a1001f]/15';

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

async function fetchClassHomework(url: string): Promise<TeacherClassHomeworkResponse> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = (await response.json().catch(() => null)) as
    | (TeacherClassHomeworkResponse & { error?: string })
    | null;
  if (!response.ok || !body) {
    throw new Error(body?.error || 'Chưa tải được dữ liệu bài tập từ Denise.');
  }
  return body;
}

async function downloadTeacherAttachment(endpoint: string, fileKey: string, fileName: string, scratch: boolean) {
  const selector = scratch ? 'scratchSubmission' : 'fileKey';
  const response = await fetch(`${endpoint}&${selector}=${encodeURIComponent(fileKey)}&download=1`, {
    cache: 'no-store',
  });
  if (!response.ok || !response.headers.get('Content-Disposition')?.startsWith('attachment;')) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || 'Không tải được tệp bài làm từ Denise.');
  }

  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function categoryBadgeLabel(category: string): string {
  if (category === 'QUIZ') return 'Trắc nghiệm';
  if (category === 'PRACTICE_TASK1') return 'Thực hành 1';
  if (category === 'PRACTICE_TASK2') return 'Thực hành 2';
  return category;
}

function statusMeta(sub: TeacherDeniseSubmission): { label: string; className: string } {
  switch (sub.status) {
    case 'MARKED':
      return {
        label: 'Đã chấm',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'SUBMITTED':
      return {
        label: 'Chờ chấm',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'RESUBMITTED':
      return {
        label: `Nộp lại (#${sub.submittedCount || 1})`,
        className: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'REDO':
      return {
        label: 'Yêu cầu làm lại',
        className: 'bg-purple-50 text-purple-700 border-purple-200',
      };
    default:
      return {
        label: 'Chưa nộp',
        className: 'bg-gray-100 text-gray-600 border-gray-200',
      };
  }
}

function DeniseGradeCard({
  endpoint,
  submission,
  canMark,
  onSaved,
}: {
  endpoint: string;
  submission: TeacherDeniseSubmission;
  canMark: boolean;
  onSaved: (message: string) => void;
}) {
  const [mode, setMode] = useState<'mark' | 'redo'>(submission.status === 'REDO' ? 'redo' : 'mark');
  const [score, setScore] = useState<string>(submission.score != null ? String(submission.score) : '');
  const [note, setNote] = useState<string>(submission.noteText || '');
  const [busy, setBusy] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  const isQuiz = submission.type === 'QUIZ' || submission.category === 'QUIZ';
  const canSubmitGrade = canMark && !isQuiz && submission.status !== 'IN_PROGRESS';

  async function handleDownload(key: string, name: string, scratch = false) {
    setDownloadingKey(key);
    setError('');
    try {
      await downloadTeacherAttachment(endpoint, key, name, scratch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được tệp.');
    } finally {
      setDownloadingKey(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmitGrade || busy) return;
    if (mode === 'mark' && !score.trim()) {
      setError('Vui lòng nhập điểm thực hành.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload =
        mode === 'redo'
          ? { action: 'redo', id: submission.id, note: note.trim() }
          : { action: 'mark', id: submission.id, score: Number(score), note: note.trim() };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        submission?: { id: string; score: number | null };
      } | null;
      if (!response.ok || result?.submission?.id !== submission.id) {
        throw new Error(result?.error || 'Chưa lưu được kết quả lên Denise.');
      }
      onSaved(
        mode === 'redo'
          ? `Đã gửi yêu cầu làm lại cho ${submission.studentName} lên Denise.`
          : `Denise đã xác nhận điểm ${result.submission.score}/100 cho ${submission.studentName}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa lưu được điểm lên Denise.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-gray-200 bg-gray-50/80 p-4">
      {isQuiz && submission.quiz ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-sm text-emerald-950">
          <div className="font-semibold">
            Trắc nghiệm chấm tự động trên Denise: {submission.quiz.correctAnswer}/
            {submission.quiz.totalQuiz} câu đúng ({submission.score ?? 0}/100 điểm)
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Tệp thực hành học viên nộp (lưu trên kho MindX / Denise)
          </div>
          {submission.type === 'SCRATCH' && submission.status !== 'IN_PROGRESS' ? (
            <Button type="button" variant="outline" disabled={downloadingKey === submission.id}
              onClick={() => void handleDownload(submission.id, 'Du-an-Scratch.sb3', true)}>
              {downloadingKey === submission.id ? <Loader2 className="animate-spin" /> : <Download />}
              Tải dự án Scratch
            </Button>
          ) : submission.attachments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-500">
              {submission.type === 'SCRATCH'
                ? 'Học viên chưa nộp dự án Scratch.'
                : 'Học viên chưa tải tệp thực hành lên.'}
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {submission.attachments.map((att) => {
                const isDownloading = downloadingKey === att.key;
                return (
                  <button
                    key={att.key}
                    type="button"
                    disabled={isDownloading}
                    onClick={() => void handleDownload(att.key, att.name)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-800 hover:border-[#a1001f] hover:text-[#800020] cursor-pointer disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="h-4 w-4 text-blue-600 shrink-0" />
                      <span className="truncate" title={att.name}>
                        {att.name}
                      </span>
                    </span>
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    ) : (
                      <Download className="h-4 w-4 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {submission.noteHtml && (
        <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
          <div className="mb-1 text-xs font-semibold text-gray-500">Nhận xét hiện tại trên Denise</div>
          <div
            className="text-gray-800"
            dangerouslySetInnerHTML={{ __html: submission.noteHtml }}
          />
        </div>
      )}

      {canSubmitGrade && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-gray-200 bg-white p-3.5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode('mark')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                mode === 'mark'
                  ? 'border-[#800020] bg-[#800020] text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Chấm điểm (0 – 100)
            </button>
            <button
              type="button"
              onClick={() => setMode('redo')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                mode === 'redo'
                  ? 'border-purple-700 bg-purple-700 text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Yêu cầu làm lại
            </button>
          </div>

          {mode === 'mark' && (
            <label className="flex flex-wrap items-center gap-3 text-sm font-semibold text-gray-800">
              <span>Điểm thực hành / 100</span>
              <input
                name="score"
                type="number"
                min="0"
                max="100"
                step="1"
                required
                value={score}
                onChange={(e) => setScore(e.target.value)}
                placeholder="VD: 85"
                className={`${fieldClass} w-28`}
              />
            </label>
          )}

          <label className="block text-sm font-semibold text-gray-800">
            <span>
              {mode === 'redo' ? 'Lý do yêu cầu làm lại (bắt buộc)' : 'Nhận xét của giáo viên'}
            </span>
            <textarea
              name="note"
              rows={3}
              maxLength={5000}
              required={mode === 'redo'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'redo'
                  ? 'Nhập hướng dẫn để học viên sửa và nộp lại...'
                  : 'Nhập nhận xét cho bài thực hành của học viên...'
              }
              className={`${fieldClass} mt-1 w-full font-normal`}
            />
          </label>

          {error && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={busy}
            className={
              mode === 'redo'
                ? 'bg-purple-700 text-white hover:bg-purple-800'
                : 'bg-[#800020] text-white hover:bg-[#63001a]'
            }
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === 'redo' ? (
              <RotateCcw className="h-4 w-4" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            {busy
              ? 'Đang đồng bộ Denise...'
              : mode === 'redo'
                ? 'Gửi yêu cầu làm lại lên Denise'
                : 'Lưu điểm & nhận xét lên Denise'}
          </Button>
        </form>
      )}
    </div>
  );
}

export function HomeworkGradingPanel({ classId }: { classId: string }) {
  const [selectedId, setSelectedId] = useState('');
  const [lessonFilter, setLessonFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'pending_practice' | 'practice' | 'all' | 'marked' | 'redo'>('practice');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');

  const endpoint = `/api/homework/teacher?classId=${encodeURIComponent(classId)}`;
  const { data, error, isLoading, mutate } = useSWR(endpoint, fetchClassHomework, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  const submissions = useMemo(() => data?.submissions ?? [], [data]);
  const lessons = useMemo(() => data?.lessons ?? [], [data]);

  const counts = useMemo(() => {
    const practiceOnly = submissions.filter((s) => s.type !== 'QUIZ' && s.category !== 'QUIZ');
    return {
      pendingPractice: practiceOnly.filter(
        (s) => s.status === 'SUBMITTED' || s.status === 'RESUBMITTED',
      ).length,
      markedPractice: practiceOnly.filter((s) => s.status === 'MARKED').length,
      redoPractice: practiceOnly.filter((s) => s.status === 'REDO').length,
      totalPractice: practiceOnly.length,
    };
  }, [submissions]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((sub) => {
      if (lessonFilter !== 'all' && sub.lessonId !== lessonFilter) return false;
      const isPractice = sub.type !== 'QUIZ' && sub.category !== 'QUIZ';
      if (statusFilter === 'pending_practice') {
        if (!isPractice || (sub.status !== 'SUBMITTED' && sub.status !== 'RESUBMITTED')) return false;
      } else if (statusFilter === 'practice') {
        if (!isPractice || sub.status === 'IN_PROGRESS') return false;
      } else if (statusFilter === 'marked') {
        if (sub.status !== 'MARKED') return false;
      } else if (statusFilter === 'redo') {
        if (sub.status !== 'REDO') return false;
      }
      if (q && !sub.studentName.toLowerCase().includes(q) && !sub.lessonName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [submissions, lessonFilter, statusFilter, search]);

  return (
    <div className="space-y-4">
      {/* Header & Denise Sync Summary */}
      <div className="rounded-2xl border border-[#ead7d7] bg-[#fffbf7] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-gray-900">
              <ClipboardCheck className="h-5 w-5 text-[#a1001f]" />
              Chấm bài tập về nhà
            </h3>
            <p className="mt-1 text-sm text-gray-600">
              Xem bài nộp, chấm điểm và gửi nhận xét về Denise.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setNotice('');
              void mutate();
            }}
          >
            <RefreshCcw className="h-3.5 w-3.5" /> Tải lại
          </Button>
        </div>

        {/* Summary Counters */}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-2">
            <div className="text-lg font-extrabold text-amber-800">{counts.pendingPractice}</div>
            <div className="text-[11px] font-semibold text-amber-900/80">Thực hành chờ chấm</div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-2">
            <div className="text-lg font-extrabold text-emerald-700">{counts.markedPractice}</div>
            <div className="text-[11px] font-semibold text-emerald-900/80">Thực hành đã chấm</div>
          </div>
          <div className="rounded-lg border border-purple-200 bg-purple-50/70 px-2 py-2">
            <div className="text-lg font-extrabold text-purple-700">{counts.redoPractice}</div>
            <div className="text-[11px] font-semibold text-purple-900/80">Yêu cầu làm lại</div>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              aria-label="Tìm học viên hoặc bài tập"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm học viên hoặc bài tập"
              className={`${fieldClass} w-full pl-8`}
            />
          </div>

          <select
            aria-label="Lọc buổi học"
            className={fieldClass}
            value={lessonFilter}
            onChange={(e) => {
              setLessonFilter(e.target.value);
              setSelectedId('');
            }}
          >
            <option value="all">Tất cả buổi ({lessons.length})</option>
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc trạng thái"
            className={fieldClass}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as typeof statusFilter);
              setSelectedId('');
            }}
          >
            <option value="practice">Bài thực hành đã nộp</option>
            <option value="pending_practice">Thực hành chờ chấm ({counts.pendingPractice})</option>
            <option value="marked">Đã chấm điểm</option>
            <option value="redo">Yêu cầu làm lại</option>
            <option value="all">Tất cả (gồm Trắc nghiệm)</option>
          </select>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {isLoading && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#a1001f]" />
          Đang tải danh sách bài nộp từ Denise...
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {error.message}
        </div>
      )}

      {data && !isLoading && visible.length === 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-600">
          Không có bài nộp nào khớp với bộ lọc hiện tại trên Denise.
        </div>
      )}

      <div className="space-y-2.5">
        {visible.map((item) => {
          const meta = statusMeta(item);
          const expanded = selectedId === item.id;
          return (
            <article
              key={item.id}
              className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xs"
            >
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => {
                  setNotice('');
                  setSelectedId(expanded ? '' : item.id);
                }}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-left hover:bg-[#fff8f5] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#a1001f] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-gray-900 text-sm">{item.studentName}</span>
                    <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
                      {categoryBadgeLabel(item.category)}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-gray-600 truncate">
                    {item.lessonName}
                    {item.submittedAt && ` · Nộp lúc ${dateFormatter.format(new Date(item.submittedAt))}`}
                    {item.attachments.length > 0 && ` · ${item.attachments.length} tệp`}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-sm font-extrabold ${
                      item.score != null ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {item.score != null ? `${item.score}/100` : '--/100'}
                  </div>
                </div>
              </button>

              {expanded && (
                <DeniseGradeCard
                  key={`${item.id}-${item.status}-${item.score}`}
                  endpoint={endpoint}
                  submission={item}
                  canMark={Boolean(data?.canMark)}
                  onSaved={(msg) => {
                    setNotice(msg);
                    void mutate();
                  }}
                />
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
