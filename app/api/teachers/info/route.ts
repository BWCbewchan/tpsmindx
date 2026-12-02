import { withApiProtection } from "@/lib/api-protection";
import { requireBearerOrSessionCookie } from "@/lib/datasource-api-auth";
import pool from "@/lib/db";
import { findTeacherRowByEmailOrCode } from "@/lib/teacher-profile-bundle";
import { teacherRowWorkEmail } from "@/lib/verify-bearer-session";
import { NextRequest, NextResponse } from "next/server";

/**
 * Legacy quoted columns duplicate snake_case fields from the same row (confirm route writes both).
 * Spreading onboarding_snapshot also duplicates sheet keys ("Full Name", …) vs DB columns — drop both.
 */
const LEGACY_QUOTED_KEYS_SUPERSEDED_BY_SNAKE_CASE = new Set([
  "Full name",
  "User name",
  "Work email",
  "Main centre",
  "Status",
  "Course Line",
]);

function mergeTeacherRow(row: Record<string, unknown>): Record<string, unknown> {
  const { onboarding_snapshot: removedSnapshot, ...rest } = row;
  void removedSnapshot;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) {
    if (LEGACY_QUOTED_KEYS_SUPERSEDED_BY_SNAKE_CASE.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export const GET = withApiProtection(async (request: NextRequest) => {
  try {
    const auth = await requireBearerOrSessionCookie(request);
    if (!auth.ok) return auth.response;

    const { sessionEmail, privileged } = auth;

    const code = String(request.nextUrl.searchParams.get("code") || "").trim();
    const emailParam = String(request.nextUrl.searchParams.get("email") || "")
      .trim()
      .toLowerCase();

    if (!code && !emailParam) {
      return NextResponse.json(
        { success: false, error: "Vui lòng truyền code hoặc email" },
        { status: 400 },
      );
    }

    let result;

    if (privileged) {
      const conditions: string[] = [];
      const params: string[] = [];

      if (code) {
        params.push(code);
        conditions.push(`LOWER(TRIM(code)) = LOWER(TRIM($${params.length}))`);
      }

      if (emailParam) {
        params.push(emailParam);
        conditions.push(`
        LOWER(TRIM(work_email)) = LOWER(TRIM($${params.length}))
        OR LOWER(TRIM("Work email")) = LOWER(TRIM($${params.length}))
        OR LOWER(TRIM(COALESCE(personal_email, ''))) = LOWER(TRIM($${params.length}))
        OR LOWER(TRIM(COALESCE(code, ''))) = LOWER(TRIM(SPLIT_PART($${params.length}, '@', 1)))
        OR LOWER(TRIM(COALESCE(user_name, ''))) = LOWER(TRIM(SPLIT_PART($${params.length}, '@', 1)))
        OR LOWER(TRIM(COALESCE("User name", ''))) = LOWER(TRIM(SPLIT_PART($${params.length}, '@', 1)))
      `);
      }

      result = await pool.query(
        `
        SELECT *
        FROM teachers
        WHERE ${conditions.join(" OR ")}
        LIMIT 1
      `,
        params,
      );
    } else if (code) {
      result = await pool.query(
        `
        SELECT *
        FROM teachers
        WHERE LOWER(TRIM(code)) = LOWER(TRIM($1))
        LIMIT 1
      `,
        [code],
      );

      if (result.rows.length > 0) {
        const row = result.rows[0] as Record<string, unknown>;
        const rowEmail = teacherRowWorkEmail(row);
        if (!rowEmail || rowEmail !== sessionEmail) {
          return NextResponse.json(
            { success: false, error: "Không có quyền xem thông tin giáo viên này" },
            { status: 403 },
          );
        }
      }
    } else {
      // Email param is the requested identity, but a regular user may only resolve
      // their own session email. The frontend can pass a cached/aliased email, so
      // reject a mismatch explicitly instead of silently querying another profile.
      if (emailParam && emailParam !== sessionEmail.trim().toLowerCase()) {
        return NextResponse.json(
          { success: false, error: "Chỉ được xem hồ sơ gắn với tài khoản đang đăng nhập" },
          { status: 403 },
        );
      }

      const lookupEmail = emailParam || sessionEmail.trim().toLowerCase();
      result = await pool.query(
        `
        SELECT *
        FROM teachers
        WHERE LOWER(TRIM(work_email)) = LOWER(TRIM($1))
           OR LOWER(TRIM("Work email")) = LOWER(TRIM($1))
           OR LOWER(TRIM(COALESCE(personal_email, ''))) = LOWER(TRIM($1))
           OR LOWER(TRIM(COALESCE(code, ''))) = LOWER(TRIM(SPLIT_PART($1, '@', 1)))
           OR LOWER(TRIM(COALESCE(user_name, ''))) = LOWER(TRIM(SPLIT_PART($1, '@', 1)))
           OR LOWER(TRIM(COALESCE("User name", ''))) = LOWER(TRIM(SPLIT_PART($1, '@', 1)))
        ORDER BY CASE
          WHEN LOWER(TRIM(work_email)) = LOWER(TRIM($1)) THEN 0
          WHEN LOWER(TRIM("Work email")) = LOWER(TRIM($1)) THEN 0
          WHEN LOWER(TRIM(COALESCE(personal_email, ''))) = LOWER(TRIM($1)) THEN 1
          ELSE 2
        END
        LIMIT 1
      `,
        [lookupEmail],
      );
    }

    let rawRow: Record<string, unknown> | null =
      (result.rows[0] as Record<string, unknown>) || null;

    if (!rawRow && !code) {
      rawRow = await findTeacherRowByEmailOrCode(pool, {
        email: emailParam || sessionEmail,
      });
    }

    if (!rawRow) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy giáo viên trong bảng teachers" },
        { status: 404 },
      );
    }

    const teacher = mergeTeacherRow(rawRow);

    return NextResponse.json({ success: true, teacher });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Không thể lấy thông tin giáo viên";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
});
