import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/admin/tao-deal-luong' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.Event = dom.window.Event
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')

const auth = { user: { email: 'banghh@mindx.com.vn' }, token: null, isLoading: false }
const params = new URLSearchParams('type=salary_deal')
const fetched = []
const teacher = { code: 'daitk', full_name: 'Trần Kỳ Đại', work_email: 'kydai2507@mindx.net.vn' }
let availableLeaders = [
  { email: auth.user.email, full_name: 'Huỳnh Hải Bằng', role_code: 'CL', area: 'HCM 4' },
  { email: 'other@mindx.com.vn', full_name: 'Quản lý khác', role_code: 'TC', area: 'HCM 4' },
]
const mockFetch = async (url) => {
  fetched.push(String(url))
  const payload = String(url).includes('/leaders')
    ? { success: true, leaders: availableLeaders }
    : { success: true, teachers: [teacher] }
  return { ok: true, json: async () => payload }
}
const icon = () => null
const mocks = {
  '@/components/PageContainer': { PageContainer: ({ children, headerActions }) => React.createElement('main', null, headerActions, children) },
  '@/components/lecture-review/SearchableSelect': {
    SearchableSelect: ({ value, onChange, options, placeholder }) =>
      React.createElement('select', { value, onChange: event => onChange(event.target.value) },
        React.createElement('option', { value: '' }, placeholder),
        options.map(option => React.createElement('option', { key: option.value, value: option.value, 'data-subtext': option.subtext || '' }, option.label))),
  },
  '@/components/ui/button': { Button: ({ children, ...props }) => React.createElement('button', props, children) },
  '@/lib/auth-headers': { authHeaders: () => ({}) },
  '@/lib/auth-context': { useAuth: () => auth },
  '@/lib/app-toast': { toast: { error() {}, success() {} } },
  '@/lib/menu-permissions': { checkHrefPermission: () => true },
  '@/lib/salary-rank-table': (() => {
    const rankExports = {}
    const rankSource = fs.readFileSync(new URL('../lib/salary-rank-table.ts', import.meta.url), 'utf8')
    vm.runInNewContext(ts.transpileModule(rankSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: rankExports, Math })
    return rankExports
  })(),
  'lucide-react': { ArrowRight: icon, CheckCircle2: icon, Info: icon, Loader2: icon, Mail: icon, Search: icon, Send: icon, UserRound: icon },
  'next/link': { default: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children) },
  'next/navigation': { useSearchParams: () => params },
  'react': React,
  'react/jsx-runtime': await import('react/jsx-runtime'),
}

const source = fs.readFileSync(new URL('../app/admin/tao-deal-luong/page.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText
const exports = {}
vm.runInNewContext(compiled, {
  exports, window, document, console, URLSearchParams, AbortController,
  fetch: mockFetch,
  require: name => {
    assert.ok(name in mocks, `Unexpected import: ${name}`)
    return mocks[name]
  },
})

test('cookie session loads and selects current manager, codename fills teacher details', async () => {
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(exports.default))
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  assert.ok(fetched.some(url => url.includes('/salary-deals/leaders')), 'leader list must load without a browser token')
  const manager = document.querySelector('select')
  assert.equal(manager.value, 'banghh@mindx.com.vn')
  assert.equal(manager.querySelectorAll('option').length, 3, 'manager dropdown remains changeable')
  const managerSubtexts = Array.from(manager.querySelectorAll('option')).map(o => o.getAttribute('data-subtext')).filter(Boolean)
  assert.equal(managerSubtexts.length, 0, 'manager options must not show CL/area subtext')
  assert.match(document.body.textContent, /Lưu ý khi deal lương/)

  const code = document.getElementById('salary-teacher-code')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(code, 'daitk')
    code.dispatchEvent(new window.Event('input', { bubbles: true }))
    code.dispatchEvent(new window.Event('change', { bubbles: true }))
    code.dispatchEvent(new window.FocusEvent('blur', { bubbles: true }))
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)) })

  assert.ok(fetched.some(url => url.includes('/salary-deals/teachers?q=daitk')))
  const name = document.getElementById('salary-teacher-name')
  const email = document.querySelector('input[type="email"]')
  assert.equal(name.value, 'Trần Kỳ Đại')
  assert.equal(email.value, 'kydai2507@mindx.net.vn')

  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(code, 'different-code')
    code.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.equal(name.value, '', 'changing codename clears the previous teacher name')
  assert.equal(email.value, '', 'changing codename clears the previous teacher email')

  const requestType = document.querySelectorAll('select')[1]
  await act(async () => {
    requestType.value = 'bonus'
    requestType.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.match(document.body.textContent, /Lưu ý khi xin Bonus/)
  await act(async () => {
    requestType.value = 'salary_reduction'
    requestType.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.match(document.body.textContent, /Lưu ý khi hạ lương/)
  assert.match(document.body.textContent, /Bảng bậc lương \(rank\) tham chiếu/)
  assert.match(document.body.textContent, /T0/)
  assert.ok(document.querySelectorAll('strong').length > 0, 'important notice words are bold')
  const fields = Array.from(document.querySelectorAll('input[id^="salary-"]')).map(input => input.id)
  assert.deepEqual(fields.slice(0, 3), ['salary-teacher-code', 'salary-teacher-name', 'salary-teacher-email'], 'Mã LMS first, name beside it, Gmail below')
  assert.match(document.body.textContent, /Mã LMS/)
  assert.doesNotMatch(document.body.textContent, /Codename/i)
  await act(async () => root.unmount())
})

test('empty leader list shows a recoverable error instead of a silent empty dropdown', async () => {
  availableLeaders = []
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(exports.default))
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(document.querySelector('select').value, '')
  assert.match(document.body.textContent, /Chưa có quản lý phù hợp trong danh sách/)
  assert.match(document.body.textContent, /Tải lại/)
  await act(async () => root.unmount())
})
