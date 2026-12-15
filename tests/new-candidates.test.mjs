import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'

function load(path, dependencies = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  vm.runInNewContext(output, { exports, console, process, URL, Date, Intl, Set, Number, SyntaxError, Error, require(name) { assert.ok(name in dependencies, `Missing dependency: ${name}`); return dependencies[name] } })
  return exports
}
const domain = load('../lib/new-candidates.ts')
const selectSearch = load('../lib/select-search.ts')
const branding = load('../lib/email-branding.ts', { fs: { default: fs }, path: { default: path } })
const emailTemplates = load('../lib/new-candidate-email-templates.ts', { '@/lib/new-candidates': domain, '@/lib/email-branding': branding })
const deliveryPolicy = load('../lib/email-delivery-policy.ts')
const routes = load('../lib/admin-permission-routes.ts')
const hc = load('../lib/hc-operations-access.ts')
const calendar = load('../lib/lecture-review-calendar-access.ts', { '@/lib/hc-operations-access': hc })
const permissions = load('../lib/menu-permissions.ts', { '@/lib/admin-permission-routes': routes, '@/lib/hc-operations-access': hc, '@/lib/lecture-review-calendar-access': calendar })
const navigation = load('../lib/navigation-search.ts')
const valid = () => ({ ...domain.emptyCandidate(), full_name: 'Ứng viên kiểm thử', email: 'candidate@example.com', subject: 'Coding', center_id: 1 })
const candidate = () => ({ ...valid(), id: 1, version: 2, center_name: 'Cơ sở A', interviewer_name: 'Leader A', interviewer_email: 'leader@example.com', interviewer_code: 'TE-1' })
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

test('all supplied templates go only to the candidate, even when interviewer email exists or is absent', () => {
  for (const type of ['interview', 'pass', 'fail']) {
    for (const interviewer_email of ['leader@example.com', '']) assert.deepEqual([...domain.candidateEmailRecipients({ ...candidate(), interviewer_email }, type)], ['candidate@example.com'])
  }
  assert.deepEqual([...domain.candidateEmailRecipients({ email: ' CANDIDATE@example.com ' }, 'interview')], ['candidate@example.com'])
  assert.throws(() => domain.candidateEmailRecipients({ email: 'candidate@example.com,attacker@example.com' }, 'interview'))
  assert.throws(() => domain.candidateEmailRecipients(candidate(), 'unknown'))
})

const NextResponse = { json: (body, init) => new Response(JSON.stringify(body), { status: init?.status || 200, headers: { 'Content-Type': 'application/json' } }) }
function harness(role = 'hr', { row = candidate(), query: queryOverride, templates, senderAccount = { id: 1 }, sendError } = {}) {
  const queries = [], sent = []
  let auth = { ok: true, sessionEmail: 'operator@example.com', resolvedAccess: user(role), accessibleCenters: [{ id: 1 }] }
  const pool = { query: async (sql, params) => {
    queries.push({ sql, params })
    if (queryOverride) return queryOverride(sql, params)
    if (sql.includes('INSERT INTO hr_candidate_email_sends')) return { rows: [{ id: params[0] }], rowCount: 1 }
    if (sql.startsWith('UPDATE')) return { rows: [{ id: 1 }], rowCount: 1 }
    return { rows: [row], rowCount: 1 }
  } }
  const server = load('../lib/new-candidates-server.ts', { 'next/server': { NextResponse }, '@/lib/datasource-api-auth': { requireBearerSession: async () => auth }, '@/lib/menu-permissions': permissions, '@/lib/new-candidates': domain })
  const refs = { getRecruitmentReferences: async () => ({ leaders: [{ code: 'TE-1', full_name: 'Leader A', email: 'leader@example.com', role_code: 'TE' }], centers: [{ id: 1 }] }) }
  const dependencies = { 'next/server': { NextResponse }, '@/lib/db': { default: pool }, '@/lib/new-candidates': domain, '@/lib/new-candidates-server': server, '@/lib/recruitment-references': refs }
  const api = load('../app/api/hr/new-candidates/route.ts', dependencies)
  const email = load('../app/api/hr/new-candidates/[id]/email/route.ts', { ...dependencies,
    '@/app/api/emails/transporter': { sendMail: async payload => { sent.push(payload); if (sendError) throw sendError; return { sent: true, messageId: 'test' } } },
    '@/lib/new-candidate-email-templates': { ...emailTemplates, ...templates },
    '@/lib/email-delivery-policy': deliveryPolicy,
    '@/lib/email-accounts': { getActiveEmailSenderAccountByEmail: async email => { assert.equal(email, 'hr-teaching@mindx.edu.vn'); return senderAccount } },
  })
  const request = (body = {}, query = '') => ({ text: async () => JSON.stringify(body), nextUrl: new URL(`http://localhost/api/hr/new-candidates${query}`) })
  return { api, email, queries, sent, request, server, setAuth: value => { auth = value } }
}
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
  assert.deepEqual([...h.sent[0].to], ['candidate@example.com'])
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
    const mail = emailTemplates.CANDIDATE_EMAIL_TEMPLATES[type](row)
    assert.match(mail.html, /An &lt;img src=x onerror=alert\(1\)&gt; &amp; Bình/)
    assert.doesNotMatch(mail.html, /<script>|<img src=x|Huỳnh Hải Bằng|NaN|undefined|hr-teachingk12hn/)
    assert.match(mail.html, /cid:mindxlogo/)
    assert.match(mail.html, /mailto:hr-teaching@mindx.edu.vn/)
    assert.equal(mail.subject, type === 'interview' ? '[MindX School] Xác nhận phỏng vấn' : '[MindX School] Thông báo kết quả phỏng vấn')
  }
  const interview = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.interview(row).html
  assert.match(interview, /00:05\. Thứ Ba, Ngày 15 Tháng 12 Năm 2026 \(giờ Việt Nam\)/)
  assert.match(interview, /href="https:\/\/example.com\/cv\?a=1&amp;b=2"/)
  assert.match(interview, /href="https:\/\/meet.google.com\/abc-defg-hij"/)
  assert.match(interview, /khối Coding &lt;script&gt;bad\(\)&lt;\/script&gt;/)
  assert.doesNotMatch(interview, /Đã set tại Google Calendar/)
  const pass = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.pass(row).html
  assert.match(pass, /https:\/\/forms.gle\/EvvuJMASfQc2Vua3A/)
  assert.match(pass, /trúng tuyển vị trí Giảng viên\/Trợ giảng khối Coding &lt;script&gt;/)
  assert.match(emailTemplates.CANDIDATE_EMAIL_TEMPLATES.fail(row).html, /chưa thể lựa chọn bạn/)
})

test('missing or unsafe optional fields cannot produce broken dates or executable links', () => {
  const mail = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.interview({ ...candidate(), cv_url: 'javascript:alert(1)', meet_url: 'data:text/html,test', interview_date: '2026-02-30', interview_time: '25:00' })
  assert.doesNotMatch(mail.html, /javascript:|data:text|NaN|undefined|href=""/)
  assert.match(mail.html, /Chưa cập nhật/)
  assert.equal(emailTemplates.formatCandidateInterviewTime({ interview_date: '2024-02-29', interview_time: '23:59' }), '23:59. Thứ Năm, Ngày 29 Tháng 02 Năm 2024 (giờ Việt Nam)')
})

test('recruitment logo uses the transparent source as inline attachment; default branding stays unchanged', () => {
  const html = emailTemplates.CANDIDATE_EMAIL_TEMPLATES.pass(candidate()).html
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

test('invitation preview and actual send share content, candidate recipient and dedicated mailbox', async () => {
  const row = { ...candidate(), interviewer_email: '', interview_scheduled: true, interview_date: '2026-12-15', interview_time: '14:30', meet_url: 'https://meet.google.com/abc-defg-hij' }
  const h = harness('hr', { row })
  const context = { params: Promise.resolve({ id: '1' }) }
  const preview = await (await h.email.GET(h.request({}, '?type=interview'), context)).json()
  assert.equal(preview.ready, true)
  assert.equal(preview.sender.email, 'hr-teaching@mindx.edu.vn')
  assert.deepEqual(preview.recipients, ['candidate@example.com'])
  assert.doesNotMatch(preview.content.html, /cid:/)
  assert.equal((await h.email.POST(h.request({ type: 'interview', version: 2, requestId: '11111111-1111-4111-8111-111111111111' }), context)).status, 200)
  assert.deepEqual([...h.sent[0].to], ['candidate@example.com'])
  assert.equal(h.sent[0].cc, undefined)
  assert.equal(h.sent[0].senderAccountEmail, 'hr-teaching@mindx.edu.vn')
  assert.equal(emailTemplates.candidateEmailPreviewHtml(h.sent[0].html), preview.content.html)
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
