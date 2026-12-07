import { resolveAppUserAccessForEmail } from '@/lib/app-user-access';
import { requireBearerSession } from '@/lib/datasource-api-auth';
import { linkTeacherProfile } from '@/lib/link-teacher-profile';
import { NextRequest, NextResponse } from 'next/server';

function isCandidateSessionEmail(email: string) {
  return /^candidate-\d+@candidate\.local$/i.test(email.trim());
}

/** Trả về thông tin user theo Bearer (không tin email từ query/body). */
export async function GET(request: NextRequest) {
  try {
    console.log('[auth/me] request start', request.nextUrl.pathname)

    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    if (isCandidateSessionEmail(auth.sessionEmail)) {
      return NextResponse.json(
        { success: false, error: 'Phiên ứng viên dùng endpoint candidate-auth.' },
        { status: 401 },
      );
    }

    const access = await resolveAppUserAccessForEmail(auth.sessionEmail);
    if (access.unavailable) {
      return NextResponse.json(
        { success: false, error: 'Tạm thời không thể tải quyền tài khoản.' },
        { status: 503 },
      );
    }
    const teacherSync =
      access.role === 'teacher' && !access.isAdmin
        ? await linkTeacherProfile(auth.sessionEmail, false)
        : undefined;
    const assignedCenters = access.assignedCenters.map((center) => ({
      id: center.id,
      full_name: center.full_name,
      short_code: center.short_code,
      email: center.email,
    }));

    console.log(
      '[auth/me] resolved session',
      JSON.stringify(
        {
          email: auth.sessionEmail,
          role: access.role,
          isAdmin: access.isAdmin,
          isAppUser: access.isAppUser,
          centerCount: assignedCenters.length,
          assignedCenters,
        },
        null,
        2,
      ),
    );

    return NextResponse.json({
      success: true,
      email: auth.sessionEmail,
      isAdmin: access.isAdmin,
      isAppUser: access.isAppUser,
      role: access.role,
      permissions: access.permissions,
      userRoles: access.userRoles,
      assignedCenters,
      canReviewCheckCong: access.canReviewCheckCong,
      teacherSync: teacherSync
        ? {
            foundInDatabase: teacherSync.exists,
            awaitingProfile: teacherSync.awaitingProfile,
            dbUnavailable: teacherSync.dbUnavailable,
          }
        : undefined,
    });
  } catch (error: unknown) {
    console.error('auth/me error:', error);
    return NextResponse.json(
      { success: false, error: 'Không thể tải thông tin phiên' },
      { status: 500 },
    );
  }
}
