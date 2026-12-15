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
  '@/components/ui/badge': { Badge: ({ children }) => React.createElement('span', { 'data-badge': 'true' }, children) },
  '@/components/ui/button': { Button: ({ children, ...props }) => React.createElement('button', props, children) },
  '@/components/ui/modal': { Modal: ({ open, children }) => open ? React.createElement('div', { role: 'dialog' }, children) : null },
  '@/components/ui/stepper': {
    Stepper: ({ steps }) => React.createElement('ol', { 'data-stepper': 'true' }, steps.map(s => React.createElement('li', { key: s.id, 'data-status': s.status }, `${s.id}:${s.label}`))),
  },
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
  assert.doesNotMatch(document.body.textContent, /Duyệt đơn|duyệt cuối/i, 'no heavy review wording')
  const actionButtons = Array.from(document.querySelectorAll('tbody button')).map(b => b.textContent.trim())
  assert.deepEqual(actionButtons, ['Chi tiết'], 'leader must not get Xác nhận action')
  await act(async () => root.unmount())
})

test('assigned TEGL sees Xác nhận button on pending request and opens phase stepper modal', async () => {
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
  const reviewBtn = Array.from(document.querySelectorAll('tbody button')).find(b => b.textContent.trim() === 'Xác nhận')
  assert.ok(reviewBtn, 'assigned TEGL must see Xác nhận button')
  await act(async () => { reviewBtn.click() })

  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog, 'detail modal opens')
  const stepper = dialog.querySelector('[data-stepper="true"]')
  assert.ok(stepper, 'detail modal shows phase stepper')
  assert.match(stepper.textContent, /1:Gửi phiếu/)
  assert.match(stepper.textContent, /2:TEGL xác nhận/)
  assert.match(stepper.textContent, /3:TEGL\+ xác nhận/)
  assert.match(stepper.textContent, /4:Hoàn tất/)
  assert.doesNotMatch(dialog.textContent, /TEGL khu vực/, 'old TEGL status box removed')
  assert.doesNotMatch(dialog.textContent, /Chưa duyệt · —/, 'old empty reviewer cards removed')
  const confirmBtn = Array.from(dialog.querySelectorAll('button')).find(b => b.textContent.trim() === 'Xác nhận')
  assert.ok(confirmBtn, 'confirm button must say Xác nhận')
  assert.doesNotMatch(dialog.textContent, /Duyệt đơn|duyệt cuối|Duyệt và chuyển TEGL\+/i, 'old approve wording removed')

  await act(async () => root.unmount())
})

test('TEGL+ sees Xác nhận and Từ chối buttons on tegl_approved request', async () => {
  sampleDeals[0] = { ...sampleDeals[0], status: 'tegl_approved', tegl_name: 'Phan Ngọc Hoàng Anh' }
  auth = {
    user: { email: 'vuth@mindx.com.vn', role: 'manager', userRoles: ['TEGL+'], permissions: ['/admin/deal-luong'] },
    token: null,
    isLoading: false,
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(Page))
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  const reviewBtn = Array.from(document.querySelectorAll('tbody button')).find(b => b.textContent.trim() === 'Xác nhận')
  assert.ok(reviewBtn, 'TEGL+ must see Xác nhận button on tegl_approved deal')
  await act(async () => { reviewBtn.click() })

  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog, 'detail modal opens for TEGL+')
  assert.match(dialog.textContent, /TEGL\+ xác nhận phiếu/)
  assert.ok(Array.from(dialog.querySelectorAll('button')).some(b => b.textContent.trim() === 'Xác nhận'), 'TEGL+ sees Xác nhận')
  assert.ok(Array.from(dialog.querySelectorAll('button')).some(b => b.textContent.trim() === 'Từ chối'), 'TEGL+ sees Từ chối')

  await act(async () => root.unmount())
})
