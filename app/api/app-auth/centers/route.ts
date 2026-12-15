import { after, NextRequest, NextResponse } from 'next/server'
import { clearAppUserAccessCache } from '@/lib/app-user-access'
import { getRequestMeta, logCreate, logUpdate } from '@/lib/audit-logger'
import {
  requireBearerSuperAdmin,
  requireBearerSuperAdminMutation,
} from '@/lib/auth-server'
import {
  CENTER_STATUS,
  normalizeCenterStatus,
  resolveDefaultRegionFromTag,
} from '@/lib/center-constants'
import pool from '@/lib/db'

let centersHasTagColumn: boolean | null = null

async function ensureCentersTagColumn(): Promise<boolean> {
  if (centersHasTagColumn === true) return true
  try {
    const check = await pool.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'centers'
         AND column_name = 'tag'
       LIMIT 1`,
    )
    if ((check.rowCount ?? 0) > 0) {
      centersHasTagColumn = true
      return true
    }
    await pool.query(`ALTER TABLE centers ADD COLUMN IF NOT EXISTS tag VARCHAR(100)`)
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_centers_tag ON centers (tag)`)
    centersHasTagColumn = true
    return true
  } catch (error) {
    console.error('[centers API] Failed to ensure tag column:', error)
    return false
  }
}

function cleanOptionalText(value: unknown, maxLen = 500): string | null {
  if (value == null) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  return trimmed.slice(0, maxLen)
}

function validateOptionalUrl(value: string | null): boolean {
  if (!value) return true
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const CENTER_SELECT_FIELDS = `
  c.id,
  c.short_code,
  c.full_name,
  c.display_name,
  c.region,
  c.tag,
  c.status,
  COALESCE(NULLIF(BTRIM(c.full_address), ''), NULLIF(BTRIM(c.address), '')) AS address,
  c.full_address,
  COALESCE(NULLIF(BTRIM(c.map_url), ''), NULLIF(BTRIM(c.map_link), '')) AS map_link,
  c.map_url,
  c.email,
  c.hotline,
  c.updated_at,
  (
    SELECT COUNT(DISTINCT mc.user_id)::int
    FROM manager_centers mc
    JOIN app_users u ON u.id = mc.user_id AND u.is_active = true
    WHERE mc.center_id = c.id
  ) AS manager_count
`

/**
 * GET /api/app-auth/centers
 * Returns list of all centers with metadata, tags, status, and summary.
 * Super admin only.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireBearerSuperAdmin(request)
    if (!auth.ok) {
      return auth.response
    }

    await ensureCentersTagColumn()

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')?.trim() || ''
    const tag = searchParams.get('tag')?.trim() || ''
    const region = searchParams.get('region')?.trim() || ''
    const status = searchParams.get('status')?.trim() || ''

    const conditions: string[] = []
    const params: unknown[] = []
    let idx = 1

    if (search) {
      conditions.push(
        `(c.short_code ILIKE $${idx} OR c.full_name ILIKE $${idx} OR c.display_name ILIKE $${idx} OR COALESCE(c.address, '') ILIKE $${idx} OR COALESCE(c.full_address, '') ILIKE $${idx} OR COALESCE(c.tag, '') ILIKE $${idx} OR COALESCE(c.region, '') ILIKE $${idx} OR COALESCE(c.email, '') ILIKE $${idx})`,
      )
      params.push(`%${search}%`)
      idx++
    }

    if (tag === '__untagged__') {
      conditions.push(`(c.tag IS NULL OR BTRIM(c.tag) = '')`)
    } else if (tag) {
      conditions.push(`LOWER(BTRIM(COALESCE(c.tag, ''))) = LOWER(BTRIM($${idx++}))`)
      params.push(tag)
    }

    if (region) {
      conditions.push(`LOWER(BTRIM(COALESCE(c.region, ''))) = LOWER(BTRIM($${idx++}))`)
      params.push(region)
    }

    if (status === CENTER_STATUS.ACTIVE || status === CENTER_STATUS.DEACTIVE) {
      conditions.push(`c.status = $${idx++}`)
      params.push(status)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const [result, summaryRes, tagsRes, regionsRes] = await Promise.all([
      pool.query(
        `SELECT ${CENTER_SELECT_FIELDS}
         FROM centers c
         ${whereClause}
         ORDER BY
           CASE WHEN c.status = 'Active' THEN 0 ELSE 1 END,
           c.tag NULLS LAST,
           c.region NULLS LAST,
           c.full_name ASC`,
        params,
      ),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'Active')::int AS active,
          COUNT(*) FILTER (WHERE status <> 'Active')::int AS deactive,
          COUNT(*) FILTER (WHERE NULLIF(BTRIM(COALESCE(tag, '')), '') IS NOT NULL)::int AS tagged,
          COUNT(*) FILTER (WHERE NULLIF(BTRIM(COALESCE(tag, '')), '') IS NULL)::int AS untagged
        FROM centers
      `),
      pool.query(`
        SELECT DISTINCT BTRIM(tag) AS tag
        FROM centers
        WHERE NULLIF(BTRIM(COALESCE(tag, '')), '') IS NOT NULL
        ORDER BY BTRIM(tag) ASC
      `),
      pool.query(`
        SELECT DISTINCT BTRIM(region) AS region
        FROM centers
        WHERE NULLIF(BTRIM(COALESCE(region, '')), '') IS NOT NULL
        ORDER BY BTRIM(region) ASC
      `),
    ])

    return NextResponse.json({
      success: true,
      centers: result.rows,
      count: result.rows.length,
      summary: summaryRes.rows[0] ?? {
        total: 0,
        active: 0,
        deactive: 0,
        tagged: 0,
        untagged: 0,
      },
      filters: {
        tags: tagsRes.rows.map((r: { tag: string }) => r.tag),
        regions: regionsRes.rows.map((r: { region: string }) => r.region),
      },
    })
  } catch (err) {
    console.error('[GET /api/app-auth/centers]', err)
    return NextResponse.json(
      { success: false, error: 'Không thể tải danh sách cơ sở' },
      { status: 500 },
    )
  }
}

/**
 * POST /api/app-auth/centers
 * Create a new center in the existing centers table.
 * Super admin only.
 */
export async function POST(request: NextRequest) {
  after(() => clearAppUserAccessCache())
  try {
    const auth = await requireBearerSuperAdminMutation(request)
    if (!auth.ok) return auth.response

    await ensureCentersTagColumn()

    const body = (await request.json()) as Record<string, unknown>
    const shortCode = cleanOptionalText(body.short_code, 50)
    const fullName = cleanOptionalText(body.full_name, 255)
    const displayName = cleanOptionalText(body.display_name, 255) || fullName
    const tag = cleanOptionalText(body.tag, 100)
    const explicitRegion = cleanOptionalText(body.region, 100)
    const region = explicitRegion || resolveDefaultRegionFromTag(tag) || 'Chưa phân khu vực'
    const address = cleanOptionalText(body.address, 500)
    const mapLink = cleanOptionalText(body.map_link, 500)
    const email = cleanOptionalText(body.email, 255)
    const hotline = cleanOptionalText(body.hotline, 50)
    const status = normalizeCenterStatus(body.status)

    if (!shortCode || !fullName) {
      return NextResponse.json(
        { success: false, error: 'Mã cơ sở và tên cơ sở là bắt buộc.' },
        { status: 400 },
      )
    }

    if (!validateOptionalUrl(mapLink)) {
      return NextResponse.json(
        { success: false, error: 'Đường dẫn bản đồ cần bắt đầu bằng http:// hoặc https://.' },
        { status: 400 },
      )
    }

    const duplicateCheck = await pool.query(
      `SELECT id FROM centers WHERE LOWER(BTRIM(short_code)) = LOWER(BTRIM($1)) LIMIT 1`,
      [shortCode],
    )
    if (duplicateCheck.rows.length > 0) {
      return NextResponse.json(
        { success: false, error: `Mã cơ sở "${shortCode}" đã tồn tại. Vui lòng chọn mã khác.` },
        { status: 409 },
      )
    }

    const insertRes = await pool.query(
      `INSERT INTO centers (
        short_code,
        full_name,
        display_name,
        region,
        tag,
        status,
        address,
        full_address,
        map_link,
        map_url,
        email,
        hotline,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $9, $10, CURRENT_TIMESTAMP)
      RETURNING id`,
      [
        shortCode,
        fullName,
        displayName,
        region,
        tag,
        status,
        address,
        mapLink,
        email,
        hotline,
      ],
    )

    const createdId = insertRes.rows[0].id as number
    const fullRow = await pool.query(
      `SELECT ${CENTER_SELECT_FIELDS} FROM centers c WHERE c.id = $1`,
      [createdId],
    )
    const center = fullRow.rows[0]

    logCreate({
      actorEmail: auth.sessionEmail,
      actorRole: auth.role,
      table: 'centers',
      recordId: createdId,
      newRecord: {
        short_code: shortCode,
        full_name: fullName,
        display_name: displayName,
        region,
        tag,
        status,
        address,
        email,
        hotline,
      },
      ...getRequestMeta(request),
    })

    return NextResponse.json({ success: true, center }, { status: 201 })
  } catch (err: unknown) {
    const pgErr = err as { code?: string }
    if (pgErr.code === '23505') {
      return NextResponse.json(
        { success: false, error: 'Mã cơ sở đã tồn tại. Vui lòng chọn mã khác.' },
        { status: 409 },
      )
    }
    console.error('[POST /api/app-auth/centers]', err)
    return NextResponse.json(
      { success: false, error: 'Không thể thêm cơ sở mới' },
      { status: 500 },
    )
  }
}

/**
 * PUT /api/app-auth/centers
 * Update full details of an existing center by id.
 * Super admin only.
 */
export async function PUT(request: NextRequest) {
  after(() => clearAppUserAccessCache())
  try {
    const auth = await requireBearerSuperAdminMutation(request)
    if (!auth.ok) return auth.response

    await ensureCentersTagColumn()

    const body = (await request.json()) as Record<string, unknown>
    const id = Number(body.id)
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { success: false, error: 'ID cơ sở không hợp lệ.' },
        { status: 400 },
      )
    }

    const existingRes = await pool.query(
      `SELECT id, short_code, full_name, display_name, region, tag, status, address, full_address, map_link, map_url, email, hotline
       FROM centers
       WHERE id = $1`,
      [id],
    )
    if (existingRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy cơ sở cần cập nhật.' },
        { status: 404 },
      )
    }
    const oldCenter = existingRes.rows[0]

    const shortCode = cleanOptionalText(body.short_code, 50)
    const fullName = cleanOptionalText(body.full_name, 255)
    const displayName = cleanOptionalText(body.display_name, 255) || fullName
    const tag = cleanOptionalText(body.tag, 100)
    const explicitRegion = cleanOptionalText(body.region, 100)
    const region = explicitRegion || oldCenter.region || resolveDefaultRegionFromTag(tag) || 'Chưa phân khu vực'
    const address = cleanOptionalText(body.address, 500)
    const mapLink = cleanOptionalText(body.map_link, 500)
    const email = cleanOptionalText(body.email, 255)
    const hotline = cleanOptionalText(body.hotline, 50)
    const status =
      body.status !== undefined
        ? normalizeCenterStatus(body.status)
        : normalizeCenterStatus(oldCenter.status)

    if (!shortCode || !fullName) {
      return NextResponse.json(
        { success: false, error: 'Mã cơ sở và tên cơ sở là bắt buộc.' },
        { status: 400 },
      )
    }

    if (!validateOptionalUrl(mapLink)) {
      return NextResponse.json(
        { success: false, error: 'Đường dẫn bản đồ cần bắt đầu bằng http:// hoặc https://.' },
        { status: 400 },
      )
    }

    const duplicateCheck = await pool.query(
      `SELECT id FROM centers WHERE LOWER(BTRIM(short_code)) = LOWER(BTRIM($1)) AND id <> $2 LIMIT 1`,
      [shortCode, id],
    )
    if (duplicateCheck.rows.length > 0) {
      return NextResponse.json(
        { success: false, error: `Mã cơ sở "${shortCode}" đang thuộc một cơ sở khác.` },
        { status: 409 },
      )
    }

    await pool.query(
      `UPDATE centers
       SET short_code = $2,
           full_name = $3,
           display_name = $4,
           region = $5,
           tag = $6,
           status = $7,
           address = $8,
           full_address = $8,
           map_link = $9,
           map_url = $9,
           email = $10,
           hotline = $11,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        id,
        shortCode,
        fullName,
        displayName,
        region,
        tag,
        status,
        address,
        mapLink,
        email,
        hotline,
      ],
    )

    const updatedRes = await pool.query(
      `SELECT ${CENTER_SELECT_FIELDS} FROM centers c WHERE c.id = $1`,
      [id],
    )
    const center = updatedRes.rows[0]

    logUpdate({
      actorEmail: auth.sessionEmail,
      actorRole: auth.role,
      table: 'centers',
      recordId: id,
      oldRecord: {
        short_code: oldCenter.short_code,
        full_name: oldCenter.full_name,
        display_name: oldCenter.display_name,
        region: oldCenter.region,
        tag: oldCenter.tag,
        status: oldCenter.status,
        address: oldCenter.address,
        email: oldCenter.email,
        hotline: oldCenter.hotline,
      },
      newRecord: {
        short_code: shortCode,
        full_name: fullName,
        display_name: displayName,
        region,
        tag,
        status,
        address,
        email,
        hotline,
      },
      ...getRequestMeta(request),
    })

    return NextResponse.json({ success: true, center })
  } catch (err: unknown) {
    const pgErr = err as { code?: string }
    if (pgErr.code === '23505') {
      return NextResponse.json(
        { success: false, error: 'Mã cơ sở đã tồn tại. Vui lòng chọn mã khác.' },
        { status: 409 },
      )
    }
    console.error('[PUT /api/app-auth/centers]', err)
    return NextResponse.json(
      { success: false, error: 'Không thể cập nhật cơ sở' },
      { status: 500 },
    )
  }
}

/**
 * PATCH /api/app-auth/centers
 * Quick toggle status (Active/Deactive) or tag update by id.
 * Super admin only.
 */
export async function PATCH(request: NextRequest) {
  after(() => clearAppUserAccessCache())
  try {
    const auth = await requireBearerSuperAdminMutation(request)
    if (!auth.ok) return auth.response

    await ensureCentersTagColumn()

    const body = (await request.json()) as Record<string, unknown>
    const id = Number(body.id)
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { success: false, error: 'ID cơ sở không hợp lệ.' },
        { status: 400 },
      )
    }

    const existingRes = await pool.query(
      `SELECT id, short_code, full_name, status, tag FROM centers WHERE id = $1`,
      [id],
    )
    if (existingRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Không tìm thấy cơ sở.' },
        { status: 404 },
      )
    }
    const oldCenter = existingRes.rows[0]

    const updates: string[] = []
    const params: unknown[] = []
    let idx = 1

    const nextStatus =
      body.status !== undefined
        ? normalizeCenterStatus(body.status)
        : undefined
    const hasTag = Object.prototype.hasOwnProperty.call(body, 'tag')
    const nextTag = hasTag ? cleanOptionalText(body.tag, 100) : undefined

    if (nextStatus !== undefined) {
      updates.push(`status = $${idx++}`)
      params.push(nextStatus)
    }
    if (hasTag) {
      updates.push(`tag = $${idx++}`)
      params.push(nextTag ?? null)
    }

    if (updates.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Không có thông tin cần cập nhật.' },
        { status: 400 },
      )
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`)
    params.push(id)

    await pool.query(
      `UPDATE centers SET ${updates.join(', ')} WHERE id = $${idx}`,
      params,
    )

    const updatedRes = await pool.query(
      `SELECT ${CENTER_SELECT_FIELDS} FROM centers c WHERE c.id = $1`,
      [id],
    )
    const center = updatedRes.rows[0]

    logUpdate({
      actorEmail: auth.sessionEmail,
      actorRole: auth.role,
      table: 'centers',
      recordId: id,
      oldRecord: {
        short_code: oldCenter.short_code,
        full_name: oldCenter.full_name,
        status: oldCenter.status,
        tag: oldCenter.tag,
      },
      newRecord: {
        short_code: oldCenter.short_code,
        full_name: oldCenter.full_name,
        status: nextStatus ?? oldCenter.status,
        tag: hasTag ? (nextTag ?? null) : oldCenter.tag,
      },
      ...getRequestMeta(request),
    })

    return NextResponse.json({ success: true, center })
  } catch (err) {
    console.error('[PATCH /api/app-auth/centers]', err)
    return NextResponse.json(
      { success: false, error: 'Không thể cập nhật trạng thái cơ sở' },
      { status: 500 },
    )
  }
}
