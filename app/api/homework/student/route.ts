import { NextRequest, NextResponse } from 'next/server';
import { requireSameOriginMutation } from '@/lib/api-security';
import {
  checkDeniseQuiz,
  downloadDeniseScratchProject,
  getDeniseCoursework,
  getDeniseLessonPlay,
  getDeniseLessonReview,
  getDeniseScratchState,
  getDeniseStudentCourses,
  HomeworkError,
  maxHomeworkUploadBytes,
  mindxS3PresignedDownloadUrl,
  resubmitDenisePracticeFile,
  submitDenisePracticeFile,
  submitDeniseScratch,
  summarizeDeniseQuiz,
  uploadMindxPracticeFile,
  updateDeniseMilestone,
  updateDeniseStudentLessonStatus,
} from '@/lib/denise-homework';
import {
  attachmentDisplayName,
  isValidAttachmentKey,
  scratchProjectPath,
  type CourseworkResponse,
  type StudentCatalogResponse,
} from '@/lib/homework';
import {
  refreshFirebaseIdToken,
  setHomeworkStudent,
  STUDENT_HOMEWORK_REFRESH,
  STUDENT_HOMEWORK_SESSION,
  STUDENT_HOMEWORK_TOKEN,
  verifyHomeworkStudent,
  type HomeworkStudent,
} from '@/lib/homework-student-session';

const noStore = { 'Cache-Control': 'private, no-store' };

type RefreshedTokens = { idToken: string; refreshToken: string; expiresIn: number };

async function withStudentAuth<T>(
  request: NextRequest,
  run: (ctx: { student: HomeworkStudent; token: string }) => Promise<T>,
): Promise<{ result: T; student: HomeworkStudent; refreshed: RefreshedTokens | null }> {
  const student = await verifyHomeworkStudent(request.cookies.get(STUDENT_HOMEWORK_SESSION)?.value);
  if (!student) {
    throw new HomeworkError('Phiên học viên đã hết hạn. Vui lòng đăng nhập lại.', 401);
  }

  let token = request.cookies.get(STUDENT_HOMEWORK_TOKEN)?.value || '';
  const refreshCookie = request.cookies.get(STUDENT_HOMEWORK_REFRESH)?.value || '';
  let refreshed: RefreshedTokens | null = null;

  if (!token) {
    if (!refreshCookie) {
      throw new HomeworkError('Phiên học viên đã hết hạn. Vui lòng đăng nhập lại.', 401);
    }
    const next = await refreshFirebaseIdToken(refreshCookie);
    if (!next) {
      throw new HomeworkError('Phiên MindX đã hết hạn. Vui lòng đăng nhập lại.', 401);
    }
    token = next.idToken;
    refreshed = next;
  }

  try {
    const result = await run({ student, token });
    return { result, student, refreshed };
  } catch (error) {
    if (error instanceof HomeworkError && error.status === 401 && refreshCookie && !refreshed) {
      const next = await refreshFirebaseIdToken(refreshCookie);
      if (next) {
        const result = await run({ student, token: next.idToken });
        return { result, student, refreshed: next };
      }
    }
    throw error;
  }
}

async function respondJson(
  payload: unknown,
  student: HomeworkStudent,
  refreshed: RefreshedTokens | null,
) {
  const response = NextResponse.json(payload, { headers: noStore });
  if (refreshed) {
    await setHomeworkStudent(
      response,
      student,
      refreshed.idToken,
      refreshed.expiresIn,
      refreshed.refreshToken,
    );
  }
  return response;
}

function fail(error: unknown) {
  if (error instanceof HomeworkError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  console.error('[homework/student]', error instanceof Error ? error.message : 'Unexpected error');
  return NextResponse.json(
    { error: 'Tạm thời không thể tải hoặc lưu bài tập.' },
    { status: 500, headers: noStore },
  );
}

async function getScratchTarget(
  token: string,
  studentId: string,
  courseId: unknown,
  studentLessonId: unknown,
  submissionId: unknown,
) {
  if ([courseId, studentLessonId, submissionId].some((id) => typeof id !== 'string' || !/^[\da-f]{24}$/i.test(id))) {
    throw new HomeworkError('Thiếu thông tin bài tập Scratch.', 400);
  }
  const coursework = await getDeniseCoursework(token, studentId, courseId as string);
  const lesson = coursework.lessons.find((item) => item.id === studentLessonId);
  const submission = lesson?.submissions.find((item) => item.id === submissionId && item.type === 'SCRATCH');
  if (!lesson || !submission) throw new HomeworkError('Bài Scratch không thuộc khóa học của em.', 404);
  if (!lesson.open || lesson.type === 'CHECKPOINT') throw new HomeworkError('Bài Scratch chưa mở.', 403);
  return { lesson, submission };
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const fileKey = params.get('fileKey');
    const scratchId = params.get('scratchSubmission');

    if (scratchId) {
      const { result, student, refreshed } = await withStudentAuth(request, async ({ student, token }) => {
        await getScratchTarget(token, student.id, params.get('courseId'), params.get('lessonId'), scratchId);
        const path = await getDeniseScratchState(token, scratchId);
        return path ? downloadDeniseScratchProject(path, request.signal) : null;
      });
      const response = new NextResponse(result, {
        status: result ? 200 : 204,
        headers: { ...noStore, 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
      });
      if (refreshed) {
        await setHomeworkStudent(response, student, refreshed.idToken, refreshed.expiresIn, refreshed.refreshToken);
      }
      return response;
    }

    // Download presigned URL for an attachment on MindX S3
    if (fileKey) {
      const { result, student, refreshed } = await withStudentAuth(request, async () => {
        const url = await mindxS3PresignedDownloadUrl(fileKey);
        return { url, name: attachmentDisplayName(fileKey) };
      });
      if (params.get('redirect') === '1') {
        const res = NextResponse.redirect(result.url, { headers: noStore });
        if (refreshed) {
          await setHomeworkStudent(res, student, refreshed.idToken, refreshed.expiresIn, refreshed.refreshToken);
        }
        return res;
      }
      return respondJson(result, student, refreshed);
    }

    const courseId = params.get('courseId')?.trim() || '';
    const lessonId = params.get('lessonId')?.trim() || '';
    const modeParam = params.get('mode')?.trim() || '';

    // Initial load: fetch enrolled courses (newest first) + ONLY the current course's lessons
    if (!courseId) {
      const { result, student, refreshed } = await withStudentAuth(
        request,
        async ({ student: s, token }): Promise<StudentCatalogResponse> => {
          const courses = await getDeniseStudentCourses(token, s.id);
          let currentCourseId: string | null = courses[0]?.id ?? null;
          let initialCoursework: CourseworkResponse | null = null;

          // Load ONLY the top/current course (fallback to next only if the top one has 0 lessons)
          for (const candidate of courses.slice(0, 3)) {
            try {
              const cw = await getDeniseCoursework(token, s.id, candidate.id);
              if (cw.lessons.length > 0 || !initialCoursework) {
                currentCourseId = candidate.id;
                initialCoursework = {
                  ...cw,
                  course: { ...cw.course, thumbnail: candidate.thumbnail },
                };
              }
              if (cw.lessons.length > 0) break;
            } catch (err) {
              if (err instanceof HomeworkError && err.status === 401) throw err;
            }
          }

          return { courses, currentCourseId, initialCoursework };
        },
      );
      return respondJson(result, student, refreshed);
    }

    // Specific lesson detail (play / redo / review)
    if (lessonId) {
      const { result, student, refreshed } = await withStudentAuth(
        request,
        async ({ student: s, token }) => {
          const coursework = await getDeniseCoursework(token, s.id, courseId);
          const task = coursework.lessons.find((item) => item.id === lessonId);
          if (!task) {
            throw new HomeworkError('Bài tập không thuộc khóa học của bạn.', 404);
          }
          if (!task.open) {
            throw new HomeworkError('Bài tập chưa đến giờ mở.', 403);
          }

          const redoSubs = task.submissions.filter((sub) => sub.status === 'REDO');
          const redoNotes = redoSubs.map((sub) => ({
            category: sub.category,
            submissionId: sub.id,
            noteHtml: sub.note || '',
          }));

          const shouldReview =
            modeParam === 'review' || (task.status === 'COMPLETED' && modeParam !== 'redo' && modeParam !== 'play');
          if (shouldReview) {
            return getDeniseLessonReview(token, task.id, coursework.course.name, task.name);
          }

          const playMode: 'play' | 'redo' =
            modeParam === 'redo' || (redoSubs.length > 0 && modeParam !== 'play') ? 'redo' : 'play';

          return getDeniseLessonPlay(
            token,
            task.id,
            s.id,
            playMode,
            redoNotes,
            coursework.course.name,
            task.name,
          );
        },
      );
      return respondJson(result, student, refreshed);
    }

    // Load a searched/older course on demand
    const { result, student, refreshed } = await withStudentAuth(
      request,
      async ({ student: s, token }) => {
        return getDeniseCoursework(token, s.id, courseId);
      },
    );
    return respondJson(result, student, refreshed);
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  const denied = requireSameOriginMutation(request);
  if (denied) return denied;

  try {
    if (request.headers.get('content-type')?.startsWith('multipart/form-data;')) {
      const { result, student, refreshed } = await withStudentAuth(request, async () => {
        const tooLarge = () => new HomeworkError(
          `Tệp vượt quá ${maxHomeworkUploadBytes / (1024 * 1024)} MB.`, 413,
        );
        if (Number(request.headers.get('content-length')) > maxHomeworkUploadBytes + 8192) {
          throw tooLarge();
        }
        const data = await request.formData().catch(() => null);
        const file = data?.get('file');
        if (!(file instanceof File) || file.size === 0) {
          throw new HomeworkError('Vui lòng chọn một tệp có nội dung.', 400);
        }
        if (file.size > maxHomeworkUploadBytes) throw tooLarge();
        return uploadMindxPracticeFile(file);
      });
      return respondJson(result, student, refreshed);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === 'string' ? body.action : '';
    if (!action) {
      throw new HomeworkError('Thiếu thao tác bài tập.', 400);
    }

    const { result, student, refreshed } = await withStudentAuth(request, async ({ token, student: s }) => {
      switch (action) {
        case 'checkQuiz': {
          const studentLessonId = typeof body?.studentLessonId === 'string' ? body.studentLessonId.trim() : '';
          const pageId = typeof body?.pageId === 'string' ? body.pageId.trim() : '';
          const answer = Array.isArray(body?.answer)
            ? body.answer.map((v) => String(v).trim()).filter(Boolean)
            : [];
          if (!studentLessonId || !pageId || !answer.length) {
            throw new HomeworkError('Vui lòng chọn hoặc nhập câu trả lời trước khi kiểm tra.', 400);
          }
          const check = await checkDeniseQuiz(token, { studentLessonId, pageId, answer });
          return { check };
        }

        case 'summarizeQuiz': {
          const studentLessonId = typeof body?.studentLessonId === 'string' ? body.studentLessonId.trim() : '';
          const currentMilestone = typeof body?.currentMilestone === 'string' ? body.currentMilestone.trim() : '';
          const nextMilestone = typeof body?.nextMilestone === 'string' ? body.nextMilestone.trim() : '';
          if (!studentLessonId || !currentMilestone) {
            throw new HomeworkError('Thiếu thông tin tổng kết phần ôn tập.', 400);
          }
          const summary = await summarizeDeniseQuiz(token, { studentLessonId, currentMilestone });
          if (nextMilestone) {
            await updateDeniseMilestone(token, {
              studentLessonId,
              currentMilestone: nextMilestone,
            }).catch(() => null);
          }
          return { summary };
        }

        case 'updateMilestone': {
          const studentLessonId = typeof body?.studentLessonId === 'string' ? body.studentLessonId.trim() : '';
          const currentMilestone = typeof body?.currentMilestone === 'string' ? body.currentMilestone.trim() : '';
          if (!studentLessonId || !currentMilestone) {
            throw new HomeworkError('Thiếu thông tin chặng học.', 400);
          }
          const updated = await updateDeniseMilestone(token, { studentLessonId, currentMilestone });
          return { updated };
        }

        case 'submitScratch': {
          const project = scratchProjectPath(body?.scratchState);
          if (!project) throw new HomeworkError('Dự án Scratch chưa được lưu vào kho MindX.', 400);
          const { lesson, submission } = await getScratchTarget(
            token, s.id, body?.courseId, body?.studentLessonId, body?.submissionId,
          );
          if (!['IN_PROGRESS', 'REDO'].includes(submission.status)) {
            throw new HomeworkError('Phần Scratch này đã nộp hoặc chưa đến lượt làm.', 409);
          }
          if (submission.status !== 'REDO') {
            const progress = await getDeniseLessonPlay(token, lesson.id, s.id, 'play', [], '', '');
            const milestone = progress.currentMilestone?.replace('PRACTICE_INSTRUCTION', 'PRACTICE_TASK');
            if (lesson.status === 'COMPLETED' || milestone !== submission.category) {
              throw new HomeworkError('Em cần hoàn thành các phần trước khi nộp bài Scratch này.', 409);
            }
          }

          await submitDeniseScratch(token, submission.id, project, submission.status === 'REDO');
          if (submission.status !== 'REDO') {
            const nextPractice = lesson.submissions.find((item) =>
              item.category > submission.category && /^PRACTICE_TASK\d+$/.test(item.category) &&
              item.status === 'IN_PROGRESS',
            );
            if (nextPractice) {
              await updateDeniseMilestone(token, {
                studentLessonId: lesson.id, currentMilestone: nextPractice.category,
              }).catch(() => null);
            } else {
              await updateDeniseStudentLessonStatus(token, { id: lesson.id, status: 'COMPLETED' }).catch(() => null);
            }
          }
          return { submitted: true };
        }

        case 'submitPractice': {
          const studentLessonId = typeof body?.studentLessonId === 'string' ? body.studentLessonId.trim() : '';
          const submissionId = typeof body?.submissionId === 'string' ? body.submissionId.trim() : '';
          const mode = body?.mode === 'redo' ? 'redo' : 'play';
          const nextMilestone = typeof body?.nextMilestone === 'string' ? body.nextMilestone.trim() : '';
          const markCompleted = Boolean(body?.markCompleted);
          const attachments = Array.isArray(body?.attachments)
            ? body.attachments.filter(isValidAttachmentKey)
            : [];

          if (!studentLessonId || !submissionId) {
            throw new HomeworkError('Thiếu mã bài nộp thực hành của Denise.', 400);
          }
          if (!attachments.length || attachments.length > 20) {
            throw new HomeworkError('Vui lòng tải lên ít nhất 1 tệp thực hành (tối đa 20 tệp).', 400);
          }

          const submission =
            mode === 'redo'
              ? await resubmitDenisePracticeFile(token, { submissionId, attachments })
              : await submitDenisePracticeFile(token, { submissionId, attachments });
          if (!submission?.id || !['SUBMITTED', 'RESUBMITTED', 'MARKED'].includes(submission.status)) {
            throw new HomeworkError('Denise chưa xác nhận đã nhận bài. Em hãy làm mới bài tập để kiểm tra.', 502);
          }

          if (mode === 'play') {
            if (nextMilestone) {
              await updateDeniseMilestone(token, {
                studentLessonId,
                currentMilestone: nextMilestone,
              }).catch(() => null);
            } else if (markCompleted) {
              await updateDeniseStudentLessonStatus(token, {
                id: studentLessonId,
                status: 'COMPLETED',
              }).catch(() => null);
            }
          }

          return { submission };
        }

        case 'completeLesson': {
          const studentLessonId = typeof body?.studentLessonId === 'string' ? body.studentLessonId.trim() : '';
          if (!studentLessonId) throw new HomeworkError('Thiếu mã buổi học.', 400);
          const lesson = await updateDeniseStudentLessonStatus(token, {
            id: studentLessonId,
            status: 'COMPLETED',
          });
          return { lesson };
        }

        default:
          throw new HomeworkError('Thao tác bài tập không được hỗ trợ.', 400);
      }
    });

    return respondJson(result, student, refreshed);
  } catch (error) {
    return fail(error);
  }
}
