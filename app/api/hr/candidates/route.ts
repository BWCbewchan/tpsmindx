import { requireBearerSession } from '@/lib/datasource-api-auth';
import { withApiProtection } from '@/lib/api-protection';
import { generateCandidateCode } from '@/lib/candidate-code';
import pool from '@/lib/db';
import { getGenDedupeKey, parseGenName } from '@/lib/hr-gen-utils';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HR_PERMISSION_ROUTE = '/admin/hr-candidates';
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 200;

const SOUTH_REGION_CODES = ['1', '3'];
const NORTH_REGION_CODES = ['2', '4', '5'];
const SOUTH_REGION_KEYWORDS = ['hcm', 'ho chi minh', 'hồ chí minh', 'tp hcm', 'tphcm', 'tinh nam', 'tỉnh nam', 'mien nam', 'miền nam'];
const NORTH_REGION_KEYWORDS = ['hn', 'ha noi', 'hà nội', 'hanoi', 'tinh bac', 'tỉnh bắc', 'tinh trung', 'tỉnh trung', 'mien bac', 'miền bắc'];
const DEFAULT_CANDIDATE_PASSWORD = 'MindX@2024';

function normalizeValue(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.trim();
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function normalizeRegionCode(value: string): '1' | '2' | '3' | '4' | '5' | null {
  const n = normalizeValue(value);
  if (['1', '2', '3', '4', '5'].includes(n)) return n as '1' | '2' | '3' | '4' | '5';
  return null;
}

function resolveRegionCodes(regionFilter: string): string[] | null {
  const n = normalizeValue(regionFilter).toLowerCase();
  if (!n || n === 'all') return null;
  if (n === 'south') return SOUTH_REGION_CODES;
  if (n === 'north') return NORTH_REGION_CODES;
  const single = normalizeRegionCode(n);
  return single ? [single] : null;
}

function resolveRegionKeywords(regionFilter: string): string[] | null {
  const n = normalizeValue(regionFilter).toLowerCase();
  if (n === 'south') return SOUTH_REGION_KEYWORDS;
  if (n === 'north') return NORTH_REGION_KEYWORDS;
  return null;
}

function parsePageParam(input: string | null, fallback: number) {
  if (!input) return fallback;
  const parsed = Number(input);
  return Number.isNaN(parsed) || parsed < 1 ? fallback : Math.floor(parsed);
}

function appendRegionConditions(
  conditions: string[],
  params: unknown[],
  startIndex: number,
  selectedRegionCodes: string[] | null,
  selectedRegionKeywords: string[] | null,
) {
  let idx = startIndex;
  if (selectedRegionCodes && selectedRegionCodes.length > 0) {
    const regionCodeParam = idx++;
    params.push(selectedRegionCodes);
    if (selectedRegionKeywords && selectedRegionKeywords.length > 0) {
      const keywordParam = idx++;
      params.push(selectedRegionKeywords.map((keyword) => `%${keyword}%`));
      conditions.push(`(
        c.region_code = ANY($${regionCodeParam}::text[])
        OR LEFT(COALESCE(c.candidate_code, ''), 1) = ANY($${regionCodeParam}::text[])
        OR lower(COALESCE(c.region_code, '')) ILIKE ANY($${keywordParam}::text[])
        OR lower(COALESCE(c.region_name, '')) ILIKE ANY($${keywordParam}::text[])
        OR lower(COALESCE(c.desired_campus, '')) ILIKE ANY($${keywordParam}::text[])
      )`);
    } else {
      conditions.push(`c.region_code = ANY($${regionCodeParam}::text[])`);
    }
  }
  return idx;
}

function getGenNumber(genName: string) {
  const parsed = Number((genName.match(/\d+/) || [])[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isStandardCandidateCode(code: string | null | undefined) {
  return typeof code === 'string' && /^\d{7}$/.test(code.trim());
}

async function validateHrOrSuperAdmin(
  requestEmail: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const userResult = await pool.query(
    `SELECT id, role, is_active FROM app_users WHERE email = $1 LIMIT 1`,
    [requestEmail],
  );
  if (userResult.rows.length === 0 || !userResult.rows[0].is_active) {
    return {
      ok: false,
      status: 403,
      message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.',
    };
  }
  const user = userResult.rows[0] as { id: number; role: string };
  const primaryRole = normalizeValue(user.role).toLowerCase();
  if (primaryRole === 'super_admin' || primaryRole === 'hr') {
    return { ok: true, status: 200 };
  }

  const rolesResult = await pool.query(
    `SELECT role_code FROM user_roles WHERE user_id = $1`,
    [user.id],
  );
  const hasAllowedRole = rolesResult.rows.some((r: { role_code: string }) => {
    const code = normalizeValue(r.role_code).toUpperCase();
    return code === 'HR' || code === 'SUPER_ADMIN';
  });

  if (!hasAllowedRole) {
    return {
      ok: false,
      status: 403,
      message: 'Chỉ role HR và super_admin mới được thực hiện thao tác này.',
    };
  }
  return { ok: true, status: 200 };
}

async function ensureCandidatePortalUser(candidateId: number, candidateCode: string) {
  const salt = await bcrypt.genSalt(10);
  const defaultPasswordHash = await bcrypt.hash(DEFAULT_CANDIDATE_PASSWORD, salt);
  const updateUserRes = await pool.query(
    `UPDATE hr_candidate_users
     SET username = $2, is_active = true
     WHERE candidate_id = $1`,
    [candidateId, candidateCode],
  );

  if (updateUserRes.rowCount === 0) {
    await pool.query(
      `INSERT INTO hr_candidate_users (candidate_id, username, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (username) DO NOTHING`,
      [candidateId, candidateCode, defaultPasswordHash],
    );
  }
}

async function validateHrAccess(requestEmail: string): Promise<{ ok: boolean; status: number; message?: string }> {
  const userResult = await pool.query(
    `SELECT id, role, is_active FROM app_users WHERE email = $1 LIMIT 1`,
    [requestEmail]
  );
  if (userResult.rows.length === 0 || !userResult.rows[0].is_active) {
    return { ok: false, status: 403, message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.' };
  }
  const user = userResult.rows[0] as { id: number; role: string };
  if (user.role === 'super_admin') return { ok: true, status: 200 };

  const permissionResult = await pool.query(
    `SELECT route_path FROM app_permissions WHERE user_id = $1 AND can_access = true
     UNION
     SELECT rp.route_path FROM user_roles ur JOIN role_permissions rp ON rp.role_code = ur.role_code WHERE ur.user_id = $1`,
    [user.id]
  );
  const permissions = permissionResult.rows.map((r: { route_path: string }) => r.route_path);
  const hasAccess = permissions.some(p => p === HR_PERMISSION_ROUTE || HR_PERMISSION_ROUTE.startsWith(`${p}/`));
  if (!hasAccess) return { ok: false, status: 403, message: 'Bạn không có quyền truy cập module HR.' };
  return { ok: true, status: 200 };
}

// ─── GET: Danh sách ứng viên từ database ─────────────────────────────────────
const handleGet = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const access = await validateHrAccess(auth.sessionEmail);
    if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

    const sp = request.nextUrl.searchParams;
    const statusFilter = normalizeValue(sp.get('status')) || 'all';
    const search = normalizeValue(sp.get('search'));
    const genFilter = normalizeValue(sp.get('gen'));
    const genSort = normalizeValue(sp.get('genSort')).toLowerCase();
    const regionFilter = normalizeValue(sp.get('region'));
    const page = parsePageParam(sp.get('page'), 1);
    const pageSize = Math.min(parsePageParam(sp.get('pageSize'), DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);

    const selectedRegionCodes = resolveRegionCodes(regionFilter);
    const selectedRegionKeywords = resolveRegionKeywords(regionFilter);

    // Build WHERE conditions for table rows. These include all active filters.
    const conditions: string[] = ['c.is_deleted = false'];
    const params: unknown[] = [];
    let idx = 1;

    // Status filter
    if (statusFilter === 'assigned') {
      conditions.push(`c.gen_id IS NOT NULL`);
    } else if (statusFilter === 'unassigned') {
      conditions.push(`c.gen_id IS NULL`);
    }
    // 'missing-sheet-gen' và 'manual-assigned' không còn ý nghĩa với DB — bỏ qua

    // Gen filter
    if (genFilter && genFilter !== 'all' && genFilter !== '__unassigned__') {
      conditions.push(`g.gen_name = $${idx++}`);
      params.push(genFilter);
    } else if (genFilter === '__unassigned__') {
      conditions.push(`c.gen_id IS NULL`);
    }

    // Region filter
    idx = appendRegionConditions(conditions, params, idx, selectedRegionCodes, selectedRegionKeywords);

    // Search
    if (search) {
      const q = `%${search}%`;
      conditions.push(`(c.full_name ILIKE $${idx} OR c.email ILIKE $${idx} OR c.phone ILIKE $${idx} OR c.candidate_code ILIKE $${idx})`);
      params.push(q); idx++;
    }

    const where = conditions.join(' AND ');
    const summaryConditions: string[] = ['c.is_deleted = false'];
    const summaryParams: unknown[] = [];
    appendRegionConditions(summaryConditions, summaryParams, 1, selectedRegionCodes, selectedRegionKeywords);
    const summaryWhere = summaryConditions.join(' AND ');
    const orderBy =
      genSort === 'asc' || genSort === 'desc'
        ? `CASE WHEN g.gen_name IS NULL THEN 1 ELSE 0 END ASC,
           NULLIF(regexp_replace(g.gen_name, '\\D', '', 'g'), '')::integer ${genSort.toUpperCase()},
           g.gen_name ${genSort.toUpperCase()},
           c.created_at DESC`
        : 'c.created_at DESC';

    const [rowsResult, countResult, summaryResult, genSummaryResult, gensResult] = await Promise.all([
      pool.query(
        `SELECT c.id, c.full_name, c.email, c.phone, c.region_code, c.desired_campus,
                c.work_block, c.subject_code, c.pedagogy_certificate_url, c.gen_id, c.candidate_code, c.status, c.source,
                c.created_by_email, c.updated_by_email, c.created_at, c.updated_at,
                g.gen_name
         FROM hr_candidates c
         LEFT JOIN hr_gen_catalog g ON g.id = c.gen_id
         WHERE ${where}
         ORDER BY ${orderBy}
         LIMIT $${idx} OFFSET $${idx + 1}`,
        [...params, pageSize, (page - 1) * pageSize]
      ),
      pool.query(
        `SELECT COUNT(*) FROM hr_candidates c LEFT JOIN hr_gen_catalog g ON g.id = c.gen_id WHERE ${where}`,
        params
      ),
      pool.query(
        `SELECT
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE c.gen_id IS NOT NULL) AS assigned,
           COUNT(*) FILTER (WHERE c.gen_id IS NULL) AS unassigned,
           COUNT(*) FILTER (WHERE c.region_code = '1') AS r1,
           COUNT(*) FILTER (WHERE c.region_code = '2') AS r2,
           COUNT(*) FILTER (WHERE c.region_code = '3') AS r3,
           COUNT(*) FILTER (WHERE c.region_code = '4') AS r4,
           COUNT(*) FILTER (WHERE c.region_code = '5') AS r5
         FROM hr_candidates c
         LEFT JOIN hr_gen_catalog g ON g.id = c.gen_id
         WHERE ${summaryWhere}`,
        summaryParams
      ),
      pool.query(
        `SELECT COALESCE(g.gen_name, 'Chưa xếp GEN') AS gen_name, COUNT(*)::int AS count
         FROM hr_candidates c
         LEFT JOIN hr_gen_catalog g ON g.id = c.gen_id
         WHERE ${summaryWhere}
         GROUP BY COALESCE(g.gen_name, 'Chưa xếp GEN')`,
        summaryParams
      ),
      pool.query(`SELECT id, gen_name FROM hr_gen_catalog WHERE is_active = true ORDER BY gen_name ASC`),
    ]);

    const total = parseInt(countResult.rows[0].count);
    const s = summaryResult.rows[0];

    const byGen: Record<string, number> = {};
    for (const row of genSummaryResult.rows) {
      byGen[row.gen_name] = Number(row.count) || 0;
    }

    // Map rows to HrCandidateRow shape
    const rows = rowsResult.rows.map((r: any) => ({
      id: r.id,
      full_name: r.full_name,
      email: r.email,
      phone: r.phone || '',
      region_code: r.region_code || '',
      desired_campus: r.desired_campus || '',
      work_block: r.work_block || '',
      subject_code: r.subject_code || '',
      pedagogy_certificate_url: r.pedagogy_certificate_url || '',
      gen_id: r.gen_id,
      gen_name: r.gen_name || '',
      candidate_code: r.candidate_code || '',
      status: r.status,
      source: r.source,
      created_by_email: r.created_by_email,
      updated_by_email: r.updated_by_email,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    return NextResponse.json({
      success: true,
      rows,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      summary: {
        total: parseInt(s.total),
        assigned: parseInt(s.assigned),
        unassigned: parseInt(s.unassigned),
        byGen,
        byRegion: {
          '1': parseInt(s.r1),
          '2': parseInt(s.r2),
          '3': parseInt(s.r3),
          '4': parseInt(s.r4),
          '5': parseInt(s.r5),
        },
      },
      availableGens: gensResult.rows.map((r: any) => r.gen_name),
      genCatalog: gensResult.rows.map((r: { id: number; gen_name: string }) => ({
        id: r.id,
        gen_name: r.gen_name,
      })),
    });
  } catch (error) {
    console.error('HR candidates GET error:', error);
    return NextResponse.json({ error: 'Lỗi server.' }, { status: 500 });
  }
};

// ─── POST: Gán GEN cho ứng viên ──────────────────────────────────────────────
const handlePost = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const access = await validateHrAccess(auth.sessionEmail);
    if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

    const body = await request.json();
    const candidateId = Number(body.candidateId);
    const requestedGenId = body.genId !== undefined && body.genId !== null ? Number(body.genId) : null;
    const rawAssignedGen = normalizeValue(body.assignedGen);
    const parsedAssignedGen = parseGenName(rawAssignedGen);
    const canonicalGenName = parsedAssignedGen.canonicalName;

    if (!candidateId || (!canonicalGenName && !(requestedGenId && Number.isInteger(requestedGenId) && requestedGenId > 0))) {
      return NextResponse.json({ error: 'candidateId và assignedGen là bắt buộc.' }, { status: 400 });
    }

    const candidateResult = await pool.query(
      `SELECT id, region_code, work_block, candidate_code
       FROM hr_candidates
       WHERE id = $1 AND is_deleted = false
       LIMIT 1`,
      [candidateId]
    );

    if (candidateResult.rowCount === 0) {
      return NextResponse.json({ error: 'Không tìm thấy ứng viên.' }, { status: 404 });
    }

    // Lookup gen_id từ catalog (tránh trùng lặp do khác hoa/thường hoặc tiền tố GEN)
    let genId: number | null = null;
    let resolvedGenName = canonicalGenName;

    if (requestedGenId && Number.isInteger(requestedGenId) && requestedGenId > 0) {
      const byIdRes = await pool.query(
        `SELECT id, gen_name FROM hr_gen_catalog WHERE id = $1 LIMIT 1`,
        [requestedGenId],
      );
      if (byIdRes.rows[0]) {
        genId = byIdRes.rows[0].id;
        resolvedGenName = byIdRes.rows[0].gen_name;
      }
    }

    if (!genId && canonicalGenName) {
      const targetDedupeKey = getGenDedupeKey(canonicalGenName);
      const allGensRes = await pool.query(
        `SELECT id, gen_name, is_active FROM hr_gen_catalog ORDER BY is_active DESC, id ASC`,
      );
      const matched = allGensRes.rows.find(
        (row: { id: number; gen_name: string; is_active: boolean }) =>
          getGenDedupeKey(row.gen_name) === targetDedupeKey,
      );

      if (matched) {
        genId = matched.id;
        resolvedGenName = matched.gen_name;
        if (!matched.is_active) {
          await pool.query(
            `UPDATE hr_gen_catalog SET is_active = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [matched.id],
          );
        }
      } else {
        const insertedRes = await pool.query(
          `INSERT INTO hr_gen_catalog (gen_name, source, created_by_email, is_active)
           VALUES ($1, 'manual', $2, true)
           ON CONFLICT (gen_name) DO UPDATE SET is_active = true, updated_at = CURRENT_TIMESTAMP
           RETURNING id, gen_name`,
          [canonicalGenName, auth.sessionEmail],
        );
        genId = insertedRes.rows[0].id;
        resolvedGenName = insertedRes.rows[0].gen_name;
      }
    }

    const candidate = candidateResult.rows[0] as {
      region_code: string | null;
      work_block: string | null;
      candidate_code: string | null;
    };

    let generatedCandidateCode: string | null = null;
    const genNumber = getGenNumber(resolvedGenName);
    if (!isStandardCandidateCode(candidate.candidate_code) && genNumber) {
      generatedCandidateCode = await generateCandidateCode(
        candidate.region_code || '2',
        genNumber,
        candidate.work_block || 'Tech'
      );
    }

    const result = await pool.query(
      `UPDATE hr_candidates
       SET gen_id = $1,
           initial_gen_id = COALESCE(initial_gen_id, $1),
           current_gen_id = $1,
           candidate_code = CASE
             WHEN candidate_code IS NULL OR candidate_code !~ '^\\d{7}$'
             THEN COALESCE($4, candidate_code)
             ELSE candidate_code
           END,
           updated_by_email = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [genId, auth.sessionEmail, candidateId, generatedCandidateCode]
    );

    const candidateCode = result.rows[0].candidate_code;
    if (candidateCode) {
      await ensureCandidatePortalUser(candidateId, candidateCode);
    }

    return NextResponse.json({ success: true, candidate: result.rows[0] });
  } catch (error) {
    console.error('HR candidates POST error:', error);
    return NextResponse.json({ error: 'Lỗi server.' }, { status: 500 });
  }
};

// ─── PATCH: Cập nhật GEN và Khu vực ứng viên (chỉ HR & super_admin) ─────────
const handlePatch = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const access = await validateHrOrSuperAdmin(auth.sessionEmail);
    if (!access.ok) {
      return NextResponse.json({ error: access.message }, { status: access.status });
    }

    const body = await request.json();
    const candidateId = Number(body.candidateId);
    if (!candidateId || !Number.isInteger(candidateId) || candidateId <= 0) {
      return NextResponse.json({ error: 'candidateId là bắt buộc.' }, { status: 400 });
    }

    const hasRegionUpdate = body.regionCode !== undefined;
    const hasGenUpdate = body.genId !== undefined;

    if (!hasRegionUpdate && !hasGenUpdate) {
      return NextResponse.json({ error: 'Cần chọn GEN hoặc khu vực để cập nhật.' }, { status: 400 });
    }

    let nextRegionCode: '1' | '2' | '3' | '4' | '5' | null = null;
    if (hasRegionUpdate) {
      nextRegionCode = normalizeRegionCode(String(body.regionCode ?? ''));
      if (!nextRegionCode) {
        return NextResponse.json(
          { error: 'Khu vực không hợp lệ (chỉ nhận KV 1 - KV 5).' },
          { status: 400 },
        );
      }
    }

    let nextGenId: number | null = null;
    let nextGenName: string | null = null;
    if (hasGenUpdate) {
      if (body.genId === null || body.genId === '') {
        nextGenId = null;
        nextGenName = null;
      } else {
        const parsedGenId = Number(body.genId);
        if (!Number.isInteger(parsedGenId) || parsedGenId <= 0) {
          return NextResponse.json({ error: 'GEN không hợp lệ.' }, { status: 400 });
        }
        const genRes = await pool.query(
          `SELECT id, gen_name FROM hr_gen_catalog WHERE id = $1 AND is_active = true LIMIT 1`,
          [parsedGenId],
        );
        if (genRes.rowCount === 0) {
          return NextResponse.json({ error: 'GEN được chọn không tồn tại hoặc đã bị xóa.' }, { status: 404 });
        }
        nextGenId = genRes.rows[0].id;
        nextGenName = genRes.rows[0].gen_name;
      }
    }

    const existingRes = await pool.query(
      `SELECT id, gen_id, current_gen_id, region_code, work_block, candidate_code
       FROM hr_candidates
       WHERE id = $1 AND is_deleted = false
       LIMIT 1`,
      [candidateId],
    );
    if (existingRes.rowCount === 0) {
      return NextResponse.json({ error: 'Không tìm thấy ứng viên.' }, { status: 404 });
    }

    const existing = existingRes.rows[0] as {
      id: number;
      gen_id: number | null;
      current_gen_id: number | null;
      region_code: string | null;
      work_block: string | null;
      candidate_code: string | null;
    };

    const effectiveRegion = nextRegionCode ?? existing.region_code ?? '2';
    let generatedCandidateCode: string | null = null;
    if (hasGenUpdate && nextGenId !== null && nextGenName && !isStandardCandidateCode(existing.candidate_code)) {
      const genNumber = getGenNumber(nextGenName);
      if (genNumber) {
        generatedCandidateCode = await generateCandidateCode(
          effectiveRegion,
          genNumber,
          existing.work_block || 'Tech',
        );
      }
    }

    const client = await pool.connect();
    let updatedRow: Record<string, unknown>;
    try {
      await client.query('BEGIN');

      const fromGenId = existing.current_gen_id ?? existing.gen_id;
      if (hasGenUpdate && fromGenId !== null && nextGenId !== null && fromGenId !== nextGenId) {
        await client.query(
          `INSERT INTO hr_candidate_gen_transfers (candidate_id, from_gen_id, to_gen_id, reason, changed_by_email)
           VALUES ($1, $2, $3, $4, $5)`,
          [candidateId, fromGenId, nextGenId, 'Cập nhật GEN từ danh sách ứng viên', auth.sessionEmail],
        );
      }

      const setClauses: string[] = [];
      const updateParams: unknown[] = [];
      let paramIdx = 1;

      if (hasRegionUpdate && nextRegionCode) {
        setClauses.push(`region_code = $${paramIdx++}`);
        updateParams.push(nextRegionCode);
      }

      if (hasGenUpdate) {
        setClauses.push(`gen_id = $${paramIdx++}`);
        updateParams.push(nextGenId);
        setClauses.push(`current_gen_id = $${paramIdx++}`);
        updateParams.push(nextGenId);

        if (nextGenId !== null) {
          setClauses.push(`initial_gen_id = COALESCE(initial_gen_id, $${paramIdx++})`);
          updateParams.push(nextGenId);
        }

        if (generatedCandidateCode) {
          setClauses.push(
            `candidate_code = CASE WHEN candidate_code IS NULL OR candidate_code !~ '^\\d{7}$' THEN $${paramIdx++} ELSE candidate_code END`,
          );
          updateParams.push(generatedCandidateCode);
        }
      }

      setClauses.push(`updated_by_email = $${paramIdx++}`);
      updateParams.push(auth.sessionEmail);
      setClauses.push(`updated_at = CURRENT_TIMESTAMP`);

      updateParams.push(candidateId);

      const updateRes = await client.query(
        `UPDATE hr_candidates
         SET ${setClauses.join(', ')}
         WHERE id = $${paramIdx} AND is_deleted = false
         RETURNING *`,
        updateParams,
      );
      updatedRow = updateRes.rows[0];

      await client.query('COMMIT');
    } catch (err: any) {
      await client.query('ROLLBACK');
      if (err?.code === '23505') {
        return NextResponse.json(
          { error: 'Ứng viên với email này đã tồn tại trong GEN được chọn.' },
          { status: 409 },
        );
      }
      throw err;
    } finally {
      client.release();
    }

    const finalCode = typeof updatedRow.candidate_code === 'string' ? updatedRow.candidate_code : '';
    if (hasGenUpdate && nextGenId !== null && finalCode) {
      await ensureCandidatePortalUser(candidateId, finalCode);
    }

    return NextResponse.json({
      success: true,
      candidate: {
        ...updatedRow,
        gen_name: hasGenUpdate ? (nextGenName || '') : undefined,
      },
    });
  } catch (error) {
    console.error('HR candidates PATCH error:', error);
    return NextResponse.json({ error: 'Lỗi server.' }, { status: 500 });
  }
};

// ─── DELETE: Xóa mềm ứng viên (mode=delete, chỉ HR/super_admin) hoặc bỏ gán GEN ─
const handleDelete = async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const mode = normalizeValue(request.nextUrl.searchParams.get('mode')).toLowerCase();
    const candidateId = Number(request.nextUrl.searchParams.get('candidateId'));
    if (!candidateId || !Number.isInteger(candidateId) || candidateId <= 0) {
      return NextResponse.json({ error: 'candidateId là bắt buộc.' }, { status: 400 });
    }

    if (mode === 'delete') {
      const access = await validateHrOrSuperAdmin(auth.sessionEmail);
      if (!access.ok) {
        return NextResponse.json({ error: access.message }, { status: access.status });
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const deleteRes = await client.query(
          `UPDATE hr_candidates
           SET is_deleted = true,
               updated_by_email = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND is_deleted = false
           RETURNING id`,
          [auth.sessionEmail, candidateId],
        );

        if (deleteRes.rowCount === 0) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: 'Không tìm thấy ứng viên hoặc ứng viên đã bị xóa.' }, { status: 404 });
        }

        await client.query(
          `UPDATE hr_candidate_users SET is_active = false WHERE candidate_id = $1`,
          [candidateId],
        );

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      return NextResponse.json({ success: true });
    }

    const access = await validateHrAccess(auth.sessionEmail);
    if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

    await pool.query(
      `UPDATE hr_candidates SET gen_id = NULL, current_gen_id = NULL, updated_by_email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [auth.sessionEmail, candidateId]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('HR candidates DELETE error:', error);
    return NextResponse.json({ error: 'Lỗi server.' }, { status: 500 });
  }
};

export const GET = withApiProtection(handleGet);
export const POST = withApiProtection(handlePost);
export const PATCH = withApiProtection(handlePatch);
export const DELETE = withApiProtection(handleDelete);
