import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import vm from 'node:vm'
import ts from 'typescript'
import DOMPurify from 'isomorphic-dompurify'

function load(path, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  vm.runInNewContext(output, { exports, console, process, URL, Date, Intl, Set, Number, SyntaxError, Error, ...globals, require(name) { assert.ok(name in dependencies, `Missing dependency: ${name}`); return dependencies[name] } })
  return exports
}
const domain = load('../lib/new-candidates.ts')
const selectSearch = load('../lib/select-search.ts')
const branding = load('../lib/email-branding.ts', { fs: { default: fs }, path: { default: path } })
const contacts = load('../lib/new-candidate-hr-contacts.ts')
const north = contacts.RECRUITMENT_HR_CONTACTS.north
const south = contacts.RECRUITMENT_HR_CONTACTS.south
const emailTemplates = load('../lib/new-candidate-email-templates.ts', { '@/lib/new-candidates': domain, '@/lib/email-branding': branding })
const emailSettings = load('../lib/new-candidate-email-settings.ts')
const deliveryPolicy = load('../lib/email-delivery-policy.ts')
const routes = load('../lib/admin-permission-routes.ts')
const hc = load('../lib/hc-operations-access.ts')
const calendar = load('../lib/lecture-review-calendar-access.ts', { '@/lib/hc-operations-access': hc })
const permissions = load('../lib/menu-permissions.ts', { '@/lib/admin-permission-routes': routes, '@/lib/hc-operations-access': hc, '@/lib/lecture-review-calendar-access': calendar })
const navigation = load('../lib/navigation-search.ts')
const valid = () => ({ ...domain.emptyCandidate(), full_name: 'Ứng viên kiểm thử', email: 'candidate@example.com', subject: 'Coding', center_id: 1 })
const candidate = () => ({ ...valid(), id: 1, version: 2, center_name: 'HN - Cơ sở A', center_tag: 'HN1', center_region: 'HN 1', center_short_code: 'HN-01', interviewer_name: 'Leader A', interviewer_email: 'leader@example.com', interviewer_code: 'TE-1' })
const user = (role, userRoles = []) => ({ role, userRoles, isActive: true, isAdmin: true, permissions: [] })

test('four stages derive statuses and transitions enforce prerequisites, exclusivity and undo', () => {
  let state = { ...valid(), interview_scheduled: false }
  assert.equal(domain.candidateStatus(state), 'new')
  state = domain.toggleRecruitmentStep(state, 'interview_scheduled', true)
  assert.equal(domain.candidateStatus(state), 'scheduled')
  assert.deepEqual(Object.keys(state).sort(), ['failed', 'interview_completed', 'interview_scheduled', 'passed'])
  state = domain.toggleRecruitmentStep(state, 'interview_completed', true)
  assert.equal(domain.candidateStatus(state), 'awaiting_result')
  state = domain.toggleRecruitmentStep(state, 'passed', true)
  assert.equal(domain.candidateStatus(state), 'passed')
  state = domain.toggleRecruitmentStep(state, 'failed', true)
  assert.equal(domain.candidateStatus(state), 'failed'); assert.equal(state.passed, false)
  state = domain.toggleRecruitmentStep(state, 'interview_completed', false)
  assert.equal(domain.candidateStatus(state), 'scheduled'); assert.equal(state.failed, false)
  state = domain.toggleRecruitmentStep(state, 'interview_scheduled', false)
  assert.equal(domain.candidateStatus(state), 'new')
})

test('validation rejects invalid dates, times, email, URLs and conflicting results', () => {
  assert.equal(domain.validateCandidate(valid()).email, 'candidate@example.com')
  for (const patch of [
    { application_date: '2026-02-30' }, { interview_date: 'not-a-date' }, { interview_time: '24:00' },
    { email: 'a@example.com,b@example.com' }, { cv_url: 'javascript:alert(1)' }, { meet_url: 'data:text/html,x' },
    { birth_year: '2000' }, { center_id: '1' }, { subject: 'invalid' }, { note: null },
    { passed: true, failed: true }, { passed: true }, { interview_scheduled: 'true' },
  ]) assert.throws(() => domain.validateCandidate({ ...valid(), ...patch }), domain.CandidateValidationError)
  assert.equal(domain.validateCandidate({ ...valid(), interview_time: '00:00', application_date: '2024-02-29' }).interview_time, '00:00')
})

test('center search matches Vietnamese names, codes, initials and metadata without accents or case', () => {
  const center = { value: '12', label: 'HCM - Lũy Bán Bích', subtext: 'LBB · HCM 2', searchTerms: ['Hồ Chí Minh - Lũy Bán Bích'] }
  for (const query of ['lbb', 'LBB', 'luy ban bich', 'bích', 'HCM lbb', 'ho chi minh', '  ']) assert.equal(selectSearch.matchesSelectSearch(center, query), true, query)
  assert.equal(selectSearch.matchesSelectSearch(center, 'cau giay'), false)
  assert.equal(selectSearch.matchesSelectSearch({ value: '2', label: 'Lũy Bán Bích' }, 'LBB'), true)
  assert.equal(selectSearch.matchesSelectSearch({ value: '3', label: 'Cơ sở Đà Nẵng', searchTerms: ['DN01'] }, 'dn01'), true)
  assert.equal(selectSearch.matchesSelectSearch({ value: '4', label: 'Nguyễn Văn A', subtext: 'TE · leader@example.com' }, 'leader@example.com'), true)
})

test('HR and super admin manage, leaders edit progress/note, outsiders denied even with a route grant', () => {
  for (const account of [user('hr'), user('super_admin'), user('manager', ['HR'])]) {
    assert.equal(permissions.newCandidatePermissions(account).canManage, true)
  }
  for (const role of ['TE', 'CL', 'AL', 'RL', 'leader', 'TEGL', 'TEGL+']) {
    assert.equal(permissions.newCandidatePermissions(user('manager', [role])).allowed, true)
    assert.equal(permissions.newCandidatePermissions(user('manager', [role])).canManage, false)
  }
  for (const account of [user('teacher'), user('admin'), user('candidate', ['HR']), { ...user('hr'), isActive: false }]) {
    account.permissions = [domain.NEW_CANDIDATES_PATH]
    assert.equal(permissions.newCandidatePermissions(account).allowed, false)
  }
})

function literalTabs(path) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const tabs = []
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const field = name => node.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText(file) === name)?.initializer
      const href = field('href'), label = field('label')
      if (href && label && ts.isStringLiteral(href) && ts.isStringLiteral(label)) tabs.push({ href: href.text, label: label.text })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return tabs
}
test('actual sidebar and Dock tabs are searchable by their displayed name using the same permissions', () => {
  for (const file of ['../components/sidebar.tsx', '../components/dock-nav.tsx']) {
    const tabs = literalTabs(file)
    const index = tabs.findIndex(tab => tab.href === domain.NEW_CANDIDATES_PATH)
    assert.ok(index >= 0)
    assert.equal(tabs[index + 1].href, '/admin/hr-candidates')
    const menus = [{ label: 'Đào tạo đầu vào', submenu: tabs.slice(index, index + 2) }]
    for (const account of [user('hr'), user('super_admin'), user('manager', ['CL'])]) {
      const results = navigation.indexNavigationItems(permissions.getFilteredAdminMenuItems(menus, account), [], () => null)
      assert.ok(results.some(item => item.label === domain.NEW_CANDIDATES_TITLE && item.href === domain.NEW_CANDIDATES_PATH))
      assert.equal(permissions.checkHrefPermission(`${domain.NEW_CANDIDATES_PATH}?page=2`, account), true)
    }
    assert.equal(navigation.indexNavigationItems(permissions.getFilteredAdminMenuItems(menus, user('teacher')), [], () => null).length, 0)
  }
})

test('interview targets distinct candidate and interviewer emails; result mail targets the candidate only', () => {
  assert.deepEqual([...domain.candidateEmailRecipients(candidate(), 'interview')], ['candidate@example.com', 'leader@example.com'])
  for (const type of ['pass', 'fail']) assert.deepEqual([...domain.candidateEmailRecipients({ ...candidate(), interviewer_email: '' }, type)], ['candidate@example.com'])
  assert.throws(() => domain.candidateEmailRecipients({ ...candidate(), interviewer_email: '' }, 'interview'))
  assert.throws(() => domain.candidateEmailRecipients({ ...candidate(), interviewer_email: 'CANDIDATE@example.com' }, 'interview'))
  assert.throws(() => domain.candidateEmailRecipients({ email: 'candidate@example.com,attacker@example.com' }, 'interview'))
  assert.throws(() => domain.candidateEmailRecipients(candidate(), 'unknown'))
})

test('HR routing uses tag first, then region or city and fails closed for unknown centers', () => {
  for (const tag of ['HN1', 'HN2', 'Tỉnh Bắc', 'Tỉnh Trung', 'Mini Hub Bắc']) assert.equal(contacts.resolveRecruitmentHrContact({ center_tag: tag })?.area, 'north', tag)
  for (const tag of ['HCM', 'HCM1', 'HCM2', 'HCM3', 'HCM4', 'HCM5', 'Tỉnh phía Nam', 'Mini Hub Nam']) assert.equal(contacts.resolveRecruitmentHrContact({ center_tag: tag })?.area, 'south', tag)
  assert.equal(contacts.resolveRecruitmentHrContact({ center_region: 'TỈNH TRUNG' })?.area, 'north')
  assert.equal(contacts.resolveRecruitmentHrContact({ center_region: 'HCM 4' })?.area, 'south')
  assert.equal(contacts.resolveRecruitmentHrContact({ center_short_code: 'HN-ONLINE' })?.area, 'north')
  assert.equal(contacts.resolveRecruitmentHrContact({ center_short_code: 'HCM-Online' })?.area, 'south')
  assert.equal(contacts.resolveRecruitmentHrContact({ center_tag: 'HN1', center_region: 'HCM 1' })?.area, 'north')
  assert.equal(contacts.resolveRecruitmentHrContact({ center_tag: 'ONLINE', center_region: 'ONLINE', center_short_code: 'DArt' }), null)
  assert.equal(south.phone, '+84 346 489 435')
  assert.equal(south.signaturePhone, '+84 835 220 730')
})

const NextResponse = { json: (body, init) => new Response(JSON.stringify(body), { status: init?.status || 200, headers: { 'Content-Type': 'application/json' } }) }
function harness(role = 'hr', { row = candidate(), query: queryOverride, templates, senderAccount = { id: 1 }, sendError, leaders = [{ code: 'TE-1', full_name: 'Leader A', email: 'leader@example.com', role_code: 'TE' }] } = {}) {
  const queries = [], sent = [], sends = new Map(), settingsRows = new Map()
  let auth = { ok: true, sessionEmail: 'operator@example.com', resolvedAccess: user(role), accessibleCenters: [{ id: 1 }] }
  const pool = { query: async (sql, params) => {
    queries.push({ sql, params })
    if (sql.startsWith('SELECT version, contact, templates FROM hr_candidate_email_settings')) {
      const row = settingsRows.get(params[0])
      return { rows: row ? [row] : [] }
    }
    if (sql.startsWith('INSERT INTO hr_candidate_email_settings') || sql.startsWith('UPDATE hr_candidate_email_settings')) {
      const [area, contact, templates, , expected] = params
      const current = settingsRows.get(area)
      if (current?.version !== expected) return { rows: [], rowCount: 0 }
      const next = { version: (current?.version ?? 0) + 1, contact, templates }
      settingsRows.set(area, next)
      return { rows: [next], rowCount: 1 }
    }
    if (queryOverride) return queryOverride(sql, params)
    if (sql.includes('SELECT status FROM hr_candidate_email_sends')) {
      const current = sends.get(`${params[1]}:${params[2]}`)
      return { rows: current && current.status !== 'failed' ? [{ status: current.status }] : [], rowCount: current ? 1 : 0 }
    }
    if (sql.includes('INSERT INTO hr_candidate_email_sends')) {
      const key = `${params[2]}:${params[3]}`
      if (sends.get(key)?.status !== undefined && sends.get(key)?.status !== 'failed') return { rows: [], rowCount: 0 }
      sends.set(key, { id: params[0], status: 'sending' })
      return { rows: [{ id: params[0] }], rowCount: 1 }
    }
    if (sql.startsWith('UPDATE hr_candidate_email_sends')) {
      for (const entry of sends.values()) if (entry.id === params[0]) entry.status = sql.includes("status = 'failed'") ? 'failed' : params[1]
      return { rows: [], rowCount: 1 }
    }
    if (sql.startsWith('UPDATE')) return { rows: [{ id: 1 }], rowCount: 1 }
    return { rows: [row], rowCount: 1 }
  } }
  const server = load('../lib/new-candidates-server.ts', { 'next/server': { NextResponse }, '@/lib/datasource-api-auth': { requireBearerSession: async () => auth }, '@/lib/menu-permissions': permissions, '@/lib/new-candidates': domain })
  const refs = { getRecruitmentReferences: async () => ({ leaders, centers: [{ id: 1 }] }) }
  const dependencies = { 'next/server': { NextResponse }, '@/lib/db': { default: pool }, '@/lib/new-candidates': domain, '@/lib/new-candidates-server': server, '@/lib/recruitment-references': refs }
  const templateModule = { ...emailTemplates, ...templates }
  const settingsServer = load('../lib/new-candidate-email-settings-server.ts', {
    ...dependencies,
    'isomorphic-dompurify': { default: DOMPurify },
    '@/lib/new-candidate-hr-contacts': contacts,
    '@/lib/new-candidate-email-settings': emailSettings,
    '@/lib/new-candidate-email-templates': templateModule,
  })
  const settingsDependencies = { ...dependencies, '@/lib/new-candidate-email-settings-server': settingsServer, '@/lib/new-candidate-email-templates': templateModule }
  const settings = load('../app/api/hr/new-candidates/email-settings/route.ts', { ...settingsDependencies, '@/lib/new-candidate-email-settings': emailSettings, '@/lib/new-candidate-hr-contacts': contacts })
  const api = load('../app/api/hr/new-candidates/route.ts', {
    ...dependencies,
    'isomorphic-dompurify': { default: DOMPurify },
    '@/lib/hr-google-calendar': { isHrCalendarConfigured: async () => false, syncInterviewCalendar: async () => ({ status: 'unconfigured' }) },
  })
  const email = load('../app/api/hr/new-candidates/[id]/email/route.ts', { ...settingsDependencies,
    'node:crypto': { randomUUID },
    '@/app/api/emails/transporter': { sendMail: async payload => { sent.push(payload); const error = typeof sendError === 'function' ? sendError(payload, sent.length) : sendError; if (error) throw error; return { sent: true, messageId: 'test' } } },
    '@/lib/new-candidate-hr-contacts': contacts,
    '@/lib/email-delivery-policy': deliveryPolicy,
    '@/lib/email-accounts': { getActiveEmailSenderAccountByEmail: async email => { assert.equal(email, 'hr-teaching@mindx.edu.vn'); return senderAccount } },
  })
  const request = (body = {}, query = '') => ({ text: async () => JSON.stringify(body), nextUrl: new URL(`http://localhost/api/hr/new-candidates${query}`) })
  return { api, email, settings, queries, sent, sends, request, server, setAuth: value => { auth = value } }
}

test('only HR and super admin can read, preview or save regional mail templates', async () => {
  for (const role of ['CL', 'admin', 'teacher']) {
    const h = harness(role)
    for (const method of ['GET', 'POST', 'PATCH']) assert.equal((await h.settings[method](h.request({}, '?area=south'))).status, 403)
    assert.equal(h.queries.length, 0)
  }
  for (const role of ['hr', 'super_admin']) {
    const h = harness(role)
    const response = await h.settings.GET(h.request({}, '?area=south'))
    assert.equal(response.status, 200)
    const { defaults, contact } = await response.json()
    assert.equal(Object.keys(defaults).length, 4)
    assert.equal(contact.area, 'south')
    assert.match(defaults.interview.html, /\{\{interview_time\}\}/)
    assert.match(defaults.interview.html, /tps-email-field\.invalid\/meet/)
  }
})

test('a saved template and contact apply to one region, and stale previews cannot send', async () => {
  const h = harness('hr', { row: { ...candidate(), full_name: 'Nguyễn <Minh> & An', center_tag: 'HCM2', passed: true } })
  const routeContext = { params: Promise.resolve({ id: '1' }) }
  const area = '?area=south'
  const update = { kind: 'pass', version: 0, name: 'HR kiểm thử', phone: '0901234567', signaturePhone: '0907654321', template: {
    subject: 'Kết quả của {{candidate_name}}', html: '<p style="text-align:center">Chào {{candidate_name}} · {{hr_phone}}</p><img src="https://example.com/unused.png">',
  } }
  const preview = await h.settings.POST(h.request(update, area))
  assert.equal(preview.status, 200)
  assert.equal((await preview.json()).subject, 'Kết quả của Nguyễn Minh An')
  assert.equal((await h.settings.PATCH(h.request(update, area))).status, 200)
  assert.equal((await h.settings.PATCH(h.request(update, area))).status, 409)
  const north = await (await h.settings.GET(h.request({}, '?area=north'))).json()
  assert.deepEqual(north.templates, {})
  const savedPreview = await (await h.email.GET(h.request({}, '?type=pass'), routeContext)).json()
  assert.match(savedPreview.content.html, /0901234567/)
  assert.match(savedPreview.content.html, /0907654321/)
  assert.match(savedPreview.content.html, /Nguyễn &lt;Minh&gt; &amp; An/)
  assert.doesNotMatch(savedPreview.content.html, /unused\.png/)
  assert.equal(savedPreview.templateVersion, 1)
  const send = { type: 'pass', version: savedPreview.version, requestId: randomUUID() }
  assert.equal((await h.email.POST(h.request({ ...send, templateVersion: 0 }), routeContext)).status, 409)
  assert.equal(h.sent.length, 0)
  assert.equal((await h.email.POST(h.request({ ...send, templateVersion: 1 }), routeContext)).status, 200)
  assert.equal(h.sent.length, 1)
  assert.equal(h.sent[0].subject, savedPreview.content.subject)
  assert.equal((await h.settings.PATCH(h.request({ ...update, template: null, version: 1 }, area))).status, 200)
  const reset = await (await h.email.GET(h.request({}, '?type=pass'), routeContext)).json()
  assert.match(reset.content.html, /hr-candidate-application/)
  assert.match(reset.content.html, /0907654321/)
})
test('API rejects unauthenticated/outsider and leader create or protected field changes before querying data', async () => {
  for (const role of ['teacher', 'admin']) {
    const h = harness(role)
    assert.equal((await h.api.GET(h.request())).status, 403)
    assert.equal(h.queries.length, 0)
  }
  const h = harness('CL')
  assert.equal((await h.api.POST(h.request(valid()))).status, 403)
  assert.equal((await h.api.PATCH(h.request({ id: 1, version: 2, email: 'attacker@example.com' }))).status, 403)
  assert.equal(h.queries.length, 0)
  h.setAuth({ ok: false, response: NextResponse.json({}, { status: 401 }) })
  assert.equal((await h.api.GET(h.request())).status, 401)
})

test('creating a ticket always starts at scheduled, even if client submits other progress flags', async () => {
  assert.equal(domain.candidateStatus(domain.emptyCandidate()), 'scheduled')
  const h = harness('hr')
  const response = await h.api.POST(h.request({ ...valid(), interview_scheduled: false, interview_completed: true, passed: true, failed: true }))
  assert.equal(response.status, 201)
  const insert = h.queries.find(query => query.sql.startsWith('INSERT INTO hr_new_candidates'))
  for (const [key, expected] of Object.entries(domain.INITIAL_CANDIDATE_PROGRESS)) {
    assert.equal(insert.params[domain.CANDIDATE_EDIT_FIELDS.indexOf(key)], expected)
  }
})
test('leader updates note in scope, cannot access foreign center, cannot overwrite newer version', async () => {
  const h = harness('CL')
  assert.equal((await h.api.PATCH(h.request({ id: 1, version: 2, note: 'Ghi chú mới' }))).status, 200)
  assert.ok(h.queries.find(item => item.sql.startsWith('UPDATE')).sql.includes('AND version ='))
  const denied = harness('CL', { row: { ...candidate(), center_id: 2 } })
  assert.equal((await denied.api.PATCH(denied.request({ id: 1, version: 2, note: 'x' }))).status, 404)
  assert.equal(denied.queries.some(item => item.sql.startsWith('UPDATE')), false)
  const stale = harness('hr')
  assert.equal((await stale.api.PATCH(stale.request({ id: 1, version: 1, note: 'x' }))).status, 409)
})
test('list query includes server-side center/interviewer scope and bounded pagination', async () => {
  const h = harness('TE')
  await h.api.GET(h.request({}, '?page=-10&search=%25&subject=Coding'))
  assert.ok(h.queries[0].sql.includes('n.center_id = ANY($3::int[])'))
  assert.equal(h.queries[0].params[0], false)
  assert.equal(h.queries[0].params.at(-1), 0)
  assert.equal(h.queries[0].params[3], '%\\%%')
})
test('record visibility accepts assigned interviewer or center, fails closed with neither', () => {
  const { server } = harness()
  const access = { canManage: false, sessionEmail: 'leader@example.com', accessibleCenters: [] }
  assert.equal(server.canAccessCandidate(candidate(), access), true)
  assert.equal(server.canAccessCandidate(candidate(), { ...access, sessionEmail: 'outsider@example.com' }), false)
})
test('missing templates block delivery and preview explains pending content', async () => {
  const h = harness('hr', { row: { ...candidate(), passed: true, interview_scheduled: true, interview_completed: true }, templates: { CANDIDATE_EMAIL_TEMPLATES: { pass: null } } })
  const context = { params: Promise.resolve({ id: '1' }) }
  const preview = await (await h.email.GET(h.request({}, '?type=pass'), context)).json()
  assert.equal(preview.ready, false)
  assert.match(preview.message, /chờ cập nhật/)
  const response = await h.email.POST(h.request({ type: 'pass', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), context)
  assert.equal(response.status, 409)
  assert.equal(h.sent.length, 0)
})
test('configured template uses server recipients and sender, rejects recipient injection and duplicate claim', async () => {
  const row = { ...candidate(), passed: true, interview_completed: true, interview_scheduled: true }
  const templates = { CANDIDATE_EMAIL_TEMPLATES: { pass: () => ({ subject: 'Approved fixture', html: '<p>Test fixture</p>' }) } }
  const h = harness('hr', { row, templates })
  const context = { params: Promise.resolve({ id: '1' }) }
  const body = { type: 'pass', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }
  assert.equal((await h.email.POST(h.request({ ...body, to: 'wrong@example.com' }), context)).status, 400)
  assert.equal((await h.email.POST(h.request(body), context)).status, 200)
  assert.equal(h.sent[0].to, 'candidate@example.com')
  assert.equal(h.sent[0].emailType, 'candidate_pass')
  assert.equal(h.sent[0].senderAccountEmail, 'hr-teaching@mindx.edu.vn')
  assert.equal(h.sent[0].logoVariant, 'tech-ai')
  const duplicate = harness('hr', { row, templates, query: sql => sql.includes('INSERT INTO hr_candidate_email_sends') ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [row] } })
  assert.equal((await duplicate.email.POST(duplicate.request(body), context)).status, 409)
  assert.equal(duplicate.sent.length, 0)
})

test('approved templates populate ticket data, escape HTML and preserve supplied subjects and training link', () => {
  const row = { ...candidate(), full_name: 'An <img src=x onerror=alert(1)> & Bình', subject: 'Coding <script>bad()</script>',
    interview_date: '2026-12-15', interview_time: '00:05', cv_url: 'https://example.com/cv?a=1&b=2', meet_url: 'https://meet.google.com/abc-defg-hij' }
  for (const type of ['interview', 'pass', 'fail']) {
    const mail = emailTemplates.CANDIDATE_EMAIL_TEMPLATES[type](row, north)
    assert.match(mail.html, /An &lt;img src=x onerror=alert\(1\)&gt; &amp; Bình/)
    assert.doesNotMatch(mail.html, /<script>|<img src=x|Huỳnh Hải Bằng|NaN|undefined|hr-teachingk12hn/)
    assert.match(mail.html, /cid:mindxlogo/)
    assert.match(mail.html, /mailto:hr-teaching@mindx.edu.vn/)
    assert.equal(mail.subject, type === 'interview' ? '[MindX School] Xác nhận phỏng vấn' : '[MindX School] Thông báo kết quả phỏng vấn')
  }
  const interview = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.interview(row, north).html
  assert.match(interview, /00:05\. Thứ Ba, Ngày 15 Tháng 12 Năm 2026 \(giờ Việt Nam\)/)
  assert.match(interview, /href="https:\/\/example.com\/cv\?a=1&amp;b=2"/)
  assert.match(interview, /href="https:\/\/meet.google.com\/abc-defg-hij"/)
  assert.match(interview, /khối Coding &lt;script&gt;bad\(\)&lt;\/script&gt;/)
  assert.doesNotMatch(interview, /Đã set tại Google Calendar/)
  const pass = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.pass(row, north).html
  assert.match(pass, /https:\/\/www\.tpsmindx\.com\/hr-candidate-application/)
  assert.match(pass, /trúng tuyển vị trí Giảng viên\/Trợ giảng khối Coding &lt;script&gt;/)
  assert.match(emailTemplates.CANDIDATE_EMAIL_TEMPLATES.fail(row, north).html, /chưa thể lựa chọn bạn/)
})

test('missing or unsafe optional fields cannot produce broken dates or executable links', () => {
  const mail = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.interview({ ...candidate(), cv_url: 'javascript:alert(1)', meet_url: 'data:text/html,test', interview_date: '2026-02-30', interview_time: '25:00' }, north)
  assert.doesNotMatch(mail.html, /javascript:|data:text|NaN|undefined|href=""/)
  assert.match(mail.html, /Chưa cập nhật/)
  assert.equal(emailTemplates.formatCandidateInterviewTime({ interview_date: '2024-02-29', interview_time: '23:59' }), '23:59. Thứ Năm, Ngày 29 Tháng 02 Năm 2024 (giờ Việt Nam)')
})

test('recruitment logo uses the transparent source as inline attachment; default branding stays unchanged', () => {
  const html = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.pass(candidate(), north).html
  const preview = emailTemplates.candidateEmailPreviewHtml(html)
  assert.doesNotMatch(preview, /cid:/)
  assert.match(preview, /src="\/email\/mindx-logo-ai-transparent.png"/)
  const prepared = branding.prepareEmailForSend(html, 'tech-ai')
  assert.equal(prepared.attachments.length, 1)
  assert.equal(prepared.attachments[0].cid, 'mindxlogo')
  assert.equal(prepared.attachments[0].contentDisposition, 'inline')
  assert.ok(fs.readFileSync(prepared.attachments[0].path).equals(fs.readFileSync('logo_tech_ai_trong_suot.png')))
  assert.notEqual(branding.prepareEmailForSend(html).attachments[0].path, prepared.attachments[0].path)
  assert.equal(branding.ensureEmailLogoInHtml(html), html)
})

test('invitation previews both personalized messages and sends each from the dedicated mailbox', async () => {
  const row = { ...candidate(), interviewer_email: '', interview_scheduled: true, interview_date: '2026-12-15', interview_time: '14:30', meet_url: 'https://meet.google.com/abc-defg-hij' }
  const h = harness('hr', { row })
  const context = { params: Promise.resolve({ id: '1' }) }
  const preview = await (await h.email.GET(h.request({}, '?type=interview'), context)).json()
  assert.equal(preview.ready, true)
  assert.equal(preview.sender.email, 'hr-teaching@mindx.edu.vn')
  assert.deepEqual(preview.recipients, ['candidate@example.com', 'leader@example.com'])
  assert.doesNotMatch(preview.content.html, /cid:/)
  assert.doesNotMatch(preview.interviewerContent.html, /cid:/)
  assert.match(preview.interviewerContent.html, /Leader A/)
  assert.doesNotMatch(preview.interviewerContent.html, /Vì bạn ứng tuyển/)
  assert.equal((await h.email.POST(h.request({ type: 'interview', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), context)).status, 200)
  assert.equal(h.sent.length, 2)
  assert.equal(h.sent[0].to, 'candidate@example.com')
  assert.equal(h.sent[1].to, 'leader@example.com')
  assert.deepEqual([...h.sent[0].cc], ['thaolt01@mindx.com.vn'])
  assert.deepEqual([...h.sent[1].cc], ['thaolt01@mindx.com.vn'])
  assert.deepEqual(preview.cc, ['thaolt01@mindx.com.vn'])
  assert.equal(h.sent[0].senderAccountEmail, 'hr-teaching@mindx.edu.vn')
  assert.equal(h.sent[1].senderAccountEmail, 'hr-teaching@mindx.edu.vn')
  assert.equal(h.sent[1].emailType, 'interviewer_interview')
  assert.equal(emailTemplates.candidateEmailPreviewHtml(h.sent[0].html), preview.content.html)
  assert.equal(emailTemplates.candidateEmailPreviewHtml(h.sent[1].html), preview.interviewerContent.html)
})

test('southern mail uses Thị Thảo in body, CC on interview, result signatures and the new training link', async () => {
  const row = { ...candidate(), center_name: 'HCM - Lũy Bán Bích', center_tag: 'HCM4', center_region: 'HCM 4', center_short_code: '414LBB',
    interview_date: '2026-12-21', interview_time: '10:00', meet_url: 'https://meet.google.com/abc-defg-hij', passed: true, interview_completed: true }
  const h = harness('hr', { row })
  const context = { params: Promise.resolve({ id: '1' }) }
  const preview = await (await h.email.GET(h.request({}, '?type=interview'), context)).json()
  assert.equal(preview.contact.name, 'Lê Thị Thảo')
  assert.deepEqual(preview.cc, ['thaolt02@mindx.com.vn'])
  assert.match(preview.content.html, /Lê Thị Thảo - \+84 346 489 435/)
  assert.match(preview.content.html, /\+84 835 220 730/)
  assert.match(preview.interviewerContent.html, /Lê Thị Thảo - \+84 346 489 435/)
  assert.equal((await h.email.POST(h.request({ type: 'interview', version: 2, requestId: randomUUID() }), context)).status, 200)
  assert.deepEqual([...h.sent[0].cc], ['thaolt02@mindx.com.vn'])
  assert.deepEqual([...h.sent[1].cc], ['thaolt02@mindx.com.vn'])
  const result = await (await h.email.GET(h.request({}, '?type=pass'), context)).json()
  assert.deepEqual(result.cc, [])
  assert.match(result.content.html, /https:\/\/www\.tpsmindx\.com\/hr-candidate-application/)
  assert.match(result.content.html, /Liên hệ công việc qua Zalo \(Lê Thị Thảo\).*?\+84 346 489 435/)
  assert.match(result.content.html, /Trân trọng,<br><strong>Lê Thị Thảo<\/strong>/)
  assert.match(result.content.html, /\+84 835 220 730/)
  assert.doesNotMatch(result.content.html, /forms\.gle|Thanh Thảo<\/strong>/)
  assert.equal((await h.email.POST(h.request({ type: 'pass', version: 2, requestId: randomUUID() }), context)).status, 200)
  assert.equal(h.sent[2].cc, undefined)
  const fail = await (await h.email.GET(h.request({}, '?type=fail'), context)).json()
  assert.deepEqual(fail.cc, [])
  assert.match(fail.content.html, /Trân trọng,<br><strong>Lê Thị Thảo<\/strong>/)
})

test('invalid or inactive interviewer and unknown region block interview before claiming a send', async () => {
  const row = { ...candidate(), interview_date: '2026-12-21', interview_time: '10:00', meet_url: 'https://meet.google.com/abc-defg-hij' }
  for (const options of [{ row, leaders: [] }, { row: { ...row, center_tag: 'ONLINE', center_region: 'ONLINE', center_short_code: 'DArt', center_name: 'Digital Art' } }]) {
    const h = harness('hr', options)
    const context = { params: Promise.resolve({ id: '1' }) }
    const preview = await (await h.email.GET(h.request({}, '?type=interview'), context)).json()
    assert.equal(preview.ready, false)
    assert.equal((await h.email.POST(h.request({ type: 'interview', version: 2, requestId: randomUUID() }), context)).status, 409)
    assert.equal(h.sent.length, 0)
    assert.equal(h.queries.some(q => q.sql.includes('INSERT INTO hr_candidate_email_sends')), false)
  }
})

test('after candidate mail succeeds, retry sends only the previously failed interviewer mail', async () => {
  const row = { ...candidate(), interview_date: '2026-12-21', interview_time: '10:00', meet_url: 'https://meet.google.com/abc-defg-hij' }
  const h = harness('hr', { row, sendError: (_payload, call) => call === 2 ? Object.assign(new Error('SMTP auth'), { code: 'EAUTH', command: 'AUTH' }) : null })
  const context = { params: Promise.resolve({ id: '1' }) }
  const first = await h.email.POST(h.request({ type: 'interview', version: 2, requestId: randomUUID() }), context)
  assert.equal(first.status, 502)
  assert.match((await first.json()).error, /ứng viên đã gửi/i)
  assert.equal(h.sends.get('interview:2').status, 'sent')
  assert.equal(h.sends.get('interview_leader:2').status, 'failed')
  const retry = await h.email.POST(h.request({ type: 'interview', version: 2, requestId: randomUUID() }), context)
  assert.equal(retry.status, 200)
  assert.equal(h.sent.filter(payload => payload.to === 'candidate@example.com').length, 1)
  assert.equal(h.sent.filter(payload => payload.to === 'leader@example.com').length, 2)
  assert.equal(h.sends.get('interview_leader:2').status, 'sent')
  assert.equal((await h.email.POST(h.request({ type: 'interview', version: 2, requestId: randomUUID() }), context)).status, 409)
})

test('missing schedule, wrong result and missing sender cannot claim or send a message', async () => {
  const context = { params: Promise.resolve({ id: '1' }) }
  for (const options of [{}, { row: { ...candidate(), interview_scheduled: true, interview_date: '2026-12-15', interview_time: '14:30', meet_url: 'javascript:alert(1)' } }]) {
    for (const type of ['interview', 'pass', 'fail']) {
      const h = harness('hr', options)
      const preview = await (await h.email.GET(h.request({}, `?type=${type}`), context)).json()
      assert.equal(preview.ready, false)
      assert.equal((await h.email.POST(h.request({ type, version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), context)).status, 409)
      assert.equal(h.sent.length, 0)
      assert.equal(h.queries.some(q => q.sql.includes('INSERT INTO hr_candidate_email_sends')), false)
    }
  }
  const h = harness('hr', { row: { ...candidate(), passed: true }, senderAccount: null })
  assert.equal((await h.email.POST(h.request({ type: 'pass', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), context)).status, 409)
  assert.equal(h.sent.length, 0)
  assert.equal(h.queries.some(q => q.sql.includes('INSERT INTO hr_candidate_email_sends')), false)
})

test('definite SMTP rejection releases claim, while uncertain delivery stays locked against duplicates', async () => {
  for (const [code, command, released] of [['EAUTH', 'AUTH', true], ['ETIMEDOUT', 'DATA', false]]) {
    const h = harness('hr', { row: { ...candidate(), passed: true }, sendError: { code, command } })
    const response = await h.email.POST(h.request({ type: 'pass', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), { params: Promise.resolve({ id: '1' }) })
    assert.equal(response.status, 502)
    assert.equal(h.queries.some(q => q.sql.includes("status = 'failed'")), released)
  }
})

test('interview decisions require a meaningful note and older unrelated saves are accepted', async () => {
  const base = candidate()
  const h = harness('TE', { row: base })
  const progress = domain.toggleRecruitmentStep(base, 'passed', true)
  for (const note of ['', ' ', domain.RICH_CANDIDATE_NOTE + '<p>&nbsp;<br></p><script>ignored()</script>']) {
    const response = await h.api.PATCH(h.request({ id: base.id, version: base.version, ...progress, note }))
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /ghi chú phỏng vấn/i)
  }
  assert.equal(h.queries.some(({ sql }) => sql.startsWith('UPDATE')), false)
  const note = domain.RICH_CANDIDATE_NOTE + '<p><strong>Giải thích rõ.</strong></p>'
  assert.equal((await h.api.PATCH(h.request({ id: base.id, version: base.version, ...progress, note }))).status, 200)
  assert.equal(domain.candidateNoteText(note), 'Giải thích rõ.')
  const legacy = harness('hr', { row: { ...base, ...progress } })
  assert.equal((await legacy.api.PATCH(legacy.request({ id: base.id, version: base.version, phone: '+84 901 234 567' }))).status, 200)
  assert.throws(() => domain.validateCandidate({ ...base, phone: '090 123 ext' }), domain.CandidateValidationError)
})

test('regional GEN names deduplicate by region and retain legacy GEN identifiers', () => {
  const gens = load('../lib/hr-gen-utils.ts')
  assert.equal(gens.buildGenName('HCM', '0255'), 'HCM 255')
  assert.equal(gens.getGenDedupeKey(' hcm-gen-255 '), 'HCM:255')
  assert.equal(gens.getGenDedupeKey('HN 255'), 'HN:255')
  assert.equal(gens.getGenDedupeKey('Tỉnh 255'), 'TINH:255')
  assert.equal(gens.getGenDedupeKey('255'), 'GEN:255')
  assert.equal(gens.suggestNextGenNumber(['HCM 255', 'HN 157', 'GEN 300'], 'HCM'), 256)
})

test('standalone HR email previews saved GEN sessions, loads GEN candidate emails and retries only the rejected recipients', async () => {
  const book = load('../lib/hr-standalone-email.ts', { '@/lib/new-candidates': domain })
  const gens = load('../lib/hr-gen-utils.ts')
  const template = load('../lib/hr-standalone-email-templates.ts', {
    '@/lib/new-candidates': domain, '@/lib/new-candidate-email-templates': emailTemplates, '@/lib/hr-standalone-email': book,
  })
  const claims = new Map()
  const sent = []
  let canManage = false
  let title = 'Trần Văn B'
  const pool = { query: async (sql, params) => {
    if (sql.includes('FROM hr_gen_catalog WHERE id = $1')) {
      return { rows: [{ id: 255, gen_name: 'HCM 255' }] }
    }
    if (sql.includes('FROM hr_candidates') && sql.includes('current_gen_id = $1')) {
      return {
        rows: [
          { id: 1, full_name: 'Ứng viên A', email: 'A@example.com', status: 'in_training', candidate_code: '1255001' },
          { id: 2, full_name: 'Ứng viên Trùng', email: 'a@example.com', status: 'in_training', candidate_code: '1255002' },
          { id: 3, full_name: 'Ứng viên B', email: 'b@example.com', status: 'in_training', candidate_code: '1255003' },
          { id: 4, full_name: 'Thiếu Email', email: '', status: 'in_training', candidate_code: '1255004' },
        ],
      }
    }
    if (sql.includes('LEFT JOIN hr_training_sessions')) {
      assert.equal(params[0], 255)
      assert.equal(params[1], 2)
      return { rows: [{
        genName: 'HCM 255', date: '2027-01-16', startTime: '10:00', endTime: '12:00',
        location: 'Cơ sở Trường Chinh', mentorName: title, mentorEmail: 'trainer@example.com', mode: 'offline', status: 'scheduled',
      }] }
    }
    if (sql.startsWith('SELECT DISTINCT ON (email)')) return { rows: [{ email: 'a@example.com', full_name: 'Ứng viên A' }] }
    const key = params[2]
    if (sql.startsWith('INSERT INTO hr_standalone_email_deliveries')) {
      if (claims.has(key) && claims.get(key) !== 'failed') return { rowCount: 0 }
      claims.set(key, 'sending')
      return { rowCount: 1 }
    }
    if (sql.startsWith('UPDATE hr_standalone_email_deliveries')) {
      claims.set(key, params[3])
      return { rowCount: 1 }
    }
    return { rows: [{ status: claims.get(key) }] }
  } }
  const server = harness().server
  const route = load('../app/api/hr/new-candidates/standalone-email/route.ts', {
    'node:crypto': { createHash },
    'next/server': { NextResponse },
    '@/lib/db': { default: pool },
    '@/lib/hr-gen-utils': gens,
    '@/lib/new-candidates': domain,
    '@/lib/new-candidates-server': { ...server, requireRecruitmentAccess: async () => ({ ok: true, canManage, sessionEmail: 'hr@example.com' }) },
    '@/lib/new-candidate-email-templates': emailTemplates,
    '@/lib/new-candidate-email-settings-server': { readRecruitmentEmailSettings: async () => ({ contact: south }) },
    '@/lib/hr-standalone-email': book,
    '@/lib/hr-standalone-email-templates': template,
    '@/lib/email-delivery-policy': deliveryPolicy,
    '@/lib/email-accounts': { getActiveEmailSenderAccountByEmail: async () => ({ id: 1 }) },
    '@/app/api/emails/transporter': { sendMail: async ({ to }) => {
      sent.push(to)
      return { sent: to !== 'b@example.com' || sent.filter(address => address === to).length > 1 }
    } },
  })
  const input = { genId: 255, type: 'training_day_2', area: 'south', recipients: '"Ứng viên, A" <A@example.com>; a@example.com\nb@example.com' }
  const post = (fields) => route.POST({ text: async () => JSON.stringify({ ...input, ...fields }) })
  assert.equal((await post({ action: 'preview' })).status, 403)
  canManage = true
  const genMembersRes = await route.GET({ nextUrl: new URL('http://localhost/api/hr/new-candidates/standalone-email?genId=255') })
  assert.equal(genMembersRes.status, 200)
  const genMembers = await genMembersRes.json()
  assert.equal(genMembers.genLabel, 'HCM 255')
  assert.deepEqual(genMembers.candidates.map(c => c.email), ['a@example.com', 'b@example.com'])
  assert.equal(genMembers.skippedWithoutEmail, 1)
  assert.equal((await post({ action: 'preview', recipients: 'invalid' })).status, 400)
  const preview = await post({ action: 'preview' })
  assert.equal(preview.status, 200)
  const content = await preview.json()
  assert.match(content.html, /Cơ sở Trường Chinh/)
  assert.match(content.html, /Trần Văn B/)
  assert.match(content.html, /Ứng viên A/)
  const send = { action: 'send', requestId: randomUUID(), revision: content.revision }
  title = 'Mentor đã đổi'
  assert.equal((await post(send)).status, 409)
  assert.equal(sent.length, 0)
  title = 'Trần Văn B'
  assert.equal((await (await post(send)).json()).results[1].status, 'failed')
  assert.equal((await (await post(send)).json()).results[1].status, 'sent')
  assert.deepEqual(sent, ['a@example.com', 'b@example.com', 'b@example.com'])
})

test('calendar creates a real candidate-ready 30-minute interview with description, preserves Meet on updates, handles account switches and deletes on cancellation', async () => {
  const requestBodies = []
  const sqlQueries = []
  const source = {
    full_name: 'Trần Minh Khang',
    email: 'khang@example.com',
    subject: 'Coding',
    center_name: 'HCM - Lũy Bán Bích',
    center_tag: 'HCM4',
    center_region: 'HCM 4',
    center_short_code: '414LBB',
    interviewer_name: 'Nguyễn Văn Leader',
    interviewer_email: 'te@example.com',
    meet_url: '',
    date: '2027-02-20',
    time: '23:45',
  }
  let scheduled = true
  let mapping
  const client = {
    async query(sql, params = []) {
      sqlQueries.push(sql)
      if (sql.includes('SELECT n.full_name')) return { rows: scheduled ? [source] : [] }
      if (sql.includes('SELECT calendar_id')) return { rows: mapping ? [mapping] : [] }
      if (sql.startsWith('INSERT INTO hr_google_calendar_events')) {
        mapping = { calendar_id: params[1], event_id: params[2], event_url: '', generated_meet_url: '', event_revision: '' }
        return { rows: [mapping] }
      }
      if (sql.startsWith('UPDATE hr_google_calendar_events')) {
        Object.assign(mapping, { event_url: params[1], generated_meet_url: params[2], event_revision: params[3] })
      }
      if (sql.startsWith('DELETE')) mapping = undefined
      return { rows: [] }
    },
    release() {},
  }
  const gens = load('../lib/hr-gen-utils.ts')
  const cryptoHelper = load('../lib/email-account-crypto.ts', { 'node:crypto': { createCipheriv: () => { throw new Error('unused') }, createDecipheriv: () => { throw new Error('unused') }, createHash, randomBytes } })
  const env = { HR_GOOGLE_CALENDAR_ID: 'hr@example.com', HR_GOOGLE_CALENDAR_CLIENT_ID: 'test', HR_GOOGLE_CALENDAR_CLIENT_SECRET: 'test', HR_GOOGLE_CALENDAR_REFRESH_TOKEN: 'test' }
  const calendarApi = load('../lib/hr-google-calendar.ts', {
    'node:crypto': { randomUUID, createHash, createHmac, randomBytes, timingSafeEqual },
    '@/lib/db': { default: { connect: async () => client, query: async () => ({ rows: [] }) } },
    '@/lib/email-account-crypto': cryptoHelper,
    '@/lib/hr-gen-utils': gens,
    '@/lib/new-candidates': domain,
    '@/lib/new-candidate-hr-contacts': contacts,
  }, {
    Buffer,
    process: { env },
    URLSearchParams, AbortSignal, setTimeout,
    fetch: async (url, options) => {
      if (url.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 'sample-token', expires_in: 3600 }) }
      requestBodies.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined })
      return { ok: true, status: options.method === 'DELETE' ? 204 : 200,
        json: async () => ({ htmlLink: 'https://calendar.google.com/event', hangoutLink: 'https://meet.google.com/xxx-xxxx-xxx' }) }
    },
  })
  assert.equal(await calendarApi.isHrCalendarConfigured(), true)
  assert.equal((await calendarApi.syncInterviewCalendar(1)).status, 'synced')
  const first = requestBodies[0]
  assert.equal(first.body.summary, '[MindX] Phỏng vấn Giáo viên/Trợ giảng Coding - Trần Minh Khang')
  assert.match(first.body.description, /Ứng viên: Trần Minh Khang/)
  assert.match(first.body.description, /Lê Thị Thảo/)
  assert.doesNotMatch(first.body.summary, /KIỂM THỬ/i)
  assert.equal(first.body.start.dateTime, '2027-02-20T23:45:00+07:00')
  assert.equal(first.body.end.dateTime, '2027-02-20T17:15:00.000Z')
  assert.equal(first.body.start.timeZone, 'Asia/Ho_Chi_Minh')
  assert.deepEqual(first.body.attendees.map(a => a.email), ['khang@example.com', 'te@example.com'])
  assert.equal(first.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet')
  assert.match(mapping.generated_meet_url, /^https:\/\/meet\.google\.com/)
  await calendarApi.syncInterviewCalendar(1)
  assert.equal(requestBodies.length, 1)
  source.time = '17:45'
  assert.equal((await calendarApi.syncInterviewCalendar(1)).status, 'synced')
  assert.equal(requestBodies[1].method, 'PATCH')
  assert.equal(requestBodies[1].body.conferenceData, undefined)
  // Switching to a different calendar creates a fresh event on the new calendar instead of patching the old one.
  env.HR_GOOGLE_CALENDAR_ID = 'new-hr@example.com'
  assert.equal((await calendarApi.syncInterviewCalendar(1)).status, 'synced')
  assert.equal(requestBodies[2].method, 'POST')
  assert.match(requestBodies[2].url, /new-hr%40example\.com/)
  scheduled = false
  assert.equal((await calendarApi.syncInterviewCalendar(1)).status, 'unscheduled')
  assert.equal(requestBodies[3].method, 'DELETE')
  assert.equal(mapping, undefined)
  assert.ok(sqlQueries.some(sql => sql.includes('pg_advisory_unlock')))
})

test('calendar OAuth Client ID and Secret can be saved encrypted in DB without Vercel env vars and build OAuth URL', async () => {
  let settingsRow = null
  const dbPool = {
    async query(sql, params = []) {
      if (sql.includes('FROM hr_google_calendar_settings')) return { rows: settingsRow ? [settingsRow] : [] }
      if (sql.includes('INSERT INTO hr_google_calendar_settings') && sql.includes('oauth_client_id')) {
        settingsRow = {
          ...(settingsRow || {
            mode: 'disabled', connected_email: '', calendar_id: '', calendar_name: '',
            encrypted_refresh_token: null, apps_script_url: '', encrypted_apps_script_secret: null,
            connected_at: null, last_verified_at: null, last_verify_ok: null, last_verify_error: null, updated_at: null,
          }),
          oauth_client_id: params[0],
          encrypted_oauth_client_secret: params[1],
          connected_by_email: params[2],
        }
        return { rows: [settingsRow], rowCount: 1 }
      }
      return { rows: [] }
    },
  }
  const gens = load('../lib/hr-gen-utils.ts')
  const cryptoHelper = load('../lib/email-account-crypto.ts', {
    'node:crypto': { createCipheriv, createDecipheriv, createHash, randomBytes },
  }, { Buffer })
  const calendarApi = load('../lib/hr-google-calendar.ts', {
    'node:crypto': { randomUUID, createHash, createHmac, randomBytes, timingSafeEqual },
    '@/lib/db': { default: dbPool },
    '@/lib/email-account-crypto': cryptoHelper,
    '@/lib/hr-gen-utils': gens,
    '@/lib/new-candidates': domain,
    '@/lib/new-candidate-hr-contacts': contacts,
  }, {
    Buffer,
    process: { env: { JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars-long' } },
    URLSearchParams, AbortSignal, setTimeout,
  })
  assert.equal(await calendarApi.getHrCalendarOAuthClient(), null)
  const bad = await calendarApi.saveOAuthClientCredentials({ clientId: 'invalid', clientSecret: 'GOCSPX-secret-value', updatedByEmail: 'hr@mindx.com.vn' })
  assert.equal(bad.ok, false)
  const saved = await calendarApi.saveOAuthClientCredentials({
    clientId: '123456-abc.apps.googleusercontent.com',
    clientSecret: 'GOCSPX-test-secret-123456',
    updatedByEmail: 'hr@mindx.com.vn',
  })
  assert.equal(saved.ok, true)
  assert.notEqual(settingsRow.encrypted_oauth_client_secret, 'GOCSPX-test-secret-123456')
  const client = await calendarApi.getHrCalendarOAuthClient()
  assert.equal(client.clientId, '123456-abc.apps.googleusercontent.com')
  assert.equal(client.clientSecret, 'GOCSPX-test-secret-123456')
  const status = await calendarApi.getHrCalendarStatus()
  assert.equal(status.oauthClientConfigured, true)
  assert.equal(status.oauthClientSource, 'database')
  assert.equal(status.oauthClientId, '123456-abc.apps.googleusercontent.com')
  assert.equal(status.hasOAuthClientSecret, true)
  const authUrl = await calendarApi.buildHrCalendarOAuthUrl({
    redirectUri: 'https://www.tpsmindx.com/api/hr/calendar-settings/oauth/callback',
    state: 'state123',
    loginHint: 'hr-teaching@mindx.edu.vn',
  })
  assert.match(authUrl, /client_id=123456-abc\.apps\.googleusercontent\.com/)
  assert.match(authUrl, /login_hint=hr-teaching%40mindx\.edu\.vn/)
})
