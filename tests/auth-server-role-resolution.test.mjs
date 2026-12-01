import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(
  new URL('../lib/auth-server.ts', import.meta.url),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText

function access(overrides = {}) {
  return {
    found: true,
    email: 'hoteaching@mindx.com.vn',
    role: 'super_admin',
    isAdmin: true,
    permissions: [],
    userRoles: [],
    isAppUser: true,
    isActive: true,
    assignedCenters: [],
    ...overrides,
  }
}

function harness({ query, resolveAccess } = {}) {
  const queries = []
  const resolvedEmails = []
  const errors = []
  const exports = {}
  const dependencies = {
    '@/lib/app-user-access': {
      resolveAppUserAccessForEmail: async email => {
        resolvedEmails.push(email)
        return resolveAccess?.(email) ?? access({ email, role: 'teacher' })
      },
    },
    '@/lib/api-security': { requireSameOriginMutation: () => null },
    '@/lib/datasource-api-auth': {
      requireBearerSession: async () => ({ ok: false, response: { status: 401 } }),
    },
    '@/lib/db': {
      __esModule: true,
      default: {
        query: async (sql, params) => {
          queries.push({ sql, params })
          return query?.(sql, params) ?? { rows: [] }
        },
      },
    },
    '@/lib/security-identity': {
      normalizeAuthenticatedEmail: value => String(value || '').trim().toLowerCase() || null,
    },
    'next/server': {
      NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) },
    },
  }

  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      assert.ok(name in dependencies, `Unexpected import ${name}`)
      return dependencies[name]
    },
    console: { error: (...args) => errors.push(args) },
  })

  return { api: exports, errors, queries, resolvedEmails }
}

test('reuses matching server-resolved access without a duplicate database query', async () => {
  const h = harness({
    query: () => {
      throw new Error('pool exhausted')
    },
  })

  const role = await h.api.getDbRoleForEmail(
    ' HOTeaching@mindx.com.vn ',
    access(),
  )

  assert.equal(role, 'super_admin')
  assert.equal(h.queries.length, 0)
  assert.equal(h.resolvedEmails.length, 0)
  assert.equal(h.errors.length, 0)
})

test('an inactive matching account remains denied without another database query', async () => {
  const h = harness()

  const role = await h.api.getDbRoleForEmail(
    'hoteaching@mindx.com.vn',
    access({ isActive: false }),
  )

  assert.equal(role, null)
  assert.equal(h.queries.length, 0)
})

test('never reuses pre-resolved access belonging to a different email', async () => {
  const h = harness({
    query: () => ({ rows: [{ role: 'admin' }] }),
  })

  const role = await h.api.getDbRoleForEmail(
    'other-admin@mindx.com.vn',
    access(),
  )

  assert.equal(role, 'admin')
  assert.equal(h.queries.length, 1)
})

test('keeps the existing resolver fallback for non-elevated database roles', async () => {
  const h = harness({
    query: () => ({ rows: [{ role: 'teacher' }] }),
    resolveAccess: email => access({ email, role: 'manager' }),
  })

  const role = await h.api.getDbRoleForEmail('leader@mindx.com.vn')

  assert.equal(role, 'manager')
  assert.equal(h.queries.length, 1)
  assert.deepEqual(Array.from(h.resolvedEmails), ['leader@mindx.com.vn'])
})

test('fails closed and records the database error when no resolved access exists', async () => {
  const h = harness({
    query: () => {
      throw new Error('connection timeout')
    },
  })

  const role = await h.api.getDbRoleForEmail('admin@mindx.com.vn')

  assert.equal(role, null)
  assert.equal(h.queries.length, 1)
  assert.equal(h.errors.length, 1)
  assert.match(String(h.errors[0][0]), /Failed to resolve database role/)
})
