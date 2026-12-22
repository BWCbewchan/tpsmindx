import { jwtVerify, SignJWT } from 'jose';
import type { NextResponse } from 'next/server';
import { getJwtSecret } from '@/lib/jwt-secret';

export const STUDENT_HOMEWORK_SESSION = 'tps_homework_student';
export const STUDENT_HOMEWORK_TOKEN = 'tps_homework_mindx';
export const STUDENT_HOMEWORK_REFRESH = 'tps_homework_mindx_refresh';
const SESSION_AUDIENCE = 'tps-homework';

export type HomeworkStudent = { id: string; name: string; email?: string };
const secret = () => new TextEncoder().encode(getJwtSecret());

export async function verifyHomeworkStudent(value?: string): Promise<HomeworkStudent | null> {
  if (!value) return null;
  try {
    const { payload } = await jwtVerify(value, secret(), {
      audience: SESSION_AUDIENCE,
      algorithms: ['HS256'],
      requiredClaims: ['sub', 'exp'],
    });
    return payload.sub && typeof payload.name === 'string'
      ? {
          id: payload.sub,
          name: payload.name,
          email: typeof payload.email === 'string' ? payload.email : undefined,
        }
      : null;
  } catch {
    return null;
  }
}

export async function setHomeworkStudent(
  response: NextResponse,
  student: HomeworkStudent,
  providerToken: string,
  expiresIn: number,
  refreshToken?: string,
) {
  const tokenMaxAge = Math.max(60, Math.min(3600, expiresIn || 3600));
  // Keep TPS session alive for 7 days when refresh token is present so we can silently refresh Firebase ID token.
  const sessionMaxAge = refreshToken ? 60 * 60 * 24 * 7 : tokenMaxAge;
  const session = await new SignJWT({ name: student.name, email: student.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(SESSION_AUDIENCE)
    .setSubject(student.id)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + sessionMaxAge)
    .sign(secret());

  const base = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
  };
  response.cookies.set(STUDENT_HOMEWORK_SESSION, session, { ...base, path: '/', maxAge: sessionMaxAge });
  response.cookies.set(STUDENT_HOMEWORK_TOKEN, providerToken, {
    ...base,
    path: '/api/homework/student',
    maxAge: tokenMaxAge,
  });
  if (refreshToken) {
    response.cookies.set(STUDENT_HOMEWORK_REFRESH, refreshToken, {
      ...base,
      path: '/api/homework/student',
      maxAge: 60 * 60 * 24 * 30,
    });
  }
}

export function clearHomeworkStudent(response: NextResponse) {
  const cookie = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 0,
  };
  response.cookies.set(STUDENT_HOMEWORK_SESSION, '', { ...cookie, path: '/' });
  response.cookies.set(STUDENT_HOMEWORK_TOKEN, '', { ...cookie, path: '/api/homework/student' });
  response.cookies.set(STUDENT_HOMEWORK_REFRESH, '', { ...cookie, path: '/api/homework/student' });
}

export async function refreshFirebaseIdToken(refreshToken: string): Promise<{
  idToken: string;
  refreshToken: string;
  expiresIn: number;
} | null> {
  const key = (process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '').trim();
  if (!key || !refreshToken) return null;
  try {
    const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
    };
    if (!data.id_token) return null;
    return {
      idToken: data.id_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: Number(data.expires_in) || 3600,
    };
  } catch {
    return null;
  }
}
