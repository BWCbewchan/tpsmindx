export type DeniseCourse = {
  id: string;
  name: string;
  code: string;
  thumbnail: string | null;
  classId?: string | null;
  status?: string | null;
  enrolledAt?: number;
};

export type DeniseSubmissionSummary = {
  id: string;
  type: string;
  score: number | null;
  status: string;
  category: string;
  lessonId: string;
  note: string | null;
  content: {
    totalQuiz: number | null;
    submitQuiz: number | null;
    correctAnswer: number | null;
  } | null;
};

export type DeniseLessonItem = {
  id: string;
  lessonId: string;
  classId: string;
  displayOrder: number;
  sessionNumber: number;
  status: string; // NOT_STARTED | IN_PROGRESS | COMPLETED
  type: string; // REVIEW_AND_PRACTICE | CHECKPOINT | ...
  availableAt: string | null;
  open: boolean;
  name: string;
  learnTime: number;
  checkpoint: {
    isCheckpointOpen: boolean;
    startedAt: string | null;
    completedAt: string | null;
    expiredAt: string | null;
  } | null;
  submissions: DeniseSubmissionSummary[];
};

export type CourseworkResponse = {
  course: DeniseCourse;
  classes: { classId: string; className: string; canUploadStudentWork?: boolean }[];
  lessons: DeniseLessonItem[];
};

export type StudentCatalogResponse = {
  courses: DeniseCourse[];
  currentCourseId: string | null;
  initialCoursework: CourseworkResponse | null;
};

export type MilestoneItem = {
  type: string;
  name: string;
  displayOrder: number;
};

export type LessonPageAnswer = {
  answerId: number;
  contentHtml: string;
  contentText: string;
  imageUrl: string | null;
  isCorrect?: boolean;
};

export type LessonPage = {
  pageId: string;
  pageNumber: number | null;
  pageName: string;
  type: string; // PRACTICE_COVER | PRACTICE_QUIZ | PRACTICE_TASK | PRACTICE_INSTRUCTION | ...
  status: string;
  category: string | null; // REVIEW1 | REVIEW2 | PRACTICE_TASK1 | PRACTICE_INSTRUCTION1 | PRACTICE_TASK2 | ...
  studentSubmissionId: string | null;
  typename: string;
  lessonName?: string;
  hookHtml?: string;
  questionHtml?: string;
  questionText?: string;
  frameType?: string | null;
  illustrationPicture?: string | null;
  illustrationVideo?: string | null;
  hasExplain?: boolean;
  explainHtml?: string;
  isMultipleChoice?: boolean;
  isCodeEditor?: boolean;
  fillableExamHtml?: string;
  quizType?: string | null; // CHOICE | FILLABLE
  answers?: LessonPageAnswer[];
  title?: string;
  descriptionHtml?: string;
  requirementsHtml?: string[];
  detailInstructionHtml?: string;
  practiceFormat?: string | null; // UPLOAD_PRACTICE_FILE | SCRATCH_EDITOR
};

export type ReviewPageItem = {
  id: string;
  displayOrder: number;
  type: string;
  milestone: string | null;
  status: string | null;
  isCorrect: boolean | null;
  answers: string[];
  attachments: string[];
  studentSubmissionId: string | null;
  studentSubmissionType: string | null;
  page: LessonPage;
};

export type LessonDetailResponse =
  | {
      mode: 'play' | 'redo';
      studentLessonId: string;
      lessonId: string;
      courseId: string;
      courseName: string;
      lessonName: string;
      status: string;
      type: string;
      currentMilestone: string | null;
      listMilestone: MilestoneItem[];
      pages: LessonPage[];
      redoNotes: { category: string; submissionId: string; noteHtml: string }[];
      maxUploadBytes: number;
    }
  | {
      mode: 'review';
      studentLessonId: string;
      lessonId: string;
      courseId: string;
      courseName: string;
      lessonName: string;
      reviewPages: ReviewPageItem[];
    };

export type QuizCheckResult = {
  isCorrect: boolean;
  hasExplain: boolean;
  explainHtml: string;
  correctAnswers: { answerId: number | null; contentHtml: string; contentText: string }[];
};

export type QuizSummarizeResult = {
  rate: number | null;
  spentTime: number | null;
  comment: string | null;
  type: string | null;
  totalQuiz: number;
  totalCorrect: number;
};

export type TeacherDeniseLesson = {
  id: string;
  name: string;
  displayOrder: number;
};

export type TeacherDeniseSubmission = {
  id: string;
  studentUid: string;
  studentName: string;
  courseId: string;
  lessonId: string;
  lessonName: string;
  lessonOrder: number;
  category: string; // QUIZ | PRACTICE_TASK1 | PRACTICE_TASK2
  type: string; // QUIZ | UPLOAD_FILE | SCRATCH
  status: string; // IN_PROGRESS | SUBMITTED | MARKED | REDO | RESUBMITTED
  score: number | null;
  noteHtml: string;
  noteText: string;
  submittedAt: string | null;
  deadline: string | null;
  markedAt: string | null;
  submittedCount: number;
  quiz: {
    totalQuiz: number;
    submitQuiz: number;
    correctAnswer: number;
  } | null;
  attachments: { key: string; name: string }[];
};

export type TeacherClassHomeworkResponse = {
  classId: string;
  lessons: TeacherDeniseLesson[];
  submissions: TeacherDeniseSubmission[];
  canMark: boolean;
};

export const HOMEWORK_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB (matches Denise S3 multipart uploader)
export const S3_CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB minimum S3 multipart chunk
export const MINDX_SCRATCH_UPLOAD = 'https://resources.mindx.edu.vn/api/v1/resources';

export function scratchProjectPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512) return null;
  const path = value.replace(/^https:\/\/resources\.mindx\.edu\.vn(?=\/)/, '');
  if (!/^\/uploads\/documents\/[^/\\?#]+\.sb3$/i.test(path)) return null;
  try {
    const decoded = decodeURIComponent(path.slice('/uploads/documents/'.length));
    return /[\/\\\u0000-\u001f\u007f]/.test(decoded) || decoded.includes('..') ? null : path;
  } catch {
    return null;
  }
}

export function checkedChoiceIds(
  options: LessonPageAnswer[],
  selectedIds: number[],
  result: QuizCheckResult,
): number[] {
  if (result.isCorrect) return selectedIds;

  const ids = new Set<number>();
  // Denise can use answer IDs local to the response rather than to the question.
  for (const answer of result.correctAnswers) {
    const htmlMatches = answer.contentHtml
      ? options.filter((option) => option.contentHtml === answer.contentHtml)
      : [];
    const textMatches = answer.contentText && htmlMatches.length === 0
      ? options.filter((option) => option.contentText === answer.contentText)
      : htmlMatches;
    const matches = answer.contentHtml || answer.contentText ? textMatches : options;
    const match = matches.length === 1 && (answer.contentHtml || answer.contentText)
      ? matches[0]
      : matches.find((option) => option.answerId === answer.answerId);
    if (match) ids.add(match.answerId);
  }
  return [...ids];
}

export function homeworkUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function homeworkOpen(
  availableAt: string | null,
  type?: string,
  status?: string,
  checkpoint?: DeniseLessonItem['checkpoint'],
  now = Date.now(),
): boolean {
  if (type === 'CHECKPOINT') {
    if (status === 'COMPLETED') return true;
    if (!checkpoint?.isCheckpointOpen) return false;
    if (checkpoint.expiredAt) {
      const exp = Number(checkpoint.expiredAt);
      if (Number.isFinite(exp) && exp > 0) return exp > now;
    }
    return true;
  }
  if (!availableAt) return true;
  const parsed = Date.parse(availableAt);
  return Number.isNaN(parsed) ? true : parsed <= now;
}

export function isValidAttachmentKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (trimmed.includes('..') || trimmed.includes('\\') || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }
  return trimmed.startsWith('uploads/') || trimmed.startsWith('https://resources.mindx.edu.vn/');
}

export function attachmentDisplayName(key: string): string {
  const segment = key.split('/').pop() || key;
  // Strip leading numeric timestamp prefix like "1795689130048-index.html" -> "index.html"
  const stripped = segment.replace(/^\d{10,16}-/, '');
  return stripped || segment;
}

export function submissionScore(sub: Pick<DeniseSubmissionSummary, 'category' | 'status' | 'score' | 'content'>): number | null {
  if (sub.category === 'QUIZ') {
    if (sub.status !== 'MARKED') return null;
    if (sub.content && typeof sub.content.totalQuiz === 'number' && sub.content.totalQuiz > 0) {
      return Math.round(((sub.content.correctAnswer ?? 0) / sub.content.totalQuiz) * 100);
    }
    return sub.score != null && Number.isFinite(sub.score) ? Math.round(sub.score) : null;
  }
  if (['MARKED', 'REDO', 'RESUBMITTED'].includes(sub.status) && sub.score != null && Number.isFinite(sub.score)) {
    return Math.round(sub.score);
  }
  return null;
}

export function lessonAverageScore(lesson: Pick<DeniseLessonItem, 'submissions'>): number | null {
  const scores = (lesson.submissions ?? [])
    .map(submissionScore)
    .filter((value): value is number => value !== null);
  if (!scores.length) return null;
  return Math.round(scores.reduce((sum, n) => sum + n, 0) / scores.length);
}

export function courseStats(lessons: DeniseLessonItem[]) {
  const totalLessons = lessons.length;
  const completedLessons = lessons.filter((l) => l.status === 'COMPLETED').length;
  const allScores = lessons.flatMap((l) =>
    (l.submissions ?? []).map(submissionScore).filter((value): value is number => value !== null),
  );
  const averageScore = allScores.length
    ? Math.round(allScores.reduce((sum, n) => sum + n, 0) / allScores.length)
    : null;
  return { averageScore, completedLessons, totalLessons };
}

export function plainTextFromHtml(value: unknown): string {
  if (Array.isArray(value)) return value.map(plainTextFromHtml).filter(Boolean).join('\n');
  if (typeof value !== 'string') return '';
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(?:p|br|div|li|pre|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? match;
      const code =
        entity[1].toLowerCase() === 'x'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/\u200B/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'code', 'pre', 'span', 'div', 'a', 'img', 'hr',
]);

/**
 * Lightweight, strict HTML sanitizer for Denise rich-text lesson content.
 * Strips scripts/styles/iframes/event handlers and keeps only safe formatting tags,
 * https/http links, and https image sources.
 */
export function sanitizeHomeworkHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let html = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|button|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|button|svg|math)\b[^>]*\/?>/gi, '');

  html = html.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (full, tagName: string, attrs: string) => {
    const tag = tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;

    const kept: string[] = [];
    if (tag === 'a') {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').replace(/&amp;/gi, '&').trim();
      const safeHref = homeworkUrl(rawHref);
      if (safeHref) {
        kept.push(`href="${safeHref.replace(/"/g, '&quot;')}"`);
        kept.push('target="_blank"');
        kept.push('rel="noopener noreferrer"');
      }
    } else if (tag === 'img') {
      const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawSrc = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').replace(/&amp;/gi, '&').trim();
      const safeSrc = homeworkUrl(rawSrc);
      if (!safeSrc) return '';
      kept.push(`src="${safeSrc.replace(/"/g, '&quot;')}"`);
      kept.push('alt="Minh họa"');
      kept.push('loading="lazy"');
    }

    const selfClosing = tag === 'br' || tag === 'hr' || tag === 'img';
    const attrStr = kept.length ? ' ' + kept.join(' ') : '';
    return selfClosing ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
  });

  return html.replace(/\u200B/g, '').trim();
}
