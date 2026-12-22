import {
  attachmentDisplayName,
  HOMEWORK_MAX_FILE_BYTES,
  S3_CHUNK_SIZE,
  homeworkOpen,
  homeworkUrl,
  isValidAttachmentKey,
  plainTextFromHtml,
  sanitizeHomeworkHtml,
  scratchProjectPath,
  type CourseworkResponse,
  type DeniseCourse,
  type DeniseLessonItem,
  type DeniseSubmissionSummary,
  type LessonDetailResponse,
  type LessonPage,
  type LessonPageAnswer,
  type MilestoneItem,
  type QuizCheckResult,
  type QuizSummarizeResult,
  type ReviewPageItem,
  type TeacherClassHomeworkResponse,
  type TeacherDeniseLesson,
  type TeacherDeniseSubmission,
} from '@/lib/homework';

const DENISE_GRAPHQL = 'https://gate-way.mindx.edu.vn/denise-api/graphql';
const MINDX_RESOURCES_ORIGIN = 'https://resources.mindx.edu.vn';
const MINDX_STORAGE_ORIGIN = 'https://mindx-learning-materials.hn.ss.bfcplatform.vn';
export const MINDX_RESOURCES_API = `${MINDX_RESOURCES_ORIGIN}/api/v1`;
// Leave room for multipart form fields under the Vercel Functions request limit.
export const maxHomeworkUploadBytes = process.env.VERCEL ? 4 * 1024 * 1024 : HOMEWORK_MAX_FILE_BYTES;

export class HomeworkError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function denise<T>(
  token: string,
  operation: string,
  query: string,
  variables?: object,
  timeoutMs = 15_000,
): Promise<T> {
  const response = await fetch(DENISE_GRAPHQL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationName: operation, query, variables }),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => null);

  if (response?.status === 401) {
    throw new HomeworkError('Phiên MindX đã hết hạn. Vui lòng đăng nhập lại.', 401);
  }
  if (!response?.ok) {
    throw new HomeworkError('Tạm thời không kết nối được với Denise.', 502);
  }

  const payload = (await response.json().catch(() => null)) as {
    data?: Record<string, T>;
    errors?: { message?: string; extensions?: { code?: string } }[];
  } | null;

  if (
    payload?.errors?.some(
      (error) =>
        error.extensions?.code === 'UNAUTHENTICATED' ||
        /unauthorized|unauthenticated/i.test(error.message ?? ''),
    )
  ) {
    throw new HomeworkError('Phiên MindX đã hết hạn. Vui lòng đăng nhập lại.', 401);
  }

  if (!payload?.data || payload.errors?.length || !(operation in payload.data)) {
    const msg = payload?.errors?.[0]?.message;
    if (msg && /not enrolled/i.test(msg)) {
      throw new HomeworkError('Học viên chưa được ghi danh vào khóa học này.', 404);
    }
    throw new HomeworkError(msg || 'Denise chưa trả được dữ liệu bài tập. Vui lòng thử lại.', 502);
  }
  return payload.data[operation];
}

export async function getDeniseProfile(token: string) {
  const [profile, permissions] = await Promise.all([
    denise<{
      id: string;
      firebaseId: string;
      displayName: string;
      email?: string;
      username?: string;
    } | null>(
      token,
      'User_findOne',
      'query User_findOne { User_findOne { id firebaseId displayName email username } }',
    ),
    denise<string[]>(token, 'User_getPermission', 'query User_getPermission { User_getPermission }'),
  ]);
  return { profile, permissions: permissions ?? [] };
}

export async function getDeniseStudent(token: string, firebaseId: string) {
  const { profile, permissions } = await getDeniseProfile(token);
  return profile?.id && profile.firebaseId === firebaseId && permissions.includes('ROLES.STUDENT')
    ? profile
    : null;
}

type RawStudentCourseRow = {
  id: string;
  courseId: string;
  classId?: string | null;
  status?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  course?: {
    id: string;
    name: string;
    code: string;
    thumbnail?: string | null;
  } | null;
};

function objectIdTimestampMs(id: string): number {
  if (/^[0-9a-f]{24}$/i.test(id)) {
    return parseInt(id.slice(0, 8), 16) * 1000;
  }
  return 0;
}

/**
 * Fetches ALL courses the student is enrolled in via `StudentCourse_findAll`,
 * deduplicated and sorted NEWEST FIRST so `courses[0]` is always the student's current course.
 */
export async function getDeniseStudentCourses(token: string, studentUid: string): Promise<DeniseCourse[]> {
  try {
    const rows = await denise<RawStudentCourseRow[]>(
      token,
      'StudentCourse_findAll',
      `query StudentCourse_findAll($findAllInput: FindAllInput!) {
        StudentCourse_findAll(findAllInput: $findAllInput) {
          id
          courseId
          classId
          status
          createdAt
          updatedAt
          course {
            id
            name
            code
            thumbnail
          }
        }
      }`,
      { findAllInput: { studentUid } },
    );

    const activeRows = rows.filter((row) => row.course?.id && row.status !== 'EXPIRE');
    const sourceRows = activeRows.length ? activeRows : rows.filter((row) => row.course?.id);

    const byCourseId = new Map<string, DeniseCourse>();
    for (const row of sourceRows) {
      const course = row.course!;
      const createdMs = Number(row.createdAt || 0) || objectIdTimestampMs(row.id);
      const updatedMs = Number(row.updatedAt || 0);
      const ts = Math.max(createdMs, updatedMs);
      const existing = byCourseId.get(course.id);
      if (!existing || ts >= (existing.enrolledAt ?? 0)) {
        byCourseId.set(course.id, {
          id: course.id,
          name: course.name,
          code: course.code,
          thumbnail: homeworkUrl(course.thumbnail),
          classId: row.classId ?? null,
          status: row.status ?? null,
          enrolledAt: ts,
        });
      }
    }

    return Array.from(byCourseId.values()).sort(
      (a, b) => (b.enrolledAt ?? 0) - (a.enrolledAt ?? 0),
    );
  } catch (error) {
    if (error instanceof HomeworkError && error.status === 401) throw error;
    // Fallback to StudentCourse_find if StudentCourse_findAll ever fails
    const fallback = await denise<{ id: string; name: string; code: string; thumbnail?: string | null }[]>(
      token,
      'StudentCourse_find',
      'query StudentCourse_find { StudentCourse_find { id name code thumbnail } }',
    );
    return (fallback ?? [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        thumbnail: homeworkUrl(c.thumbnail),
        enrolledAt: objectIdTimestampMs(c.id),
      }))
      .reverse();
  }
}

type RawStudentLesson = {
  id: string;
  lessonId: string;
  studentId: string;
  classId: string;
  displayOrder?: number | null;
  sessionNumber?: number | null;
  status: string;
  availableAt: string | null;
  type: string;
  lesson: { id: string; name: string; learnTime?: number | null; type?: string | null } | null;
  submissions?: {
    id: string;
    type: string;
    score: string | number | null;
    status: string;
    category: string;
    lessonId: string;
    note: string | null;
    content?: {
      totalQuiz?: number | null;
      submitQuiz?: number | null;
      correctAnswer?: number | null;
    } | null;
  }[];
  checkpoint?: {
    isCheckpointOpen?: boolean | null;
    startedAt?: string | null;
    completedAt?: string | null;
    expiredAt?: string | null;
  } | null;
};

export async function getDeniseCoursework(
  token: string,
  studentId: string,
  courseId: string,
): Promise<CourseworkResponse> {
  const data = await denise<{
    course: { id: string; name: string; code: string };
    classes: { classId: string; className: string; canUploadStudentWork?: boolean }[];
    lessons: RawStudentLesson[];
  } | null>(
    token,
    'StudentLesson_find',
    `query StudentLesson_find($payload: FindStudentLesson!) {
      StudentLesson_find(findStudentLesson: $payload) {
        course { id name code }
        classes { classId className canUploadStudentWork }
        lessons {
          id lessonId studentId classId displayOrder sessionNumber status availableAt type
          lesson { id name learnTime type }
          submissions {
            id type score status category lessonId note
            content { totalQuiz submitQuiz correctAnswer }
          }
          checkpoint { isCheckpointOpen startedAt completedAt expiredAt }
        }
      }
    }`,
    { payload: { studentId, courseId } },
  );

  if (!data?.course || data.course.id !== courseId) {
    throw new HomeworkError('Không tìm thấy khóa học.', 404);
  }

  const classIds = new Set((data.classes ?? []).map((item) => item.classId));
  const lessons: DeniseLessonItem[] = (data.lessons ?? [])
    .filter((task) => task.studentId === studentId && classIds.has(task.classId) && task.lesson)
    .map((task, idx) => {
      const sessionNumber = task.sessionNumber ?? task.displayOrder ?? idx + 1;
      const checkpoint = task.checkpoint
        ? {
            isCheckpointOpen: Boolean(task.checkpoint.isCheckpointOpen),
            startedAt: task.checkpoint.startedAt ?? null,
            completedAt: task.checkpoint.completedAt ?? null,
            expiredAt: task.checkpoint.expiredAt ?? null,
          }
        : null;
      const submissions: DeniseSubmissionSummary[] = (task.submissions ?? []).map((sub) => {
        const parsedScore =
          sub.score === null || sub.score === undefined || sub.score === ''
            ? null
            : Number(sub.score);
        return {
          id: sub.id,
          type: sub.type,
          score: parsedScore !== null && Number.isFinite(parsedScore) ? parsedScore : null,
          status: sub.status,
          category: sub.category,
          lessonId: sub.lessonId,
          note: sub.note ? sanitizeHomeworkHtml(sub.note) : null,
          content: sub.content
            ? {
                totalQuiz: sub.content.totalQuiz ?? null,
                submitQuiz: sub.content.submitQuiz ?? null,
                correctAnswer: sub.content.correctAnswer ?? null,
              }
            : null,
        };
      });
      const lessonType = task.type || task.lesson?.type || 'REVIEW_AND_PRACTICE';
      return {
        id: task.id,
        lessonId: task.lessonId,
        classId: task.classId,
        displayOrder: task.displayOrder ?? sessionNumber,
        sessionNumber,
        status: task.status || 'NOT_STARTED',
        type: lessonType,
        availableAt: task.availableAt,
        open: homeworkOpen(task.availableAt, lessonType, task.status, checkpoint),
        name: task.lesson?.name || `Buổi ${sessionNumber}`,
        learnTime: task.lesson?.learnTime ?? 0,
        checkpoint,
        submissions,
      };
    })
    .sort((a, b) => a.sessionNumber - b.sessionNumber || a.displayOrder - b.displayOrder);

  return {
    course: {
      id: data.course.id,
      name: data.course.name,
      code: data.course.code,
      thumbnail: null,
    },
    classes: data.classes ?? [],
    lessons,
  };
}

const PROGRESS_PAGE_FIELDS = `
  pageId
  pageNumber
  pageName
  type
  status
  category
  studentSubmissionId
  content {
    __typename
    ... on Cover { logo lessonName lessonNumber learnTime coverImage }
    ... on PictureAndText { introductionPicture content }
    ... on Video { video }
    ... on QuizResponse { introductionImage name quizContent hasExplain explain type }
    ... on PracticeInstruction { title detailInstruction illustrationPicture }
    ... on PracticeTask { illustrationPicture illustrationVideo description requirements practiceFormat }
    ... on PracticeQuiz {
      frameType question illustrationPicture hasExplain explain id isMultipleChoice
      answers { answerId content imageUrl }
      isCodeEditor fillableExam quizType
    }
    ... on PracticeCover { lessonName hook }
    ... on SummaryMilestone { rate spentTime comment type }
  }
`;

type RawProgressPage = {
  pageId?: string | null;
  pageNumber?: number | null;
  pageName?: string | null;
  type?: string | null;
  status?: string | null;
  category?: string | null;
  studentSubmissionId?: string | null;
  content?: {
    __typename?: string;
    type?: string;
    lessonName?: string;
    hook?: string;
    frameType?: string;
    question?: string;
    quizContent?: string;
    illustrationPicture?: string;
    introductionPicture?: string;
    introductionImage?: string;
    illustrationVideo?: string;
    video?: string;
    hasExplain?: boolean;
    explain?: string;
    isMultipleChoice?: boolean;
    isCodeEditor?: boolean;
    fillableExam?: string;
    quizType?: string;
    title?: string;
    description?: string;
    requirements?: string[] | string | null;
    detailInstruction?: string;
    practiceFormat?: string;
    content?: string;
    answers?: {
      answerId?: number;
      content?: string;
      imageUrl?: string | null;
      isCorrect?: boolean;
    }[];
  } | null;
};

function mapProgressPage(raw: RawProgressPage, fallbackId: string): LessonPage {
  const c = raw.content ?? {};
  const reqArray = Array.isArray(c.requirements)
    ? c.requirements
    : typeof c.requirements === 'string' && c.requirements.trim()
      ? [c.requirements]
      : [];

  const answers: LessonPageAnswer[] = (c.answers ?? []).map((ans, index) => ({
    answerId: typeof ans.answerId === 'number' ? ans.answerId : index + 1,
    contentHtml: sanitizeHomeworkHtml(ans.content ?? ''),
    contentText: plainTextFromHtml(ans.content ?? '') || `Phương án ${String.fromCharCode(65 + index)}`,
    imageUrl: homeworkUrl(ans.imageUrl),
    ...(typeof ans.isCorrect === 'boolean' ? { isCorrect: ans.isCorrect } : {}),
  }));

  const questionRaw = c.question || c.quizContent || '';

  return {
    pageId: raw.pageId || fallbackId,
    pageNumber: raw.pageNumber ?? null,
    pageName: raw.pageName || '',
    type: raw.type || c.type || '',
    status: raw.status || 'NOT_STARTED',
    category: raw.category ?? null,
    studentSubmissionId: raw.studentSubmissionId ?? null,
    typename: c.__typename || raw.type || '',
    lessonName: c.lessonName || undefined,
    hookHtml: c.hook ? sanitizeHomeworkHtml(c.hook) : undefined,
    questionHtml: questionRaw ? sanitizeHomeworkHtml(questionRaw) : undefined,
    questionText: questionRaw ? plainTextFromHtml(questionRaw) : undefined,
    frameType: c.frameType ?? null,
    illustrationPicture: homeworkUrl(
      c.illustrationPicture || c.introductionPicture || c.introductionImage,
    ),
    illustrationVideo: homeworkUrl(c.illustrationVideo || c.video),
    hasExplain: Boolean(c.hasExplain),
    explainHtml: c.explain ? sanitizeHomeworkHtml(c.explain) : undefined,
    isMultipleChoice: Boolean(c.isMultipleChoice),
    isCodeEditor: Boolean(c.isCodeEditor),
    fillableExamHtml: c.fillableExam ? sanitizeHomeworkHtml(c.fillableExam) : undefined,
    quizType: c.quizType ?? null,
    answers: answers.length ? answers : undefined,
    title: c.title ? plainTextFromHtml(c.title) : undefined,
    descriptionHtml: c.description
      ? sanitizeHomeworkHtml(c.description)
      : c.content
        ? sanitizeHomeworkHtml(c.content)
        : undefined,
    requirementsHtml: reqArray.map(sanitizeHomeworkHtml).filter(Boolean),
    detailInstructionHtml: c.detailInstruction ? sanitizeHomeworkHtml(c.detailInstruction) : undefined,
    practiceFormat: c.practiceFormat ?? null,
  };
}

function deduplicatePages(pages: LessonPage[]): LessonPage[] {
  const seen = new Set<string>();
  const result: LessonPage[] = [];
  for (const page of pages) {
    const key = `${page.pageId}:${page.type}:${page.category ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(page);
  }
  return result;
}

export async function getDeniseLessonPlay(
  token: string,
  studentLessonId: string,
  studentUid: string,
  mode: 'play' | 'redo',
  redoNotes: { category: string; submissionId: string; noteHtml: string }[],
  fallbackCourseName: string,
  fallbackLessonName: string,
): Promise<Extract<LessonDetailResponse, { mode: 'play' | 'redo' }>> {
  type RawLessonOne = {
    id: string;
    lessonId: string;
    courseId: string;
    courseName?: string | null;
    status: string;
    type: string;
    currentMilestone?: string | null;
    listMilestone?: MilestoneItem[] | null;
    learningProgress?: RawProgressPage[] | null;
  };

  let data: RawLessonOne | null = null;
  if (mode === 'redo') {
    data = await denise<RawLessonOne | null>(
      token,
      'StudentLesson_findRedoStudentLesson',
      `query StudentLesson_findRedoStudentLesson($payload: FindRedoLessonInput!) {
        StudentLesson_findRedoStudentLesson(payload: $payload) {
          id lessonId courseId courseName status type currentMilestone
          listMilestone { type name displayOrder }
          learningProgress { ${PROGRESS_PAGE_FIELDS} }
        }
      }`,
      { payload: { id: studentLessonId, studentUid } },
    );
  } else {
    data = await denise<RawLessonOne | null>(
      token,
      'StudentLesson_findOne',
      `query StudentLesson_findOne($id: String!) {
        StudentLesson_findOne(id: $id) {
          id lessonId courseId courseName status type currentMilestone
          listMilestone { type name displayOrder }
          learningProgress { ${PROGRESS_PAGE_FIELDS} }
        }
      }`,
      { id: studentLessonId },
    );
  }

  if (!data?.id) {
    throw new HomeworkError('Không tải được nội dung buổi học trên Denise.', 404);
  }

  const mapped = deduplicatePages(
    (data.learningProgress ?? []).map((p, idx) => mapProgressPage(p, `${data.id}-${idx}`)),
  );
  const coverName = mapped.find((p) => p.lessonName)?.lessonName;

  return {
    mode,
    studentLessonId: data.id,
    lessonId: data.lessonId,
    courseId: data.courseId,
    courseName: data.courseName || fallbackCourseName,
    lessonName: coverName || fallbackLessonName,
    status: data.status,
    type: data.type,
    currentMilestone: data.currentMilestone ?? null,
    listMilestone: data.listMilestone ?? [],
    pages: mapped,
    redoNotes,
    maxUploadBytes: maxHomeworkUploadBytes,
  };
}

export async function getDeniseLessonReview(
  token: string,
  studentLessonId: string,
  fallbackCourseName: string,
  fallbackLessonName: string,
): Promise<Extract<LessonDetailResponse, { mode: 'review' }>> {
  type RawReviewResponse = {
    course?: { id: string; name: string } | null;
    lesson?: { id: string; name: string; type?: string } | null;
    reviewPages?: {
      id: string;
      displayOrder?: number | null;
      type?: string | null;
      answers?: string[] | null;
      isCorrect?: boolean | null;
      status?: string | null;
      studentSubmissionId?: string | null;
      milestone?: string | null;
      attachments?: string[] | null;
      studentSubmissionType?: string | null;
      page?: {
        id: string;
        name?: string | null;
        type?: string | null;
        displayOrder?: number | null;
        pageNumber?: number | null;
        pageName?: string | null;
        content?: RawProgressPage['content'];
      } | null;
    }[];
  };

  const data = await denise<RawReviewResponse | null>(
    token,
    'StudentLesson_findReviewStudentLesson',
    `query StudentLesson_findReviewStudentLesson($id: String!) {
      StudentLesson_findReviewStudentLesson(id: $id) {
        course { id name }
        lesson { id name type }
        reviewPages {
          id displayOrder type answers isCorrect status studentSubmissionId milestone attachments studentSubmissionType
          page {
            id name type displayOrder pageNumber pageName
            content {
              type hook lessonName frameType question illustrationPicture illustrationVideo
              hasExplain explain isMultipleChoice quizType isCodeEditor fillableExam
              description requirements title detailInstruction
              answers { content isCorrect answerId imageUrl }
            }
          }
        }
      }
    }`,
    { id: studentLessonId },
  );

  if (!data?.lesson) {
    throw new HomeworkError('Chưa có dữ liệu xem lại của bài học này.', 404);
  }

  const seenCovers = new Set<string>();
  const reviewPages: ReviewPageItem[] = [];

  for (const [idx, rp] of (data.reviewPages ?? []).entries()) {
    const pageType = rp.type || rp.page?.type || rp.page?.content?.type || '';
    if (pageType === 'PRACTICE_COVER') {
      const coverKey = rp.page?.id || 'cover';
      if (seenCovers.has(coverKey)) continue;
      seenCovers.add(coverKey);
    }

    const mappedPage = mapProgressPage(
      {
        pageId: rp.page?.id || rp.id,
        pageNumber: rp.page?.pageNumber ?? null,
        pageName: rp.page?.pageName || rp.page?.name || '',
        type: pageType,
        status: rp.status ?? 'COMPLETED',
        category: rp.milestone ?? null,
        studentSubmissionId: rp.studentSubmissionId ?? null,
        content: rp.page?.content ?? null,
      },
      rp.id || `${studentLessonId}-rev-${idx}`,
    );

    reviewPages.push({
      id: rp.id || `${studentLessonId}-rev-${idx}`,
      displayOrder: rp.displayOrder ?? rp.page?.displayOrder ?? idx,
      type: pageType,
      milestone: rp.milestone ?? null,
      status: rp.status ?? null,
      isCorrect: typeof rp.isCorrect === 'boolean' ? rp.isCorrect : null,
      answers: (rp.answers ?? []).map(String),
      attachments: (rp.attachments ?? []).filter(isValidAttachmentKey),
      studentSubmissionId: rp.studentSubmissionId ?? null,
      studentSubmissionType: rp.studentSubmissionType ?? null,
      page: mappedPage,
    });
  }

  return {
    mode: 'review',
    studentLessonId,
    lessonId: data.lesson.id,
    courseId: data.course?.id || '',
    courseName: data.course?.name || fallbackCourseName,
    lessonName: data.lesson.name || fallbackLessonName,
    reviewPages,
  };
}

// ─── Student write-back mutations directly into Denise ───────────────────────

export async function checkDeniseQuiz(
  token: string,
  payload: { studentLessonId: string; pageId: string; answer: string[] },
): Promise<QuizCheckResult> {
  const data = await denise<{
    isCorrect: boolean;
    explain?: string | null;
    hasExplain?: boolean | null;
    correctAnswers?: { answerId?: number; content?: string | null }[] | null;
  }>(
    token,
    'StudentLesson_checkQuiz',
    `mutation StudentLesson_checkQuiz($payload: CheckQuizInput!) {
      StudentLesson_checkQuiz(checkQuizInput: $payload) {
        isCorrect
        explain
        hasExplain
        correctAnswers {
          answerId
          content
        }
      }
    }`,
    { payload },
  );

  return {
    isCorrect: Boolean(data.isCorrect),
    hasExplain: Boolean(data.hasExplain),
    explainHtml: data.explain ? sanitizeHomeworkHtml(data.explain) : '',
    correctAnswers: (data.correctAnswers ?? []).map((ans) => ({
      answerId: typeof ans.answerId === 'number' ? ans.answerId : null,
      contentHtml: sanitizeHomeworkHtml(ans.content ?? ''),
      contentText: plainTextFromHtml(ans.content ?? ''),
    })),
  };
}

export async function summarizeDeniseQuiz(
  token: string,
  payload: { studentLessonId: string; currentMilestone: string },
): Promise<QuizSummarizeResult> {
  const data = await denise<{
    rate?: number | null;
    spentTime?: number | null;
    comment?: string | null;
    type?: string | null;
    totalQuiz?: number | null;
    totalCorrect?: number | null;
  }>(
    token,
    'StudentLesson_summarize',
    `mutation StudentLesson_summarize($payload: SummarizeInput!) {
      StudentLesson_summarize(summarizeInput: $payload) {
        rate
        spentTime
        comment
        type
        totalQuiz
        totalCorrect
      }
    }`,
    { payload },
  );

  return {
    rate: data.rate ?? null,
    spentTime: data.spentTime ?? null,
    comment: data.comment ?? null,
    type: data.type ?? null,
    totalQuiz: data.totalQuiz ?? 0,
    totalCorrect: data.totalCorrect ?? 0,
  };
}

export async function updateDeniseMilestone(
  token: string,
  payload: { studentLessonId: string; currentMilestone: string },
) {
  return denise<{ id: string; status: string }>(
    token,
    'StudentLesson_updateCurrentMilestone',
    `mutation StudentLesson_updateCurrentMilestone($payload: UpdateCurrentMilestoneInput!) {
      StudentLesson_updateCurrentMilestone(updateCurrentMilestoneInput: $payload) {
        id
        status
      }
    }`,
    { payload },
  );
}

export async function submitDenisePracticeFile(
  token: string,
  payload: { submissionId: string; attachments: string[] },
) {
  return denise<{ id: string; lessonId: string; status: string }>(
    token,
    'StudentSubmission_submitFile',
    `mutation StudentSubmission_submitFile($payload: StudentSubmissionSubmitFileInput!) {
      StudentSubmission_submitFile(submitFileInput: $payload) {
        id
        lessonId
        status
      }
    }`,
    {
      payload: {
        submissionId: payload.submissionId,
        content: { attachments: payload.attachments },
      },
    },
  );
}

export async function getDeniseScratchState(token: string, submissionId: string): Promise<string | null> {
  const state = await denise<string | null>(
    token,
    'StudentSubmission_scratchState',
    'query StudentSubmission_scratchState($id: String!) { StudentSubmission_scratchState(id: $id) }',
    { id: submissionId },
  );
  if (!state) return null;
  const path = scratchProjectPath(state);
  if (!path) throw new HomeworkError('Denise trả về dự án Scratch không hợp lệ.', 502);
  return path;
}

export async function saveDeniseScratchState(token: string, studentSubmissionId: string, state: string) {
  await denise<{ id: string }>(
    token,
    'StudentLesson_updateScratchState',
    `mutation StudentLesson_updateScratchState($payload: UpdateScratchStateInput!) {
      StudentLesson_updateScratchState(updateScratchStateInput: $payload) { id }
    }`,
    { payload: { studentSubmissionId, state } },
  );
}

export async function submitDeniseScratch(token: string, submissionId: string, state: string, redo: boolean) {
  if (redo) {
    const result = await denise<{ id: string; status: string }>(
      token,
      'StudentSubmission_reSubmit',
      `mutation StudentSubmission_reSubmit($payload: ResubmitSubmissionInput!) {
        StudentSubmission_reSubmit(payload: $payload) { id status }
      }`,
      { payload: { id: submissionId, type: 'SCRATCH', content: { scratchState: state } } },
    );
    if (result?.id !== submissionId || !['SUBMITTED', 'RESUBMITTED', 'MARKED'].includes(result.status)) {
      throw new HomeworkError('Denise chưa xác nhận bài làm lại.', 502);
    }
    return;
  }

  await saveDeniseScratchState(token, submissionId, state);
  const result = await denise<{ id: string }>(
    token,
    'StudentLesson_submitScratch',
    `mutation StudentLesson_submitScratch($payload: SubmitScratchInput!) {
      StudentLesson_submitScratch(submitScratchInput: $payload) { id }
    }`,
    { payload: { studentSubmissionId: submissionId } },
  );
  if (!result?.id) throw new HomeworkError('Denise chưa xác nhận bài nộp Scratch.', 502);
}

export async function downloadDeniseScratchProject(path: string, signal: AbortSignal) {
  const project = scratchProjectPath(path);
  if (!project) throw new HomeworkError('Đường dẫn dự án Scratch không hợp lệ.', 400);
  let url = new URL(project, MINDX_RESOURCES_ORIGIN);
  const allowedOrigins = [MINDX_RESOURCES_ORIGIN, MINDX_STORAGE_ORIGIN, 'https://asset.api2.mindx.edu.vn'];
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);

  for (let hops = 0; hops < 4; hops++) {
    if (!allowedOrigins.includes(url.origin) || url.username || url.password) break;
    const response = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: deadline }).catch(() => null);
    if (response?.status === 200 && response.body) return response.body;
    const location = response?.headers.get('location');
    await response?.body?.cancel();
    if (!location || !response || response.status < 300 || response.status >= 400) break;
    url = new URL(location, url);
  }
  throw new HomeworkError('Không mở được dự án đã lưu trên Denise.', 502);
}

export async function resubmitDenisePracticeFile(
  token: string,
  payload: { submissionId: string; attachments: string[] },
) {
  return denise<{ id: string; lessonId: string; status: string }>(
    token,
    'StudentSubmission_reSubmit',
    `mutation StudentSubmission_reSubmit($payload: ResubmitSubmissionInput!) {
      StudentSubmission_reSubmit(payload: $payload) {
        id
        lessonId
        status
      }
    }`,
    {
      payload: {
        id: payload.submissionId,
        type: 'UPLOAD_FILE',
        content: { attachments: payload.attachments },
      },
    },
  );
}

export async function updateDeniseStudentLessonStatus(
  token: string,
  payload: { id: string; status: 'COMPLETED' | 'IN_PROGRESS' },
) {
  return denise<{ id: string; status: string }>(
    token,
    'StudentLesson_update',
    `mutation StudentLesson_update($payload: UpdateStudentLessonInput!) {
      StudentLesson_update(updateStudentLessonInput: $payload) {
        id
        status
      }
    }`,
    { payload },
  );
}

// ─── MindX S3 Resource Helpers (zero local DB file storage) ──────────────────

const MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  txt: 'text/plain',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'application/javascript',
  mjs: 'application/javascript',
  ts: 'application/typescript',
  json: 'application/json',
  py: 'text/x-python',
  sb3: 'application/octet-stream',
  yyz: 'application/octet-stream',
};

export function inferUploadContentType(fileName: string, provided?: string): string {
  if (provided && /^[\w.+-]+\/[\w.+-]+$/.test(provided)) return provided;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return MIME_MAP[ext] || 'application/octet-stream';
}

async function mindxS3Initiate(fileName: string, contentType?: string) {
  const safeName = fileName.replace(/[/\\:\u0000-\u001f\u007f]/g, '_').slice(0, 180) || 'bai-lam';
  const resolvedType = inferUploadContentType(safeName, contentType);
  const res = await fetch(`${MINDX_RESOURCES_API}/initiate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: safeName, contentType: resolvedType, directory: 'uploads' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as {
    success?: boolean;
    uploadId?: string;
    key?: string;
    message?: string;
  } | null;
  if (!res?.ok || !data?.uploadId || !data?.key) {
    throw new HomeworkError(data?.message || 'Không thể khởi tạo tải tệp lên Denise.', 502);
  }
  return { uploadId: data.uploadId, key: data.key, contentType: resolvedType };
}

async function mindxS3GetUploadUrls(key: string, uploadId: string, partNumbers: number[]) {
  if (!isValidAttachmentKey(key) || !uploadId || !partNumbers.length || partNumbers.length > 50) {
    throw new HomeworkError('Thông tin phiên tải tệp không hợp lệ.', 400);
  }
  const res = await fetch(`${MINDX_RESOURCES_API}/get-upload-urls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, uploadId, partNumbers }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as {
    success?: boolean;
    urls?: { partNumber: number; signedUrl: string }[];
    message?: string;
  } | null;
  if (!res?.ok || !data?.urls?.length) {
    throw new HomeworkError(data?.message || 'Không lấy được đường dẫn tải tệp lên Denise.', 502);
  }
  return data.urls;
}

async function mindxS3Complete(
  key: string,
  uploadId: string,
  parts: { ETag: string; PartNumber: number }[],
) {
  if (!isValidAttachmentKey(key) || !uploadId || !parts.length) {
    throw new HomeworkError('Thông tin hoàn tất tải tệp không hợp lệ.', 400);
  }
  const res = await fetch(`${MINDX_RESOURCES_API}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, uploadId, parts }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as {
    success?: boolean;
    key?: string;
    message?: string;
  } | null;
  if (!res?.ok || !data?.key) {
    throw new HomeworkError(data?.message || 'Không hoàn tất được tải tệp lên Denise.', 502);
  }
  return { key: data.key, name: attachmentDisplayName(data.key) };
}

async function mindxS3Abort(key: string, uploadId: string) {
  if (!isValidAttachmentKey(key) || !uploadId) return;
  await fetch(`${MINDX_RESOURCES_API}/abort`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, uploadId }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

export async function uploadMindxPracticeFile(file: File) {
  const { key, uploadId, contentType } = await mindxS3Initiate(file.name, file.type);
  try {
    const partNumbers = Array.from({ length: Math.ceil(file.size / S3_CHUNK_SIZE) }, (_, i) => i + 1);
    const urls = await mindxS3GetUploadUrls(key, uploadId, partNumbers);
    const urlByPart = new Map(urls.map(({ partNumber, signedUrl }) => [partNumber, signedUrl]));
    const parts: { ETag: string; PartNumber: number }[] = [];

    for (const partNumber of partNumbers) {
      const signedUrl = urlByPart.get(partNumber);
      if (!signedUrl || new URL(signedUrl).origin !== MINDX_STORAGE_ORIGIN) {
        throw new HomeworkError('Kho MindX trả về đường dẫn tải tệp không hợp lệ.', 502);
      }
      const offset = (partNumber - 1) * S3_CHUNK_SIZE;
      const response = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: file.slice(offset, offset + S3_CHUNK_SIZE),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      const etag = response?.headers.get('etag');
      if (!response?.ok || !etag) {
        throw new HomeworkError('Kho MindX chưa xác nhận tệp. Em hãy thử tải lại.', 502);
      }
      parts.push({ ETag: etag, PartNumber: partNumber });
    }

    return await mindxS3Complete(key, uploadId, parts);
  } catch (error) {
    await mindxS3Abort(key, uploadId);
    throw error;
  }
}

export async function mindxS3PresignedDownloadUrl(key: string): Promise<string> {
  if (!isValidAttachmentKey(key)) {
    throw new HomeworkError('Đường dẫn tệp không hợp lệ.', 400);
  }
  if (key.startsWith(`${MINDX_RESOURCES_ORIGIN}/`)) {
    return key;
  }
  const res = await fetch(
    `${MINDX_RESOURCES_API}/get-presigned-url?key=${encodeURIComponent(key)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(12_000) },
  ).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { url?: string } | null;
  const safe = homeworkUrl(data?.url);
  if (!res?.ok || !safe) {
    throw new HomeworkError('Không lấy được đường dẫn tải tệp từ Denise.', 502);
  }
  return safe;
}

export async function downloadMindxPracticeFile(url: string, signal: AbortSignal) {
  const origin = new URL(url).origin;
  if (origin !== MINDX_STORAGE_ORIGIN && origin !== MINDX_RESOURCES_ORIGIN) {
    throw new HomeworkError('Kho MindX trả về đường dẫn tải tệp không hợp lệ.', 502);
  }

  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  }).catch(() => null);

  if (response?.status !== 200 || !response.body) {
    await response?.body?.cancel();
    throw new HomeworkError('Không tải được tệp bài làm từ kho MindX. Vui lòng thử lại.', 502);
  }
  return response.body;
}

// ─── Teacher grading directly against Denise ─────────────────────────────────

type RawClassStudentSubmissions = {
  studentUid: string;
  studentName: string;
  submissions: {
    id: string;
    studentUid: string;
    courseId: string;
    lessonId: string;
    category: string;
    type: string;
    status: string;
    score: number | string | null;
    note: string | null;
    submittedAt: string | null;
    deadline: string | null;
    markedAt: string | null;
    submittedCount: number | null;
    content?: {
      __typename?: string;
      totalQuiz?: number | null;
      submitQuiz?: number | null;
      correctAnswer?: number | null;
      attachments?: string[] | null;
    } | null;
  }[];
};

function normalizeTimestampIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 1_000_000_000_000) {
    return new Date(num).toISOString();
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

export async function getDeniseClassHomeworkForTeacher(
  token: string,
  classId: string,
  canMark: boolean,
): Promise<TeacherClassHomeworkResponse> {
  const [lessonsRaw, studentRows] = await Promise.all([
    denise<TeacherDeniseLesson[]>(
      token,
      'Lesson_getAllByClassId',
      `query Lesson_getAllByClassId($classId: String!) {
        Lesson_getAllByClassId(classId: $classId) {
          id
          name
          displayOrder
        }
      }`,
      { classId },
    ).catch(() => [] as TeacherDeniseLesson[]),
    denise<RawClassStudentSubmissions[]>(
      token,
      'StudentSubmission_findByClass',
      `query StudentSubmission_findByClass($classId: String!) {
        StudentSubmission_findByClass(classId: $classId) {
          studentUid
          studentName
          submissions {
            id studentUid courseId lessonId category type status score note
            submittedAt deadline markedAt submittedCount
            content {
              __typename
              ... on QuizSubmissionType { totalQuiz submitQuiz correctAnswer type }
              ... on ScratchSubmissionType { type }
              ... on UploadFileSubmissionType { attachments type }
            }
          }
        }
      }`,
      { classId },
    ),
  ]);

  const lessons = [...(lessonsRaw ?? [])].sort((a, b) => a.displayOrder - b.displayOrder);
  const lessonMap = new Map(lessons.map((l, i) => [l.id, { name: l.name, order: l.displayOrder || i + 1 }]));

  const submissions: TeacherDeniseSubmission[] = [];
  for (const row of studentRows ?? []) {
    const studentName = (row.studentName || '').trim() || 'Học viên';
    for (const sub of row.submissions ?? []) {
      const lessonMeta = lessonMap.get(sub.lessonId);
      const parsedScore =
        sub.score === null || sub.score === undefined || sub.score === '' ? null : Number(sub.score);
      const attachments = (sub.content?.attachments ?? [])
        .filter(isValidAttachmentKey)
        .map((key) => ({ key, name: attachmentDisplayName(key) }));

      submissions.push({
        id: sub.id,
        studentUid: sub.studentUid || row.studentUid,
        studentName,
        courseId: sub.courseId,
        lessonId: sub.lessonId,
        lessonName: lessonMeta?.name || `Bài tập (${sub.lessonId.slice(-6)})`,
        lessonOrder: lessonMeta?.order ?? 999,
        category: sub.category,
        type: sub.type,
        status: sub.status,
        score: parsedScore !== null && Number.isFinite(parsedScore) ? parsedScore : null,
        noteHtml: sub.note ? sanitizeHomeworkHtml(sub.note) : '',
        noteText: plainTextFromHtml(sub.note ?? ''),
        submittedAt: normalizeTimestampIso(sub.submittedAt),
        deadline: normalizeTimestampIso(sub.deadline),
        markedAt: normalizeTimestampIso(sub.markedAt),
        submittedCount: sub.submittedCount ?? 0,
        quiz:
          sub.type === 'QUIZ' || sub.category === 'QUIZ'
            ? {
                totalQuiz: sub.content?.totalQuiz ?? 0,
                submitQuiz: sub.content?.submitQuiz ?? 0,
                correctAnswer: sub.content?.correctAnswer ?? 0,
              }
            : null,
        attachments,
      });
    }
  }

  submissions.sort((a, b) => {
    if (a.lessonOrder !== b.lessonOrder) return b.lessonOrder - a.lessonOrder;
    const ta = a.submittedAt ? Date.parse(a.submittedAt) : 0;
    const tb = b.submittedAt ? Date.parse(b.submittedAt) : 0;
    if (ta !== tb) return tb - ta;
    return a.studentName.localeCompare(b.studentName, 'vi');
  });

  return { classId, lessons, submissions, canMark };
}

export async function markDeniseSubmission(
  token: string,
  payload: { id: string; score: number; note: string; markedBy: string },
) {
  return denise<{
    id: string;
    status: string;
    score: number | null;
    note: string | null;
    markedAt: string | null;
  }>(
    token,
    'StudentSubmission_mark',
    `mutation StudentSubmission_mark($payload: MarkStudentSubmissionInput!) {
      StudentSubmission_mark(markStudentSubmissionInput: $payload) {
        id status score note markedAt
      }
    }`,
    { payload },
  );
}

export async function requestRedoDeniseSubmission(
  token: string,
  payload: { id: string; note: string },
) {
  return denise<{
    id: string;
    status: string;
    score: number | null;
    note: string | null;
  }>(
    token,
    'StudentSubmission_requestRedoSubmission',
    `mutation StudentSubmission_requestRedoSubmission($payload: RequestRedoSubmissionInput!) {
      StudentSubmission_requestRedoSubmission(payload: $payload) {
        id status score note
      }
    }`,
    { payload },
  );
}
