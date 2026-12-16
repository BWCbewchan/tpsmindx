import { canReviewSalaryRequests, checkHrefPermission } from '@/lib/menu-permissions';
import {
  requireBearerSession,
} from '@/lib/datasource-api-auth';
import pool from '@/lib/db';
import { createNotification } from '@/lib/notification-service';
import { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { applyApprovedSalaryDeal, SalaryApplicationError } from '@/lib/salary-deal-application';
import { salaryRankForRate } from '@/lib/salary-rank-table';

const LEADER_ROLES = ['CL', 'AL', 'RL', 'TC', 'TE'];
const MINDX_EMAIL_RE = /^[^@\s]+@mindx\.(net|com|edu)\.vn$/i;

function normalizedRoles(roles: string[] = []) {
  return new Set(roles.map((role) => role.toUpperCase()));
}

function normalizeCenterText(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripCenterPrefix(normalized: string): string {
  return normalized.replace(/^(?:hcm|hn|mindx)\s+/, '').trim();
}

type CenterCandidate = {
  id: number;
  full_name: string;
  display_name: string | null;
  region: string | null;
};

function matchCentersForTeacher(rawCenters: string[], allCenters: CenterCandidate[]): CenterCandidate[] {
  const tokens = rawCenters
    .flatMap((entry) => entry.split(/[,;|]+/))
    .map((part) => part.trim())
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const matched: CenterCandidate[] = [];
  const seen = new Set<number>();
  const add = (center: CenterCandidate) => {
    if (!seen.has(center.id)) {
      seen.add(center.id);
      matched.push(center);
    }
  };

  const indexed = allCenters.map((center) => {
    const full = normalizeCenterText(center.full_name);
    const display = normalizeCenterText(center.display_name);
    const strippedFull = stripCenterPrefix(full);
    const strippedDisplay = stripCenterPrefix(display);
    return { center, full, display, strippedFull, strippedDisplay };
  });

  // Pass 1: exact normalized match on full_name or display_name
  for (const token of tokens) {
    const norm = normalizeCenterText(token);
    if (!norm) continue;
    for (const item of indexed) {
      if (item.full === norm || (item.display && item.display === norm)) {
        add(item.center);
      }
    }
  }
  if (matched.length > 0) return matched;

  // Pass 2: prefix-stripped / substring match (handles minor naming variants like "HN - Đại Mỗ" vs "Đại Mỗ")
  for (const token of tokens) {
    const norm = normalizeCenterText(token);
    const stripped = stripCenterPrefix(norm);
    if (stripped.length < 4) continue;
    for (const item of indexed) {
      const aliases = [item.full, item.display, item.strippedFull, item.strippedDisplay].filter(
        (alias) => alias.length >= 4,
      );
      if (aliases.some((alias) => norm === alias || stripped === alias || norm.includes(alias) || alias.includes(stripped))) {
        add(item.center);
      }
    }
  }
  return matched;
}

type Queryable = Pick<PoolClient, 'query'>;
type TeglRoute = { ok: true; email: string; area: string } | { ok: false; error: string };

const ACTIVE_TEGL_ACCOUNT = `EXISTS (
  SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = 'TEGL'
) AND u.is_active = true`;

/**
 * Định tuyến phiếu đến TEGL:
 * 1. TEGL được gán cơ sở (manager_centers) trùng "Chi nhánh hiện tại" của giáo viên.
 * 2. Nếu cơ sở chưa gán TEGL: TEGL phụ trách khu vực (centers.region) của cơ sở đó.
 * 3. Nếu không xác định được cơ sở giáo viên: khu vực của quản lý được chọn.
 */
async function resolveTeglRoute(
  client: Queryable,
  teacherCenterSources: string[],
  manager: { area: string | null; areas: string[] | null },
): Promise<TeglRoute> {
  const teacherCenterLabel = teacherCenterSources
    .flatMap((entry) => entry.split(/[,;|]+/))
    .map((part) => part.trim())
    .find(Boolean) || null;

  let matchedCenter: CenterCandidate | null = null;
  if (teacherCenterSources.length > 0) {
    const allCentersRes = await client.query<CenterCandidate>(
      `SELECT id, full_name, display_name, region FROM centers
       WHERE NULLIF(TRIM(full_name), '') IS NOT NULL
         AND LOWER(COALESCE(full_name, '')) NOT LIKE '%test mail%'`,
    );
    const candidates = matchCentersForTeacher(teacherCenterSources, allCentersRes.rows);
    if (candidates.length > 0) {
      const candidateIds = candidates.map((c) => c.id);
      const assigned = await client.query<{ email: string; center_id: number; full_name: string }>(
        `SELECT u.email, c.id AS center_id, c.full_name
         FROM manager_centers mc
         JOIN app_users u ON u.id = mc.user_id
         JOIN centers c ON c.id = mc.center_id
         WHERE mc.center_id = ANY($1::int[]) AND ${ACTIVE_TEGL_ACCOUNT} AND NULLIF(TRIM(u.email), '') IS NOT NULL
         ORDER BY ARRAY_POSITION($1::int[], mc.center_id),
                  (SELECT COUNT(*) FROM manager_centers x WHERE x.user_id = u.id),
                  u.email
         LIMIT 1`,
        [candidateIds],
      );
      if (assigned.rows[0]) {
        return {
          ok: true,
          email: assigned.rows[0].email.trim().toLowerCase(),
          area: assigned.rows[0].full_name,
        };
      }
      matchedCenter = candidates.find((c) => Boolean(c.region?.trim())) || candidates[0];
    }
  }

  const region = matchedCenter?.region?.trim() || null;
  const fallbackManagerArea = manager.area?.trim() || manager.areas?.[0]?.trim() || null;
  const areaCandidates = Array.from(new Set([region, fallbackManagerArea].filter((v): v is string => Boolean(v))));
  if (areaCandidates.length === 0) {
    return { ok: false, error: 'Không xác định được cơ sở của giáo viên hoặc khu vực của quản lý để chuyển TEGL.' };
  }

  for (const area of areaCandidates) {
    const regional = await client.query<{ email: string }>(
      `SELECT tl.email FROM teaching_leaders tl WHERE tl.role_code = 'TEGL' AND tl.status = 'Active'
         AND NULLIF(TRIM(tl.email), '') IS NOT NULL AND (tl.areas ? $1 OR tl.area = $1)
         AND EXISTS (
           SELECT 1 FROM app_users u WHERE LOWER(TRIM(u.email)) = LOWER(TRIM(tl.email)) AND ${ACTIVE_TEGL_ACCOUNT}
         )
       ORDER BY COALESCE(jsonb_array_length(tl.areas), 999), tl.full_name LIMIT 1`,
      [area],
    );
    if (regional.rows[0]) {
      return {
        ok: true,
        email: regional.rows[0].email.trim().toLowerCase(),
        area: matchedCenter?.full_name || teacherCenterLabel || area,
      };
    }
  }

  const where = matchedCenter?.full_name
    ? `cơ sở ${matchedCenter.full_name} (khu vực ${region || areaCandidates[0]})`
    : teacherCenterLabel
      ? `cơ sở ${teacherCenterLabel} (khu vực ${areaCandidates[0]})`
      : `khu vực ${areaCandidates[0]}`;
  return { ok: false, error: `Chưa có TEGL được gán ${where} để xác nhận phiếu.` };
}

// GET: Lấy danh sách salary deals
export async function GET(request: NextRequest) {
  let client;
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const { searchParams } = request.nextUrl;
    const email = searchParams.get('email');
    const status = searchParams.get('status');
    const dealType = searchParams.get('deal_type');

    const canReadAll = canReviewSalaryRequests(auth.resolvedAccess);
    const canRegister = checkHrefPermission('/admin/tao-deal-luong', auth.resolvedAccess);
    if (!canReadAll && !canRegister) {
      return NextResponse.json({ success: false, error: 'Bạn chưa được cấp quyền xem các thỏa thuận lương.' }, { status: 403 });
    }

    if (email && email.trim().toLowerCase() !== auth.sessionEmail.trim().toLowerCase() && !auth.privileged) {
      return NextResponse.json(
        { success: false, error: 'Chỉ được tra cứu phiếu của chính mình.' },
        { status: 403 },
      );
    }

    client = await pool.connect();

    let query = 'SELECT * FROM salary_deals';
    const conditions: string[] = [];
    const values: unknown[] = [];
    let p = 1;

    const roleCodes = normalizedRoles(auth.resolvedAccess.userRoles);
    const selfEmail = auth.sessionEmail.trim().toLowerCase();
    if (email) {
      conditions.push(`LOWER(submitter_email) = $${p++}`);
      values.push(email.trim().toLowerCase());
    } else if (!canReadAll || (!auth.privileged && !['TEGL', 'TEGL+', 'TM', 'AD'].some((role) => roleCodes.has(role)))) {
      // Leader theo dõi phiếu mình gửi hoặc phiếu chọn mình làm quản lý.
      conditions.push(`(LOWER(submitter_email) = $${p} OR LOWER(manager_email) = $${p})`);
      p++;
      values.push(selfEmail);
    } else if (!auth.privileged && roleCodes.has('TEGL+')) {
      conditions.push("status IN ('tegl_approved', 'admin_approved', 'admin_rejected', 'tegl_plus_approved', 'tegl_plus_rejected')");
    } else if (!auth.privileged && roleCodes.has('TEGL') && !roleCodes.has('TM') && !roleCodes.has('AD')) {
      conditions.push(`(LOWER(assigned_tegl_email) = $${p++} OR assigned_tegl_email IS NULL)`);
      values.push(selfEmail);
    }
    if (status) {
      conditions.push(`status = $${p++}`);
      values.push(status);
    }
    if (dealType) {
      conditions.push(`deal_type = $${p++}`);
      values.push(dealType);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    query += ' ORDER BY created_at DESC';

    const result = await client.query(query, values);

    return NextResponse.json({
      success: true,
      data: result.rows,
      count: result.rowCount,
    });
  } catch (error: unknown) {
    console.error('Salary deals GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Lỗi máy chủ' },
      { status: 500 },
    );
  } finally {
    client?.release();
  }
}

// POST: Tạo yêu cầu mới
export async function POST(request: NextRequest) {
  let client;
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    if (!checkHrefPermission('/admin/tao-deal-luong', auth.resolvedAccess)) {
      return NextResponse.json({ success: false, error: 'Bạn chưa được cấp quyền tạo thỏa thuận lương.' }, { status: 403 });
    }
    const body = await request.json();
    const {
      deal_type,
      manager_email,
      teacher_name,
      teacher_codename,
      teacher_email,
      class_code,
      bonus_amount,
      bonus_reason,
      deal_salary_amount,
      teacher_experience,
      teacher_certificates,
      payroll_month,
    } = body;

    const teacherCode = String(teacher_codename || '').trim();
    const teacherEmail = String(teacher_email || '').trim().toLowerCase();
    const managerEmail = String(manager_email || '').trim().toLowerCase();
    if (!managerEmail || !teacherCode || !MINDX_EMAIL_RE.test(teacherEmail)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Vui lòng chọn quản lý và điền Mã LMS, Gmail MindX của giáo viên.',
        },
        { status: 400 },
      );
    }

    if (!['bonus', 'salary_reduction', 'salary_deal'].includes(deal_type)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Loại yêu cầu không hợp lệ',
        },
        { status: 400 },
      );
    }

    client = await pool.connect();

    const creator = await client.query<{ full_name: string }>(
      `SELECT full_name FROM teaching_leaders WHERE LOWER(TRIM(email)) = $1
       AND role_code = ANY($2::text[]) AND status = 'Active' LIMIT 1`,
      [auth.sessionEmail.trim().toLowerCase(), LEADER_ROLES],
    );
    const sessionRoles = normalizedRoles(auth.resolvedAccess.userRoles);
    const hasLeaderRole = LEADER_ROLES.some((role) => sessionRoles.has(role));
    if (!auth.privileged && creator.rowCount === 0 && !hasLeaderRole) {
      return NextResponse.json({ success: false, error: 'Chỉ Leader, TC hoặc TE được tạo phiếu.' }, { status: 403 });
    }
    const managerFromTl = await client.query<{
      email: string; full_name: string; area: string | null; areas: string[] | null;
    }>(
      `SELECT email, full_name, area, areas FROM teaching_leaders
       WHERE LOWER(TRIM(email)) = $1 AND role_code = ANY($2::text[])
         AND status = 'Active' LIMIT 1`,
      [managerEmail, LEADER_ROLES],
    );
    let resolvedManager = managerFromTl.rows[0] || null;
    if (!resolvedManager) {
      const managerFromApp = await client.query<{
        email: string; full_name: string; area: string | null; areas: string[] | null;
      }>(
        `SELECT u.email,
                COALESCE(NULLIF(TRIM(u.display_name), ''), TRIM(u.email)) AS full_name,
                (
                  SELECT c.region FROM manager_centers mc JOIN centers c ON c.id = mc.center_id
                  WHERE mc.user_id = u.id AND NULLIF(TRIM(c.region), '') IS NOT NULL
                  ORDER BY c.full_name LIMIT 1
                ) AS area,
                NULL::text[] AS areas
         FROM app_users u
         JOIN user_roles ur ON ur.user_id = u.id
         WHERE LOWER(TRIM(u.email)) = $1
           AND u.is_active = true
           AND UPPER(TRIM(ur.role_code)) = ANY($2::text[])
         LIMIT 1`,
        [managerEmail, LEADER_ROLES],
      );
      resolvedManager = managerFromApp.rows[0] || null;
    }
    if (!resolvedManager) {
      return NextResponse.json({ success: false, error: 'Quản lý được chọn không còn hoạt động.' }, { status: 400 });
    }
    const teacherLookup = await client.query<{
      teacher_name: string;
      main_centre: string | null;
      centers: string | null;
    }>(
      `SELECT COALESCE(NULLIF(TRIM(full_name), ''), NULLIF(TRIM("Full name"), ''), TRIM(code)) AS teacher_name,
              NULLIF(TRIM(COALESCE(NULLIF(TRIM(main_centre), ''), NULLIF(TRIM("Main centre"), ''), '')), '') AS main_centre,
              NULLIF(TRIM(COALESCE(centers, '')), '') AS centers
       FROM teachers
       WHERE LOWER(TRIM(COALESCE(code, ''))) = LOWER($1)
       ORDER BY CASE WHEN LOWER(COALESCE(status_update, status, '')) = 'active' THEN 0 ELSE 1 END,
                updated_at DESC NULLS LAST
       LIMIT 1`,
      [teacherCode],
    );
    const teacherCenterSources = [
      teacherLookup.rows[0]?.main_centre,
      teacherLookup.rows[0]?.centers,
    ].filter((value): value is string => Boolean(value));
    const route = await resolveTeglRoute(client, teacherCenterSources, resolvedManager);
    if (!route.ok) {
      return NextResponse.json({ success: false, error: route.error }, { status: 400 });
    }
    const area = route.area;
    const assignedTeglEmail = route.email;
    const resolvedTeacherName = String(teacher_name || '').trim() || teacherLookup.rows[0]?.teacher_name || teacherCode;
    if (deal_type !== 'salary_reduction' && !String(teacher_name || '').trim()) {
      return NextResponse.json({ success: false, error: 'Vui lòng điền tên giáo viên.' }, { status: 400 });
    }
    if (deal_type !== 'salary_deal' && !String(class_code || '').trim()) {
      return NextResponse.json({ success: false, error: 'Vui lòng điền mã lớp.' }, { status: 400 });
    }
    const amount = Number(deal_type === 'bonus' ? bonus_amount : deal_salary_amount);
    if (deal_type !== 'salary_reduction' && (!Number.isSafeInteger(amount) || amount <= 0)) {
      return NextResponse.json({ success: false, error: 'Mức tiền đề xuất không hợp lệ.' }, { status: 400 });
    }
    if (deal_type === 'bonus' && !String(bonus_reason || '').trim()) {
      return NextResponse.json({ success: false, error: 'Vui lòng nhập lý do bonus.' }, { status: 400 });
    }
    if (deal_type === 'salary_deal' && !salaryRankForRate(amount)) {
      return NextResponse.json({ success: false, error: 'Mức deal phải khớp một bậc rate chuẩn T0–T20.' }, { status: 400 });
    }
    if (deal_type !== 'salary_deal' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(payroll_month || ''))) {
      return NextResponse.json({ success: false, error: 'Vui lòng chọn tháng công áp dụng.' }, { status: 400 });
    }
    if (deal_type === 'salary_deal' && !String(teacher_experience || '').trim()) {
      return NextResponse.json({ success: false, error: 'Vui lòng nhập kinh nghiệm giáo viên.' }, { status: 400 });
    }
    const submitter = await client.query<{ display_name: string | null }>(
      'SELECT display_name FROM app_users WHERE LOWER(TRIM(email)) = $1 LIMIT 1',
      [auth.sessionEmail.trim().toLowerCase()],
    );
    const submitterName = submitter.rows[0]?.display_name || creator.rows[0]?.full_name || auth.sessionEmail;

    const result = await client.query(
      `
      INSERT INTO salary_deals (
        deal_type, submitter_email, submitter_name, manager_email, manager_name, request_area, assigned_tegl_email,
        teacher_name, teacher_codename, teacher_email,
        class_code, bonus_amount, bonus_reason,
        deal_salary_amount, teacher_experience, teacher_certificates,
        status, payroll_month
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'pending',$17)
      RETURNING *
    `,
      [
        deal_type,
        auth.sessionEmail.trim().toLowerCase(),
        submitterName,
        managerEmail,
        resolvedManager.full_name,
        area.slice(0, 100),
        assignedTeglEmail,
        resolvedTeacherName,
        teacherCode,
        teacherEmail,
        String(class_code || '').trim() || null,
        deal_type === 'bonus' ? amount : null,
        deal_type === 'bonus' ? String(bonus_reason).trim() : null,
        deal_type === 'salary_deal' ? amount : null,
        deal_type === 'salary_deal' ? String(teacher_experience).trim() : null,
        deal_type === 'salary_deal' ? String(teacher_certificates || '').trim() || null : null,
        deal_type !== 'salary_deal' ? payroll_month : null,
      ],
    );

    const newDeal = result.rows[0];
    client.release();
    client = undefined;

    const requestLabel = deal_type === 'salary_reduction' ? 'Hạ lương' : deal_type === 'salary_deal' ? 'Deal lương' : 'Bonus';
    await createNotification({
      recipientEmail: assignedTeglEmail,
      title: `Phiếu ${requestLabel} mới cần xác nhận`,
      content: `${resolvedManager.full_name} đã đăng ký phiếu cho ${resolvedTeacherName}.`,
      type: 'salary_deal',
      link: `/admin/deal-luong?type=${deal_type}`,
    }).catch(err => console.error('Notification error:', err));

    // Gửi thông báo trong app cho người tạo
    await createNotification({
      recipientEmail: auth.sessionEmail,
      title: `Đã gửi phiếu ${requestLabel}`,
      content: `Phiếu cho ${resolvedTeacherName} đã chuyển đến TEGL phụ trách cơ sở.`,
      type: 'salary_deal',
      link: `/admin/deal-luong?type=${deal_type}`,
    }).catch(err => console.error('Notification error:', err));

    return NextResponse.json({
      success: true,
      message: 'Tạo yêu cầu thành công',
      data: newDeal,
    });
  } catch (error: unknown) {
    console.error('Salary deals POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Lỗi máy chủ' },
      { status: 500 },
    );
  } finally {
    client?.release();
  }
}

// PATCH: TEGL khu vực duyệt bước đầu. Phiếu cũ vẫn giữ luồng Admin để tương thích.
export async function PATCH(request: NextRequest) {
  let client;
  let inTransaction = false;
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    if (!canReviewSalaryRequests(auth.resolvedAccess)) {
      return NextResponse.json({ success: false, error: 'Bạn chưa được cấp quyền xác nhận thỏa thuận lương.' }, { status: 403 });
    }
    const body = await request.json();
    const { id, action, note, payroll_month } = body;

    if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Thiếu thông tin bắt buộc',
        },
        { status: 400 },
      );
    }
    if (action === 'reject' && !String(note || '').trim()) {
      return NextResponse.json({ success: false, error: 'Vui lòng nhập lý do từ chối.' }, { status: 400 });
    }

    const reviewer_email = auth.sessionEmail;

    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const current = await client.query('SELECT * FROM salary_deals WHERE id = $1 FOR UPDATE', [
      id,
    ]);
    if (current.rowCount === 0) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy yêu cầu' },
        { status: 404 },
      );
    }

    const deal = current.rows[0];

    const reviewerResult = await client.query(
      'SELECT role FROM app_users WHERE LOWER(email) = $1 AND is_active = true',
      [reviewer_email.toLowerCase()],
    );
    const reviewerRole = reviewerResult.rows[0]?.role;

    const roleCodes = normalizedRoles(auth.resolvedAccess.userRoles);
    const isNewRequest = Boolean(deal.assigned_tegl_email);
    if (deal.status === 'pending' && isNewRequest &&
      (!roleCodes.has('TEGL') || deal.assigned_tegl_email.trim().toLowerCase() !== reviewer_email.trim().toLowerCase())) {
      return NextResponse.json({ success: false, error: 'Chỉ TEGL khu vực nhận phiếu mới có thể xác nhận.' }, { status: 403 });
    }
    if (deal.status === 'pending' && !isNewRequest && reviewerRole !== 'manager') {
      return NextResponse.json(
        {
          success: false,
          error: 'Chỉ TEGL (Manager) mới có thể xác nhận bước này',
        },
        { status: 403 },
      );
    }

    if (deal.status === 'tegl_approved' && isNewRequest && !roleCodes.has('TEGL+') && !auth.privileged) {
      return NextResponse.json({ success: false, error: 'Chỉ TEGL+ mới có thể xác nhận bước này.' }, { status: 403 });
    }
    if (deal.status === 'tegl_approved' && !isNewRequest && reviewerRole !== 'super_admin') {
      return NextResponse.json(
        {
          success: false,
          error: 'Chỉ Super Admin mới có thể xác nhận bước cuối',
        },
        { status: 403 },
      );
    }

    const reviewerNameResult = await client.query<{ display_name: string | null }>(
      'SELECT display_name FROM app_users WHERE LOWER(TRIM(email)) = $1 LIMIT 1',
      [reviewer_email.trim().toLowerCase()],
    );
    const reviewer_name = reviewerNameResult.rows[0]?.display_name || reviewer_email;

    let newStatus: string;
    let updateFields: string;
    let updateValues: unknown[];

    if (deal.status === 'pending') {
      newStatus = action === 'approve' ? 'tegl_approved' : 'tegl_rejected';
      updateFields = `
        status = $1, tegl_note = $2, tegl_email = $3, tegl_name = $4,
        tegl_decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      `;
      updateValues = [newStatus, note || null, reviewer_email, reviewer_name, id];
    } else if (deal.status === 'tegl_approved' && isNewRequest) {
      newStatus = action === 'approve' ? 'tegl_plus_approved' : 'tegl_plus_rejected';
      updateFields = `
        status = $1, tegl_plus_note = $2, tegl_plus_email = $3, tegl_plus_name = $4,
        tegl_plus_decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      `;
      updateValues = [newStatus, note || null, reviewer_email, reviewer_name, id];
    } else if (deal.status === 'tegl_approved') {
      newStatus = action === 'approve' ? 'admin_approved' : 'admin_rejected';
      updateFields = `
        status = $1, admin_note = $2, admin_email = $3, admin_name = $4,
        admin_decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      `;
      updateValues = [newStatus, note || null, reviewer_email, reviewer_name, id];
    } else {
      return NextResponse.json(
        {
          success: false,
          error: 'Yêu cầu này không thể xác nhận ở trạng thái hiện tại',
        },
        { status: 400 },
      );
    }

    if (newStatus === 'tegl_plus_approved') {
      // Old pending forms can choose their missing payroll month at final review.
      const effectiveMonth = deal.deal_type === 'salary_deal' ? null : (deal.payroll_month || payroll_month || null);
      await applyApprovedSalaryDeal(client, { ...deal, payroll_month: effectiveMonth });
    }
    const result = await client.query(
      `UPDATE salary_deals SET ${updateFields} WHERE id = $5 AND status = $6 RETURNING *`,
      [...updateValues, deal.status],
    );
    if (result.rowCount === 0) {
      return NextResponse.json({ success: false, error: 'Phiếu đã được xử lý bởi người khác. Vui lòng tải lại.' }, { status: 409 });
    }

    const updatedDeal = result.rows[0];
    await client.query('COMMIT');
    inTransaction = false;
    client.release();
    client = undefined;
    const statusLabel = action === 'approve' ? 'xác nhận' : 'từ chối';

    // Xác định nội dung thông báo dựa trên trạng thái mới
    let notificationContent = '';
    if (newStatus === 'tegl_approved') {
      notificationContent = `Phiếu cho ${updatedDeal.teacher_name} đã được TEGL xác nhận. Đang chờ TEGL+ xác nhận.`;
    } else if (newStatus === 'tegl_rejected') {
      notificationContent = `Yêu cầu thỏa thuận lương cho ${updatedDeal.teacher_name} đã bị TEGL từ chối.`;
    } else if (newStatus === 'tegl_plus_approved') {
      notificationContent = `Phiếu cho ${updatedDeal.teacher_name} đã được TEGL+ xác nhận hoàn tất.`;
    } else if (newStatus === 'tegl_plus_rejected') {
      notificationContent = `Phiếu cho ${updatedDeal.teacher_name} đã bị TEGL+ từ chối.`;
    } else if (newStatus === 'admin_approved') {
      notificationContent = `Yêu cầu thỏa thuận lương cho ${updatedDeal.teacher_name} đã được xác nhận thành công.`;
    } else if (newStatus === 'admin_rejected') {
      notificationContent = `Yêu cầu thỏa thuận lương cho ${updatedDeal.teacher_name} đã bị từ chối.`;
    }

    // 1. Gửi thông báo cho người tạo yêu cầu (submitter)
    await createNotification({
      recipientEmail: updatedDeal.submitter_email,
      title: `Cập nhật yêu cầu thỏa thuận lương`,
      content: notificationContent,
      type: 'salary_deal',
      link: `/admin/deal-luong?type=${updatedDeal.deal_type}`,
    }).catch(err => console.error('Notification error:', err));

    if ((newStatus === 'tegl_plus_approved' || newStatus === 'tegl_plus_rejected') &&
      updatedDeal.assigned_tegl_email &&
      updatedDeal.assigned_tegl_email.trim().toLowerCase() !== updatedDeal.submitter_email?.trim().toLowerCase()) {
      await createNotification({
        recipientEmail: updatedDeal.assigned_tegl_email,
        title: `Cập nhật phiếu lương & thưởng #${updatedDeal.id}`,
        content: notificationContent,
        type: 'salary_deal',
        link: `/admin/deal-luong?type=${updatedDeal.deal_type}`,
      }).catch(err => console.error('Notification error:', err));
    }

    if (newStatus === 'tegl_approved' && isNewRequest) {
      const finalReviewers = await pool.query<{ email: string }>(
        `SELECT DISTINCT u.email FROM app_users u JOIN user_roles ur ON ur.user_id = u.id
         WHERE ur.role_code = 'TEGL+' AND u.is_active = true`,
      );
      await Promise.allSettled(finalReviewers.rows.map((reviewer) => createNotification({
        recipientEmail: reviewer.email,
        title: 'Phiếu lương và thưởng chờ TEGL+ xác nhận',
        content: notificationContent,
        type: 'salary_deal',
        link: `/admin/deal-luong?type=${updatedDeal.deal_type}`,
      })));
    }

    return NextResponse.json({
      success: true,
      message: `Đã ${statusLabel} yêu cầu thành công`,
      data: updatedDeal,
    });
  } catch (error: unknown) {
    console.error('Salary deals PATCH error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof SalaryApplicationError ? error.message : 'Lỗi máy chủ' },
      { status: error instanceof SalaryApplicationError ? 400 : 500 },
    );
  } finally {
    if (client && inTransaction) await client.query('ROLLBACK');
    client?.release();
  }
}
