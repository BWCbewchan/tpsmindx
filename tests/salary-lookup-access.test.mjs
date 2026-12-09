import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const teacher = { code: 'daitk', full_name: 'Trần Kỳ Đại', work_email: 'kydai2507@mindx.net.vn' }
let authenticated = false
let allowed = false
let queries = 0
const mocks = {
  '@/lib/datasource-api-auth': { requireBearerSession: async () => authenticated
    ? { ok: true, resolvedAccess: {} }
    : { ok: false, response: { status: 401 } } },
  '@/lib/menu-permissions': { checkHrefPermission: () => allowed },
  '@/lib/db': { default: { query: async (_sql, params) => {
    queries++
    assert.deepEqual(Array.from(params), ['daitk'])
    return { rows: [teacher] }
  } } },
  'next/server': { NextResponse: { json: (body, init) => ({ status: init?.status || 200, body }) } },
}
const source = fs.readFileSync(new URL('../app/api/salary-deals/teachers/route.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const exports = {}
vm.runInNewContext(compiled, { exports, console, require: name => {
  assert.ok(name in mocks, `Unexpected import: ${name}`)
  return mocks[name]
} })

test('salary teacher lookup requires registration access and limits empty searches', async () => {
  const request = query => ({ nextUrl: new URL(`https://example.test/api/salary-deals/teachers?q=${query}`) })
  assert.equal((await exports.GET(request('daitk'))).status, 401)
  assert.equal(queries, 0)

  authenticated = true
  assert.equal((await exports.GET(request('daitk'))).status, 403)
  assert.equal(queries, 0)

  allowed = true
  const short = await exports.GET(request('d'))
  assert.equal(short.status, 200)
  assert.deepEqual(Array.from(short.body.teachers), [])
  assert.equal(queries, 0)

  const found = await exports.GET(request('daitk'))
  assert.equal(found.status, 200)
  assert.equal(found.body.teachers[0].work_email, 'kydai2507@mindx.net.vn')
  assert.equal(queries, 1)
})
