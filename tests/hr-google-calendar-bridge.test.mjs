import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../ApiAppScript/hr-calendar/Code.gs', import.meta.url), 'utf8')
const calendarId = 'tps-test@example.test'
const secret = 'a'.repeat(64)
const eventId = 'b'.repeat(32)
const meet = 'https://meet.google.com/aaa-bbbb-ccc'

function mockScript(handler = () => ({ status: 200, data: {} })) {
  const requests = []
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => ({ TPS_HR_CALENDAR_ID: calendarId, TPS_HR_CALENDAR_SECRET: secret })[key],
    }) },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      computeHmacSha256Signature: (input, key) => [...createHmac('sha256', key).update(input).digest()],
    },
    ScriptApp: { getOAuthToken: () => 'test-token' },
    UrlFetchApp: { fetch(url, options) {
      requests.push({ url, options })
      const { status, data } = handler(url, options)
      return { getResponseCode: () => status, getContentText: () => JSON.stringify(data) }
    } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: value => ({ setMimeType: () => JSON.parse(value) }),
    },
  }
  vm.createContext(context)
  vm.runInContext(source, context)
  function submit(fields, sign = true) {
    const payload = JSON.stringify({ method: 'GET', timestamp: Date.now(), calendarId, eventId, ...fields })
    const signature = createHmac('sha256', secret).update(payload).digest('hex')
    return context.doPost({ postData: { contents: JSON.stringify({ payload, signature: sign ? signature : '0'.repeat(64) }) } })
  }
  return { submit, requests }
}

test('Apps Script rejects invalid signatures, expired requests and requests for other calendars before calling Google', () => {
  const { submit, requests } = mockScript()
  assert.equal(submit({}, false).status, 403)
  assert.equal(submit({ timestamp: Date.now() - 120000 }).status, 403)
  assert.equal(submit({ calendarId: 'other@example.test' }).status, 403)
  assert.equal(submit({ eventId: 'invalid/id' }).status, 400)
  assert.equal(requests.length, 0)
})

test('Apps Script creates a managed event with description, Google Meet, and supports VERIFY', () => {
  const start = { dateTime: '2026-12-23T14:20:00+07:00', timeZone: 'Asia/Ho_Chi_Minh' }
  const end = { dateTime: '2026-12-23T14:50:00+07:00', timeZone: 'Asia/Ho_Chi_Minh' }
  const { submit, requests } = mockScript(() => ({ status: 200, data: { id: eventId, start, end, hangoutLink: meet } }))
  const verify = submit({ method: 'VERIFY', eventId: '' })
  assert.equal(verify.status, 200)
  assert.match(requests[0].url, /maxResults=1&fields=kind/)
  const result = submit({
    method: 'POST', eventId: '', body: {
      id: eventId,
      summary: '[MindX] Phỏng vấn Giáo viên/Trợ giảng Coding - Trần Kỳ Đại',
      description: 'Thông tin buổi phỏng vấn:\n- Ứng viên: Trần Kỳ Đại',
      start, end, visibility: 'default',
      conferenceData: { createRequest: { requestId: eventId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    },
  })
  assert.equal(result.status, 200)
  assert.equal(result.event.hangoutLink, meet)
  assert.deepEqual(result.event.start, start)
  assert.deepEqual(result.event.end, end)
  assert.match(requests[1].url, /conferenceDataVersion=1/)
  const body = JSON.parse(requests[1].options.payload)
  assert.equal(body.extendedProperties.private.managedBy, 'tps-hr-calendar')
  assert.equal(body.description, 'Thông tin buổi phỏng vấn:\n- Ứng viên: Trần Kỳ Đại')
  assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet')
})

test('Apps Script permits updates and cancellations only for managed Calendar events', () => {
  const outside = mockScript(() => ({ status: 200, data: { id: eventId } }))
  assert.equal(outside.submit({ method: 'PATCH', body: { summary: 'Changed' } }).status, 403)
  assert.equal(outside.submit({ method: 'DELETE' }).status, 403)
  assert.equal(outside.requests.every(item => item.options.method === 'get'), true)
  const inside = mockScript((_, options) => options.method === 'delete'
    ? { status: 204 }
    : { status: 200, data: { id: eventId, extendedProperties: { private: { managedBy: 'tps-hr-calendar' } } } })
  assert.equal(inside.submit({ method: 'PATCH', body: { summary: 'Changed' } }).status, 200)
  assert.equal(inside.submit({ method: 'DELETE' }).status, 204)
  assert.deepEqual(inside.requests.map(item => item.options.method), ['get', 'patch', 'get', 'delete'])
})
