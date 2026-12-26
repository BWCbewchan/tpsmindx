'use client';

import {
  courseStats,
  lessonAverageScore,
  plainTextFromHtml,
  submissionScore,
  type CourseworkResponse,
  type DeniseCourse,
  type DeniseLessonItem,
  type LessonDetailResponse,
  type StudentCatalogResponse,
} from '@/lib/homework';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { HomeworkPlayer } from './HomeworkPlayer';
import styles from './homework.module.css';
import portal from './student-portal.module.css';

const API = '/api/homework/student';

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) {
    throw new Error(body?.error || 'Tạm thời chưa tải được dữ liệu từ Denise.');
  }
  return body;
}

function Notice({ message }: { message: string }) {
  const isStudentHost =
    typeof window !== 'undefined' && window.location.hostname.toLowerCase().startsWith('student.');
  const loginHref = isStudentHost ? '/dang-nhap' : '/hoc-vien/dang-nhap';

  return (
    <div
      role="alert"
      className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
    >
      {message}
      {message.includes('đăng nhập lại') && (
        <Link className="ml-2 font-bold underline" href={loginHref}>
          Đăng nhập lại
        </Link>
      )}
    </div>
  );
}

function lessonStatus(lesson: DeniseLessonItem) {
  if (lesson.submissions.some((submission) => submission.status === 'REDO')) return { label: 'Cần làm lại', tone: 'redo' };
  if (lesson.status === 'COMPLETED') return { label: 'Đã hoàn thành', tone: 'complete' };
  if (!lesson.open) return { label: 'Chưa mở', tone: 'locked' };
  if (lesson.status === 'IN_PROGRESS') return { label: 'Đang làm', tone: 'active' };
  return { label: 'Sẵn sàng', tone: 'ready' };
}

function lessonSubmissionPartLabel(category: string): string {
  if (category === 'QUIZ') return 'Ôn tập';
  if (category === 'PRACTICE_TASK1') return 'Thực hành 1';
  if (category === 'PRACTICE_TASK2') return 'Thực hành 2';
  return category;
}

export function StudentHomework({ name, email }: { name: string; email?: string }) {
  const router = useRouter();
  const [view, setView] = useState<'course' | 'catalog'>('course');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [courseSearch, setCourseSearch] = useState('');

  // Selected lesson for preview modal or active lesson player
  const [previewLessonId, setPreviewLessonId] = useState<string>('');
  const [activeLesson, setActiveLesson] = useState<{
    id: string;
    mode: 'play' | 'review' | 'redo';
  } | null>(null);
  const [logoutError, setLogoutError] = useState('');

  // 1) Initial load fetches ONLY enrolled course list (newest first) + the #1 current course's lessons!
  const catalog = useSWR<StudentCatalogResponse>(`${API}?catalog=1`, readJson, {
    revalidateOnFocus: false,
  });

  const courses = useMemo(() => catalog.data?.courses ?? [], [catalog.data]);
  const currentCourseId = catalog.data?.currentCourseId ?? courses[0]?.id ?? '';
  const activeCourseId = selectedCourseId || currentCourseId;
  const activeCourseMeta = courses.find((c) => c.id === activeCourseId) ?? null;

  // Fetch coursework on demand ONLY when the student switches to an older course (or revalidates)
  const shouldFetchCourse = Boolean(
    activeCourseId && activeCourseId !== catalog.data?.initialCoursework?.course.id,
  );
  const onDemandCoursework = useSWR<CourseworkResponse>(
    shouldFetchCourse ? `${API}?courseId=${encodeURIComponent(activeCourseId)}` : null,
    readJson,
    { revalidateOnFocus: false },
  );

  const coursework: CourseworkResponse | undefined = shouldFetchCourse
    ? onDemandCoursework.data
    : catalog.data?.initialCoursework ?? onDemandCoursework.data;

  const classes = coursework?.classes ?? [];
  const activeClass =
    classes.find((c) => c.classId === selectedClassId) ??
    classes[0] ??
    null;

  const lessons = useMemo(() => {
    const all = coursework?.lessons ?? [];
    if (!activeClass) return all;
    return all.filter((l) => l.classId === activeClass.classId);
  }, [coursework, activeClass]);

  // Active lesson detail (loaded only when student starts/reviews a lesson)
  const lessonUrl =
    activeLesson && activeCourseId
      ? `${API}?courseId=${encodeURIComponent(activeCourseId)}&lessonId=${encodeURIComponent(activeLesson.id)}&mode=${activeLesson.mode}`
      : null;
  const detail = useSWR<LessonDetailResponse>(lessonUrl, readJson, {
    revalidateOnFocus: false,
  });

  const stats = useMemo(() => courseStats(lessons), [lessons]);

  // Teacher feedback notes across lessons
  const teacherNotes = useMemo(() => {
    const notes: {
      id: string;
      sessionNumber: number;
      lessonName: string;
      partLabel: string;
      noteHtml: string;
    }[] = [];
    for (const l of lessons) {
      for (const sub of l.submissions) {
        if (sub.note && plainTextFromHtml(sub.note)) {
          notes.push({
            id: sub.id,
            sessionNumber: l.sessionNumber,
            lessonName: l.name,
            partLabel: lessonSubmissionPartLabel(sub.category),
            noteHtml: sub.note,
          });
        }
      }
    }
    return notes.sort((a, b) => b.sessionNumber - a.sessionNumber);
  }, [lessons]);

  // Filtered courses for search (both header switcher and full catalog view)
  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    );
  }, [courses, courseSearch]);

  const previewLesson = lessons.find((l) => l.id === previewLessonId) ?? null;

  function selectCourse(course: DeniseCourse) {
    setSelectedCourseId(course.id);
    setSelectedClassId('');
    setPreviewLessonId('');
    setActiveLesson(null);
    setView('course');
    setCourseSearch('');
  }

  function refreshCoursework() {
    void catalog.mutate();
    if (shouldFetchCourse) void onDemandCoursework.mutate();
  }

  async function handleLogout() {
    setLogoutError('');
    const res = await fetch(`${API}/login`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) {
      const isStudentHost =
        typeof window !== 'undefined' &&
        window.location.hostname.toLowerCase().startsWith('student.');
      router.replace(isStudentHost ? '/dang-nhap' : '/hoc-vien/dang-nhap');
      router.refresh();
    } else {
      setLogoutError('Đăng xuất chưa thành công. Vui lòng thử lại.');
    }
  }

  // Keep the assignment workspace full width.
  if (activeLesson) {
    if (detail.isLoading) {
      return (
        <div className={styles.playerShell}>
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
            <Loader2 className="h-8 w-8 animate-spin text-[#d90f17]" />
            <p className="text-sm font-semibold text-gray-700">Đang mở bài học từ Denise...</p>
          </div>
        </div>
      );
    }

    if (detail.error || !detail.data) {
      return (
        <div className={styles.playerShell}>
          <div className="flex flex-1 flex-col items-center justify-center p-6">
            <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-lg">
              <Notice message={detail.error?.message || 'Chưa tải được nội dung bài tập.'} />
              <button
                type="button"
                className={styles.darkPillBtn}
                onClick={() => setActiveLesson(null)}
              >
                Về lộ trình khóa học
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <HomeworkPlayer
        key={`${activeLesson.id}:${activeLesson.mode}`}
        detail={detail.data}
        onBack={() => {
          setActiveLesson(null);
          refreshCoursework();
        }}
        onLessonCompleted={() => {
          refreshCoursework();
        }}
        onOpenReview={() => {
          setActiveLesson({ id: activeLesson.id, mode: 'review' });
          refreshCoursework();
        }}
      />
    );
  }

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');


  return (
    <div className={portal.studentPortal}>
      <aside className={portal.studentSidebar} aria-label="Điều hướng học viên">
        <div className={portal.studentBrand}>
          <img src="/favicon.svg" alt="" width={30} height={30} />
          <div><strong>Teaching Portal System</strong><small>Cổng học viên</small></div>
        </div>
        <nav className={portal.studentNav} aria-label="Khu vực học viên">
          <button type="button" aria-current={view === 'course' ? 'page' : undefined} onClick={() => setView('course')}>
            <Monitor size={18} aria-hidden="true" /> <span>Buổi học</span>
          </button>
          <button type="button" aria-current={view === 'catalog' ? 'page' : undefined} onClick={() => setView('catalog')}>
            <BookOpen size={18} aria-hidden="true" /> <span>Khóa học</span>
          </button>
        </nav>
        <div className={portal.studentAccount}>
          <span className={portal.studentAvatar} aria-hidden="true">{initials || 'HV'}</span>
          <span className={portal.studentIdentity} title={email}><strong>{name}</strong><small>Học viên MindX</small></span>
          <button type="button" aria-label="Đăng xuất" title="Đăng xuất" onClick={() => void handleLogout()}>
            <LogOut size={17} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <main className={portal.studentMain}>
        {logoutError && <Notice message={logoutError} />}
        {catalog.error && <Notice message={catalog.error.message} />}
        {view === 'catalog' ? (
          <section>
            <div className={portal.studentPageHead}>
              <h1>Khóa học của em</h1>
              <label className={portal.studentSearch}>
                <Search size={17} aria-hidden="true" />
                <input aria-label="Tìm khóa học" type="search" value={courseSearch} onChange={(e) => setCourseSearch(e.target.value)} placeholder="Tìm tên hoặc mã khóa học" />
              </label>
            </div>
            {catalog.isLoading ? <p role="status">Đang tải khóa học…</p> : (
              <div className={portal.studentCourseGrid}>
                {filteredCourses.map((course) => (
                  <button key={course.id} type="button" onClick={() => selectCourse(course)} className={portal.studentCourseTile}>
                    {course.thumbnail ? <img src={course.thumbnail} alt="" loading="lazy" /> : <div><BookOpen size={32} aria-hidden="true" /></div>}
                    <span><strong>{course.name}</strong><small>{course.code}</small></span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            {!catalog.isLoading && filteredCourses.length === 0 && <p className={portal.studentEmpty}>Không tìm thấy khóa học phù hợp.</p>}
          </section>
        ) : (
          <>
            {onDemandCoursework.error && <Notice message={onDemandCoursework.error.message} />}
            <section className={portal.studentHero}>
              <div>
                <p>{activeClass?.className || coursework?.course.code || activeCourseMeta?.code || 'Bài tập về nhà'}</p>
                <h1>{coursework?.course.name || activeCourseMeta?.name || 'Buổi học của em'}</h1>
                {classes.length > 1 && (
                  <select aria-label="Chọn lớp học" value={activeClass?.classId || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                    {classes.map((cls) => <option key={cls.classId} value={cls.classId}>{cls.className}</option>)}
                  </select>
                )}
              </div>
              <img src="/mascot/wave/frame-12.webp" width={166} height={166} alt="" />
            </section>
            {catalog.isLoading || (shouldFetchCourse && onDemandCoursework.isLoading) ? (
              <p role="status" className={portal.studentEmpty}>Đang tải danh sách buổi học…</p>
            ) : (
              <div className={portal.studentDashboard}>
                <section className={portal.studentPanel} aria-labelledby="lesson-title">
                  <div className={portal.studentPanelHead}>
                    <h2 id="lesson-title">Bài tập theo buổi</h2>
                    <span>{lessons.length} buổi</span>
                  </div>
                  {lessons.length === 0 && <p className={portal.studentEmpty}>Chưa có bài tập cho lớp này.</p>}
                  <ol className={portal.studentLessons}>
                    {lessons.map((lesson) => {
                      const status = lessonStatus(lesson);
                      const score = lessonAverageScore(lesson);
                      return (
                        <li key={lesson.id} data-tone={status.tone}>
                          <button type="button" disabled={!lesson.open} onClick={() => setPreviewLessonId(lesson.id)}>
                            <span className={portal.studentLessonNumber}>{String(lesson.sessionNumber).padStart(2, '0')}</span>
                            <span className={portal.studentLessonTitle}>
                              <strong>{lesson.name.replace(/^Homework\s+\d+\s*[-–:]\s*/i, '')}</strong>
                              <small>{lesson.type === 'CHECKPOINT' ? 'Kiểm tra định kỳ' : 'Ôn tập và thực hành'}</small>
                            </span>
                            <span className={portal.studentLessonStatus}>
                              <span>{status.label}</span>
                              {score !== null && <small>{score}/100</small>}
                            </span>
                            {lesson.open ? <ChevronRight size={17} aria-hidden="true" /> : <Lock size={15} aria-hidden="true" />}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>
                <div className={portal.studentSummary}>
                  <section className={portal.studentPanel}>
                    <div className={portal.studentPanelHead}><h2>Tiến độ học tập</h2></div>
                    <div className={portal.studentProgress}>
                      <p><strong>{stats.completedLessons}/{stats.totalLessons}</strong> buổi đã hoàn thành</p>
                      <progress max={Math.max(1, stats.totalLessons)} value={stats.completedLessons} aria-label="Tiến độ hoàn thành bài tập" />
                      {stats.averageScore !== null && <p><strong>{stats.averageScore}/100</strong> điểm trung bình</p>}
                    </div>
                  </section>
                  <section className={portal.studentPanel}>
                    <div className={portal.studentPanelHead}><h2>Nhận xét của giáo viên</h2></div>
                    {teacherNotes.length === 0 ? <p className={portal.studentEmpty}>Chưa có nhận xét.</p> : (
                      <ul className={portal.studentNotes}>
                        {teacherNotes.map((item) => (
                          <li key={item.id}>
                            <strong>Buổi {item.sessionNumber} · {item.partLabel}</strong>
                            <div className={styles.richContent} dangerouslySetInnerHTML={{ __html: item.noteHtml }} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {previewLesson && (
        <SessionPreviewModal
          lesson={previewLesson}
          onClose={() => setPreviewLessonId('')}
          onStart={(mode) => {
            setPreviewLessonId('');
            setActiveLesson({ id: previewLesson.id, mode });
          }}
        />
      )}
    </div>
  );
}

function SessionPreviewModal({
  lesson,
  onClose,
  onStart,
}: {
  lesson: DeniseLessonItem;
  onClose: () => void;
  onStart: (mode: 'play' | 'review' | 'redo') => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const hasRedo = lesson.submissions.some((s) => s.status === 'REDO');
  const isCompleted = lesson.status === 'COMPLETED' && !hasRedo;

  const quizSub = lesson.submissions.find((s) => s.category === 'QUIZ');
  const p1Sub = lesson.submissions.find((s) => s.category === 'PRACTICE_TASK1');
  const p2Sub = lesson.submissions.find((s) => s.category === 'PRACTICE_TASK2');

  const cards = [
    {
      label: 'ĐIỂM ÔN TẬP',
      score: quizSub ? submissionScore(quizSub) : null,
      status: quizSub?.status,
    },
    ...(p1Sub
      ? [{ label: 'ĐIỂM TH 1', score: submissionScore(p1Sub), status: p1Sub.status }]
      : []),
    ...(p2Sub
      ? [{ label: 'ĐIỂM TH 2', score: submissionScore(p2Sub), status: p2Sub.status }]
      : []),
  ];

  const notes = lesson.submissions.filter((s) => s.note && plainTextFromHtml(s.note));

  return (
    <dialog
      ref={dialogRef}
      className={styles.previewModal}
      aria-labelledby="preview-lesson-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className={styles.previewClose}
        onClick={onClose}
        aria-label="Đóng"
        title="Đóng"
      >
        <X className="pointer-events-none h-5 w-5" aria-hidden="true" />
      </button>
      <div className={styles.previewContent}>
        <div className={styles.previewBanner}>
          <div className="text-xs font-extrabold uppercase tracking-wider opacity-90">
            Buổi {lesson.sessionNumber}
          </div>
          <h3 id="preview-lesson-title" className="mt-1.5 text-xl sm:text-2xl font-bold leading-snug">
            {lesson.name}
          </h3>
          <div className={styles.previewStatusPill}>
            {isCompleted ? (
              <>
                <Check className="h-4 w-4" /> Đã hoàn thành
              </>
            ) : hasRedo ? (
              <>
                <RotateCcw className="h-4 w-4" /> Giáo viên yêu cầu làm lại
              </>
            ) : lesson.status === 'IN_PROGRESS' ? (
              <>
                <Zap className="h-4 w-4" /> Đang thực hiện – tiếp tục nào!
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" /> Sẵn sàng – bắt đầu nào!
              </>
            )}
          </div>
        </div>

        <div className={styles.previewBody}>
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-gray-600">
            <ShieldCheck className="h-4 w-4 text-[#d90f17]" />
            Thử thách của em
          </div>

          <div className={styles.scoreCards}>
            {cards.map((card) => (
              <div
                key={card.label}
                className={`${styles.scoreTile} ${card.score !== null ? styles.scoreTileMarked : ''}`}
              >
                <div className="text-2xl font-extrabold text-gray-900">
                  {card.score !== null ? card.score : '--'}
                  <span className="text-base font-bold text-gray-400">/100</span>
                </div>
                <div className="mt-1 text-[11px] font-bold tracking-wide text-gray-500">
                  {card.label}
                </div>
                {card.score === null && card.status === 'SUBMITTED' && (
                  <div className="mt-1 text-[11px] font-semibold text-blue-600">Đã nộp · Chờ chấm</div>
                )}
                {card.status === 'REDO' && (
                  <div className="mt-1 text-[11px] font-semibold text-amber-700">Cần làm lại</div>
                )}
              </div>
            ))}
          </div>

          {notes.length > 0 && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <div className="font-bold text-amber-800 mb-1">Nhận xét từ giáo viên:</div>
              {notes.map((n) => (
                <div key={n.id} className="mt-1">
                  <strong>{lessonSubmissionPartLabel(n.category)}: </strong>
                  <span dangerouslySetInnerHTML={{ __html: n.note || '' }} />
                </div>
              ))}
            </div>
          )}

          {isCompleted ? (
            <button type="button" className={styles.darkPillBtn} onClick={() => onStart('review')}>
              <Play className="h-4 w-4 fill-current" /> ÔN TẬP
            </button>
          ) : hasRedo ? (
            <button type="button" className={styles.darkPillBtn} onClick={() => onStart('redo')}>
              <RotateCcw className="h-4 w-4" /> LÀM LẠI BÀI THỰC HÀNH
            </button>
          ) : (
            <button type="button" className={styles.darkPillBtn} onClick={() => onStart('play')}>
              <Play className="h-4 w-4 fill-current" />
              {lesson.status === 'IN_PROGRESS' ? 'TIẾP TỤC NÀO' : 'BẮT ĐẦU NÀO'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
