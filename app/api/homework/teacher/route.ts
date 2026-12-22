import { NextRequest, NextResponse } from 'next/server';
import { requireSameOriginMutation } from '@/lib/api-security';
import { requireBearerOrSessionCookie } from '@/lib/datasource-api-auth';
import {
  downloadDeniseScratchProject,
  downloadMindxPracticeFile,
  getDeniseClassHomeworkForTeacher,
  getDeniseProfile,
  getDeniseScratchState,
  HomeworkError,
  markDeniseSubmission,
  mindxS3PresignedDownloadUrl,
  requestRedoDeniseSubmission,
} from '@/lib/denise-homework';
import { attachmentDisplayName, isValidAttachmentKey, plainTextFromHtml } from '@/lib/homework';
import { refreshFirebaseIdToken } from '@/lib/homework-student-session';
import { callLmsApiWithOptions, LmsAuthenticationError } from '@/lib/lms-api';

type TeacherAssignment = {
  isActive: boolean | null;
  teacher: { email: string } | null;
  role: { shortName: string; name: string } | null;
};

const LMS_CLASS_ACCESS_QUERY = `
  query GetAttendanceClassById($id: ID!) {
    classesById(id: $id) {
      id
      teachers { isActive teacher { email } role { shortName name } }
      slots {
        index
        teachers { isActive teacher { email } role { shortName name } }
      }
    }
  }
`;

const noStore = { 'Cache-Control': 'private, no-store' };

type RefreshedTeacherTokens = { idToken: string; refreshToken: string; expiresIn: number };

function applyTeacherCookies(response: NextResponse, refreshed: RefreshedTeacherTokens | null) {
  if (!refreshed) return response;
  const base = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
  response.cookies.set('lms_firebase_token', refreshed.idToken, {
    ...base,
    maxAge: refreshed.expiresIn || 3600,
  });
  response.cookies.set('lms_firebase_refresh', refreshed.refreshToken, {
    ...base,
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

async function resolveTeacherScope(request: NextRequest) {
  const auth = await requireBearerOrSessionCookie(request);
  if (!auth.ok) return auth;
  if (!auth.resolvedAccess.isActive || auth.resolvedAccess.unavailable) {
    throw new HomeworkError('Tài khoản hiện chưa có quyền xem hoặc chấm bài tập.', 403);
  }

  const classId = request.nextUrl.searchParams.get('classId')?.trim() || '';
  if (!/^[\w-]{1,128}$/.test(classId)) {
    throw new HomeworkError('Thiếu mã lớp hợp lệ.', 400);
  }

  let token = request.cookies.get('lms_firebase_token')?.value || '';
  const refreshCookie = request.cookies.get('lms_firebase_refresh')?.value || '';
  let refreshed: RefreshedTeacherTokens | null = null;

  const ensureRefreshed = async () => {
    if (!refreshCookie) return false;
    const next = await refreshFirebaseIdToken(refreshCookie);
    if (!next) return false;
    token = next.idToken;
    refreshed = next;
    return true;
  };

  if (!token) {
    const ok = await ensureRefreshed();
    if (!ok) {
      throw new HomeworkError('Vui lòng đăng nhập lại TPS bằng tài khoản LMS để đồng bộ Denise.', 401);
    }
  }

  const runWithTokenRetry = async <T>(fn: (tok: string) => Promise<T>): Promise<T> => {
    try {
      return await fn(token);
    } catch (error) {
      const isAuthErr =
        error instanceof LmsAuthenticationError ||
        (error instanceof HomeworkError && error.status === 401);
      if (isAuthErr && !refreshed && (await ensureRefreshed())) {
        return fn(token);
      }
      throw error;
    }
  };

  const { profile, permissions } = await runWithTokenRetry((tok) => getDeniseProfile(tok));
  if (!profile?.id) {
    throw new HomeworkError('Không xác thực được tài khoản giáo viên trên Denise.', 401);
  }

  const canViewDenise =
    permissions.includes('MARKING.VIEW') ||
    permissions.includes('ROLES.TEACHER') ||
    permissions.includes('ROLES.MENTOR') ||
    auth.resolvedAccess.isAdmin;
  if (!canViewDenise) {
    throw new HomeworkError('Tài khoản chưa có quyền xem bài nộp trên Denise.', 403);
  }

  // Verify class membership on LMS unless user is an admin
  if (!auth.resolvedAccess.isAdmin) {
    const lmsResp = await runWithTokenRetry((tok) =>
      callLmsApiWithOptions<{
        data?: {
          classesById: {
            id: string;
            teachers?: TeacherAssignment[];
            slots?: { index: number | null; teachers?: TeacherAssignment[] }[];
          } | null;
        };
      }>(
        {
          query: LMS_CLASS_ACCESS_QUERY,
          operationName: 'GetAttendanceClassById',
          variables: { id: classId },
        },
        `Bearer ${tok}`,
        { timeoutMs: 10_000 },
      ),
    );
    const cls = lmsResp.data?.classesById;
    const email = auth.sessionEmail.trim().toLowerCase();
    const isAssigned = (assignments: TeacherAssignment[] | undefined) =>
      assignments?.some(
        (row) => row.isActive !== false && row.teacher?.email?.trim().toLowerCase() === email,
      );
    const assignedToClass =
      cls?.id === classId &&
      (isAssigned(cls.teachers) || (cls.slots ?? []).some((slot) => isAssigned(slot.teachers)));
    if (!assignedToClass) {
      throw new HomeworkError('Bạn chưa được phân công giảng dạy lớp này.', 403);
    }
  }

  const canMark =
    permissions.includes('MARKING.SUBMIT') || permissions.includes('MARKING.EDIT_SCORE');

  return {
    ok: true as const,
    classId,
    token,
    refreshed,
    deniseUserId: profile.id,
    canMark,
    email: auth.sessionEmail.trim().toLowerCase(),
  };
}

function fail(error: unknown) {
  if (error instanceof HomeworkError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  if (error instanceof LmsAuthenticationError) {
    return NextResponse.json(
      { error: 'Phiên LMS đã hết hạn. Vui lòng đăng nhập lại.' },
      { status: 401, headers: noStore },
    );
  }
  console.error('[homework/teacher]', error instanceof Error ? error.message : 'Unexpected error');
  return NextResponse.json(
    { error: 'Tạm thời không thể kết nối dữ liệu chấm bài Denise.' },
    { status: 502, headers: noStore },
  );
}

function attachmentResponse(data: ReadableStream, fileName: string) {
  const encodedName = encodeURIComponent(fileName).replace(/['()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return new NextResponse(data, {
    headers: {
      ...noStore,
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodedName}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(request: NextRequest) {
  try {
    const scope = await resolveTeacherScope(request);
    if (!scope.ok) return scope.response;

    const scratchId = request.nextUrl.searchParams.get('scratchSubmission');
    if (scratchId) {
      const homework = await getDeniseClassHomeworkForTeacher(scope.token, scope.classId, scope.canMark);
      if (!homework.submissions.some((item) => item.id === scratchId && item.type === 'SCRATCH' && item.status !== 'IN_PROGRESS')) {
        throw new HomeworkError('Dự án Scratch không thuộc bài đã nộp của lớp này.', 404);
      }
      const path = await getDeniseScratchState(scope.token, scratchId);
      if (!path) throw new HomeworkError('Bài nộp chưa có dự án Scratch.', 404);
      const data = await downloadDeniseScratchProject(path, request.signal);
      return applyTeacherCookies(attachmentResponse(data, attachmentDisplayName(path)), scope.refreshed);
    }

    const fileKey = request.nextUrl.searchParams.get('fileKey')?.trim() || '';
    if (fileKey) {
      if (!isValidAttachmentKey(fileKey)) {
        throw new HomeworkError('Đường dẫn tệp bài nộp không hợp lệ.', 400);
      }
      // Verify fileKey belongs to a submission in this class on Denise
      const homework = await getDeniseClassHomeworkForTeacher(
        scope.token,
        scope.classId,
        scope.canMark,
      );
      const allowed = homework.submissions.some((sub) =>
        sub.attachments.some((att) => att.key === fileKey),
      );
      if (!allowed) {
        throw new HomeworkError('Tệp không thuộc bài nộp của lớp này.', 404);
      }
      const url = await mindxS3PresignedDownloadUrl(fileKey);
      const fileName = attachmentDisplayName(fileKey);
      if (request.nextUrl.searchParams.get('download') === '1') {
        const data = await downloadMindxPracticeFile(url, request.signal);
        return applyTeacherCookies(attachmentResponse(data, fileName), scope.refreshed);
      }
      if (request.nextUrl.searchParams.get('redirect') === '1') {
        return applyTeacherCookies(NextResponse.redirect(url, { headers: noStore }), scope.refreshed);
      }
      return applyTeacherCookies(
        NextResponse.json({ url, name: fileName }, { headers: noStore }),
        scope.refreshed,
      );
    }

    const homework = await getDeniseClassHomeworkForTeacher(
      scope.token,
      scope.classId,
      scope.canMark,
    );
    return applyTeacherCookies(NextResponse.json(homework, { headers: noStore }), scope.refreshed);
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  const denied = requireSameOriginMutation(request);
  if (denied) return denied;

  try {
    const scope = await resolveTeacherScope(request);
    if (!scope.ok) return scope.response;
    if (!scope.canMark) {
      throw new HomeworkError('Tài khoản của bạn chưa có quyền chấm bài trên Denise.', 403);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action === 'redo' ? 'redo' : 'mark';
    const submissionId = typeof body?.id === 'string' ? body.id.trim() : '';
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    if (!submissionId || !/^[a-f\d]{24}$/i.test(submissionId)) {
      throw new HomeworkError('Mã bài nộp Denise không hợp lệ.', 400);
    }
    if (note.length > 5000) {
      throw new HomeworkError('Nhận xét tối đa 5.000 ký tự.', 400);
    }

    // Confirm submission belongs to this class on Denise
    const homework = await getDeniseClassHomeworkForTeacher(
      scope.token,
      scope.classId,
      scope.canMark,
    );
    const target = homework.submissions.find((sub) => sub.id === submissionId);
    if (!target) {
      throw new HomeworkError('Bài nộp không thuộc lớp này.', 404);
    }
    if (target.type === 'QUIZ' || target.category === 'QUIZ') {
      throw new HomeworkError('Phần trắc nghiệm được Denise chấm tự động.', 400);
    }

    if (action === 'redo') {
      if (!plainTextFromHtml(note)) {
        throw new HomeworkError('Vui lòng nhập lý do / nhận xét khi yêu cầu học viên làm lại.', 400);
      }
      const updated = await requestRedoDeniseSubmission(scope.token, { id: submissionId, note });
      return applyTeacherCookies(
        NextResponse.json({ submission: updated }, { headers: noStore }),
        scope.refreshed,
      );
    }

    const score = body?.score;
    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) {
      throw new HomeworkError('Điểm thực hành trên Denise phải từ 0 đến 100.', 400);
    }
    const roundedScore = Math.round(score * 100) / 100;

    const updated = await markDeniseSubmission(scope.token, {
      id: submissionId,
      score: roundedScore,
      note,
      markedBy: scope.deniseUserId,
    });

    if (updated?.id !== submissionId || updated.status !== 'MARKED' ||
        updated.score == null || Number(updated.score) !== roundedScore) {
      throw new HomeworkError('Denise chưa xác nhận điểm vừa lưu. Hãy làm mới bài nộp để kiểm tra.', 502);
    }

    return applyTeacherCookies(
      NextResponse.json({ submission: updated }, { headers: noStore }),
      scope.refreshed,
    );
  } catch (error) {
    return fail(error);
  }
}
