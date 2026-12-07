import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(
  new URL('../app/api/check-admin/route.ts', import.meta.url),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText

function loadRoute(resolvedAccess) {
  const exports = {}
  const dependencies = {
    '@/lib/app-user-access': {
      resolveAppUserAccessForEmail: async () => resolvedAccess,
    },
    '@/lib/datasource-api-auth': {
      rejectIfEmailNotSelf: () => null,
      requireBearerSession: async () => ({
        ok: true,
        sessionEmail: 'leader@example.test',
        privileged: false,
        resolvedAccess,
      }),
    },
    '@/lib/rate-limit-memory': {
      clientIpFromRequest: () => '127.0.0.1',
      rateLimitOr429: () => null,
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
  return exports
}

test('database outage is not reported as a teacher account without permissions', async () => {
  const route = loadRoute({
    found: false,
    unavailable: true,
    email: 'leader@example.test',
    role: 'teacher',
    isAdmin: false,
    permissions: [],
    userRoles: [],
    assignedCenters: [],
  })
  const response = await route.GET({
    nextUrl: { searchParams: new URLSearchParams() },
  })

  assert.equal(response.status, 503)
  assert.equal(response.body.success, false)
  assert.match(response.body.error, /không thể kiểm tra quyền/i)
})
