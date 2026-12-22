'use client';

import { InstallTpsApp } from '@/components/notifications/InstallTpsApp';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff, GraduationCap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

const SAVED_STUDENT_ACCOUNT_KEY = 'tps_student_saved_account';

export default function StudentLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SAVED_STUDENT_ACCOUNT_KEY);
      if (saved) {
        setIdentifier(saved);
        setRememberAccount(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setError('Vui lòng nhập email / mã học viên và mật khẩu.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/homework/student/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, password }),
      });
      const result = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(result?.error || 'Chưa đăng nhập được. Vui lòng kiểm tra lại tài khoản.');
      }

      try {
        if (rememberAccount) {
          localStorage.setItem(SAVED_STUDENT_ACCOUNT_KEY, trimmed);
        } else {
          localStorage.removeItem(SAVED_STUDENT_ACCOUNT_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      const isStudentHost =
        typeof window !== 'undefined' && window.location.hostname.toLowerCase().startsWith('student.');
      router.replace(isStudentHost ? '/' : '/hoc-vien');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa đăng nhập được.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="box-border h-dvh w-full overflow-x-hidden overflow-y-auto bg-white p-0 sm:min-h-screen sm:p-4 flex items-stretch sm:items-center sm:justify-center">
      <div className="bg-white flex min-h-full w-full overflow-visible sm:max-w-4xl sm:overflow-hidden sm:rounded-xl sm:shadow-2xl md:h-135 md:min-h-0">
        {/* Left side: Brand banner matching TPS login */}
        <div className="hidden md:flex flex-col justify-between items-start bg-linear-to-br from-[#800000] to-[#E31F26] w-1/3 h-full p-8 text-white">
          <div>
            <img src="/logo_white.svg" alt="MindX Technology School" className="h-20 mb-8" />
            <h2 className="text-2xl font-bold mb-4 leading-tight">
              Student
              <br />
              Portal System (TPS)
            </h2>
            <p className="text-sm opacity-90 mb-8 leading-relaxed">
              Cổng làm bài tập về nhà dành cho học viên MindX — ôn tập trắc nghiệm tự chấm điểm,
              nộp bài thực hành và đồng bộ trực tiếp với hệ thống Denise.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs opacity-80">
            <span>MindX Student Portal</span>
          </div>
        </div>

        {/* Right side: Student login form */}
        <div className="flex-1 flex flex-col justify-center px-4 sm:px-8 md:px-12 py-6">
          <div className="flex flex-col gap-3 mb-2">
            <div className="flex justify-center md:hidden">
              <img src="/logo.svg" alt="MindX logo" className="h-14 w-auto" />
            </div>
            <h1 className="hidden md:block text-xl font-bold text-center text-[#800000]">
              MindX Technology School
            </h1>
            <div className="text-lg font-semibold text-gray-900 text-center mt-1">
              Chào mừng em đến với TPS Học viên
            </div>
            <div className="flex justify-center my-1">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#800000] px-4 py-1.5 text-sm font-semibold text-white shadow-xs">
                <GraduationCap className="h-4 w-4" />
                Học viên MindX
              </span>
            </div>
            <div className="text-sm text-gray-500 text-center mb-2">
              Đăng nhập bằng tài khoản{' '}
              <a
                href="https://denise.mindx.edu.vn/"
                target="_blank"
                rel="noreferrer"
                className="text-[#a1001f] font-medium hover:underline transition-colors"
              >
                https://denise.mindx.edu.vn/
              </a>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded text-sm mb-3 animate-shake"
            >
              {error}
            </div>
          )}

          <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
            <div className="relative group">
              <label
                htmlFor="student-identifier"
                className="block text-xs font-semibold mb-1 text-gray-700 transition-colors group-focus-within:text-[#800000]"
              >
                Email / Mã học viên MindX
              </label>
              <input
                id="student-identifier"
                type="text"
                name="username"
                autoComplete="username"
                placeholder="VD: 23008596@mindx.edu.vn hoặc 23008596"
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-[#a1001f] focus:ring-2 focus:ring-[#a1001f]/20 transition-all duration-300 hover:border-gray-400 disabled:bg-gray-50 disabled:cursor-not-allowed"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (error) setError('');
                }}
                required
                disabled={busy}
              />
            </div>

            <div className="relative group">
              <label
                htmlFor="student-password"
                className="block text-xs font-semibold mb-1 text-gray-700 transition-colors group-focus-within:text-[#800000]"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  id="student-password"
                  type={visible ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  placeholder="**********"
                  className="w-full border border-gray-300 rounded px-3 py-2 pr-10 text-sm text-gray-900 focus:outline-none focus:border-[#a1001f] focus:ring-2 focus:ring-[#a1001f]/20 transition-all duration-300 hover:border-gray-400 disabled:bg-gray-50 disabled:cursor-not-allowed"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  required
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setVisible((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-700"
                  disabled={busy}
                  aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-gray-600 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={rememberAccount}
                onChange={(e) => setRememberAccount(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-[#800000] focus:ring-[#800000]/30"
                disabled={busy}
              />
              Lưu tài khoản
            </label>

            <Button
              type="submit"
              variant="default"
              className="w-full bg-[#800000] hover:bg-[#c1122f] text-white mt-2 shadow-md hover:shadow-lg"
              disabled={busy}
              loading={busy}
            >
              {busy ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </Button>
          </form>

          <div className="mt-3 border-t border-gray-100 pt-2">
            <InstallTpsApp compact hideWhenInstalled />
          </div>
        </div>
      </div>
    </div>
  );
}
