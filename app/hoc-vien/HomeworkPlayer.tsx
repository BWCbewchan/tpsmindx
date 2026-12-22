'use client';

import {
  attachmentDisplayName,
  HOMEWORK_MAX_FILE_BYTES,
  checkedChoiceIds,
  plainTextFromHtml,
  type LessonDetailResponse,
  type LessonPage,
  type QuizCheckResult,
  type QuizSummarizeResult,
  type ReviewPageItem,
} from '@/lib/homework';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileCode2,
  Flame,
  Loader2,
  Play,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ScratchWorkspace } from './ScratchWorkspace';
import styles from './homework.module.css';
import scratchStyles from './scratch-workspace.module.css';

const API = '/api/homework/student';

type UploadedItem = {
  id: string;
  name: string;
  size: number;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  key?: string;
  error?: string;
};

async function postStudentAction<T>(body: object): Promise<T> {
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || 'Không thể đồng bộ dữ liệu lên Denise.');
  }
  return data;
}

function uploadFileToMindxS3(
  file: File,
  onProgress: (pct: number) => void,
): Promise<{ key: string; name: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', API);
    xhr.responseType = 'json';
    xhr.timeout = 180_000;
    xhr.upload.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total) onProgress(Math.min(99, Math.round((loaded / total) * 100)));
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && data?.key) {
        resolve(data);
      } else {
        reject(new Error(data?.error || 'Tệp chưa được lưu. Em hãy thử lại.'));
      }
    };
    xhr.onerror = () => reject(new Error('Kết nối bị gián đoạn. Em hãy thử tải lại.'));
    xhr.ontimeout = () => reject(new Error('Kho MindX phản hồi chậm. Em hãy thử tải lại.'));
    xhr.send(form);
  });
}

export async function downloadMindxAttachment(fileKey: string) {
  const response = await fetch(`${API}?fileKey=${encodeURIComponent(fileKey)}`, {
    cache: 'no-store',
  });
  const data = (await response.json().catch(() => null)) as {
    url?: string;
    name?: string;
    error?: string;
  } | null;
  if (!response.ok || !data?.url) {
    throw new Error(data?.error || 'Không tải được tệp từ Denise.');
  }

  try {
    const fileResp = await fetch(data.url);
    if (!fileResp.ok) throw new Error('fallback');
    const blob = await fileResp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = data.name || attachmentDisplayName(fileKey);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch {
    window.open(data.url, '_blank', 'noopener,noreferrer');
  }
}

function formatMilestoneLabel(category: string): string {
  const reviewMatch = category.match(/^REVIEW(\d+)$/i);
  if (reviewMatch) return `Ôn tập phần ${reviewMatch[1]}`;
  const practiceMatch = category.match(/^PRACTICE_(?:TASK|INSTRUCTION)(\d+)$/i);
  if (practiceMatch) return `Thực hành phần ${practiceMatch[1]}`;
  return category;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(bytes / (1024 * 1024))} MB`;
}

function RichHtml({ html, className }: { html?: string; className?: string }) {
  if (!html) return null;
  return (
    <div
      className={`${styles.richContent} ${className || ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function PracticePageContent({ current }: { current: LessonPage }) {
  return (
    <>
      {current.title && (
        <h3 className="mb-2 text-lg font-bold text-gray-900">{current.title}</h3>
      )}
      {current.descriptionHtml && (
        <div className="mb-3 text-base font-semibold text-gray-900">
          <RichHtml html={current.descriptionHtml} />
        </div>
      )}
      {current.requirementsHtml && current.requirementsHtml.length > 0 && (
        <div className="mb-3 space-y-2 rounded-xl bg-gray-50 p-3.5 border border-gray-100">
          {current.requirementsHtml.map((req, idx) => (
            <RichHtml key={idx} html={req} />
          ))}
        </div>
      )}
      {current.detailInstructionHtml && (
        <div className="mb-3 rounded-xl bg-blue-50/60 p-3.5 border border-blue-100">
          <RichHtml html={current.detailInstructionHtml} />
        </div>
      )}
      {current.illustrationPicture && (
        <a
          href={current.illustrationPicture}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 block overflow-hidden rounded-xl border border-gray-200 bg-gray-50"
        >
          <img
            src={current.illustrationPicture}
            alt="Minh họa đề bài thực hành"
            className="max-h-96 w-full object-contain"
          />
        </a>
      )}
      {current.illustrationVideo && (
        <a
          href={current.illustrationVideo}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:underline"
        >
          <ExternalLink className="h-4 w-4" /> Mở video minh họa
        </a>
      )}
    </>
  );
}

function ScratchPracticeGuide({
  pages,
  redoNote,
}: {
  pages: LessonPage[];
  redoNote?: string;
}) {
  const [index, setIndex] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const currentIndex = Math.min(index, Math.max(0, pages.length - 1));
  const current = pages[currentIndex];

  function selectStep(step: number) {
    setIndex(step);
    if (body.current) body.current.scrollTop = 0;
  }

  return (
    <>
      {pages.length > 1 && (
        <div className={scratchStyles.guideNavigation}>
          <div className={scratchStyles.guideActions}>
            <button type="button" className={scratchStyles.previousStep} disabled={currentIndex === 0}
              onClick={() => selectStep(currentIndex - 1)}>
              <ChevronLeft size={17} aria-hidden="true" /> Trước
            </button>
            <span aria-live="polite" aria-atomic="true" className={scratchStyles.guideCount}>
              {currentIndex + 1} / {pages.length} mục
            </span>
            <button type="button" className={scratchStyles.nextStep} disabled={currentIndex >= pages.length - 1}
              onClick={() => selectStep(currentIndex + 1)}>
              Tiếp theo <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
          <nav className={scratchStyles.stepList} aria-label="Các mục hướng dẫn">
            {pages.map((page, step) => {
              const label = page.title || plainTextFromHtml(page.descriptionHtml ?? '').slice(0, 80);
              return (
                <button key={`${page.pageId}-${step}`} type="button" aria-current={step === currentIndex ? 'step' : undefined}
                  aria-label={`Mục ${step + 1}${label ? `: ${label}` : ''}`}
                  onClick={() => selectStep(step)}>{step + 1}</button>
              );
            })}
          </nav>
        </div>
      )}
      <div ref={body} className={scratchStyles.guideBody} role="region" aria-label="Nội dung hướng dẫn" tabIndex={0}>
        {redoNote && (
          <div className={scratchStyles.redoNote}>
            <strong>Nhận xét của giáo viên</strong>
            <RichHtml html={redoNote} />
          </div>
        )}
        {current ? <PracticePageContent key={`${current.pageId}-${currentIndex}`} current={current} /> : <p>Chưa có nội dung hướng dẫn cho phần thực hành này.</p>}
      </div>
    </>
  );
}

function PracticeMaterialsCard({
  pages,
  partNumber,
}: {
  pages: LessonPage[];
  partNumber: string;
}) {
  const [slideIdx, setSlideIdx] = useState(0);
  const safeIdx = Math.min(slideIdx, Math.max(0, pages.length - 1));
  const current = pages[safeIdx];

  if (!current) {
    return (
      <div className={styles.practiceCard}>
        <p className="text-sm text-gray-500">Không có tài liệu hướng dẫn cho phần thực hành này.</p>
      </div>
    );
  }

  return (
    <div className={styles.practiceCard}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className={`${styles.flagBadge} ${styles.flagBadgePurple}`}>
          <BookOpen className="h-4 w-4" />
          Thực hành phần {partNumber}
        </span>
        {pages.length > 1 && (
          <span className="text-xs font-semibold text-gray-500">
            Trang {safeIdx + 1} / {pages.length}
          </span>
        )}
      </div>

      <PracticePageContent current={current} />

      {pages.length > 1 && (
        <div className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => setSlideIdx((prev) => Math.max(0, prev - 1))}
            className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-4 w-4" /> Trang trước
          </button>
          <div className="flex items-center gap-1.5">
            {pages.map((p, i) => (
              <button
                key={`${p.pageId}-${i}`}
                type="button"
                aria-label={`Trang ${i + 1}`}
                onClick={() => setSlideIdx(i)}
                className={`h-2.5 rounded-full transition-all cursor-pointer ${
                  i === safeIdx ? 'w-6 bg-purple-600' : 'w-2.5 bg-purple-200 hover:bg-purple-300'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            disabled={safeIdx >= pages.length - 1}
            onClick={() => setSlideIdx((prev) => Math.min(pages.length - 1, prev + 1))}
            className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Trang sau <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function scratchProjectUrl(detail: LessonDetailResponse, submissionId: string) {
  return `${API}?${new URLSearchParams({
    courseId: detail.courseId,
    lessonId: detail.studentLessonId,
    scratchSubmission: submissionId,
  })}`;
}


function CompletedLessonReview({
  detail,
  onBack,
}: {
  detail: Extract<LessonDetailResponse, { mode: 'review' }>;
  onBack: () => void;
}) {
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, ReviewPageItem[]>();
    for (const item of detail.reviewPages) {
      if (item.type === 'PRACTICE_COVER' || !item.milestone) continue;
      if (!map.has(item.milestone)) {
        map.set(item.milestone, []);
        order.push(item.milestone);
      }
      map.get(item.milestone)!.push(item);
    }
    return order.map((milestone) => ({
      milestone,
      label: formatMilestoneLabel(milestone),
      isPractice: /^PRACTICE_/i.test(milestone),
      items: map.get(milestone)!,
    }));
  }, [detail.reviewPages]);

  const [activeMilestone, setActiveMilestone] = useState(() => (
    groups.find((group) => group.isPractice && group.items.some(
      (item) => item.studentSubmissionType === 'SCRATCH' && item.studentSubmissionId,
    ))?.milestone ?? groups[0]?.milestone ?? ''
  ));
  const [questionIdx, setQuestionIdx] = useState(0);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');

  const activeGroup = groups.find((g) => g.milestone === activeMilestone) || groups[0];
  const scratchReview = activeGroup?.items.find((item) =>
    item.studentSubmissionType === 'SCRATCH' && item.studentSubmissionId,
  );
  const quizItems = activeGroup && !activeGroup.isPractice ? activeGroup.items : [];
  const currentQuiz = quizItems[Math.min(questionIdx, Math.max(0, quizItems.length - 1))];

  const practiceAttachments = useMemo(() => {
    if (!activeGroup?.isPractice) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of activeGroup.items) {
      for (const key of item.attachments) {
        if (!seen.has(key)) {
          seen.add(key);
          list.push(key);
        }
      }
    }
    return list;
  }, [activeGroup]);

  async function handleDownload(key: string) {
    setDownloadingKey(key);
    setDownloadError('');
    try {
      await downloadMindxAttachment(key);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Không tải được tệp.');
    } finally {
      setDownloadingKey(null);
    }
  }

  const chosenIds = new Set(currentQuiz?.answers ?? []);
  const isCorrect = currentQuiz?.isCorrect === true;

  return (
    <div className={styles.playerShell} data-scratch={Boolean(scratchReview?.studentSubmissionId)}>
      <header className={styles.playerHeader}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Quay lại khóa học"
            className="grid h-9 w-9 place-items-center rounded-lg hover:bg-gray-100 text-gray-800 cursor-pointer shrink-0"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-sm sm:text-base min-w-0">
            <span className="text-gray-600 truncate">{detail.courseName}</span>
            <span className="text-gray-300">/</span>
            <strong className="font-bold text-gray-900 truncate">{detail.lessonName}</strong>
          </div>
        </div>

        {groups.length > 0 && (
          <nav className={styles.reviewTabs} aria-label="Các phần bài học">
            {groups.map((g) => (
              <button
                key={g.milestone}
                type="button"
                className={styles.reviewTab}
                data-active={activeGroup?.milestone === g.milestone}
                aria-current={activeGroup?.milestone === g.milestone ? 'step' : undefined}
                onClick={() => {
                  setActiveMilestone(g.milestone);
                  setQuestionIdx(0);
                  setDownloadError('');
                }}
              >
                {g.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className={styles.playerStage} data-scratch={Boolean(scratchReview?.studentSubmissionId)}>
        {!activeGroup ? (
          <div className={styles.quizCard}>
            <p className="text-center text-gray-600">Chưa có nội dung xem lại cho buổi học này.</p>
          </div>
        ) : scratchReview?.studentSubmissionId ? (
          <ScratchWorkspace
            key={scratchReview.studentSubmissionId}
            projectUrl={scratchProjectUrl(detail, scratchReview.studentSubmissionId)}
            guide={<ScratchPracticeGuide pages={activeGroup.items.map((item) => item.page)} />}
          />
        ) : activeGroup.isPractice ? (
          <div className={styles.practiceSplit}>
            <PracticeMaterialsCard
              key={activeGroup.milestone}
              pages={activeGroup.items.map((it) => it.page)}
              partNumber={activeGroup.milestone.match(/(\d+)$/)?.[1] || '1'}
            />

            <div className={styles.practiceCard}>
              <h3 className="mb-4 text-lg font-bold text-gray-900">Tải lên bài tập thực hành</h3>
              {downloadError && (
                <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {downloadError}
                </div>
              )}
              {practiceAttachments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500">
                  Chưa có tệp thực hành nào được đính kèm trong phần này.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {practiceAttachments.map((key) => {
                    const fileName = key.split('/').pop() || key;
                    const busy = downloadingKey === key;
                    return (
                      <div key={key} className={styles.fileRow}>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileCode2 className="h-4 w-4 text-blue-600 shrink-0" />
                          <span className="truncate text-sm font-medium text-gray-800" title={fileName}>
                            {fileName}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDownload(key)}
                          aria-label={`Tải ${fileName}`}
                          className="grid h-8 w-8 place-items-center rounded-lg text-gray-600 hover:bg-gray-200 hover:text-gray-900 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : currentQuiz ? (
          <div className={styles.quizCard}>
            <div className="mb-4 flex items-center justify-between">
              <span className={styles.flagBadge}>
                <Star className="h-3.5 w-3.5 fill-current" />
                {activeGroup.label}
              </span>
              <span className="text-xs font-bold text-gray-500">
                Câu {questionIdx + 1} / {quizItems.length}
              </span>
            </div>

            <div className="mb-4 text-lg font-bold text-gray-900">
              <RichHtml html={currentQuiz.page.questionHtml} />
            </div>

            {currentQuiz.page.illustrationPicture && (
              <a
                href={currentQuiz.page.illustrationPicture}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-4 block overflow-hidden rounded-xl border border-gray-200 bg-gray-50"
              >
                { }
                <img
                  src={currentQuiz.page.illustrationPicture}
                  alt="Hình minh họa câu hỏi"
                  className="max-h-72 w-full object-contain"
                />
              </a>
            )}

            {currentQuiz.page.quizType === 'FILLABLE' ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm">
                  <span className="text-gray-500">Câu trả lời của em: </span>
                  <strong className="text-gray-900">{currentQuiz.answers.join(', ') || '—'}</strong>
                </div>
                {currentQuiz.page.answers && currentQuiz.page.answers.length > 0 && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                    <span className="font-semibold">Đáp án đúng: </span>
                    {currentQuiz.page.answers
                      .filter((a) => a.isCorrect !== false)
                      .map((a) => a.contentText)
                      .join(' / ')}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {(currentQuiz.page.answers ?? []).map((ans, idx) => {
                  const wasChosen = chosenIds.has(String(ans.answerId));
                  const state = ans.isCorrect
                    ? 'correct'
                    : wasChosen
                      ? 'wrong'
                      : undefined;
                  return (
                    <div key={ans.answerId} className={styles.optionBtn} data-state={state}>
                      <div className={styles.optionLetter}>{String.fromCharCode(65 + idx)}</div>
                      <div className={styles.optionBody}>
                        <RichHtml html={ans.contentHtml} />
                        {ans.imageUrl && (
                           
                          <img
                            src={ans.imageUrl}
                            alt={`Đáp án ${String.fromCharCode(65 + idx)}`}
                            className="mt-2 max-h-40 rounded-lg object-contain"
                          />
                        )}
                      </div>
                      <div className="pr-4">
                        {ans.isCorrect ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                        ) : wasChosen ? (
                          <XCircle className="h-5 w-5 text-red-500" />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {currentQuiz.page.hasExplain && currentQuiz.page.explainHtml && (
              <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 p-3.5 text-sm text-blue-950">
                <div className="mb-1 text-xs font-bold uppercase tracking-wide text-blue-700">
                  Giải thích
                </div>
                <RichHtml html={currentQuiz.page.explainHtml} />
              </div>
            )}
          </div>
        ) : null}
      </main>

      {!activeGroup?.isPractice && currentQuiz && (
        <footer
          className={`${styles.playerFooter} ${
            isCorrect ? styles.playerFooterCorrect : styles.playerFooterWrong
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              className={styles.outlinePillBtn}
              disabled={questionIdx <= 0}
              onClick={() => setQuestionIdx((prev) => Math.max(0, prev - 1))}
            >
              Trang trước
            </button>
          </div>

          <div
            className={`text-lg font-extrabold ${
              isCorrect ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {isCorrect ? 'Chính xác' : 'Chưa chính xác'}
          </div>

          <button
            type="button"
            className={styles.outlinePillBtn}
            onClick={() => {
              if (questionIdx + 1 < quizItems.length) {
                setQuestionIdx((prev) => prev + 1);
              } else {
                const nextGroupIdx = groups.findIndex((g) => g.milestone === activeGroup.milestone) + 1;
                if (nextGroupIdx < groups.length) {
                  setActiveMilestone(groups[nextGroupIdx].milestone);
                  setQuestionIdx(0);
                } else {
                  onBack();
                }
              }
            }}
          >
            {questionIdx + 1 < quizItems.length ? 'Trang sau' : 'Phần tiếp theo'}
          </button>
        </footer>
      )}
    </div>
  );
}

// ─── Interactive Play / Redo Mode (writes directly back to Denise!) ──────────

type MilestoneBlock =
  | {
      kind: 'quiz';
      category: string;
      label: string;
      roundNumber: string;
      pages: LessonPage[];
    }
  | {
      kind: 'practice';
      category: string;
      label: string;
      partNumber: string;
      submissionId: string | null;
      practiceFormat: string | null;
      pages: LessonPage[];
    };

export function HomeworkPlayer({
  detail,
  onBack,
  onLessonCompleted,
  onOpenReview,
}: {
  detail: LessonDetailResponse;
  onBack: () => void;
  onLessonCompleted: () => void;
  onOpenReview: () => void;
}) {
  if (detail.mode === 'review') {
    return <CompletedLessonReview detail={detail} onBack={onBack} />;
  }

  return (
    <ActiveLessonPlayer
      detail={detail}
      onBack={onBack}
      onLessonCompleted={onLessonCompleted}
      onOpenReview={onOpenReview}
    />
  );
}

function ActiveLessonPlayer({
  detail,
  onBack,
  onLessonCompleted,
  onOpenReview,
}: {
  detail: Extract<LessonDetailResponse, { mode: 'play' | 'redo' }>;
  onBack: () => void;
  onLessonCompleted: () => void;
  onOpenReview: () => void;
}) {
  const coverPage = useMemo(
    () => detail.pages.find((p) => p.type === 'PRACTICE_COVER'),
    [detail.pages],
  );

  // Build ordered milestone blocks (REVIEW1, REVIEW2, PRACTICE_TASK1, PRACTICE_TASK2)
  const blocks = useMemo<MilestoneBlock[]>(() => {
    const result: MilestoneBlock[] = [];
    const seen = new Set<string>();

    // Collect review quiz categories in appearance order
    for (const page of detail.pages) {
      if (page.type === 'PRACTICE_QUIZ' && page.category && !seen.has(page.category)) {
        seen.add(page.category);
        const pages = detail.pages.filter(
          (p) => p.type === 'PRACTICE_QUIZ' && p.category === page.category,
        );
        result.push({
          kind: 'quiz',
          category: page.category,
          label: formatMilestoneLabel(page.category),
          roundNumber: page.category.match(/(\d+)$/)?.[1] || '1',
          pages,
        });
      }
    }

    // Collect practice task categories (1 or 2 parts depending on session)
    const practiceParts = new Set<string>();
    for (const page of detail.pages) {
      const m = page.category?.match(/^PRACTICE_(?:TASK|INSTRUCTION)(\d+)$/i);
      if (m) practiceParts.add(m[1]);
    }

    for (const partNum of Array.from(practiceParts).sort((a, b) => Number(a) - Number(b))) {
      const taskCat = `PRACTICE_TASK${partNum}`;
      const instrCat = `PRACTICE_INSTRUCTION${partNum}`;
      const partPages = detail.pages.filter(
        (p) => p.category === taskCat || p.category === instrCat,
      );
      if (!partPages.length) continue;
      const submissionId =
        partPages.find((p) => p.studentSubmissionId)?.studentSubmissionId ?? null;
      const practiceFormat =
        partPages.find((p) => p.practiceFormat)?.practiceFormat ?? 'UPLOAD_PRACTICE_FILE';
      result.push({
        kind: 'practice',
        category: taskCat,
        label: `Thực hành phần ${partNum}`,
        partNumber: partNum,
        submissionId,
        practiceFormat,
        pages: partPages,
      });
    }

    if (detail.mode === 'redo') {
      const requested = result.filter((block) => block.kind === 'practice' &&
        detail.redoNotes.some(({ submissionId }) => submissionId === block.submissionId));
      if (requested.some((block) => block.kind === 'practice' && block.practiceFormat === 'SCRATCH_EDITOR')) {
        return requested;
      }
    }
    return result;
  }, [detail.mode, detail.pages, detail.redoNotes]);

  const milestone = detail.currentMilestone?.replace('PRACTICE_INSTRUCTION', 'PRACTICE_TASK');
  const initialBlockIdx = Math.max(0, blocks.findIndex((block) => block.category === milestone));
  const initialBlock = blocks[initialBlockIdx];
  const openScratch = initialBlock?.kind === 'practice' && initialBlock.practiceFormat === 'SCRATCH_EDITOR' &&
    Boolean(initialBlock.submissionId);

  const [stage, setStage] = useState<'cover' | 'active' | 'round_summary' | 'completed'>(openScratch ? 'active' : 'cover');
  const [blockIdx, setBlockIdx] = useState(initialBlockIdx);
  const [qIdx, setQIdx] = useState(0);

  // Quiz answer & Denise server-verified check state
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [fillText, setFillText] = useState('');
  const [checkResult, setCheckResult] = useState<QuizCheckResult | null>(null);
  const [roundSummary, setRoundSummary] = useState<QuizSummarizeResult | null>(null);
  const [roundResults, setRoundResults] = useState<boolean[]>([]);
  const roundCorrect = roundResults.filter(Boolean).length;
  const streak = roundResults.length - roundResults.lastIndexOf(false) - 1;

  // Practice S3 multi-file upload state
  const [uploadedFiles, setUploadedFiles] = useState<UploadedItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const quizPromptRef = useRef<HTMLDivElement | null>(null);

  const currentBlock = blocks[blockIdx];
  const isScratchStage = stage === 'active' && currentBlock?.kind === 'practice' &&
    currentBlock.practiceFormat === 'SCRATCH_EDITOR' && Boolean(currentBlock.submissionId);
  const currentQuizPage = currentBlock?.kind === 'quiz' ? currentBlock.pages[qIdx] : undefined;
  const currentRedoNote = detail.mode === 'redo' && currentBlock?.kind === 'practice'
    ? detail.redoNotes.find(({ submissionId }) => submissionId === currentBlock.submissionId)
    : undefined;

  const isUploadingAny = uploadedFiles.some((f) => f.status === 'uploading');
  const readyKeys = uploadedFiles
    .filter((f) => f.status === 'done' && f.key)
    .map((f) => f.key as string);

  const handleToggleOption = (answerId: number, multi: boolean) => {
    if (checkResult || busy) return;
    setError('');
    if (multi) {
      setSelectedIds((prev) =>
        prev.includes(answerId) ? prev.filter((id) => id !== answerId) : [...prev, answerId],
      );
    } else {
      setSelectedIds([answerId]);
    }
  };

  async function handleCheckQuiz() {
    if (!currentQuizPage || checkResult || busy) return;
    const isFillable = currentQuizPage.quizType === 'FILLABLE';
    const answerPayload = isFillable
      ? fillText.trim()
        ? [fillText.trim()]
        : []
      : selectedIds.map(String);

    if (!answerPayload.length) {
      setError('Vui lòng chọn hoặc nhập câu trả lời trước khi kiểm tra.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { check } = await postStudentAction<{ check: QuizCheckResult }>({
        action: 'checkQuiz',
        studentLessonId: detail.studentLessonId,
        pageId: currentQuizPage.pageId,
        answer: answerPayload,
      });
      setCheckResult(check);
      setRoundResults((prev) => [...prev, check.isCorrect]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa chấm được câu trả lời trên Denise.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNextAfterQuiz() {
    if (!currentBlock || currentBlock.kind !== 'quiz' || !checkResult || busy) return;
    setError('');

    if (qIdx + 1 < currentBlock.pages.length) {
      setQIdx((prev) => prev + 1);
      setSelectedIds([]);
      setFillText('');
      setCheckResult(null);
      requestAnimationFrame(() => {
        quizPromptRef.current?.focus({ preventScroll: true });
        quizPromptRef.current?.scrollIntoView({ block: 'start' });
      });
      return;
    }

    // End of this review round -> call Denise summarize + update milestone!
    setBusy(true);
    try {
      const nextBlock = blocks[blockIdx + 1];
      const { summary } = await postStudentAction<{ summary: QuizSummarizeResult }>({
        action: 'summarizeQuiz',
        studentLessonId: detail.studentLessonId,
        currentMilestone: currentBlock.category,
        nextMilestone: nextBlock?.category,
      });
      setRoundSummary(summary);
      setStage('round_summary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tổng kết được phần ôn tập.');
    } finally {
      setBusy(false);
    }
  }

  async function handleContinueAfterSummary() {
    if (busy) return;
    setError('');
    const nextIdx = blockIdx + 1;
    if (nextIdx < blocks.length) {
      setBlockIdx(nextIdx);
      setQIdx(0);
      setSelectedIds([]);
      setFillText('');
      setCheckResult(null);
      setRoundSummary(null);
      setRoundResults([]);
      setUploadedFiles([]);
      setStage('active');
      return;
    }

    // No practice tasks after quiz -> complete lesson on Denise
    setBusy(true);
    try {
      await postStudentAction({
        action: 'completeLesson',
        studentLessonId: detail.studentLessonId,
      });
      setStage('completed');
      onLessonCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa hoàn tất được buổi học.');
    } finally {
      setBusy(false);
    }
  }

  const uploadLimit = detail.maxUploadBytes ?? HOMEWORK_MAX_FILE_BYTES;

  const handleFilesAdded = useCallback(async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setError('');

    const placeholders: UploadedItem[] = incoming.map((file, i) => ({
      id: `${Date.now()}-${i}-${file.name}`,
      name: file.name,
      size: file.size,
      status: 'uploading',
      progress: 0,
    }));
    setUploadedFiles((prev) => [...prev, ...placeholders]);

    await Promise.all(
      incoming.map(async (file, i) => {
        const itemId = placeholders[i].id;
        try {
          if (file.size === 0) throw new Error('Tệp rỗng. Em hãy chọn một tệp có nội dung.');
          if (file.size > uploadLimit) throw new Error(`Tệp vượt quá giới hạn ${formatBytes(uploadLimit)}.`);
          const uploaded = await uploadFileToMindxS3(file, (pct) => {
            setUploadedFiles((prev) =>
              prev.map((row) => (row.id === itemId ? { ...row, progress: pct } : row)),
            );
          });
          setUploadedFiles((prev) =>
            prev.map((row) =>
              row.id === itemId
                ? { ...row, status: 'done', progress: 100, key: uploaded.key }
                : row,
            ),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Tải tệp thất bại.';
          setUploadedFiles((prev) =>
            prev.map((row) =>
              row.id === itemId ? { ...row, status: 'error', error: msg } : row,
            ),
          );
        }
      }),
    );
  }, [uploadLimit]);

  function advanceAfterPractice() {
    setConfirmSubmitOpen(false);
    if (blocks[blockIdx + 1]) {
      setBlockIdx(blockIdx + 1);
      setUploadedFiles([]);
      setStage('active');
    } else {
      setStage('completed');
      onLessonCompleted();
    }
  }

  async function handleConfirmPracticeSubmit() {
    if (!currentBlock || currentBlock.kind !== 'practice' || busy) return;
    if (!currentBlock.submissionId) {
      setError('Không tìm thấy mã bài nộp thực hành từ Denise.');
      return;
    }
    if (!readyKeys.length) {
      setError('Em hãy tải lên ít nhất 1 tệp thực hành trước khi nộp bài.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const nextBlock = blocks[blockIdx + 1];
      const isLastBlock = !nextBlock;
      await postStudentAction({
        action: 'submitPractice',
        studentLessonId: detail.studentLessonId,
        submissionId: currentBlock.submissionId,
        attachments: readyKeys,
        mode: detail.mode,
        nextMilestone: nextBlock?.category ?? null,
        markCompleted: isLastBlock && detail.mode === 'play',
      });

      advanceAfterPractice();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa nộp được bài thực hành lên Denise.');
    } finally {
      setBusy(false);
    }
  }

  const canCheckQuiz = currentQuizPage
    ? currentQuizPage.quizType === 'FILLABLE'
      ? Boolean(fillText.trim())
      : selectedIds.length > 0
    : false;

  const correctAnswerIdSet = new Set(checkResult
    ? checkedChoiceIds(currentQuizPage?.answers ?? [], selectedIds, checkResult)
    : []);

  return (
    <div className={styles.playerShell} data-scratch={isScratchStage}>
      {/* Top Bar */}
      <header className={styles.playerHeader}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => (stage === 'completed' ? onBack() : setExitModalOpen(true))}
            aria-label="Quay lại khóa học"
            className="grid h-9 w-9 place-items-center rounded-lg hover:bg-gray-100 text-gray-800 cursor-pointer shrink-0"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-sm sm:text-base min-w-0">
            <span className="text-gray-600 truncate">{detail.courseName}</span>
            <span className="text-gray-300">/</span>
            <strong className="font-bold text-gray-900 truncate">{detail.lessonName}</strong>
          </div>
        </div>

        {/* Milestone Progress Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {blocks.map((b, idx) => {
            const done = stage === 'completed' || idx < blockIdx;
            const active = stage !== 'completed' && stage !== 'cover' && idx === blockIdx;
            return (
              <span
                key={b.category}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                  done
                    ? 'bg-emerald-100 text-emerald-800'
                    : active
                      ? b.kind === 'quiz'
                        ? 'bg-[#ff5f42] text-white'
                        : 'bg-purple-600 text-white'
                      : 'bg-gray-100 text-gray-500'
                }`}
              >
                {done ? (
                  <Check className="h-3.5 w-3.5" />
                ) : b.kind === 'quiz' ? (
                  <Star className="h-3 w-3" />
                ) : (
                  <BookOpen className="h-3 w-3" />
                )}
                {b.label}
              </span>
            );
          })}
        </div>
      </header>

      {/* Main Interactive Stage */}
      <main className={styles.playerStage} data-scratch={isScratchStage}>
        {error && (
          <div
            role="alert"
            className="mb-4 flex w-full max-w-3xl items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Lesson cover */}
        {stage === 'cover' && (
          <div className="flex w-full max-w-2xl flex-col items-center">
            { }
            <img
              src="/mascot/wave/frame-12.webp"
              alt="MindX Mascot"
              className="z-10 -mb-9 h-56 w-56 scale-125 object-contain drop-shadow-md sm:h-64 sm:w-64"
            />
            <div className="w-full rounded-2xl border border-gray-200 bg-white px-6 py-8 text-center shadow-lg">
              {detail.mode === 'redo' && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-sm text-amber-950">
                  <div className="font-bold text-amber-800 mb-1">
                    Giáo viên yêu cầu làm lại bài thực hành:
                  </div>
                  {detail.redoNotes.map((rn) => (
                    <div key={rn.submissionId} className="mt-1">
                      <span className="font-semibold">{formatMilestoneLabel(rn.category)}: </span>
                      <RichHtml html={rn.noteHtml || '<p>Vui lòng kiểm tra và nộp lại bài.</p>'} />
                    </div>
                  ))}
                </div>
              )}

              {coverPage?.hookHtml ? (
                <div className="text-xl sm:text-2xl font-bold text-gray-900">
                  <RichHtml html={coverPage.hookHtml} />
                </div>
              ) : (
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900">
                  Cùng đến với bài học{' '}
                  <span className="text-[#dd482d]">{detail.lessonName}</span>
                </h2>
              )}

              {/* Visual Milestone Roadmap */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {blocks.map((b, i) => (
                  <div
                    key={b.category}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                      b.kind === 'quiz'
                        ? 'bg-orange-50 text-[#dd482d] border border-orange-200'
                        : 'bg-purple-50 text-purple-700 border border-purple-200'
                    }`}
                  >
                    <span className="grid h-4 w-4 place-items-center rounded-full bg-white/90 text-[10px] font-extrabold">
                      {i + 1}
                    </span>
                    {b.kind === 'quiz' ? (
                      <Star className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <BookOpen className="h-3.5 w-3.5" />
                    )}
                    {b.label}
                    {b.kind === 'quiz' && (
                      <span className="opacity-75">({b.pages.length} câu)</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Stage 2: Step-by-step Quiz (auto-graded on Denise) */}
        {stage === 'active' && currentBlock?.kind === 'quiz' && currentQuizPage && (
          <div className={styles.quizLayout}>
            <aside className={styles.quizCoach} aria-label="Tiến độ ôn tập">
              <div className={styles.coachMascot}>
                <img src="/mascot/wave/frame-12.webp" alt="" />
              </div>
              <div className={styles.coachContent}>
                <strong>Tiến độ ôn tập</strong>
                <div className={styles.quizSteps} aria-label={`${qIdx + (checkResult ? 1 : 0)} trên ${currentBlock.pages.length} câu đã qua`}>
                  {currentBlock.pages.map((page, index) => (
                    <span key={page.pageId} data-state={
                      roundResults[index] === true ? 'right' : roundResults[index] === false ? 'wrong' :
                        index === qIdx ? 'current' : index < qIdx ? 'seen' : undefined
                    } aria-hidden="true" />
                  ))}
                </div>
                {streak >= 2 && (
                  <span className={styles.quizStreak} role="status">
                    <Flame size={16} aria-hidden="true" /> {streak} câu đúng liên tiếp
                  </span>
                )}
              </div>
            </aside>
            <div className={styles.quizCard}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <span className={styles.flagBadge}>
                  <Star className="h-3.5 w-3.5 fill-current" />
                  {currentBlock.label}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-gray-500">
                    Câu {qIdx + 1} / {currentBlock.pages.length}
                  </span>
                  <div className="h-2 w-24 overflow-hidden rounded-full bg-orange-100">
                    <div
                      className="h-full rounded-full bg-[#ff5f42] transition-all"
                      style={{
                        width: `${Math.round(((qIdx + (checkResult ? 1 : 0)) / currentBlock.pages.length) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className={styles.quizPrompt} ref={quizPromptRef} tabIndex={-1}>
                <RichHtml html={currentQuizPage.questionHtml} />
              </div>

              {currentQuizPage.isMultipleChoice && (
                <p className="mb-3 text-xs font-semibold text-blue-700">
                  * Câu hỏi nhiều lựa chọn — em có thể chọn nhiều đáp án đúng.
                </p>
              )}

              {currentQuizPage.illustrationPicture && (
                <a
                  href={currentQuizPage.illustrationPicture}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-4 block overflow-hidden rounded-xl border border-gray-200 bg-gray-50"
                >
                  { }
                  <img
                    src={currentQuizPage.illustrationPicture}
                    alt="Hình minh họa câu hỏi"
                    className="max-h-72 w-full object-contain"
                  />
                </a>
              )}

              {currentQuizPage.fillableExamHtml && (
                <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3.5 text-sm">
                  <RichHtml html={currentQuizPage.fillableExamHtml} />
                </div>
              )}

              {currentQuizPage.quizType === 'FILLABLE' ? (
                <div className="mt-2">
                  <label htmlFor="quiz-answer" className="mb-2 block text-sm font-semibold text-gray-700">
                    Nhập đáp án của em
                  </label>
                  <input
                    id="quiz-answer"
                    type="text"
                    value={fillText}
                    disabled={Boolean(checkResult) || busy}
                    onChange={(e) => {
                      setFillText(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Nhập câu trả lời..."
                    className="w-full rounded-xl border-2 border-gray-300 bg-white px-4 py-3 text-base text-gray-900 focus:border-blue-500 focus:outline-none disabled:bg-gray-50"
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {(currentQuizPage.answers ?? []).map((ans, idx) => {
                    const chosen = selectedIds.includes(ans.answerId);
                    let state: 'selected' | 'correct' | 'wrong' | undefined;
                    if (checkResult) {
                      if (correctAnswerIdSet.has(ans.answerId)) state = 'correct';
                      else if (chosen) state = 'wrong';
                    } else if (chosen) {
                      state = 'selected';
                    }

                    return (
                      <button
                        key={ans.answerId}
                        type="button"
                        disabled={Boolean(checkResult) || busy}
                        className={styles.optionBtn}
                        data-state={state}
                        aria-pressed={chosen}
                        aria-label={state === 'correct' ? `${ans.contentText} · Đáp án đúng` :
                          state === 'wrong' ? `${ans.contentText} · Đáp án sai` : undefined}
                        onClick={() =>
                          handleToggleOption(ans.answerId, Boolean(currentQuizPage.isMultipleChoice))
                        }
                      >
                        <div className={styles.optionLetter}>{String.fromCharCode(65 + idx)}</div>
                        <div className={styles.optionBody}>
                          <RichHtml html={ans.contentHtml} />
                          {ans.imageUrl && (
                           
                            <img
                              src={ans.imageUrl}
                              alt={`Đáp án ${String.fromCharCode(65 + idx)}`}
                              className="mt-2 max-h-40 rounded-lg object-contain"
                            />
                          )}
                        </div>
                        <div className="pr-4">
                          {checkResult && correctAnswerIdSet.has(ans.answerId) && (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                          )}
                          {checkResult && chosen && !correctAnswerIdSet.has(ans.answerId) && (
                            <XCircle className="h-5 w-5 text-red-500" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {checkResult && (
                <div
                  role="status"
                  className={`mt-4 rounded-xl border p-4 text-sm ${
                    checkResult.isCorrect
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-red-200 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="font-bold mb-1">
                    {checkResult.isCorrect ? 'Tuyệt vời! Em trả lời chính xác.' : 'Chưa chính xác rồi!'}
                  </div>
                  {!checkResult.isCorrect && checkResult.correctAnswers.length > 0 && (
                    <div className="mt-1">
                      <span className="font-semibold">Đáp án đúng: </span>
                      {checkResult.correctAnswers.map((c) => c.contentText).join(', ')}
                    </div>
                  )}
                  {checkResult.hasExplain && checkResult.explainHtml && (
                    <div className="mt-2 border-t border-black/10 pt-2">
                      <RichHtml html={checkResult.explainHtml} />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Stage 2.5: Quiz Round Summary */}
        {stage === 'round_summary' && currentBlock?.kind === 'quiz' && (
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-lg">
            <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
              <Sparkles className="h-7 w-7" />
            </div>
            <h2 className="text-2xl font-extrabold text-gray-900">
              Hoàn thành {currentBlock.label}!
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Kết quả trắc nghiệm đã được chấm tự động và đồng bộ về Denise.
            </p>
            <div className="my-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="text-2xl font-extrabold text-emerald-700">
                  {roundSummary?.totalQuiz
                    ? `${roundSummary.totalCorrect}/${roundSummary.totalQuiz}`
                    : `${roundCorrect}/${currentBlock.pages.length}`}
                </div>
                <div className="mt-1 text-xs font-bold uppercase text-gray-600">Câu trả lời đúng</div>
              </div>
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div className="text-2xl font-extrabold text-gray-900">
                  {roundSummary?.totalQuiz
                    ? `${Math.round((roundSummary.totalCorrect / roundSummary.totalQuiz) * 100)}/100`
                    : roundResults.length
                      ? `${Math.round((roundCorrect / roundResults.length) * 100)}/100`
                      : '--'}
                </div>
                <div className="mt-1 text-xs font-bold uppercase text-gray-600">Điểm vòng này</div>
              </div>
            </div>
            {roundSummary?.comment && (
              <p className="mb-4 text-sm font-medium text-gray-700">{roundSummary.comment}</p>
            )}
          </div>
        )}

        {stage === 'active' && currentBlock?.kind === 'practice' && currentBlock.practiceFormat === 'SCRATCH_EDITOR' && (
          currentBlock.submissionId ? (
            <ScratchWorkspace
              key={currentBlock.submissionId}
              projectUrl={scratchProjectUrl(detail, currentBlock.submissionId)}
              guide={<ScratchPracticeGuide
                pages={currentBlock.pages}
                redoNote={currentRedoNote && (currentRedoNote.noteHtml || '<p>Vui lòng kiểm tra và nộp lại bài.</p>')}
              />}
              onSubmit={async (scratchState) => {
                await postStudentAction({
                  action: 'submitScratch',
                  courseId: detail.courseId,
                  studentLessonId: detail.studentLessonId,
                  submissionId: currentBlock.submissionId,
                  scratchState,
                });
                advanceAfterPractice();
              }}
            />
          ) : <p role="alert">Denise chưa cấp mã bài nộp Scratch cho phần thực hành này.</p>
        )}

        {/* Practice materials and file submission */}
        {stage === 'active' && currentBlock?.kind === 'practice' && currentBlock.practiceFormat !== 'SCRATCH_EDITOR' && (
          <div className={styles.practiceSplit}>
            <PracticeMaterialsCard
              key={currentBlock.category}
              pages={currentBlock.pages}
              partNumber={currentBlock.partNumber}
            />

            <div className={styles.practiceCard}>
              <h3 className="text-lg font-extrabold text-gray-900">
                Tải lên bài tập thực hành
              </h3>
              <p className="mt-1 mb-4 text-xs text-gray-500">
                Chọn các tệp bài làm để gửi cho giáo viên. Tối đa {formatBytes(uploadLimit)} mỗi tệp.
              </p>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void handleFilesAdded(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />

                  <div
                    role="button"
                    tabIndex={0}
                    data-dragging={isDragging}
                    className={styles.uploadZone}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.length) {
                        void handleFilesAdded(e.dataTransfer.files);
                      }
                    }}
                  >
                    <UploadCloud className="mx-auto mb-2 h-8 w-8" />
                    <div className="text-sm font-bold">
                      Kéo thả tệp vào đây hoặc nhấn để chọn tệp
                    </div>
                    <div className="mt-1 text-xs opacity-90">
                      HTML, CSS, JS, ZIP, hình ảnh, PDF, Python
                    </div>
                  </div>

                  {/* Uploaded files list */}
                  {uploadedFiles.length > 0 && (
                    <div className="mt-4 flex flex-col gap-2.5">
                      {uploadedFiles.map((item) => (
                        <div
                          key={item.id}
                          className={`rounded-xl border px-3.5 py-2.5 ${
                            item.status === 'error'
                              ? 'border-red-300 bg-red-50'
                              : 'border-gray-200 bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-gray-900">
                                {item.name}
                              </div>
                              <div className="text-xs text-gray-500">
                                {formatBytes(item.size)}
                                {item.status === 'done' && (
                                  <span className="ml-2 font-semibold text-emerald-700">
                                    · Đã tải lên MindX
                                  </span>
                                )}
                                {item.status === 'uploading' && (
                                  <span className="ml-2 font-semibold text-blue-600">
                                    · Đang tải {item.progress}%
                                  </span>
                                )}
                                {item.status === 'error' && (
                                  <span className="ml-2 font-semibold text-red-600">
                                    · {item.error}
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={item.status === 'uploading' || busy}
                              aria-label={`Xóa ${item.name}`}
                              onClick={() =>
                                setUploadedFiles((prev) => prev.filter((f) => f.id !== item.id))
                              }
                              className="p-1.5 text-gray-500 hover:text-red-600 cursor-pointer disabled:opacity-40"
                            >
                              {item.status === 'uploading' ? (
                                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                          {item.status === 'uploading' && (
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                              <div
                                className="h-full rounded-full bg-blue-600 transition-all"
                                style={{ width: `${item.progress}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy || isUploadingAny || readyKeys.length === 0 || uploadedFiles.some((file) => file.status === 'error')}
                    onClick={() => setConfirmSubmitOpen(true)}
                    className={`${styles.darkPillBtn} mt-5 w-full`}
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Đang nộp lên Denise...
                      </>
                    ) : blockIdx + 1 < blocks.length ? (
                      <>Nộp Thực hành phần {currentBlock.partNumber} & Tiếp tục</>
                    ) : (
                      <>Nộp bài thực hành lên Denise</>
                    )}
                  </button>
            </div>
          </div>
        )}

        {/* Stage 4: Completed Celebration */}
        {stage === 'completed' && (
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-lg">
            { }
            <img
              src="/mascot/wave/frame-12.webp"
              alt="Chúc mừng hoàn thành"
              className="mx-auto mb-2 h-36 w-36 object-contain"
            />
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 mb-3">
              <CheckCircle2 className="h-4 w-4" /> Đã đồng bộ lên Denise
            </div>
            <h2 className="text-2xl font-extrabold text-gray-900">
              Chúc mừng em đã hoàn thành!
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Bài làm <strong>{detail.lessonName}</strong> đã được gửi trực tiếp về hệ thống Denise
              để giáo viên chấm điểm.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button type="button" className={styles.outlinePillBtn} onClick={onOpenReview}>
                Xem lại bài làm
              </button>
              <button type="button" className={styles.darkPillBtn} onClick={onBack}>
                Về lộ trình khóa học
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Footer Bar (Cover / Quiz / Round Summary) */}
      {stage === 'cover' && (
        <footer className={styles.playerFooter}>
          <div className="text-xs font-medium text-gray-500">
            Kết quả làm bài sẽ được đồng bộ trực tiếp lên Denise.
          </div>
          <button
            type="button"
            className={styles.darkPillBtn}
            onClick={() => {
              if (!blocks.length) {
                onBack();
                return;
              }
              setStage('active');
            }}
          >
            <Play className="h-4 w-4 fill-current" /> Bắt đầu thôi
          </button>
        </footer>
      )}

      {stage === 'active' && currentBlock?.kind === 'quiz' && currentQuizPage && (
        <footer
          className={`${styles.playerFooter} ${styles.quizFooter} ${
            checkResult
              ? checkResult.isCorrect
                ? styles.playerFooterCorrect
                : styles.playerFooterWrong
              : ''
          }`}
        >
          <div className="flex items-center gap-3">
            { }
            <img
              src="/mascot/wave/frame-12.webp"
              alt="MindX Mascot"
              className="hidden sm:block h-16 w-16 object-contain scale-125"
            />
            {checkResult ? (
              <span
                className={`text-lg font-extrabold ${
                  checkResult.isCorrect ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {checkResult.isCorrect ? 'Chính xác' : 'Chưa chính xác'}
              </span>
            ) : (
              <span className="text-sm font-medium text-gray-500">
                {currentQuizPage.quizType === 'FILLABLE' ? 'Nhập đáp án rồi kiểm tra.' : 'Chọn đáp án rồi kiểm tra.'}
              </span>
            )}
          </div>

          {!checkResult ? (
            <button
              type="button"
              className={styles.darkPillBtn}
              disabled={!canCheckQuiz || busy}
              onClick={() => void handleCheckQuiz()}
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang kiểm tra...
                </>
              ) : (
                'Kiểm tra'
              )}
            </button>
          ) : (
            <button
              type="button"
              className={styles.darkPillBtn}
              disabled={busy}
              onClick={() => void handleNextAfterQuiz()}
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang lưu...
                </>
              ) : qIdx + 1 < currentBlock.pages.length ? (
                'Tiếp tục'
              ) : (
                'Xem tổng kết'
              )}
            </button>
          )}
        </footer>
      )}

      {stage === 'round_summary' && (
        <footer className={styles.playerFooter}>
          <div className="text-sm font-medium text-gray-600">
            {blockIdx + 1 < blocks.length
              ? `Tiếp theo: ${blocks[blockIdx + 1].label}`
              : 'Đã hoàn thành tất cả các chặng!'}
          </div>
          <button
            type="button"
            className={styles.darkPillBtn}
            disabled={busy}
            onClick={() => void handleContinueAfterSummary()}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Tiếp tục'}
          </button>
        </footer>
      )}

      {/* Submit Practice Confirmation Modal */}
      {confirmSubmitOpen && currentBlock?.kind === 'practice' && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-lg font-extrabold text-gray-900">
                Xác nhận nộp Thực hành phần {currentBlock.partNumber}?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm text-gray-600">
              {readyKeys.length} tệp dưới đây sẽ được nộp trực tiếp lên hệ thống Denise để giáo viên chấm điểm:
            </p>
            <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto rounded-xl bg-gray-50 p-3 text-xs font-medium text-gray-800">
              {uploadedFiles
                .filter((f) => f.status === 'done')
                .map((f) => (
                  <li key={f.id} className="truncate">
                    • {f.name}
                  </li>
                ))}
            </ul>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                className={styles.outlinePillBtn}
                disabled={busy}
                onClick={() => setConfirmSubmitOpen(false)}
              >
                Kiểm tra lại
              </button>
              <button
                type="button"
                className={styles.darkPillBtn}
                disabled={busy}
                onClick={() => void handleConfirmPracticeSubmit()}
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang nộp...
                  </>
                ) : (
                  'Xác nhận nộp'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal (matching Denise) */}
      {exitModalOpen && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
            <h3 className="text-lg font-extrabold text-gray-900">
              Bạn có chắc chắn muốn thoát khỏi bài học?
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              Cố gắng thêm một chút để hoàn thành bài học nhé! Các câu trắc nghiệm đã kiểm tra vẫn được lưu trên Denise.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setExitModalOpen(false);
                  onBack();
                }}
                className="h-11 rounded-full border-2 border-red-500 px-6 text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                Thoát
              </button>
              <button
                type="button"
                onClick={() => setExitModalOpen(false)}
                className={styles.darkPillBtn}
              >
                Tiếp tục bài học
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
