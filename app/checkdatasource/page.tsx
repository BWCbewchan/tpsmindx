"use client";
import { importTeacherScores } from "@/lib/import-linked-teacher-scores";

import AppLayout from "@/components/AppLayout";
import { getSafeNextFromBrowser } from "@/lib/auth-redirect";
import { useAuth } from "@/lib/auth-context";
import { authHeaders } from "@/lib/auth-headers";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
function CheckDataSourceContent() {
  const { user, logout, token, updateUser } = useAuth();
  const router = useRouter();
  const [issue, setIssue] = useState("");
  const redirectedSession = useRef<{ email: string; token: typeof token } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);

  const [loading, setLoading] = useState(true);
  const resolveRequestedDestination = useCallback((fallbackPath: string) => {
    if (typeof window === "undefined") return fallbackPath;
    return getSafeNextFromBrowser(window.location) || fallbackPath;
  }, []);

  const userEmail = useMemo(() => (user?.email || "").trim().toLowerCase(), [user?.email]);
  useEffect(() => {
    if (!user) return;
    if (user.role !== "teacher") {
      const fallbackPath =
        user.isAdmin || ["super_admin", "admin", "manager"].includes(user.role)
          ? "/admin/dashboard"
          : "/user/truyenthong";
      router.replace(resolveRequestedDestination(fallbackPath));
      return;
    }

    if (redirectedSession.current?.email === userEmail && redirectedSession.current.token === token) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let cancelled = false;
    const deadline = window.setTimeout(() => controller.abort(), 45000);
    const fetchTeacherByEmail = async () => {
      setLoading(true);
      setLoadError(false);
      setIssue("");
      try {
        const response = await fetch("/api/checkdatasource/confirm", {
          method: "POST", headers: authHeaders(token), signal,
        });
        const result = await response.json();
        signal.throwIfAborted();
        if (response.status === 409 && result.error) {
          setIssue(result.error);
          return;
        }
        if (!response.ok || !result.success) throw new Error("Profile unavailable");
        if (result.importedCode) importTeacherScores(result.importedCode, token);
        redirectedSession.current = { email: userEmail, token };
        updateUser({ ...user, teacherSync: { foundInDatabase: !result.awaitingProfile, awaitingProfile: result.awaitingProfile === true, dbUnavailable: false } }, token || "");
        router.replace(resolveRequestedDestination("/user/truyenthong"));
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        window.clearTimeout(deadline);
        if (!cancelled) setLoading(false);
      }
    };

    void fetchTeacherByEmail();
    return () => {
      cancelled = true;
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [
    user,
    router,
    attempt,
    userEmail,
    token,
    updateUser,
    resolveRequestedDestination,
  ]);

  const backToLogin = useCallback(() => {
    logout();
    router.replace("/login");
  }, [logout, router]);

  return (
    <div className="flex min-h-[100svh] items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
        <header className="flex shrink-0 flex-col gap-3 border-b border-gray-200 pb-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:pb-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <img src="/logo.svg" alt="MindX" className="h-8 w-auto shrink-0 sm:h-9" />
            <div className="min-w-0 leading-tight">
              <p className="text-sm font-bold text-[#a1001f]">TPS</p>
              <p className="truncate text-xs text-gray-600 sm:whitespace-normal">Teaching Portal System</p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={backToLogin}
              className="w-full touch-manipulation rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto sm:py-2 sm:text-xs"
            >
              Quay về đăng nhập
            </button>

          </div>
        </header>

        <section className="pt-5" aria-label="Dữ liệu nguồn">
          <h1 className="mb-2 font-semibold">Liên kết hồ sơ giáo viên</h1>
          <p role="status">{loading ? "Đang kiểm tra hồ sơ…" : loadError ? "Chưa kết nối được nguồn hồ sơ. Vui lòng thử lại." : issue}</p>
          {!loading && <button type="button" onClick={() => setAttempt(n => n + 1)} className="mt-3 font-semibold underline">Kiểm tra lại</button>}
        </section>
      </div>
    </div>
  );
}

export default function CheckDataSourcePage() {
  return (
    <AppLayout requireAuth={true} requireAdmin={false} redirectPath="/login">
      <CheckDataSourceContent />
    </AppLayout>
  );
}
