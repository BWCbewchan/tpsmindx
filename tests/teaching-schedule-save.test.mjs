import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(
  new URL('../app/api/teaching-schedules/route.ts', import.meta.url),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText

function harness() {
  const events = []
  const clientQueries = []
  const client = {
    query: async (sql, params = []) => {
      const normalized = String(sql).replace(/\s+/g, ' ').trim()
      events.push(`client:${normalized.split(' ')[0]}`)
      clientQueries.push({ sql: normalized, params })
      if (normalized.includes('RETURNING id, work_date')) {
        const rows = JSON.parse(params[4]).map((entry, index) => ({
          id: index + 100,
          work_date: entry.work_date,
        }))
        return { rows }
      }
      return { rows: [] }
    },
    release: () => events.push('release'),
  }
  const pool = {
    query: async sql => {
      events.push('pool:query')
      if (String(sql).includes('FROM teaching_leaders')) {
        return {
          rows: [{
            code: 'I4916',
            full_name: 'Nguyen Test',
            role_code: 'TE',
            role_name: 'Teaching Executive',
            area: 'HCM',
          }],
        }
      }
      return { rows: [] }
    },
    connect: async () => {
      events.push('pool:connect')
      return client
    },
  }
  const exports = {}
  const dependencies = {
    '@/lib/api-security': { requireSameOriginMutation: () => null },
    '@/lib/center-access': {
      getAccessibleCenters: async () => [{
        id: 1,
        full_name: 'MindX Test',
        short_code: 'TEST',
        region: 'HCM',
      }],
      getAllActiveCenters: async () => [{
        id: 1,
        full_name: 'MindX Test',
        short_code: 'TEST',
        region: 'HCM',
      }],
    },
    '@/lib/datasource-api-auth': {
      requireBearerSession: async () => ({
        ok: true,
        sessionEmail: 'nguyen@example.test',
        resolvedAccess: {
          role: 'manager',
          userRoles: ['TE'],
          unavailable: false,
        },
      }),
    },
    '@/lib/db': { __esModule: true, default: pool },
    '@/lib/teaching-schedule': {
      TEACHING_SCHEDULE_ALLOWED_ROLE_CODES: ['TE'],
      TEACHING_SCHEDULE_MANUAL_ROSTER: [],
      TEACHING_SCHEDULE_SESSIONS: {
        morning: { label: 'Sáng', from: '08:00', to: '12:00' },
        afternoon: { label: 'Chiều', from: '13:30', to: '17:30' },
      },
      getTeachingSchedulePattern: value => value === 'morning_afternoon'
        ? { sessions: ['morning', 'afternoon'] }
        : undefined,
      isOnsiteTeachingSchedulePattern: value => value === 'morning_afternoon',
      isTeachingSchedulePattern: value => value === 'morning_afternoon',
    },
    'next/server': {
      NextResponse: {
        json: (body, options) => ({ body, status: options?.status ?? 200 }),
      },
    },
  }

  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      assert.ok(name in dependencies, `Unexpected import ${name}`)
      return dependencies[name]
    },
    console,
  })

  return { api: exports, events, clientQueries }
}

test('weekday save authenticates before taking the transaction connection and only replaces target dates', async () => {
  const h = harness()
  const replaceDates = ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']
  const response = await h.api.PUT({
    json: async () => ({
      month: '2026-12',
      replaceDates,
      entries: replaceDates.map(date => ({
        date,
        pattern: 'morning_afternoon',
        centreIds: [1, 1],
        flexible: false,
        note: '',
      })),
    }),
  })

  assert.equal(response.status, 200)
  assert.equal(response.body.saved, 4)
  assert.ok(h.events.indexOf('pool:connect') > h.events.lastIndexOf('pool:query'))

  const deleteQuery = h.clientQueries.find(item => item.sql.startsWith('DELETE'))
  assert.ok(deleteQuery)
  assert.match(deleteQuery.sql, /work_date = ANY\(\$2::date\[\]\)/)
  assert.doesNotMatch(deleteQuery.sql, /BETWEEN|CURRENT_DATE/)
  assert.deepEqual(Array.from(deleteQuery.params[1]), replaceDates)

  assert.equal(
    h.clientQueries.filter(item => item.sql.startsWith('INSERT INTO teaching_monthly_schedules')).length,
    1,
  )
  assert.equal(
    h.clientQueries.filter(item => item.sql.startsWith('INSERT INTO dangky_lich_lam')).length,
    1,
  )
})
