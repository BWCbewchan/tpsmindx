import { requireBearerSession } from '@/lib/datasource-api-auth';
import { withApiProtection } from '@/lib/api-protection';
import pool from '@/lib/db';
import {
  buildGenName,
  formatGenDisplayLabel,
  getGenDedupeKey,
  parseGenName,
  type GenType,
} from '@/lib/hr-gen-utils';
import { NextRequest, NextResponse } from 'next/server';

const HR_PERMISSION_ROUTE = '/admin/hr-candidates';

function normalizeValue(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.trim();
}

function normalizeEmail(input: unknown): string {
  return normalizeValue(input).toLowerCase();
}

async function validateHrOrSuperAdmin(
  requestEmail: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const userResult = await pool.query(
    `SELECT id, role, is_active
     FROM app_users
     WHERE email = $1
     LIMIT 1`,
    [requestEmail],
  );

  if (userResult.rows.length === 0 || !userResult.rows[0].is_active) {
    return { ok: false, status: 403, message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.' };
  }

  const user = userResult.rows[0] as { id: number; role: string };
  const primaryRole = normalizeValue(user.role).toLowerCase();
  if (primaryRole === 'super_admin' || primaryRole === 'hr') {
    return { ok: true, status: 200 };
  }

  const rolesResult = await pool.query(
    `SELECT role_code
     FROM user_roles
     WHERE user_id = $1`,
    [user.id],
  );

  const hasAllowedRole = rolesResult.rows.some((row: { role_code: string }) => {
    const roleCode = normalizeValue(row.role_code).toUpperCase();
    return roleCode === 'HR' || roleCode === 'SUPER_ADMIN';
  });

  if (!hasAllowedRole) {
    return {
      ok: false,
      status: 403,
      message: 'Chỉ role HR và super_admin mới được xóa GEN/Tỉnh.',
    };
  }

  return { ok: true, status: 200 };
}

async function validateHrAccess(requestEmail: string): Promise<{ ok: boolean; status: number; message?: string }> {
  const userResult = await pool.query(
    `SELECT id, role, is_active
     FROM app_users
     WHERE email = $1
     LIMIT 1`,
    [requestEmail]
  );

  if (userResult.rows.length === 0 || !userResult.rows[0].is_active) {
    return { ok: false, status: 403, message: 'Tai khoan khong ton tai hoac da bi vo hieu hoa.' };
  }

  const user = userResult.rows[0] as { id: number; role: string };
  if (user.role === 'super_admin') {
    return { ok: true, status: 200 };
  }

  const rolesResult = await pool.query(
    `SELECT role_code
     FROM user_roles
     WHERE user_id = $1`,
    [user.id]
  );

  const hasTrainingInputRole = rolesResult.rows.some((row: { role_code: string }) => {
    const roleCode = normalizeValue(row.role_code).toUpperCase();
    return roleCode === 'HR' || roleCode === 'TE' || roleCode === 'TF';
  });

  if (hasTrainingInputRole) {
    return { ok: true, status: 200 };
  }

  const permissionResult = await pool.query(
    `SELECT route_path FROM app_permissions WHERE user_id = $1 AND can_access = true
     UNION
     SELECT rp.route_path
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_code = ur.role_code
     WHERE ur.user_id = $1`,
    [user.id]
  );

  const permissions = permissionResult.rows.map((row: { route_path: string }) => row.route_path);
  const hasAccess = permissions.some(
    (routePath) =>
      routePath === HR_PERMISSION_ROUTE ||
      HR_PERMISSION_ROUTE.startsWith(`${routePath}/`) ||
      routePath.startsWith(`${HR_PERMISSION_ROUTE}/`)
  );

  if (!hasAccess) {
    return { ok: false, status: 403, message: 'Ban khong co quyen truy cap module HR.' };
  }

  return { ok: true, status: 200 };
}

const handleGet = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const requestEmail = auth.sessionEmail;

    const access = await validateHrAccess(requestEmail);
    if (!access.ok) {
      return NextResponse.json({ error: access.message || 'Khong co quyen truy cap.' }, { status: access.status });
    }

    const catalogResult = await pool.query(
      `SELECT
         g.id,
         g.gen_name,
         COALESCE(c_counts.candidate_count, 0)::int AS candidate_count,
         COALESCE(s_counts.session_count, 0)::int AS session_count
       FROM hr_gen_catalog g
       LEFT JOIN (
         SELECT gen_id, COUNT(*)::int AS candidate_count
         FROM hr_candidates
         WHERE is_deleted = false AND gen_id IS NOT NULL
         GROUP BY gen_id
       ) c_counts ON c_counts.gen_id = g.id
       LEFT JOIN (
         SELECT gen_id, COUNT(*)::int AS session_count
         FROM hr_training_sessions
         GROUP BY gen_id
       ) s_counts ON s_counts.gen_id = g.id
       WHERE g.is_active = true
       ORDER BY g.gen_name ASC`
    );

    return NextResponse.json({
      success: true,
      gens: catalogResult.rows.map((row: { id: number; gen_name: string }) => row.gen_name),
      catalog: catalogResult.rows as Array<{
        id: number;
        gen_name: string;
        candidate_count: number;
        session_count: number;
      }>,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Loi khong xac dinh';
    return NextResponse.json({ error: message }, { status: 500 });
  }
};

const handlePost = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const requestEmail = auth.sessionEmail;

    const access = await validateHrAccess(requestEmail);
    if (!access.ok) {
      return NextResponse.json({ error: access.message || 'Không có quyền truy cập.' }, { status: access.status });
    }

    let canonicalGenName = '';
    if (body.genType !== undefined || body.genNumber !== undefined) {
      const rawType = normalizeValue(body.genType).toUpperCase();
      if (!['GEN', 'HCM', 'HN', 'TINH'].includes(rawType)) {
        return NextResponse.json({ error: 'Khu vực GEN không hợp lệ.' }, { status: 400 });
      }
      const built = buildGenName(rawType as GenType, body.genNumber);
      if (!built) {
        return NextResponse.json(
          { error: 'Số GEN/Tỉnh phải là số nguyên dương hợp lệ.' },
          { status: 400 },
        );
      }
      canonicalGenName = built;
    } else {
      const rawGenName = normalizeValue(body.genName);
      if (!rawGenName) {
        return NextResponse.json({ error: 'Tên GEN/Tỉnh là bắt buộc.' }, { status: 400 });
      }
      const parsed = parseGenName(rawGenName);
      canonicalGenName = parsed.canonicalName;
    }

    if (canonicalGenName.length > 100) {
      return NextResponse.json({ error: 'Tên GEN/Tỉnh quá dài.' }, { status: 400 });
    }

    const targetDedupeKey = getGenDedupeKey(canonicalGenName);
    const existingRes = await pool.query(
      `SELECT id, gen_name, is_active FROM hr_gen_catalog ORDER BY is_active DESC, id ASC`,
    );

    const activeDuplicate = existingRes.rows.find(
      (row: { id: number; gen_name: string; is_active: boolean }) =>
        row.is_active && getGenDedupeKey(row.gen_name) === targetDedupeKey,
    );

    if (activeDuplicate) {
      return NextResponse.json(
        {
          error: `${formatGenDisplayLabel(activeDuplicate.gen_name)} đã tồn tại. Vui lòng chọn loại hoặc số khác.`,
        },
        { status: 409 },
      );
    }

    const inactiveMatch = existingRes.rows.find(
      (row: { id: number; gen_name: string; is_active: boolean }) =>
        !row.is_active && getGenDedupeKey(row.gen_name) === targetDedupeKey,
    );

    let result;
    if (inactiveMatch) {
      result = await pool.query(
        `UPDATE hr_gen_catalog
         SET gen_name = $1,
             is_active = true,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING id, gen_name`,
        [canonicalGenName, inactiveMatch.id],
      );
    } else {
      result = await pool.query(
        `INSERT INTO hr_gen_catalog (gen_name, source, created_by_email, is_active)
         VALUES ($1, 'manual', $2, true)
         RETURNING id, gen_name`,
        [canonicalGenName, requestEmail],
      );
    }

    return NextResponse.json({
      success: true,
      id: result.rows[0]?.id,
      gen: result.rows[0]?.gen_name || canonicalGenName,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Lỗi không xác định';
    return NextResponse.json({ error: message }, { status: 500 });
  }
};

const handleDelete = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const access = await validateHrOrSuperAdmin(auth.sessionEmail);
    if (!access.ok) {
      return NextResponse.json(
        { error: access.message || 'Không có quyền xóa GEN/Tỉnh.' },
        { status: access.status },
      );
    }

    const idParam = request.nextUrl.searchParams.get('id');
    let genId = Number(idParam);
    if (!Number.isInteger(genId) || genId <= 0) {
      const body = await request.json().catch(() => ({}));
      genId = Number(body?.id);
    }

    if (!Number.isInteger(genId) || genId <= 0) {
      return NextResponse.json({ error: 'id GEN/Tỉnh là bắt buộc.' }, { status: 400 });
    }

    const genRes = await pool.query(
      `SELECT id, gen_name FROM hr_gen_catalog WHERE id = $1 AND is_active = true LIMIT 1`,
      [genId],
    );

    if (genRes.rowCount === 0) {
      return NextResponse.json({ error: 'GEN/Tỉnh không tồn tại hoặc đã bị xóa.' }, { status: 404 });
    }

    const genName = genRes.rows[0].gen_name as string;
    const displayLabel = formatGenDisplayLabel(genName);

    const [candidateCountRes, sessionCountRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM hr_candidates
         WHERE is_deleted = false AND (gen_id = $1 OR current_gen_id = $1)`,
        [genId],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM hr_training_sessions
         WHERE gen_id = $1`,
        [genId],
      ),
    ]);

    const candidateCount = Number(candidateCountRes.rows[0]?.cnt ?? 0);
    const sessionCount = Number(sessionCountRes.rows[0]?.cnt ?? 0);

    if (candidateCount > 0 || sessionCount > 0) {
      const reasons: string[] = [];
      if (candidateCount > 0) reasons.push(`${candidateCount} ứng viên`);
      if (sessionCount > 0) reasons.push(`${sessionCount} buổi lịch training`);
      return NextResponse.json(
        {
          error: `Không thể xóa ${displayLabel} vì đang có ${reasons.join(' và ')}. Vui lòng chuyển ứng viên / xóa lịch training trước.`,
          candidateCount,
          sessionCount,
        },
        { status: 409 },
      );
    }

    await pool.query(
      `UPDATE hr_gen_catalog
       SET is_active = false,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [genId],
    );

    return NextResponse.json({
      success: true,
      deletedId: genId,
      deletedName: displayLabel,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Lỗi không xác định';
    return NextResponse.json({ error: message }, { status: 500 });
  }
};

export const GET = withApiProtection(handleGet);
export const POST = withApiProtection(handlePost);
export const DELETE = withApiProtection(handleDelete);
