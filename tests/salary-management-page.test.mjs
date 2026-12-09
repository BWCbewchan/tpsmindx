import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/admin/deal-luong?type=salary_reduction' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.Event = dom.window.Event
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')

let auth = {
  user: { email: 'banghh@mindx.com.vn', role: 'manager', userRoles: ['CL'], permissions: ['/admin/tao-deal-luong'] },
  token: null,
  isLoading: false,
}
const fetched = []
const sampleDeals = [
  {
    id: 99,
    deal_type: 'salary_reduction',
    submitter_email: 'banghh@mindx.com.vn',
    submitter_name: 'Huỳnh Hải Bằng',
    manager_email: 'banghh@mindx.com.vn',
    manager_name: 'Huỳnh Hải Bằng',
    request_area: 'HCM - Khu Tên Lửa',
    assigned_tegl_email: 'anhpnh@mindx.com.vn',
    teacher_name: 'Trần Kỳ Đại',
    teacher_codename: 'daitk',
    teacher_email: 'kydai2507@mindx.net.vn',
    class_code: 'HCM-C4K-01',
    status: 'pending',
    created_at: '2026-12-09T08:00:00.000Z',
  },
]
const mockFetch = async (url) => {
  fetched.push(String(url))
  return { ok: true, json: async () => ({ success: true, data: sampleDeals }) }
}
const icon = () => null

function loadTs(relPath, deps = {}) {
  const source = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports, window, document, console, URLSearchParams,
    fetch: mockFetch,
    require: name => {
      assert.ok(name in deps, `Unexpected import: ${name}`)
      return deps[name]
    },
  })
  return exports
}

const adminPermissionRoutes = loadTs('../lib/admin-permission-routes.ts')
const hcOperationsAccess = loadTs('../lib/hc-operations-access.ts')
const lectureReviewCalendarAccess = loadTs('../lib/lecture-review-calendar-access.ts', {
  '@/lib/hc-operations-access': hcOperationsAccess,
})
const menuPermissions = loadTs('../lib/menu-permissions.ts', {
  '@/lib/admin-permission-routes': adminPermissionRoutes,
  '@/lib/hc-operations-access': hcOperationsAccess,
  '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
})
const salaryTabs = loadTs('../lib/salary-request-tabs.ts')

const Page = loadTs('../app/admin/deal-luong/page.tsx', {
  '@/components/PageContainer': { PageContainer: ({ children, description, headerActions }) => React.createElement('main', null, React.createElement('p', null, description), headerActions, children) },
  '@/components/ui/button': { Button: ({ children, ...props }) => React.createElement('button', props, children) },
  '@/components/ui/modal': { Modal: ({ open, children }) => open ? React.createElement('div', { role: 'dialog' }, children) : null },
  '@/lib/auth-headers': { authHeaders: () => ({}) },
  '@/lib/auth-context': { useAuth: () => auth },
  '@/lib/app-toast': { toast: { error() {}, success() {} } },
  '@/lib/menu-permissions': menuPermissions,
  '@/lib/use-query-state': { useQueryState: (_key, fallback) => React.useState(fallback) },
  '@/lib/salary-request-tabs': salaryTabs,
  'lucide-react': { Check: icon, Eye: icon, Minus: icon, Plus: icon, Search: icon, X: icon },
  'next/navigation': { useRouter: () => ({ push() {} }) },
  'react': React,
  'react/jsx-runtime': await import('react/jsx-runtime'),
}).default

test('leader loads salary tracking table with cookie session (no token) and stays read-only', async () => {
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(Page))
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  assert.ok(fetched.includes('/api/salary-deals'), 'must fetch deals even when token is null (cookie session)')
  assert.match(document.body.textContent, /Trần Kỳ Đại/)
  assert.match(document.body.textContent, /Chờ TEGL/)
  assert.match(document.body.textContent, /Chi tiết/)
  assert.doesNotMatch(document.body.textContent, /Duyệt đơn/, 'leader must not get review action')
  await act(async () => root.unmount())
})

test('assigned TEGL sees Duyệt đơn button on pending request', async () => {
  auth = {
    user: { email: 'anhpnh@mindx.com.vn', role: 'manager', userRoles: ['TEGL'], permissions: ['/admin/deal-luong'] },
    token: null,
    isLoading: false,
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(Page))
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  assert.match(document.body.textContent, /Trần Kỳ Đại/)
  assert.match(document.body.textContent, /Duyệt đơn/, 'assigned TEGL must see Duyệt đơn')
  await act(async () => root.unmount())
})
