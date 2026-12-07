import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import * as XLSX from 'xlsx'

const source = fs.readFileSync(
  new URL('../lib/check-cong-feedback.ts', import.meta.url),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText

function feedbackRow(id, checkKey) {
  return {
    id,
    check_key: checkKey,
    teacher_email: `teacher-${id}@mindx.edu.vn`,
    teacher_name: `Teacher ${id}`,
    feedback_status: 'approved',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  }
}

function harness({ query, exportRows } = {}) {
  const queries = []
  const notifications = []
  const dateTimeFormatOptions = []
  const exports = {}
  const trackedIntl = Object.create(Intl)
  trackedIntl.DateTimeFormat = function DateTimeFormat(locales, options) {
    dateTimeFormatOptions.push(options ?? {})
    return new Intl.DateTimeFormat(locales, options)
  }
  const dependencies = {
    '@/lib/db': {
      __esModule: true,
      default: {
        query: async (sql, params) => {
          queries.push({ sql, params })
          return query?.(String(sql), params) ?? { rows: [] }
        },
      },
    },
    '@/lib/notification-service': {
      createNotification: async input => notifications.push(input),
      createNotificationForEveryone: async input => notifications.push(input),
    },
    '@/lib/check-cong-service': {
      exportOriginalCheckCongRowsByKeys: async keys =>
        exportRows?.(keys) ?? { csv: '', count: 0, matchedKeys: [] },
    },
    xlsx: XLSX,
  }

  vm.runInNewContext(compiled, {
    exports,
    global: {},
    Intl: trackedIntl,
    require: name => {
      assert.ok(name in dependencies, `Unexpected import ${name}`)
      return dependencies[name]
    },
    console,
  })

  return { api: exports, dateTimeFormatOptions, notifications, queries }
}

test('server validation rejects invalid feedback windows and normalizes valid dates', () => {
  const h = harness()
  const now = Date.parse('2026-12-01T00:00:00.000Z')

  assert.deepEqual(
    JSON.parse(JSON.stringify(h.api.validateCheckCongFeedbackWindow({
      isOpen: false,
      opensAt: 'invalid',
      closesAt: 'invalid',
    }, now))),
    { isOpen: false, opensAt: null, closesAt: null },
  )
  assert.throws(
    () => h.api.validateCheckCongFeedbackWindow({ isOpen: true }, now),
    /Vui lòng chọn đủ/,
  )
  assert.throws(
    () => h.api.validateCheckCongFeedbackWindow({
      isOpen: true,
      opensAt: 'invalid',
      closesAt: '2026-12-02T00:00:00.000Z',
    }, now),
    /không hợp lệ/,
  )
  assert.throws(
    () => h.api.validateCheckCongFeedbackWindow({
      isOpen: true,
      opensAt: '2026-12-03T00:00:00.000Z',
      closesAt: '2026-12-02T00:00:00.000Z',
    }, now),
    /phải sau/,
  )
  assert.throws(
    () => h.api.validateCheckCongFeedbackWindow({
      isOpen: true,
      opensAt: '2026-11-29T00:00:00.000Z',
      closesAt: '2026-11-30T00:00:00.000Z',
    }, now),
    /trong tương lai/,
  )

  const valid = h.api.validateCheckCongFeedbackWindow({
    isOpen: true,
    opensAt: '2026-12-01T07:00:00+07:00',
    closesAt: '2026-12-02T09:00:00+07:00',
  }, now)
  assert.equal(valid.opensAt, '2026-12-01T00:00:00.000Z')
  assert.equal(valid.closesAt, '2026-12-02T02:00:00.000Z')
})

test('admin feedback listing is no longer silently truncated at 500 or 1000 rows', async () => {
  const rows = Array.from({ length: 1201 }, (_, index) => feedbackRow(index + 1, `key-${index + 1}`))
  const h = harness({
    query: sql => {
      if (sql.includes('SELECT *') && sql.includes('ORDER BY created_at DESC')) {
        assert.doesNotMatch(sql, /LIMIT\s+1000/i)
        return { rows }
      }
      return { rows: [] }
    },
  })

  const result = await h.api.listCheckCongFeedbacks({ status: 'all', month: 'all' })
  assert.equal(result.length, 1201)
})

test('export marks only feedback rows that were present in the generated CSV', async () => {
  let updatedIds = []
  const h = harness({
    query: (sql, params) => {
      if (sql.includes("WHERE feedback_status = 'approved'")) {
        assert.doesNotMatch(sql, /LIMIT/i)
        return { rows: [feedbackRow(1, 'matched-key'), feedbackRow(2, 'missing-key')] }
      }
      if (sql.includes('SET exported_at = CURRENT_TIMESTAMP')) {
        updatedIds = Array.from(params[0])
      }
      return { rows: [] }
    },
    exportRows: keys => {
      assert.deepEqual(Array.from(keys), ['matched-key', 'missing-key'])
      return { csv: 'csv', count: 1, matchedKeys: ['matched-key'] }
    },
  })

  const result = await h.api.exportApprovedCheckCongFeedbackCsv()
  assert.deepEqual(updatedIds, [1])
  assert.equal(result.count, 1)
  assert.equal(result.skippedCount, 1)
})

test('Excel export keeps source column positions and restores numeric payroll cells', async () => {
  const headers = ['Centre shortname', 'Class Site Centre', 'Class Site', 'Slot duration', 'Student count']
  const h = harness({
    query: sql => sql.includes("WHERE feedback_status = 'approved'")
      ? { rows: [feedbackRow(1, 'numeric-key')] }
      : { rows: [] },
    exportRows: () => ({
      csv: `\uFEFF${headers.join(',')}\r\n001,,,1.5,2`,
      count: 1,
      matchedKeys: ['numeric-key'],
    }),
  })
  const result = await h.api.exportApprovedCheckCongFeedbackCsv()
  const workbook = XLSX.read(result.xlsx, { type: 'buffer' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  assert.deepEqual(
    XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })[0],
    headers,
  )
  assert.equal(sheet.A2.v, '001')
  assert.equal(sheet.D2.t, 'n')
  assert.equal(sheet.D2.v, 1.5)
  assert.equal(sheet.E2.t, 'n')
  assert.equal(sheet.E2.v, 2)
  assert.equal(sheet.B2, undefined)
  assert.equal(sheet.C2, undefined)
})

test('Excel export includes approved feedback from the selected payroll month only', async () => {
  let exportedKeys = []
  const h = harness({
    query: sql => sql.includes("WHERE feedback_status = 'approved'")
      ? { rows: [
          { ...feedbackRow(1, 'nov-key'), slot_time: 'Sun Nov 01 2026 08:00:00 GMT+0700 (Indochina Time)' },
          { ...feedbackRow(2, 'oct-key'), slot_time: 'Thu Oct 01 2026 08:00:00 GMT+0700 (Indochina Time)' },
        ] }
      : { rows: [] },
    exportRows: keys => {
      exportedKeys = Array.from(keys)
      return { csv: 'csv', count: 1, matchedKeys: ['nov-key'] }
    },
  })
  const result = await h.api.exportApprovedCheckCongFeedbackCsv(undefined, '2026-11')
  assert.deepEqual(exportedKeys, ['nov-key'])
  assert.equal(result.count, 1)
})

test('Excel export downloads approved feedback again when every case was already exported', async () => {
  let updatedExportTime = false
  const h = harness({
    query: sql => {
      if (sql.includes("WHERE feedback_status = 'approved'")) {
        return { rows: [{
          ...feedbackRow(1, 'nov-key'),
          slot_time: 'Sun Nov 01 2026 08:00:00 GMT+0700 (Indochina Time)',
          exported_at: '2026-12-02T03:51:16.466Z',
        }] }
      }
      if (sql.includes('SET exported_at = CURRENT_TIMESTAMP')) updatedExportTime = true
      return { rows: [] }
    },
    exportRows: keys => {
      assert.deepEqual(Array.from(keys), ['nov-key'])
      return { csv: 'csv', count: 1, matchedKeys: ['nov-key'] }
    },
  })

  const result = await h.api.exportApprovedCheckCongFeedbackCsv(undefined, '2026-11')
  assert.equal(result.count, 1)
  assert.equal(result.isReexport, true)
  assert.equal(updatedExportTime, false, 're-download must preserve the first export timestamp')
})

test('Excel export still prioritizes newly approved cases over already exported cases', async () => {
  const h = harness({
    query: sql => sql.includes("WHERE feedback_status = 'approved'")
      ? { rows: [
          { ...feedbackRow(1, 'old-key'), slot_time: 'Sun Nov 01 2026 08:00:00 GMT+0700 (Indochina Time)', exported_at: '2026-12-02T03:51:16.466Z' },
          { ...feedbackRow(2, 'new-key'), slot_time: 'Sun Nov 01 2026 09:00:00 GMT+0700 (Indochina Time)' },
        ] }
      : { rows: [] },
    exportRows: keys => {
      assert.deepEqual(Array.from(keys), ['new-key'])
      return { csv: 'csv', count: 1, matchedKeys: ['new-key'] }
    },
  })

  const result = await h.api.exportApprovedCheckCongFeedbackCsv(undefined, '2026-11')
  assert.equal(result.isReexport, false)
  assert.equal(result.count, 1)
})

test('exporting one TC area does not consume or include another TC area', async () => {
  const approvedRows = [
    {
      ...feedbackRow(1, 'area-a-key'),
      centre: '414LBB',
      slot_time: 'Sun Nov 01 2026 08:00:00 GMT+0700 (Indochina Time)',
      exported_at: null,
    },
    {
      ...feedbackRow(2, 'area-b-key'),
      centre: '02SH',
      slot_time: 'Sun Nov 01 2026 09:00:00 GMT+0700 (Indochina Time)',
      exported_at: null,
    },
  ]
  const exportedKeys = []
  const scopeA = { canReview: true, canViewAll: false, centreNames: ['414lbb'], canManageSchedule: false }
  const scopeB = { canReview: true, canViewAll: false, centreNames: ['02sh'], canManageSchedule: false }
  const h = harness({
    query: (sql, params) => {
      if (sql.includes("WHERE feedback_status = 'approved'")) {
        assert.match(sql, /LOWER\(BTRIM\(centre\)\) = ANY/)
        return { rows: approvedRows.filter(row => params[1].includes(row.centre.toLowerCase())) }
      }
      if (sql.includes('SET exported_at = CURRENT_TIMESTAMP')) {
        assert.match(sql, /LOWER\(BTRIM\(centre\)\) = ANY\(\$3::text\[\]\)/)
        assert.equal(params[1], false)
        for (const row of approvedRows) {
          if (params[0].includes(row.id) && params[2].includes(row.centre.toLowerCase())) {
            row.exported_at = '2026-12-02T04:00:00.000Z'
          }
        }
      }
      return { rows: [] }
    },
    exportRows: keys => {
      const requested = Array.from(keys)
      exportedKeys.push(requested)
      return { csv: 'csv', count: requested.length, matchedKeys: requested }
    },
  })

  const firstA = await h.api.exportApprovedCheckCongFeedbackCsv(scopeA, '2026-11')
  assert.equal(firstA.isReexport, false)
  assert.equal(approvedRows[0].exported_at !== null, true)
  assert.equal(approvedRows[1].exported_at, null)

  const firstB = await h.api.exportApprovedCheckCongFeedbackCsv(scopeB, '2026-11')
  assert.equal(firstB.isReexport, false)
  const repeatA = await h.api.exportApprovedCheckCongFeedbackCsv(scopeA, '2026-11')
  assert.equal(repeatA.isReexport, true)
  assert.deepEqual(exportedKeys, [['area-a-key'], ['area-b-key'], ['area-a-key']])
})

test('Excel export explains when the selected month has no approved feedback', async () => {
  const h = harness({ query: () => ({ rows: [] }) })
  await assert.rejects(
    h.api.exportApprovedCheckCongFeedbackCsv(undefined, '2026-11'),
    /chưa có phản hồi Approved/,
  )
})

test('regional reviewer only lists and approves their own centre', async () => {
  let paramsForUpdate
  const scope = { canReview: true, canViewAll: false, centreNames: ['414lbb'], canManageSchedule: false }
  const h = harness({
    query: (sql, params) => {
      if (sql.includes('ORDER BY created_at DESC')) {
        assert.match(sql, /LOWER\(BTRIM\(centre\)\) = ANY/)
        assert.deepEqual(Array.from(params[1]), ['414lbb'])
        return { rows: [{ ...feedbackRow(1, 'key-lbb'), feedback_status: 'pending' }] }
      }
      if (sql.includes("feedback_status = 'pending'") && sql.includes('SET feedback_status')) {
        paramsForUpdate = params
        return { rows: [] }
      }
      return { rows: [] }
    },
  })
  assert.equal((await h.api.listCheckCongFeedbacks({ status: 'pending', scope })).length, 1)
  await assert.rejects(
    h.api.reviewCheckCongFeedback({ id: 99, status: 'approved', reviewerEmail: 'tc@example.test', scope }),
    /ngoài khu vực quản lý/,
  )
  assert.equal(paramsForUpdate[4], false)
  assert.deepEqual(Array.from(paramsForUpdate[5]), ['414lbb'])
  assert.equal(h.notifications.length, 0)
})

test('approve all keeps the centre boundary and notifies only updated teachers', async () => {
  const scope = { canReview: true, canViewAll: false, centreNames: ['414lbb'], canManageSchedule: false }
  const h = harness({
    query: (sql, params) => {
      if (sql.includes('ORDER BY created_at DESC')) return { rows: [{ ...feedbackRow(1, 'key-lbb'), feedback_status: 'pending' }] }
      if (sql.includes('SET feedback_status = \'approved\'')) {
        assert.deepEqual(Array.from(params[0]), [1])
        assert.deepEqual(Array.from(params[3]), ['414lbb'])
        return { rows: [{ id: 1, teacher_email: 'teacher-1@mindx.edu.vn' }] }
      }
      return { rows: [] }
    },
  })
  const result = await h.api.approveAllCheckCongFeedbacks({ reviewerEmail: 'tc@example.test', scope })
  assert.equal(result.count, 1)
  assert.deepEqual(Array.from(result.ids), [1])
  assert.equal(h.notifications.length, 1)
  assert.equal(h.notifications[0].recipientEmail, 'teacher-1@mindx.edu.vn')
})

test('individual approval sends a notification without a reviewer note', async () => {
  const h = harness({ query: (sql, params) => {
    if (sql.includes('SET feedback_status = $2')) {
      assert.equal(params[3], null)
      return { rows: [{ ...feedbackRow(1, 'key-lbb'), feedback_status: 'approved' }] }
    }
    return { rows: [] }
  } })
  await h.api.reviewCheckCongFeedback({ id: 1, status: 'approved', reviewerEmail: 'tc@example.test', reviewerNote: 'Ignored note' })
  assert.equal(h.notifications[0].content, 'Đơn phản hồi công của bạn đã được duyệt.')
})

test('individual rejection sends the reviewer note to the teacher', async () => {
  const h = harness({ query: sql => sql.includes('SET feedback_status = $2')
    ? { rows: [{ ...feedbackRow(1, 'key-lbb'), feedback_status: 'rejected' }] }
    : { rows: [] } })
  await h.api.reviewCheckCongFeedback({ id: 1, status: 'rejected', reviewerEmail: 'tc@example.test', reviewerNote: 'Ca này không thuộc công được tính' })
  assert.match(h.notifications[0].content, /Ca này không thuộc công được tính/)
})

test('a future schedule does not send the opened notification early', async () => {
  let scheduleParams = null
  const h = harness({
    query: (sql, params) => {
      if (sql.includes('SET is_open = FALSE')) return { rows: [] }
      if (sql.includes('SELECT is_open, opens_at')) {
        return { rows: [{ is_open: false, opened_notified_at: null }] }
      }
      if (sql.includes('SET opened_notified_at = CURRENT_TIMESTAMP')) {
        return { rows: [] }
      }
      if (sql.includes('SET is_open = $1')) {
        scheduleParams = Array.from(params)
        return {
          rows: [{
            is_open: true,
            opens_at: params[1],
            closes_at: params[2],
            opened_notified_at: params[4],
            updated_by_email: params[3],
            updated_at: '2098-01-01T00:00:00.000Z',
          }],
        }
      }
      return { rows: [] }
    },
  })

  const setting = await h.api.updateCheckCongFeedbackSetting({
    isOpen: true,
    opensAt: '2099-01-01T00:00:00.000Z',
    closesAt: '2099-01-02T00:00:00.000Z',
    updatedByEmail: 'Admin@mindx.com.vn',
  })

  assert.equal(setting.canSubmit, false)
  assert.equal(scheduleParams[4], null)
  assert.equal(h.notifications.length, 0)
})

test('opened notification always formats its deadline in Vietnam time', async () => {
  const h = harness({
    query: (sql, params) => {
      if (sql.includes('SET is_open = FALSE')) return { rows: [] }
      if (sql.includes('SELECT is_open, opens_at')) {
        return { rows: [{ is_open: false, opened_notified_at: null }] }
      }
      if (sql.includes('SET opened_notified_at = CURRENT_TIMESTAMP')) {
        return { rows: [] }
      }
      if (sql.includes('SET is_open = $1')) {
        return {
          rows: [{
            is_open: true,
            opens_at: params[1],
            closes_at: params[2],
            opened_notified_at: params[4],
            updated_by_email: params[3],
            updated_at: '2026-12-01T00:00:00.000Z',
          }],
        }
      }
      return { rows: [] }
    },
  })

  await h.api.updateCheckCongFeedbackSetting({
    isOpen: true,
    opensAt: '2020-01-01T00:00:00.000Z',
    closesAt: '2099-01-02T02:00:00.000Z',
    updatedByEmail: 'admin@mindx.com.vn',
  })

  assert.equal(h.notifications.length, 1)
  assert.match(h.notifications[0].content, /09:00 02\/01\/2099/)
  assert.ok(
    h.dateTimeFormatOptions.some(
      options => options.timeZone === 'Asia/Ho_Chi_Minh',
    ),
  )
})

test('schedule processor closes once and sends the expected closing notifications', async () => {
  const h = harness({
    query: sql => {
      if (sql.includes('SET is_open = FALSE')) {
        return { rows: [{ opened_notified_at: '2026-12-01T00:00:00.000Z' }] }
      }
      if (sql.includes('SELECT is_open, opens_at')) {
        return { rows: [{ is_open: false, opened_notified_at: '2026-12-01T00:00:00.000Z' }] }
      }
      if (sql.includes('FROM check_cong_active_center_reviewers')) {
        return { rows: [{ email: 'reviewer@mindx.com.vn' }] }
      }
      return { rows: [] }
    },
  })

  const result = await h.api.processCheckCongFeedbackSchedule()
  assert.equal(result.closed, true)
  assert.equal(result.opened, false)
  assert.deepEqual(
    h.notifications.map(item => item.type).sort(),
    ['check_cong_feedback_closed', 'check_cong_feedback_review_batch'],
  )
})
