const fs = require('fs')
const path = require('path')
const { Pool } = require('pg')
const XLSX = require('xlsx')

const envText = fs.readFileSync(path.resolve(__dirname, '../.env'), 'utf8')
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1, connectionTimeoutMillis: 15000, application_name: 'tps-readonly-excel-report' })
const TZ = 'Asia/Ho_Chi_Minh'
const q = async (sql, args = []) => (await pool.query(sql, args)).rows
const vn = (v) => v == null ? '' : new Date(v).toLocaleString('sv-SE', { timeZone: TZ, hour12: false }).replace(' ', 'T')
const fmtBytes = (n) => {
  n = Number(n || 0)
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']; let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < units.length - 1)
  return `${n.toFixed(2)} ${units[i]}`
}
const wb = XLSX.utils.book_new()
function sheet(name, rows, widths) {
  const ws = XLSX.utils.aoa_to_sheet(rows)
  if (widths) ws['!cols'] = widths.map(w => ({ wch: w }))
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: Math.max(0, rows[0].length - 1) } }) }
  XLSX.utils.book_append_sheet(wb, ws, name)
}
const headers = (obj) => [Object.keys(obj), ...obj.map(o => Object.values(o))]

;(async () => {
  const meta = (await q(`SELECT now() AS generated_at, current_database() AS database_name,
    current_setting('max_connections')::int AS max_connections,
    current_setting('superuser_reserved_connections')::int AS reserved_connections,
    pg_database_size(current_database()) AS db_bytes,
    (SELECT count(*)::bigint FROM system_events) AS event_rows,
    (SELECT min(created_at) FROM system_events) AS tracking_first,
    (SELECT max(created_at) FROM system_events) AS tracking_last,
    (SELECT count(*)::bigint FROM system_events WHERE event_name='api_request') AS api_request_rows,
    (SELECT count(*)::bigint FROM security_audit_logs WHERE action='LOGIN_SUCCESS') AS login_success_rows,
    (SELECT min(created_at) FROM security_audit_logs WHERE action IN ('LOGIN_SUCCESS','LOGIN_FAILED')) AS login_first,
    (SELECT max(created_at) FROM security_audit_logs WHERE action IN ('LOGIN_SUCCESS','LOGIN_FAILED')) AS login_last`))[0]
  const tables = await q(`SELECT schemaname, relname AS table_name,
    pg_total_relation_size(format('%I.%I',schemaname,relname))::bigint AS total_bytes,
    pg_relation_size(format('%I.%I',schemaname,relname))::bigint AS table_bytes,
    pg_indexes_size(format('%I.%I',schemaname,relname))::bigint AS index_bytes,
    n_live_tup::bigint AS estimated_rows
    FROM pg_stat_user_tables WHERE schemaname='public'
    ORDER BY pg_total_relation_size(format('%I.%I',schemaname,relname)) DESC`)
  const events = await q(`SELECT event_name,count(*)::bigint AS event_count,
    count(distinct user_id)::bigint AS unique_users,min(created_at) AS first_seen,max(created_at) AS last_seen
    FROM system_events GROUP BY event_name ORDER BY event_count DESC`)
  const daily = await q(`WITH d AS (
    SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,event_name,user_id,properties
    FROM system_events WHERE created_at >= now()-interval '90 days')
    SELECT day::text AS day,count(*)::bigint AS events,
      count(*) FILTER(WHERE event_name='page_view')::bigint AS page_views,
      count(distinct user_id) FILTER(WHERE event_name='page_view')::bigint AS page_view_users,
      count(*) FILTER(WHERE event_name='session_start')::bigint AS sessions,
      count(*) FILTER(WHERE event_name='api_request')::bigint AS api_requests,
      count(*) FILTER(WHERE event_name='api_request' AND nullif(properties->>'status','')::int>=500)::bigint AS errors_5xx,
      count(distinct user_id) FILTER(WHERE event_name IN ('page_view','session_start','session_heartbeat'))::bigint AS active_users
    FROM d GROUP BY day ORDER BY day`)
  const hourAll = await q(`SELECT extract(isodow from created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS weekday,
    extract(hour from created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
    count(*)::bigint AS events,count(*) FILTER(WHERE event_name='page_view')::bigint AS page_views,
    count(*) FILTER(WHERE event_name='api_request')::bigint AS api_requests,
    count(*) FILTER(WHERE event_name='api_request' AND nullif(properties->>'status','')::int>=500)::bigint AS errors_5xx
    FROM system_events WHERE created_at >= now()-interval '90 days' GROUP BY 1,2 ORDER BY events DESC`)
  const apiHours = await q(`SELECT extract(isodow from created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS weekday,
    extract(hour from created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
    count(*)::bigint AS api_requests,
    round(avg(nullif(properties->>'response_time','')::numeric),1) AS avg_ms,
    percentile_cont(.95) within group(order by nullif(properties->>'response_time','')::numeric)::int AS p95_ms,
    count(*) FILTER(WHERE nullif(properties->>'status','')::int>=500)::bigint AS errors_5xx
    FROM system_events WHERE event_name='api_request' AND created_at >= now()-interval '90 days'
    GROUP BY 1,2 ORDER BY api_requests DESC`)
  const pages = await q(`SELECT properties->>'page' AS page,count(*)::bigint AS views,
    count(distinct user_id)::bigint AS unique_users,count(distinct session_id)::bigint AS sessions,
    min(created_at) AS first_seen,max(created_at) AS last_seen
    FROM system_events WHERE event_name='page_view' AND properties->>'page' IS NOT NULL
    GROUP BY 1 ORDER BY views DESC`)
  const userRank = await q(`SELECT user_id,count(*)::bigint AS all_events,
    count(*) FILTER(WHERE event_name='page_view')::bigint AS page_views,
    count(*) FILTER(WHERE event_name='session_start')::bigint AS session_starts,
    count(*) FILTER(WHERE event_name='api_request')::bigint AS api_requests,
    count(distinct session_id)::bigint AS sessions,min(created_at) AS first_seen,max(created_at) AS last_seen
    FROM system_events WHERE user_id IS NOT NULL GROUP BY user_id ORDER BY page_views DESC,all_events DESC`)
  const logins = await q(`SELECT lower(trim(user_email)) AS account,
    count(*) FILTER(WHERE action='LOGIN_SUCCESS')::bigint AS successes,
    count(*) FILTER(WHERE action='LOGIN_FAILED')::bigint AS failures,
    max(created_at) FILTER(WHERE action='LOGIN_SUCCESS') AS last_success,
    min(created_at) AS first_seen,max(created_at) AS last_seen
    FROM security_audit_logs WHERE action IN ('LOGIN_SUCCESS','LOGIN_FAILED') AND user_email IS NOT NULL
    GROUP BY lower(trim(user_email)) ORDER BY successes DESC,failures DESC`)
  const loginDaily = await q(`SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
    count(*) FILTER(WHERE action='LOGIN_SUCCESS')::bigint AS successes,
    count(*) FILTER(WHERE action='LOGIN_FAILED')::bigint AS failures,
    count(distinct user_email) FILTER(WHERE action='LOGIN_SUCCESS')::bigint AS accounts
    FROM security_audit_logs WHERE action IN ('LOGIN_SUCCESS','LOGIN_FAILED') AND created_at >= now()-interval '90 days'
    GROUP BY 1 ORDER BY 1`)
  const apiEndpoints = await q(`SELECT properties->>'endpoint' AS endpoint,count(*)::bigint AS requests,
    round(avg(nullif(properties->>'response_time','')::numeric),1) AS avg_ms,
    percentile_cont(.95) within group(order by nullif(properties->>'response_time','')::numeric)::int AS p95_ms,
    percentile_cont(.99) within group(order by nullif(properties->>'response_time','')::numeric)::int AS p99_ms,
    max(nullif(properties->>'response_time','')::numeric)::int AS max_ms,
    count(*) FILTER(WHERE nullif(properties->>'status','')::int BETWEEN 200 AND 299)::bigint AS status_2xx,
    count(*) FILTER(WHERE nullif(properties->>'status','')::int BETWEEN 400 AND 499)::bigint AS status_4xx,
    count(*) FILTER(WHERE nullif(properties->>'status','')::int>=500)::bigint AS status_5xx,
    count(*) FILTER(WHERE nullif(properties->>'status','')::int=429)::bigint AS status_429
    FROM system_events WHERE event_name='api_request' GROUP BY 1 ORDER BY requests DESC`)
  const apiDaily = await q(`SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
    count(*)::bigint AS requests,round(avg((properties->>'response_time')::numeric),1) AS avg_ms,
    percentile_cont(.95) within group(order by (properties->>'response_time')::numeric)::int AS p95_ms,
    count(*) FILTER(WHERE (properties->>'status')::int BETWEEN 400 AND 499)::bigint AS errors_4xx,
    count(*) FILTER(WHERE (properties->>'status')::int>=500)::bigint AS errors_5xx
    FROM system_events WHERE event_name='api_request' GROUP BY 1 ORDER BY 1`)
  const dbMonthly = await q(`SELECT date_trunc('month',created_at)::date AS month,
    count(*)::bigint AS tracking_events,count(*) FILTER(WHERE event_name='api_request')::bigint AS api_requests,
    count(*) FILTER(WHERE event_name='page_view')::bigint AS page_views
    FROM system_events GROUP BY 1 ORDER BY 1`)
  const connections = await q(`SELECT coalesce(state,'(none)') AS state,count(*)::int AS connections
    FROM pg_stat_activity WHERE datname=current_database() GROUP BY state ORDER BY connections DESC`)
  const eventTypes = new Map(events.map(x => [x.event_name, Number(x.event_count)]))
  const totalApi = Number(meta.api_request_rows)
  const apiFiveHundred = Number((apiEndpoints.reduce((s,x)=>s+Number(x.status_5xx),0)))
  const peakApi = apiHours[0] || {}
  const peakTotalHour = hourAll[0] || {}
  const currentActive = await q(`SELECT count(distinct user_id)::int AS users FROM system_events
    WHERE event_name IN ('page_view','session_start','session_heartbeat') AND created_at >= now()-interval '15 minutes'`)
  const summaryRows = [
    ['BÁO CÁO PHÂN TÍCH TPS', 'Giá trị', 'Ghi chú'],
    ['Thời điểm xuất (Asia/Ho_Chi_Minh)', vn(meta.generated_at), 'Snapshot dữ liệu live lúc tạo file'],
    ['Database', meta.database_name, 'Database PostgreSQL hiện tại'],
    ['Kích thước database', fmtBytes(meta.db_bytes), `${meta.db_bytes} bytes`],
    ['Tổng bảng theo pg_total_relation_size', fmtBytes(tables.reduce((s,x)=>s+Number(x.total_bytes),0)), 'Cộng các bảng user public; có thể bao gồm dữ liệu toast/index, không phải dung lượng riêng biệt của database'],
    ['Bảng lớn nhất', tables[0]?.table_name || '', `${fmtBytes(tables[0]?.total_bytes)}; ước tính ${tables[0]?.estimated_rows} dòng`],
    ['Sự kiện tracking', Number(meta.event_rows), `${vn(meta.tracking_first)} đến ${vn(meta.tracking_last)}`],
    ['Page view', eventTypes.get('page_view') || 0, 'Log đã lưu trong system_events'],
    ['Session start', eventTypes.get('session_start') || 0, 'Event, không đồng nghĩa số lần đăng nhập'],
    ['Tài khoản có tracking', new Set(userRank.map(x=>x.user_id)).size, 'Đếm tài khoản khác nhau từng có event'],
    ['Đăng nhập thành công', Number(meta.login_success_rows), `${vn(meta.login_first)} đến ${vn(meta.login_last)}`],
    ['Request API đã track', totalApi, 'Log api_request có endpoint/status/response_time'],
    ['Endpoint API trong log', apiEndpoints.length, 'Chỉ endpoint có telemetry api_request'],
    ['Lỗi HTTP 5xx đã track', apiFiveHundred, totalApi ? `${(apiFiveHundred/totalApi*100).toFixed(3)}% request` : ''],
    ['Request 429 đã track', apiEndpoints.reduce((s,x)=>s+Number(x.status_429),0), 'Không phải mọi limiter đều tạo api_request 429'],
    ['Request API nhanh nhất? P95 tổng thể', 'Xem sheet API endpoint', 'P95 theo endpoint; API stream ẩn có thể thiếu event'],
    ['Giờ cao điểm API (90 ngày)', `${peakApi.weekday || ''} / ${String(peakApi.hour ?? '').padStart(2,'0')}:00`, `${peakApi.api_requests || 0} request; ngày ISO 1=Thứ Hai`],
    ['Giờ nhiều event nhất (90 ngày)', `${peakTotalHour.weekday || ''} / ${String(peakTotalHour.hour ?? '').padStart(2,'0')}:00`, `${peakTotalHour.events || 0} event; gộp page/session/request`],
    ['Active account gần nhất', Number(currentActive[0]?.users || 0), 'Cửa sổ 15 phút, không phải concurrent request'],
    ['Giới hạn kết nối PostgreSQL', Number(meta.max_connections)-Number(meta.reserved_connections), `${meta.max_connections} tổng; ${meta.reserved_connections} reserved; ngưỡng cảnh báo tải ứng dụng tham chiếu 57`],
    ['Kết nối PostgreSQL hiện tại', connections.reduce((s,x)=>s+Number(x.connections),0), 'Chỉ snapshot tại lúc tạo report; gồm mọi backend cùng database'],
    ['Ngưỡng crash out', 'Chưa xác định từ log', 'Cần load test có kiểm soát trên staging, đo p95/p99, 5xx, pool wait, CPU/RAM/IO; rate limit không phải ngưỡng crash'],
    ['Lưu ý độ phủ', 'api_request không bao phủ tất cả route', 'Event API được client tracker flush theo batch; client đóng tab/mất mạng có thể làm thiếu; 3 endpoint xuất hiện trong telemetry'],
    ['Quyền riêng tư', 'Bảng xếp hạng chứa email', 'Chia sẻ workbook chỉ với người được phép xem dữ liệu tài khoản'],
    ['Múi giờ', 'Asia/Ho_Chi_Minh', 'Giờ/ngày trong các sheet đã quy đổi sang Việt Nam'],
  ]
  sheet('Tong quan', summaryRows, [42,34,96])
  sheet('Kich thuoc DB', [['Schema','Bảng','Tổng bytes','Tổng MB','Heap bytes','Index bytes','Ước tính dòng'], ...tables.map(x=>[x.schemaname,x.table_name,Number(x.total_bytes),+(Number(x.total_bytes)/1048576).toFixed(2),Number(x.table_bytes),Number(x.index_bytes),Number(x.estimated_rows)])], [14,42,16,14,16,16,18])
  sheet('Su kien tracking', [['Loại event','Số lượng','User khác nhau','Từ ngày giờ (VN)','Đến ngày giờ (VN)'], ...events.map(x=>[x.event_name,Number(x.event_count),Number(x.unique_users),vn(x.first_seen),vn(x.last_seen)])], [34,16,18,26,26])
  sheet('Theo ngay 90d', [['Ngày (VN)','Tổng event','Page view','User xem trang','Session start','API request','Lỗi 5xx API','Active account'], ...daily.map(x=>[String(x.day).slice(0,10),...['events','page_views','page_view_users','sessions','api_requests','errors_5xx','active_users'].map(k=>Number(x[k]))])], [16,16,16,18,18,16,16,18])
  sheet('Gio va thu 90d', [['Thứ ISO','Thứ','Giờ bắt đầu (VN)','Tổng event','Page view','API request','Lỗi 5xx'], ...hourAll.map(x=>[Number(x.weekday),['','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy','Chủ Nhật'][Number(x.weekday)],`${String(x.hour).padStart(2,'0')}:00`,Number(x.events),Number(x.page_views),Number(x.api_requests),Number(x.errors_5xx)])], [14,16,20,16,16,16,16])
  sheet('API theo gio 90d', [['Thứ ISO','Thứ','Giờ bắt đầu (VN)','Request','Latency TB ms','Latency P95 ms','Lỗi 5xx'], ...apiHours.map(x=>[Number(x.weekday),['','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy','Chủ Nhật'][Number(x.weekday)],`${String(x.hour).padStart(2,'0')}:00`,Number(x.api_requests),Number(x.avg_ms),Number(x.p95_ms),Number(x.errors_5xx)])], [14,16,20,16,18,18,16])
  sheet('Trang pho bien', [['Hạng','Trang','Page view','Tài khoản riêng','Session riêng','Lần đầu (VN)','Lần cuối (VN)'], ...pages.map((x,i)=>[i+1,x.page,Number(x.views),Number(x.unique_users),Number(x.sessions),vn(x.first_seen),vn(x.last_seen)])], [10,55,16,18,18,26,26])
  sheet('Tai khoan hoat dong', [['Hạng','Tài khoản','Tổng event','Page view','Session start','API event','Session riêng','Lần đầu (VN)','Lần cuối (VN)'], ...userRank.map((x,i)=>[i+1,x.user_id,Number(x.all_events),Number(x.page_views),Number(x.session_starts),Number(x.api_requests),Number(x.sessions),vn(x.first_seen),vn(x.last_seen)])], [10,42,16,16,18,16,16,26,26])
  sheet('Dang nhap theo tai khoan', [['Hạng','Tài khoản','Đăng nhập thành công','Đăng nhập thất bại','Lần thành công cuối (VN)','Lần đầu audit (VN)','Lần cuối audit (VN)'], ...logins.map((x,i)=>[i+1,x.account,Number(x.successes),Number(x.failures),vn(x.last_success),vn(x.first_seen),vn(x.last_seen)])], [10,42,22,22,28,26,26])
  sheet('Dang nhap theo ngay', [['Ngày (VN)','Đăng nhập thành công','Thất bại','Tài khoản đăng nhập thành công'], ...loginDaily.map(x=>[String(x.day).slice(0,10),Number(x.successes),Number(x.failures),Number(x.accounts)])], [16,24,16,32])
  sheet('API endpoint', [['Endpoint','Request','Latency TB ms','P95 ms','P99 ms','Max ms','HTTP 2xx','HTTP 4xx','HTTP 5xx','HTTP 429'], ...apiEndpoints.map(x=>[x.endpoint,Number(x.requests),Number(x.avg_ms),Number(x.p95_ms),Number(x.p99_ms),Number(x.max_ms),Number(x.status_2xx),Number(x.status_4xx),Number(x.status_5xx),Number(x.status_429)])], [50,16,18,16,16,16,16,16,16,16])
  sheet('API theo ngay', [['Ngày (VN)','Request','Latency TB ms','P95 ms','Lỗi 4xx','Lỗi 5xx'], ...apiDaily.map(x=>[String(x.day).slice(0,10),Number(x.requests),Number(x.avg_ms),Number(x.p95_ms),Number(x.errors_4xx),Number(x.errors_5xx)])], [16,16,18,16,16,16])
  sheet('Tang truong event', [['Tháng (UTC theo created_at)','Event tracking','API request','Page view'], ...dbMonthly.map(x=>[String(x.month).slice(0,10),Number(x.tracking_events),Number(x.api_requests),Number(x.page_views)])], [28,22,18,18])
  sheet('Ket noi DB', [['Trạng thái kết nối','Số kết nối tại thời điểm xuất'], ...connections.map(x=>[x.state,Number(x.connections)]), [], ['Thông tin cấu hình','Giá trị'], ['max_connections',Number(meta.max_connections)], ['superuser_reserved_connections',Number(meta.reserved_connections)], ['Ngân sách kết nối tham chiếu',Number(meta.max_connections)-Number(meta.reserved_connections)]], [42,34])
  const simple = XLSX.utils.book_new()
  const addSimple = (name, rows, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws['!cols'] = widths.map(w => ({ wch: w }))
    XLSX.utils.book_append_sheet(simple, ws, name)
  }
  const vnDay = (d) => {
    const m = String(d).slice(0,10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d)
  }
  const weekDay = ['','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy','Chủ Nhật']
  const peakDay = daily.reduce((best, x) => Number(x.api_requests) > Number(best?.api_requests || -1) ? x : best, null)
  const topApiEndpoint = apiEndpoints[0] || {}
  const loginTotal = Number(meta.login_success_rows)
  const loginSpanDays = Math.max(1, (Date.now() - new Date(meta.login_first).getTime()) / 86400000)
  const loginPerDay = Math.round(loginTotal / loginSpanDays)
  const dbMb = (Number(meta.db_bytes) / 1048576).toFixed(0)
  const hourlyRequests = Array.from({length:24},(_,hour)=>({
    hour,
    requests: apiHours.filter(x=>Number(x.hour)===hour).reduce((s,x)=>s+Number(x.api_requests),0),
  }))
  const topActivity = [...userRank].sort((a,b)=>Number(b.all_events)-Number(a.all_events)).slice(0,10)
  const topLogins = logins.slice(0,8)
  const topPages = pages.slice(0,8)
  const dashboardRows = [
    ['TPS — TỔNG QUAN HOẠT ĐỘNG WEBSITE'],
    ['Cập nhật lúc', vn(meta.generated_at), 'Múi giờ Việt Nam · dữ liệu request theo log đã ghi nhận'],
    [],
    ['CÁC CON SỐ CHÍNH', 'KẾT QUẢ', 'GIẢI THÍCH NGẮN'],
    ['Dung lượng database', `${dbMb} MB`, 'Tổng dữ liệu đang lưu trong cơ sở dữ liệu.'],
    ['Request đã ghi nhận', totalApi, 'Một request là một lần website gọi máy chủ. Dữ liệu có từ đầu log đến nay.'],
    ['Tần suất trung bình', `${Math.round(totalApi / Math.max(1,(Date.now()-new Date(meta.tracking_first).getTime())/86400000)).toLocaleString('vi-VN')} request/ngày`, 'Trung bình từ khi bắt đầu lưu log; xem biểu đồ để biết giờ cao điểm.'],
    ['Giờ nhận nhiều request nhất', peakApi.api_requests ? `${weekDay[Number(peakApi.weekday)]}, ${String(peakApi.hour).padStart(2,'0')}:00–${String((Number(peakApi.hour)+1)%24).padStart(2,'0')}:00` : 'Chưa có dữ liệu', `${Number(peakApi.api_requests || 0).toLocaleString('vi-VN')} request/giờ trung bình trong 90 ngày gần nhất.`],
    ['Ngày nhận nhiều request nhất', peakDay ? vnDay(peakDay.day) : 'Chưa có dữ liệu', `${Number(peakDay?.api_requests || 0).toLocaleString('vi-VN')} request.`],
    ['Lượt đăng nhập thành công', loginTotal, `Trung bình khoảng ${loginPerDay} lượt/ngày theo thời gian log hiện có.`],
    ['Lỗi máy chủ đã ghi nhận', `${apiFiveHundred.toLocaleString('vi-VN')} (${totalApi ? (apiFiveHundred/totalApi*100).toFixed(2) : 0}%)`, 'Lỗi máy chủ trong các request có theo dõi.'],
    ['Mức request làm website sập', 'Chưa xác định', 'Cần thử tải trên môi trường thử nghiệm để xác định an toàn.'],
    [],
    ['REQUEST TRUNG BÌNH THEO GIỜ TRONG NGÀY — 90 NGÀY GẦN NHẤT'],
    ['Giờ','Request trung bình/giờ','Biểu đồ tương đối'],
    ...hourlyRequests.map(x=>[`${String(x.hour).padStart(2,'0')}:00`,Math.round(x.requests/90), '']),
    [],
    ['TRANG ĐƯỢC XEM NHIỀU NHẤT','','','TÀI KHOẢN ĐĂNG NHẬP NHIỀU NHẤT'],
    ['Hạng','Trang','Lượt xem','Hạng','Tài khoản','Đăng nhập thành công'],
    ...Array.from({length:8},(_,i)=>[
      topPages[i] ? i+1 : '',topPages[i]?.page || '',Number(topPages[i]?.views || 0),
      topLogins[i] ? i+1 : '',topLogins[i]?.account || '',Number(topLogins[i]?.successes || 0),
    ]),
    [],
    ['TÀI KHOẢN HOẠT ĐỘNG NHIỀU NHẤT','','','',''],
    ['Hạng','Tài khoản','Hoạt động đã ghi nhận','Lượt xem trang','Lần đăng nhập'],
    ...topActivity.map((x,i)=>[i+1,x.user_id,Number(x.all_events),Number(x.page_views),Number(x.session_starts)]),
    [],
    ['Lưu ý: “Hoạt động” là các sự kiện được hệ thống ghi lại; số lần đăng nhập là lượt đăng nhập thành công. Request hiện được ghi nhận qua một số API, có thể chưa bao phủ toàn bộ website.'],
  ]
  const dashboard = XLSX.utils.aoa_to_sheet(dashboardRows)
  dashboard['!cols'] = [
    {wch:14},{wch:34},{wch:22},{wch:12},{wch:36},{wch:22},
  ]
  dashboard['!merges'] = [
    {s:{r:0,c:0},e:{r:0,c:5}},
    {s:{r:13,c:0},e:{r:13,c:1}},
    {s:{r:40,c:0},e:{r:40,c:4}},
    {s:{r:50,c:0},e:{r:50,c:5}},
  ]
  dashboard['!freeze'] = {xSplit:0,ySplit:3}
  dashboard['!sheetViews'] = [{showGridLines:false}]
  XLSX.utils.book_append_sheet(simple,dashboard,'Tong quan TPS')
  const maxHourly = Math.max(1,...hourlyRequests.map(x=>Math.round(x.requests/90)))
  hourlyRequests.forEach((x,i)=>{
    const cell = `C${16+i}`
    dashboard[cell] = {t:'s',v:'■'.repeat(Math.max(1,Math.round(Math.round(x.requests/90)/maxHourly*22)))}
  })
  dashboard['!cols'][2] = {wch:25}
  const out = path.resolve(__dirname, '../output/TPS_thong_ke_de_doc_2026-11-29.xlsx')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  XLSX.writeFile(simple, out)
  console.log(JSON.stringify({out,db_bytes:Number(meta.db_bytes),event_rows:Number(meta.event_rows),api_rows:totalApi,login_success:Number(meta.login_success_rows),sheets:simple.SheetNames.length,largest_table:tables[0]?.table_name,largest_table_bytes:Number(tables[0]?.total_bytes)}))
})().catch(e=>{console.error(e.stack||e);process.exitCode=1}).finally(()=>pool.end())
