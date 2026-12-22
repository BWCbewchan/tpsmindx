import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { randomBytes } from 'node:crypto'
import ts from 'typescript'

function loadTs(relPath, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  vm.runInNewContext(output, {
    exports,
    console,
    process,
    URL,
    Date,
    Intl,
    Set,
    Map,
    Number,
    Boolean,
    String,
    Array,
    Error,
    ...globals,
    require(name) {
      assert.ok(name in dependencies, `Missing dependency: ${name}`)
      return dependencies[name]
    },
  })
  return exports
}

const genUtils = loadTs('../lib/hr-gen-utils.ts')

function loadScheduleModule(mockQuery) {
  return loadTs('../lib/hr-public-training-schedule.ts', {
    'node:crypto': { randomBytes },
    '@/lib/db': { default: { query: mockQuery } },
    '@/lib/hr-gen-utils': genUtils,
  })
}

test('public training token generator produces valid URL-safe tokens and validator rejects unsafe values', () => {
  const mod = loadScheduleModule(async () => ({ rows: [] }))
  const seen = new Set()
  for (let i = 0; i < 20; i++) {
    const token = mod.generatePublicTrainingToken()
    assert.equal(mod.isValidPublicTrainingToken(token), true)
    assert.ok(token.length >= 24 && token.length <= 64)
    seen.add(token)
  }
  assert.equal(seen.size, 20)
  for (const bad of ['', 'short', 'has space in token 1234', '../etc/passwd/12345678', 'a'.repeat(65), 'token$with!bad@chars']) {
    assert.equal(mod.isValidPublicTrainingToken(bad), false, `should reject ${bad}`)
  }
})

test('inferGenRegionScope derives regional scope accurately for HCM, HN, Tinh, and legacy GENs', () => {
  const mod = loadScheduleModule(async () => ({ rows: [] }))
  assert.deepEqual({ ...mod.inferGenRegionScope('HCM 255', []) }, { scope: 'south', label: 'Miền Nam (HCM)' })
  assert.deepEqual({ ...mod.inferGenRegionScope('HN 12', []) }, { scope: 'north', label: 'Miền Bắc (HN)' })
  assert.deepEqual({ ...mod.inferGenRegionScope('Tỉnh 22', ['3', '3']) }, { scope: 'south', label: 'Tỉnh Nam' })
  assert.deepEqual({ ...mod.inferGenRegionScope('Tỉnh 22', ['4', '5']) }, { scope: 'north', label: 'Tỉnh Bắc / Trung' })
  assert.deepEqual({ ...mod.inferGenRegionScope('Tỉnh 22', ['3', '4']) }, { scope: 'all', label: 'Tỉnh' })
  assert.deepEqual({ ...mod.inferGenRegionScope('GEN 233', ['1', '1']) }, { scope: 'south', label: 'Miền Nam' })
  assert.deepEqual({ ...mod.inferGenRegionScope('GEN 233', ['2', '4']) }, { scope: 'north', label: 'Miền Bắc' })
  assert.deepEqual({ ...mod.inferGenRegionScope('GEN 233', ['1', '2']) }, { scope: 'all', label: 'Toàn quốc' })
})

test('matchManagingLeader matches campus and prioritizes work block leader role (CL/RL/AL then TE)', () => {
  const mod = loadScheduleModule(async () => ({ rows: [] }))
  const leaders = [
    {
      code: 'CL01',
      fullName: 'Nguyễn Coding Leader',
      roleCode: 'CL',
      roleName: 'Coding Leader',
      area: 'HCM 1',
      areas: ['HCM 1'],
      centers: ['HCM - Lũy Bán Bích', 'HCM - Quang Trung'],
      courses: 'Coding',
      phone: '0901111111',
      email: 'cl@mindx.com.vn',
      regionScope: 'south',
    },
    {
      code: 'RL01',
      fullName: 'Trần Robotics Leader',
      roleCode: 'RL',
      roleName: 'Robotics Leader',
      area: 'HCM 1',
      areas: ['HCM 1'],
      centers: ['HCM - Lũy Bán Bích'],
      courses: 'Robotics',
      phone: '0902222222',
      email: 'rl@mindx.com.vn',
      regionScope: 'south',
    },
    {
      code: 'AL01',
      fullName: 'Lê Art Leader',
      roleCode: 'AL',
      roleName: 'Art Leader',
      area: 'HN 1',
      areas: ['HN 1'],
      centers: ['HN - 107 Nguyễn Phong Sắc'],
      courses: 'Art',
      phone: '0903333333',
      email: 'al@mindx.com.vn',
      regionScope: 'north',
    },
    {
      code: 'TE01',
      fullName: 'Phạm Teaching Executive',
      roleCode: 'TE',
      roleName: 'Teaching Executive',
      area: 'HN 1',
      areas: ['HN 1'],
      centers: ['HN - 107 Nguyễn Phong Sắc'],
      courses: 'All',
      phone: '0904444444',
      email: 'te@mindx.com.vn',
      regionScope: 'north',
    },
  ]

  assert.equal(mod.matchManagingLeader('HCM - Lũy Bán Bích | LBB', 'Coding', leaders), 'Nguyễn Coding Leader')
  assert.equal(mod.matchManagingLeader('HCM - Lũy Bán Bích', 'Robotics', leaders), 'Trần Robotics Leader')
  assert.equal(mod.matchManagingLeader('HN - 107 Nguyễn Phong Sắc', 'Art & Design', leaders), 'Lê Art Leader')
  // Falls back to TE at the same center when exact work-block leader does not exist
  assert.equal(mod.matchManagingLeader('HN - 107 Nguyễn Phong Sắc', 'Coding', leaders), 'Phạm Teaching Executive')
  // Unmatched center returns empty string
  assert.equal(mod.matchManagingLeader('Đà Nẵng - Hải Châu', 'Coding', leaders), '')
})

test('loadPublicTrainingScheduleByToken rejects invalid/inactive links and strictly scopes payload to linked GEN', async () => {
  const queries = []
  const validToken = 'AbCdEfGhIjKlMnOpQrStUvWx'
  const mod = loadScheduleModule(async (sql, params) => {
    queries.push({ sql, params })
    if (sql.includes('FROM hr_gen_public_links l')) {
      if (params[0] !== validToken) return { rows: [] }
      return { rows: [{ gen_id: 957, gen_name: 'HCM 255' }] }
    }
    if (sql.includes('FROM hr_training_sessions s')) {
      assert.equal(params[0], 957)
      return {
        rows: [
          {
            id: 10,
            session_number: 1,
            title: 'Training Day 1: Orientation',
            session_date: '2026-12-24',
            start_time: '09:00',
            end_time: '12:00',
            training_mode: 'offline',
            location: 'Phòng 302',
            center_name: 'HCM - Lũy Bán Bích',
            center_address: '261 Lũy Bán Bích, Tân Phú',
            center_map_url: 'https://maps.google.com/?q=LBB',
            mentor_name: 'Mentor A',
            mentor_email: 'mentora@mindx.com.vn',
            status: 'scheduled',
          },
          {
            id: 11,
            session_number: 2,
            title: 'Training Day 2: Demo',
            session_date: '2026-12-26',
            start_time: '14:00',
            end_time: '17:00',
            training_mode: 'online',
            location: 'https://meet.google.com/abc-defg-hij',
            center_name: '',
            center_address: null,
            center_map_url: null,
            mentor_name: 'Mentor B',
            mentor_email: 'mentorb@mindx.com.vn',
            status: 'scheduled',
          },
        ],
      }
    }
    if (sql.includes('FROM hr_candidates')) {
      assert.equal(params[0], 957)
      assert.ok(sql.includes('current_gen_id = $1 OR (current_gen_id IS NULL AND gen_id = $1)'))
      return {
        rows: [
          {
            id: 101,
            candidate_code: 'UV25501',
            full_name: 'Nguyễn Văn An',
            desired_campus: 'HCM - Lũy Bán Bích',
            region_code: '1',
            work_block: 'Coding',
            email: 'an@gmail.com',
            phone: '0901234567',
            facebook_url: 'https://fb.com/an',
            status: 'in_training',
          },
        ],
      }
    }
    if (sql.includes('FROM teaching_leaders tl')) {
      assert.ok(sql.includes("COALESCE(tl.areas, '[]'::jsonb)"), 'teaching_leaders.areas must coalesce with jsonb')
      return {
        rows: [
          {
            code: 'TE02',
            full_name: 'Trần TE',
            role_code: 'TE',
            role_name: 'Teaching Executive',
            area: 'HCM 1',
            areas: ['HCM 1'],
            center_text: '',
            courses: 'All',
            email: 'te@mindx.com.vn',
            phone: '0911111111',
            assigned_centers: ['HCM - Lũy Bán Bích'],
          },
          {
            code: 'CL02',
            full_name: 'Lê Coding Leader',
            role_code: 'CL',
            role_name: 'Coding Leader',
            area: 'HCM 1',
            areas: ['HCM 1'],
            center_text: '',
            courses: 'Coding',
            email: 'cl@mindx.com.vn',
            phone: '0922222222',
            assigned_centers: ['HCM - Lũy Bán Bích'],
          },
        ],
      }
    }
    if (sql.includes('FROM hr_candidate_training_records r')) {
      assert.equal(params[0], 957)
      return {
        rows: [
          { candidate_id: 101, session_number: 1, attendance: true, score: 9.0, absence_note: '' },
          { candidate_id: 101, session_number: 2, attendance: false, score: 8.0, absence_note: 'Bận thi' },
        ],
      }
    }
    if (sql.includes('FROM hr_candidate_assessments')) {
      return {
        rows: [{ candidate_id: 101, assessment_type: 'demo_teaching', total_score: 8.5, is_passed: true }],
      }
    }
    return { rows: [] }
  })

  // Bad token syntax never hits DB
  assert.equal(await mod.loadPublicTrainingScheduleByToken('bad'), null)
  assert.equal(queries.length, 0)

  // Unknown token returns null
  assert.equal(await mod.loadPublicTrainingScheduleByToken('ZZZZZZZZZZZZZZZZZZZZZZZZ'), null)

  // Valid token returns complete GEN-scoped payload
  const payload = await mod.loadPublicTrainingScheduleByToken(validToken)
  assert.ok(payload)
  assert.equal(payload.gen.id, 957)
  assert.equal(payload.gen.label, 'HCM 255')
  assert.equal(payload.gen.type, 'HCM')
  assert.equal(payload.gen.regionScope, 'south')
  assert.equal(payload.sessions.length, 2)
  assert.equal(payload.sessions[0].trainingMode, 'offline')
  assert.equal(payload.sessions[1].trainingMode, 'online')
  // Leaders sorted with CL before TE inside same area
  assert.deepEqual([...payload.leaders.map(l => l.roleCode)], ['CL', 'TE'])
  assert.equal(payload.candidates.length, 1)
  assert.equal(payload.candidates[0].managingLeader, 'Lê Coding Leader')
  assert.equal(payload.candidates[0].attendanceScore, 5)
  assert.equal(payload.candidates[0].avgTestScore, 8.5)
  assert.equal(payload.candidates[0].sessions.length, 2)
})

test('getOrCreateGenPublicLink creates, reuses active, reactivates disabled, and rotates tokens cleanly', async () => {
  const store = new Map()
  const mod = loadScheduleModule(async (sql, params) => {
    if (sql.includes('FROM hr_gen_catalog')) {
      return params[0] === 500 ? { rows: [{ id: 500, gen_name: 'HN 18' }] } : { rows: [] }
    }
    if (sql.startsWith('SELECT id, gen_id, token')) {
      const row = store.get(params[0])
      return { rows: row ? [row] : [] }
    }
    if (sql.startsWith('INSERT INTO hr_gen_public_links')) {
      const row = {
        id: 1,
        gen_id: params[0],
        token: params[1],
        is_active: true,
        created_at: '2026-12-22T00:00:00Z',
        updated_at: '2026-12-22T00:00:00Z',
      }
      store.set(params[0], row)
      return { rows: [row] }
    }
    if (sql.startsWith('UPDATE hr_gen_public_links')) {
      const row = store.get(params[0])
      if (!row) return { rows: [] }
      if (sql.includes('SET is_active = TRUE')) {
        row.is_active = true
      } else {
        row.is_active = Boolean(params[1])
      }
      return { rows: [row] }
    }
    return { rows: [] }
  })

  // Missing GEN returns null
  assert.equal(await mod.getOrCreateGenPublicLink(999, 'hr@mindx.com.vn'), null)

  // First creation generates token
  const created = await mod.getOrCreateGenPublicLink(500, 'hr@mindx.com.vn')
  assert.ok(created)
  assert.equal(created.genLabel, 'HN 18')
  assert.equal(mod.isValidPublicTrainingToken(created.token), true)

  // Second call reuses the same token
  const reused = await mod.getOrCreateGenPublicLink(500, 'hr@mindx.com.vn')
  assert.equal(reused.token, created.token)

  // Disable then getOrCreate reactivates same token
  const disabled = await mod.toggleGenPublicLink(500, false, 'hr@mindx.com.vn')
  assert.equal(disabled.is_active, false)
  const reactivated = await mod.getOrCreateGenPublicLink(500, 'hr@mindx.com.vn')
  assert.equal(reactivated.is_active, true)
  assert.equal(reactivated.token, created.token)

  // Rotate generates a brand-new token
  const rotated = await mod.getOrCreateGenPublicLink(500, 'hr@mindx.com.vn', true)
  assert.notEqual(rotated.token, created.token)
  assert.equal(mod.isValidPublicTrainingToken(rotated.token), true)
})
