'use client';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PageContainer } from '@/components/PageContainer';
import { PageSkeleton } from '@/components/skeletons/PageSkeleton';
import { ExamFeedbackForm } from '@/components/assignments/ExamFeedbackForm';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { authHeaders } from '@/lib/auth-headers';
import { sanitizeHtml } from '@/lib/sanitize-html';
import { normalizeStorageUrl } from '@/lib/storage-url';
import { useSidebar } from '@/lib/sidebar-context';
import { useTeacher } from '@/lib/teacher-context';
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle, ChevronDown, ChevronUp, Clock, LayoutGrid, Send } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/lib/app-toast';

interface ExamQuestion {
  id: number;
  question_text: string;
  question_type: 'multiple_choice' | 'true_false' | 'short_answer' | 'essay';
  options: string[] | null;
  correct_answer: string | null;
  image_url: string | null;
  points: number;
  order_number: number;
}

interface ExamAssignment {
  id: number;
  teacher_code: string;
  subject_code: string;
  set_code: string;
  set_name: string;
  open_at: string;
  close_at: string;
  total_points: number;
  passing_score: number;
  assignment_status: string;
  score: number | null;
  time_limit_minutes: number;
}

export default function ExamAssignmentTakingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, token } = useAuth();
  const { teacherProfile, isLoading: isTeacherLoading } = useTeacher();
  const { navMode } = useSidebar();
  const isDockMode = navMode === 'dock';

  const assignmentIdParam = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const assignmentId = Number(assignmentIdParam);

  const [teacherCode, setTeacherCode] = useState('');
  const [assignment, setAssignment] = useState<ExamAssignment | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [examStartedAt, setExamStartedAt] = useState<number | null>(null); // ms timestamp
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [percentage, setPercentage] = useState<number>(0);
  const [showMobileMatrix, setShowMobileMatrix] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

  // Defensively clear any stale body/html scroll lock left behind by a modal on the previous route
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!document.querySelector('[aria-modal="true"]')) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
  }, []);

  const getDraftStorageKey = (assignmentIdValue: number | string, teacherCodeValue: string) =>
    `exam_draft_v1:${String(assignmentIdValue)}:${String(teacherCodeValue || 'unknown').trim().toLowerCase()}`;

  const decodeEscapedHtml = (value: string) => {
    if (!value) return '';
    let decoded = String(value);

    // Some payloads are escaped multiple times (e.g. &amp;lt;img...&amp;gt;).
    for (let i = 0; i < 4; i += 1) {
      if (!decoded.includes('&')) break;
      const textarea = document.createElement('textarea');
      textarea.innerHTML = decoded;
      const next = textarea.value;
      if (next === decoded) break;
      decoded = next;
    }

    return decoded;
  };

  const sanitizeHtmlForRender = (value: string) => {
    const decoded = decodeEscapedHtml(value || '');
    // blob: URLs are temporary and should not be rendered from persisted content.
    return decoded.replace(/<img[^>]+src=["']blob:[^"']*["'][^>]*>/gi, '');
  };

  const hasHtmlMarkup = (value: string) => /<[^>]+>/.test(value || '');

  const stripHtml = (value: string) =>
    value
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizeAnswerForCompare = (value: string) =>
    stripHtml(sanitizeHtmlForRender(value || '')).toLowerCase();

  const normalizeQuestionOptions = (rawOptions: unknown): string[] | null => {
    if (Array.isArray(rawOptions)) {
      return rawOptions.map((item) => String(item ?? '')).filter(Boolean);
    }

    if (typeof rawOptions === 'string') {
      const trimmed = rawOptions.trim();
      if (!trimmed) return null;

      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item ?? '')).filter(Boolean);
        }
        if (parsed && typeof parsed === 'object') {
          return Object.values(parsed as Record<string, unknown>)
            .map((item) => String(item ?? ''))
            .filter(Boolean);
        }
      } catch {
      }

      return [trimmed];
    }

    if (rawOptions && typeof rawOptions === 'object') {
      return Object.values(rawOptions as Record<string, unknown>)
        .map((item) => String(item ?? ''))
        .filter(Boolean);
    }

    return null;
  };

  const normalizeQuestion = (raw: any): ExamQuestion => {
    const questionText =
      typeof raw?.question_text === 'string'
        ? raw.question_text
        : raw?.question_text
        ? JSON.stringify(raw.question_text)
        : '';

    return {
      id: Number(raw?.id || 0),
      question_text: questionText,
      question_type: (raw?.question_type || 'short_answer') as ExamQuestion['question_type'],
      options: normalizeQuestionOptions(raw?.options),
      correct_answer: raw?.correct_answer == null ? null : String(raw.correct_answer),
      image_url: raw?.image_url == null ? null : normalizeStorageUrl(String(raw.image_url)),
      points: Number(raw?.points || 0),
      order_number: Number(raw?.order_number || 0),
    };
  };

  useEffect(() => {
    if (!user?.email) return;
    if (isTeacherLoading) return;

    if (teacherProfile?.code) {
      setTeacherCode(String(teacherProfile.code).trim());
      return;
    }

    (async () => {
      try {
        const res = await fetch(`/api/teachers/info?email=${encodeURIComponent(user.email)}`, {
          headers: authHeaders(token),
        });
        const data = await res.json();
        if (data?.success && data?.teacher?.code) {
          setTeacherCode(String(data.teacher.code).trim());
          return;
        }
      } catch {
      }

      const fallback = user.email.split('@')[0];
      setTeacherCode(fallback);
    })();
  }, [user, token, isTeacherLoading, teacherProfile]);

  useEffect(() => {
    if (!assignmentIdParam || Number.isNaN(assignmentId)) return;

    (async () => {
      try {
        setLoading(true);

        const detailsRes = await fetch(`/api/exam-assignment-questions?assignment_id=${encodeURIComponent(assignmentIdParam)}`);
        const detailsData = await detailsRes.json();

        if (!detailsData.success) {
          toast.error(detailsData.error || 'Không thể tải dữ liệu bài thi');
          router.push('/user/assignments');
          return;
        }

        const assignmentData: ExamAssignment | null = detailsData.assignment || null;
        if (!assignmentData || !assignmentData.id) {
          toast.error('Dữ liệu bài thi không hợp lệ');
          router.push('/user/assignments');
          return;
        }

        const questionData: ExamQuestion[] = Array.isArray(detailsData.questions)
          ? detailsData.questions.map(normalizeQuestion).filter((item: ExamQuestion) => item.id > 0)
          : [];

        const now = new Date();
        const openAt = new Date(assignmentData.open_at);
        const closeAt = new Date(assignmentData.close_at);

        if (now < openAt) {
          toast.error('Bài thi chưa đến thời gian mở');
          router.push('/user/assignments');
          return;
        }

        if (now > closeAt || assignmentData.assignment_status === 'expired') {
          toast.error('Bài thi đã quá hạn');
          router.push('/user/assignments');
          return;
        }

        const resolvedTeacherCode =
          (teacherCode || '').trim() ||
          String(assignmentData.teacher_code || '').trim() ||
          (user?.email?.split('@')[0] || '').trim();

        if (!resolvedTeacherCode) {
          toast.error('Không xác định được mã giáo viên để bắt đầu bài thi');
          router.push('/user/assignments');
          return;
        }

        if (teacherCode !== resolvedTeacherCode) {
          setTeacherCode(resolvedTeacherCode);
        }

        const startRes = await fetch('/api/exam-submissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assignment_id: assignmentData.id, teacher_code: resolvedTeacherCode }),
        });
        const startData = await startRes.json();

        if (!startData.success) {
          toast.error(startData.error || 'Không thể bắt đầu bài thi');
          router.push('/user/assignments');
          return;
        }

        // Restore saved draft answers for this teacher + assignment when reopening/reloading.
        try {
          const draftKey = getDraftStorageKey(assignmentData.id, resolvedTeacherCode);
          const savedDraftRaw = window.localStorage.getItem(draftKey);
          if (savedDraftRaw) {
            const parsed = JSON.parse(savedDraftRaw) as { answers?: Record<string, string> };
            const validQuestionIds = new Set(questionData.map((q) => q.id));
            const restoredAnswers: Record<number, string> = {};

            Object.entries(parsed?.answers || {}).forEach(([qid, answer]) => {
              const numericQuestionId = Number(qid);
              if (!Number.isFinite(numericQuestionId) || !validQuestionIds.has(numericQuestionId)) return;
              restoredAnswers[numericQuestionId] = String(answer || '');
            });

            if (Object.keys(restoredAnswers).length > 0) {
              setAnswers(restoredAnswers);
            }
          }
        } catch {
        }

        // Ghi nhớ thời điểm bắt đầu để đếm ngược chính xác
        const rawStartedAt = startData.data?.started_at;
        const startedAtMs = rawStartedAt ? new Date(rawStartedAt).getTime() : Date.now();
        setExamStartedAt(startedAtMs);

        setAssignment(assignmentData);
        setQuestions(questionData);
      } catch (error) {
        console.error('Error loading exam assignment:', error);
        toast.error('Có lỗi xảy ra khi tải bài thi');
        router.push('/user/assignments');
      } finally {
        setLoading(false);
      }
    })();
  }, [teacherCode, assignmentIdParam, assignmentId, router, user?.email]);

  const answeredCount = useMemo(
    () => questions.filter((q) => Boolean(answers[q.id]?.trim())).length,
    [questions, answers]
  );

  const unansweredCount = useMemo(
    () => Math.max(0, questions.length - answeredCount),
    [questions.length, answeredCount]
  );

  const progress = useMemo(() => {
    if (!questions.length) return 0;
    return Math.round((answeredCount / questions.length) * 100);
  }, [questions.length, answeredCount]);

  useEffect(() => {
    if (!assignment?.id) return;

    const activeTeacherCode =
      (teacherCode || '').trim() ||
      String(assignment.teacher_code || '').trim() ||
      (user?.email?.split('@')[0] || '').trim();

    if (!activeTeacherCode) return;

    const draftKey = getDraftStorageKey(assignment.id, activeTeacherCode);

    if (submitted) {
      window.localStorage.removeItem(draftKey);
      return;
    }

    try {
      window.localStorage.setItem(
        draftKey,
        JSON.stringify({
          assignment_id: assignment.id,
          teacher_code: activeTeacherCode,
          updated_at: new Date().toISOString(),
          answers,
        })
      );
    } catch {
    }
  }, [assignment?.id, assignment?.teacher_code, teacherCode, user?.email, answers, submitted]);

  const formatTime = (seconds: number) => {
    const safe = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hours > 0) {
      return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleAnswerChange = (questionId: number, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const scrollToQuestion = (questionId: number) => {
    setShowMobileMatrix(false);
    const el = document.getElementById(`exam-question-${questionId}`);
    if (!el) return;

    const desktopScrollContainer = document.getElementById('main-scroll-container');
    const isDesktopScrollActive =
      desktopScrollContainer &&
      window.matchMedia('(min-width: 1024px)').matches &&
      desktopScrollContainer.scrollHeight > desktopScrollContainer.clientHeight;

    if (isDesktopScrollActive && desktopScrollContainer) {
      const containerRect = desktopScrollContainer.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop = desktopScrollContainer.scrollTop + (elRect.top - containerRect.top) - 16;
      desktopScrollContainer.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      return;
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = useCallback(async (auto = false, skipConfirm = false) => {
    if (!assignment || submitting || submitted) return;

    const resolvedTeacherCode =
      (teacherCode || '').trim() ||
      String(assignment.teacher_code || '').trim() ||
      (user?.email?.split('@')[0] || '').trim();

    if (!resolvedTeacherCode) {
      toast.error('Không xác định được mã giáo viên để nộp bài');
      return;
    }

    if (!auto && !skipConfirm && unansweredCount > 0) {
      setShowSubmitConfirm(true);
      return;
    }

    try {
      setSubmitting(true);
      const answerPayload = Object.entries(answers)
        .map(([questionId, answerText]) => ({
          question_id: Number(questionId),
          answer_text: String(answerText || ''),
        }))
        .filter((item) => Number.isFinite(item.question_id) && item.question_id > 0);

      const response = await fetch('/api/exam-submissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignment_id: assignment.id,
          teacher_code: resolvedTeacherCode,
          answers: answerPayload,
        }),
      });

      const data = await response.json();
      if (!data.success) {
        toast.error(data.error || 'Không thể nộp bài');
        return;
      }

      const serverScore = Number(data?.data?.calculated_score ?? data?.data?.raw_score ?? 0);
      const serverPercentage = Number(data?.data?.percentage ?? 0);

      setScore(Number.isFinite(serverScore) ? serverScore : 0);
      setPercentage(Number.isFinite(serverPercentage) ? serverPercentage : 0);

      try {
        const submittedTeacherCode =
          (resolvedTeacherCode || '').trim() ||
          String(assignment.teacher_code || '').trim() ||
          (user?.email?.split('@')[0] || '').trim();
        if (submittedTeacherCode) {
          window.localStorage.removeItem(getDraftStorageKey(assignment.id, submittedTeacherCode));
        }
      } catch {
      }

      setSubmitted(true);
      toast.success(auto ? 'Hết giờ, hệ thống đã nộp bài tự động' : 'Nộp bài thành công');
    } catch (error) {
      console.error('Error submitting exam assignment:', error);
      toast.error('Có lỗi xảy ra khi nộp bài');
    } finally {
      setSubmitting(false);
    }
  }, [assignment, submitting, submitted, teacherCode, user?.email, unansweredCount, answers]);

  const handleSubmitRef = useRef(handleSubmit);
  useEffect(() => {
    handleSubmitRef.current = handleSubmit;
  }, [handleSubmit]);

  useEffect(() => {
    if (!assignment || submitted || examStartedAt === null) return;

    const durationMs = (assignment.time_limit_minutes || 90) * 60_000;
    // Deadline = started_at + duration; also cap at close_at to respect exam window
    const durationDeadline = examStartedAt + durationMs;
    const closeDeadline = new Date(assignment.close_at).getTime();
    const deadline = Math.min(durationDeadline, closeDeadline);

    const tick = () => {
      const remain = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      setTimeRemaining(remain);
      if (remain === 0 && !submitted) {
        void handleSubmitRef.current(true);
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [assignment, submitted, examStartedAt]);

  if (loading) {
    return <PageSkeleton variant="form" itemCount={6} showHeader={true} />
  }

  if (Number.isNaN(assignmentId)) {
    return (
      <PageContainer>
        <div className="p-8 text-center text-red-600">ID bài thi không hợp lệ.</div>
      </PageContainer>
    );
  }

  if (!assignment) {
    return (
      <PageContainer>
        <div className="p-8 text-center text-red-600">Không tìm thấy bài thi.</div>
      </PageContainer>
    );
  }

  if (submitted) {
    return (
      <PageContainer padding="sm">
        <div className="max-w-3xl mx-auto py-3 sm:py-6 md:py-8">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6 md:p-8 text-center">
            <CheckCircle className="w-12 h-12 sm:w-14 sm:h-14 text-green-600 mx-auto mb-3 sm:mb-4" />
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1.5">Hoàn thành bài thi</h1>
            <p className="text-sm sm:text-base font-medium text-gray-700 mb-1">{assignment.subject_code}</p>
            <p className="text-xs sm:text-sm text-gray-500 mb-5 break-words">{assignment.set_code} - {assignment.set_name}</p>

            <div className="inline-flex items-end gap-2 mb-2">
              <span className="text-4xl font-bold tabular-nums text-[#a1001f]">{score}</span>
              <span className="text-lg text-gray-400">/ {assignment.total_points}</span>
            </div>
            <p className="text-sm text-gray-500 mb-6">Tỷ lệ đúng: {percentage.toFixed(1)}%</p>

            <ExamFeedbackForm
              resultId={assignment.id}
              initialQuestions={questions.map((question) => ({
                id: question.id,
                order_number: question.order_number,
                question_text: question.question_text,
              }))}
              className="mb-6 text-left"
            />

            <Link
              href="/user/assignments"
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-2.5 bg-[#a1001f] text-white text-sm font-semibold rounded-xl hover:bg-[#840018] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Quay lại Quản lý kiểm tra
            </Link>
          </div>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer padding="sm">
      <div className="w-full overflow-x-clip pb-6 lg:pb-8">
        {/* Mobile & Tablet Sticky Header + Collapsible Question Matrix */}
        <div
          className={`sticky z-20 -mx-2 mb-4 border-b border-gray-200 bg-white/95 px-3 py-2.5 shadow-xs backdrop-blur-sm sm:-mx-3 sm:px-4 lg:hidden ${
            isDockMode ? 'top-0' : 'top-14'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold text-gray-900 sm:text-base">
                {assignment.subject_code}
              </h1>
              <p className="truncate text-[11px] text-gray-500 sm:text-xs">
                {assignment.set_code} - {assignment.set_name}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {timeRemaining !== null && (
                <div
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-xs font-bold tabular-nums sm:px-2.5 sm:text-sm ${
                    timeRemaining < 300
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-[#f1d1d8] bg-[#fff5f7] text-[#a1001f]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{formatTime(timeRemaining)}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowMobileMatrix((prev) => !prev)}
                aria-expanded={showMobileMatrix}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-[#a1001f]" />
                <span className="tabular-nums">
                  {answeredCount}/{questions.length}
                </span>
                {showMobileMatrix ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>
            </div>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
            <div
              className="h-full rounded-full bg-[#a1001f] transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>

          {showMobileMatrix && (
            <div className="mt-2.5 border-t border-gray-100 pt-2.5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-gray-500">
                <span className="font-semibold uppercase tracking-wide">Ma trận câu hỏi</span>
                <span>
                  {questions.length} câu · Tổng {assignment.total_points}đ · Đạt {assignment.passing_score}đ
                </span>
              </div>
              <div className="grid max-h-44 grid-cols-6 gap-1.5 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-10 custom-scrollbar">
                {questions.map((q, index) => {
                  const isAnswered = Boolean(answers[q.id]?.trim());
                  return (
                    <button
                      type="button"
                      key={q.id}
                      onClick={() => scrollToQuestion(q.id)}
                      className={`flex h-8 items-center justify-center rounded-md text-xs font-bold transition-colors ${
                        isAnswered
                          ? 'bg-[#a1001f] text-white shadow-xs'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                      aria-label={`Đi tới câu ${index + 1}`}
                    >
                      {index + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-start gap-5 xl:gap-6">
          {/* Main Questions Column */}
          <div className="flex-1 min-w-0">
            <div className="space-y-4 sm:space-y-5 mb-5">
              {questions.map((question, index) => {
                const isAnswered = Boolean(answers[question.id]?.trim());
                const questionBody = sanitizeHtmlForRender(question.question_text || '');

                return (
                  <div
                    key={question.id}
                    id={`exam-question-${question.id}`}
                    className={`${isDockMode ? 'scroll-mt-24' : 'scroll-mt-36'} lg:scroll-mt-6 rounded-xl border-2 bg-white shadow-xs transition-colors ${
                      isAnswered
                        ? 'border-green-200 bg-green-50/20'
                        : 'border-gray-200 hover:border-[#e7c6cb]'
                    }`}
                  >
                    <div className="p-3.5 sm:p-5 md:p-6">
                      <div className="flex items-start gap-2.5 sm:gap-3.5 mb-3 sm:mb-4">
                        <div
                          className={`shrink-0 w-7 h-7 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-xs sm:text-sm font-bold tabular-nums ${
                            isAnswered ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-700'
                          }`}
                        >
                          {index + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="min-w-0 flex-1 overflow-x-auto">
                              {hasHtmlMarkup(questionBody) ? (
                                <div
                                  className="prose prose-sm max-w-none break-words text-gray-900 [&_.tiptap-image]:inline-block [&_.tiptap-image]:max-w-full [&_img]:h-auto [&_pre]:overflow-x-auto [&_table]:w-max"
                                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(questionBody) }}
                                />
                              ) : (
                                <p className="text-sm sm:text-base font-medium leading-relaxed break-words text-gray-900">
                                  {questionBody}
                                </p>
                              )}
                            </div>

                            <span className="shrink-0 rounded-full bg-[#fff5f7] border border-[#f1d1d8] px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-semibold text-[#a1001f] whitespace-nowrap">
                              {question.points} điểm
                            </span>
                          </div>
                          {question.image_url && (
                            <img
                              src={question.image_url}
                              alt={`Hình minh họa câu ${index + 1}`}
                              className="mt-3 max-h-72 sm:max-h-80 max-w-full rounded-lg border border-gray-200 bg-gray-50 object-contain"
                            />
                          )}
                        </div>
                      </div>

                      <div className="ml-0 sm:ml-12">
                        {Array.isArray(question.options) && question.options.length > 0 ? (
                          <div className="space-y-2">
                            {question.options.map((opt, idx) => {
                              const optionBody = sanitizeHtmlForRender(String(opt || ''));
                              const isSelected = answers[question.id] === opt;

                              return (
                                <label
                                  key={idx}
                                  className={`flex min-h-[44px] items-start gap-2.5 sm:gap-3 rounded-xl border-2 p-3 sm:p-3.5 cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'border-[#a1001f] bg-[#fff5f7] shadow-xs'
                                      : 'border-gray-200 bg-white hover:border-[#e7c6cb] hover:bg-[#fff5f7]/40'
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`q-${question.id}`}
                                    value={opt}
                                    checked={isSelected}
                                    onChange={(e) => handleAnswerChange(question.id, e.target.value)}
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#a1001f]"
                                  />
                                  <div className="min-w-0 flex-1 overflow-x-auto">
                                    {hasHtmlMarkup(optionBody) ? (
                                      <span
                                        className="prose prose-sm max-w-none break-words text-sm text-gray-900 [&_.tiptap-image]:inline-block [&_.tiptap-image]:max-w-full [&_img]:h-auto [&_pre]:overflow-x-auto"
                                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(optionBody) }}
                                      />
                                    ) : (
                                      <span className="block break-words text-sm sm:text-[15px] leading-snug text-gray-900">
                                        {optionBody}
                                      </span>
                                    )}
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        ) : (
                          <textarea
                            value={answers[question.id] || ''}
                            onChange={(e) => handleAnswerChange(question.id, e.target.value)}
                            rows={question.question_type === 'essay' ? 6 : 3}
                            className="w-full rounded-xl border-2 border-gray-300 px-3.5 py-2.5 text-sm sm:text-base focus:border-[#a1001f] focus:ring-2 focus:ring-[#a1001f]/20 focus:outline-none transition-colors resize-y"
                            placeholder="Nhập câu trả lời..."
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Compact Single-Row Mobile & Tablet Sticky Footer */}
            <div
              className={`sticky z-20 rounded-xl border border-gray-200 bg-white/95 p-2.5 sm:p-3 shadow-lg backdrop-blur-sm lg:hidden ${
                isDockMode ? 'bottom-20' : 'bottom-2'
              }`}
            >
              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <Link
                  href="/user/assignments"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Quay lại</span>
                </Link>

                <div className="min-w-0 flex-1 text-center">
                  {unansweredCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Còn {unansweredCount} câu</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700">
                      <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Đã trả lời hết</span>
                    </span>
                  )}
                </div>

                <Button
                  onClick={() => handleSubmit(false)}
                  disabled={submitting}
                  className="shrink-0 flex items-center justify-center gap-1.5 rounded-lg bg-[#a1001f] hover:bg-[#840018] text-white px-4 sm:px-6 py-2.5 text-xs sm:text-sm font-semibold shadow-sm h-auto"
                >
                  <Send className="h-4 w-4 shrink-0" />
                  {submitting ? 'Đang nộp...' : 'Nộp bài'}
                </Button>
              </div>
            </div>
          </div>

          {/* Desktop Sticky Sidebar */}
          <aside className="hidden lg:block w-72 xl:w-80 shrink-0 sticky top-4">
            <div className="flex max-h-[calc(100dvh-2.5rem)] flex-col gap-3">
              <div className="shrink-0 bg-white rounded-xl shadow-xs border border-gray-200 p-4">
                <h2 className="text-base font-bold text-gray-900 mb-1 line-clamp-2">{assignment.subject_code}</h2>
                <p className="text-xs text-gray-600 flex items-center gap-1.5 line-clamp-2">
                  <BookOpen className="w-3.5 h-3.5 shrink-0 text-[#a1001f]" />
                  <span>{assignment.set_code} - {assignment.set_name}</span>
                </p>
              </div>

              {timeRemaining !== null && (
                <div className={`shrink-0 rounded-xl shadow-xs border-2 p-3.5 ${
                  timeRemaining < 300 ? 'bg-red-50 border-red-300' : 'bg-[#fff5f7] border-[#f1d1d8]'
                }`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Clock className={`w-4 h-4 ${timeRemaining < 300 ? 'text-red-600' : 'text-[#a1001f]'}`} />
                      <span className={`text-xs font-semibold ${timeRemaining < 300 ? 'text-red-700' : 'text-[#a1001f]'}`}>
                        Thời gian còn lại
                      </span>
                    </div>
                    <div className={`font-mono text-xl font-bold tabular-nums ${timeRemaining < 300 ? 'text-red-700' : 'text-[#a1001f]'}`}>
                      {formatTime(timeRemaining)}
                    </div>
                  </div>
                </div>
              )}

              <div className="min-h-0 flex-1 flex flex-col bg-white rounded-xl shadow-xs border border-gray-200 p-4 overflow-hidden">
                <div className="shrink-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-gray-700">Tiến độ</span>
                    <span className="text-base font-bold tabular-nums text-[#a1001f]">{progress}%</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2 mb-1.5">
                    <div className="bg-[#a1001f] h-2 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-500">
                    <span>{answeredCount}/{questions.length} câu đã làm</span>
                    <span>Đạt {assignment.passing_score}/{assignment.total_points}đ</span>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-gray-100 min-h-0 flex-1 flex flex-col">
                  <p className="shrink-0 text-[10px] font-semibold text-gray-500 mb-2 uppercase tracking-wide">
                    Ma trận câu hỏi
                  </p>
                  <div className="grid grid-cols-5 gap-1.5 overflow-y-auto overscroll-contain pr-1 custom-scrollbar max-h-56">
                    {questions.map((q, index) => {
                      const isAnswered = Boolean(answers[q.id]?.trim());
                      return (
                        <button
                          type="button"
                          key={q.id}
                          onClick={() => scrollToQuestion(q.id)}
                          className={`
                            flex items-center justify-center text-xs font-bold h-8 rounded-md transition-colors cursor-pointer tabular-nums
                            ${isAnswered
                              ? 'bg-[#a1001f] text-white shadow-xs'
                              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }
                          `}
                          title={`Câu ${index + 1}: ${isAnswered ? 'Đã làm' : 'Chưa làm'}`}
                          aria-label={`Đi tới câu ${index + 1}`}
                        >
                          {index + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="shrink-0 space-y-2">
                {unansweredCount > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
                    <div className="flex items-center gap-2 text-amber-800">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span className="text-xs font-medium">Còn {unansweredCount} câu chưa trả lời</span>
                    </div>
                  </div>
                )}

                <Button
                  onClick={() => handleSubmit(false)}
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#a1001f] hover:bg-[#840018] text-white font-semibold shadow-sm h-auto rounded-xl"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Đang nộp...' : 'Nộp bài'}
                </Button>

                <Link
                  href="/user/assignments"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-gray-700 border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Quay lại Quản lý kiểm tra
                </Link>
              </div>
            </div>
          </aside>
        </div>

        <ConfirmDialog
          isOpen={showSubmitConfirm}
          onClose={() => setShowSubmitConfirm(false)}
          onConfirm={() => {
            setShowSubmitConfirm(false);
            void handleSubmit(false, true);
          }}
          title="Xác nhận nộp bài"
          message={`Bạn còn ${unansweredCount} câu chưa trả lời. Bạn có chắc chắn muốn nộp bài ngay bây giờ không?`}
          confirmText="Nộp bài"
          cancelText="Tiếp tục làm"
          type="warning"
          icon="warning"
        />
      </div>
    </PageContainer>
  );
}
