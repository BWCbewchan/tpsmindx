import { NextRequest, NextResponse } from 'next/server';
import { requireSameOriginMutation } from '@/lib/api-security';
import { getDeniseStudent, HomeworkError } from '@/lib/denise-homework';
import { clearHomeworkStudent, setHomeworkStudent } from '@/lib/homework-student-session';
import { clientIpFromRequest, rateLimitOr429Async } from '@/lib/rate-limit-memory';

const STUDENT_DOMAIN_SUFFIXES = ['@mindx.edu.vn', '@mindx.net.vn', '@mindx.com.vn'];

export async function POST(request: NextRequest) {
  const denied = requireSameOriginMutation(request);
  if (denied) return denied;

  const limited = await rateLimitOr429Async(
    `homework-login:${clientIpFromRequest(request) ?? 'unknown'}`,
    15,
    60_000,
  );
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const rawIdentifier =
    typeof body?.email === 'string'
      ? body.email.trim()
      : typeof body?.username === 'string'
        ? body.username.trim()
        : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!rawIdentifier || rawIdentifier.length > 254 || !password || password.length > 1024) {
    return NextResponse.json(
      { error: 'Vui lòng nhập email / mã học viên MindX và mật khẩu.' },
      { status: 400 },
    );
  }

  const key = (process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '').trim();
  if (!key) {
    return NextResponse.json({ error: 'TPS chưa cấu hình đăng nhập MindX.' }, { status: 503 });
  }

  const candidateEmails = rawIdentifier.includes('@')
    ? [rawIdentifier.toLowerCase()]
    : STUDENT_DOMAIN_SUFFIXES.map((suffix) => `${rawIdentifier.toLowerCase()}${suffix}`);

  try {
    const authUrl = new URL('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword');
    authUrl.searchParams.set('key', key);

    let identity: {
      localId?: string;
      idToken?: string;
      refreshToken?: string;
      expiresIn?: string | number;
      email?: string;
    } | null = null;
    let lastStatus = 401;

    for (const email of candidateEmails) {
      const auth = await fetch(authUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          email,
          password,
          returnSecureToken: true,
          clientType: 'CLIENT_TYPE_WEB',
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (auth.ok) {
        identity = await auth.json();
        break;
      }

      lastStatus = auth.status;
      if (auth.status >= 500 || auth.status === 429) break;
      const errBody = (await auth.json().catch(() => null)) as { error?: { message?: string } } | null;
      const errCode = errBody?.error?.message || '';
      // If password was wrong for this existing email, don't keep trying other domains.
      if (errCode.includes('INVALID_PASSWORD') || errCode.includes('USER_DISABLED')) {
        break;
      }
    }

    if (!identity) {
      const unavailable = lastStatus >= 500;
      return NextResponse.json(
        {
          error: unavailable
            ? 'MindX chưa phản hồi. Vui lòng thử lại.'
            : 'Email / mã học viên hoặc mật khẩu MindX không đúng.',
        },
        { status: unavailable ? 502 : lastStatus === 429 ? 429 : 401 },
      );
    }

    if (typeof identity.localId !== 'string' || typeof identity.idToken !== 'string') {
      return NextResponse.json(
        { error: 'MindX chưa trả được thông tin tài khoản.' },
        { status: 502 },
      );
    }

    const profile = await getDeniseStudent(identity.idToken, identity.localId);
    if (!profile) {
      return NextResponse.json(
        { error: 'Tài khoản này chưa có quyền học viên trên Denise.' },
        { status: 403 },
      );
    }

    const resolvedEmail = profile.email || identity.email || candidateEmails[0];
    const response = NextResponse.json({
      success: true,
      student: {
        id: profile.id,
        name: profile.displayName?.trim() || resolvedEmail.split('@')[0],
        email: resolvedEmail,
      },
    });
    await setHomeworkStudent(
      response,
      {
        id: profile.id,
        name: profile.displayName?.trim() || resolvedEmail.split('@')[0],
        email: resolvedEmail,
      },
      identity.idToken,
      Number(identity.expiresIn),
      typeof identity.refreshToken === 'string' ? identity.refreshToken : undefined,
    );
    return response;
  } catch (error) {
    if (error instanceof HomeworkError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: 'Tạm thời không thể đăng nhập học viên.' },
      { status: 502 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const denied = requireSameOriginMutation(request);
  if (denied) return denied;
  const response = NextResponse.json({ success: true });
  clearHomeworkStudent(response);
  return response;
}
