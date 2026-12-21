import { isDateOnly, isWebUrl, type CandidateEmailType, type NewCandidate } from '@/lib/new-candidates'
import { MINDX_AI_EMAIL_LOGO_PUBLIC_PATH, MINDX_EMAIL_LOGO_CID } from '@/lib/email-branding'
import type { RecruitmentHrContact } from '@/lib/new-candidate-hr-contacts'

export const CANDIDATE_EMAIL_SENDER = { name: 'TPS HR Teaching', email: 'hr-teaching@mindx.edu.vn' } as const
export type CandidateEmailContent = { subject: string; html: string }
export type CandidateEmailTemplate = (candidate: NewCandidate, contact: RecruitmentHrContact) => CandidateEmailContent

const BODY_START = '<!--recruitment-body-start-->'
const BODY_END = '<!--recruitment-body-end-->'

export function getCandidateEmailEditableBody(html: string): string {
  const start = html.indexOf(BODY_START)
  const end = html.indexOf(BODY_END)
  if (start < 0 || end <= start) throw new Error('Missing recruitment email body')
  return html.slice(start + BODY_START.length, end).trim()
}

export function replaceCandidateEmailEditableBody(content: CandidateEmailContent, custom: CandidateEmailContent): CandidateEmailContent {
  const start = content.html.indexOf(BODY_START)
  const end = content.html.indexOf(BODY_END)
  if (start < 0 || end <= start) throw new Error('Missing recruitment email body')
  return { subject: custom.subject, html: content.html.slice(0, start) + custom.html + content.html.slice(end + BODY_END.length) }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
}

function link(url: string, label: string): string {
  if (!isWebUrl(url)) return 'Chưa cập nhật'
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:#d0021b;font-weight:bold;text-decoration:none;">${label}</a>`
}

/** DATE/TIME columns are local Vietnam wall time, not UTC timestamps. */
export function formatCandidateInterviewTime(candidate: Pick<NewCandidate, 'interview_date' | 'interview_time'>): string {
  if (!isDateOnly(candidate.interview_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.interview_time)) return 'Chưa cập nhật'
  const [year, month, day] = candidate.interview_date.split('-')
  const weekday = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][new Date(`${candidate.interview_date}T00:00:00Z`).getUTCDay()]
  return `${candidate.interview_time}. ${weekday}, Ngày ${day} Tháng ${month} Năm ${year} (giờ Việt Nam)`
}

function logo(center = false, width = 120): string {
  return `<img class="email-logo" src="cid:${MINDX_EMAIL_LOGO_CID}" alt="MindX Tech &amp; AI School" width="${width}" border="0" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;outline:none;margin:${center ? '0 auto' : '0'};-ms-interpolation-mode:bicubic;" />`
}

/** The preview loads our public asset; the delivered message embeds the PNG via CID. */
export function candidateEmailPreviewHtml(html: string): string {
  return html.replaceAll(`cid:${MINDX_EMAIL_LOGO_CID}`, MINDX_AI_EMAIL_LOGO_PUBLIC_PATH)
}

function documentHtml(title: string, content: string, width = 768): string {
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title>
<style>body{margin:0;padding:0;background:#ffffff;}table{border-spacing:0;}p{margin:0 0 16px;}li{margin-bottom:8px;}a{overflow-wrap:anywhere;}@media only screen and (max-width:600px){.email-outer{padding:12px 8px!important;}.email-pad{padding-left:20px!important;padding-right:20px!important;}.email-title{font-size:20px!important;}.detail-label,.detail-value{padding:12px 10px!important;}.email-contact{display:block!important;margin-left:0!important;margin-top:8px!important;}}</style></head>
<body><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#ffffff;"><tr><td class="email-outer" align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="${width}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:${width}px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937;font-size:15px;line-height:1.6;">${content}</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
}

function officeDetails(): string {
  return `<p style="margin:0 0 4px;"><strong style="color:#d0021b;">HO</strong> Hanoi: 5th fl., 71 Nguyen Chi Thanh st, Dong Da</p>
<p style="margin:0 0 16px;">HCMC: 9th fl., International Plaza Building, 343 Pham Ngu Lao, Dist. 1</p>
<p style="margin:0;"><span style="display:inline-block;"><strong style="color:#d0021b;">T</strong> +84 287717789</span>
<span class="email-contact" style="display:inline-block;margin-left:16px;"><strong style="color:#d0021b;">E</strong> <a href="mailto:contact@mindx.edu.vn" style="color:#0b63d1;">contact@mindx.edu.vn</a></span>
<span class="email-contact" style="display:inline-block;margin-left:16px;"><strong style="color:#d0021b;">W</strong> <a href="https://mindx.edu.vn" style="color:#0b63d1;">mindx.edu.vn</a></span></p>`
}

function resultFooter(contact: RecruitmentHrContact): string {
  return `<tr><td class="email-pad" style="padding:0 40px 28px;font-size:14px;color:#222222;">
<p style="margin:0 0 10px;font-weight:bold;">MindX School - Team Teaching</p>
<p style="margin:0 0 12px;"><span style="display:inline-block;"><strong style="color:#d32f2f;">M</strong> ${escapeHtml(contact.signaturePhone)}</span>
<span class="email-contact" style="display:inline-block;margin-left:24px;"><strong style="color:#d32f2f;">E</strong> <a href="mailto:${CANDIDATE_EMAIL_SENDER.email}" style="color:#0b63d1;">${CANDIDATE_EMAIL_SENDER.email}</a></span></p>
<p style="margin:0 0 14px;font-weight:bold;">--------------------------</p>
${logo()}<p style="margin:12px 0 28px;font-weight:bold;color:#111;">Be extraordinary</p>
${officeDetails()}</td></tr>`
}

export function recruitmentNoticeHtml(body: string, contact: RecruitmentHrContact, title = 'Thông báo kết quả phỏng vấn', width = 768): string {
  return documentHtml(escapeHtml(title), `<tr><td class="email-pad" align="center" style="padding:32px 40px;border-bottom:2px solid #e53935;background:#ffffff;background-image:linear-gradient(135deg,#ffffff 0%,#fff5f5 100%);">
${logo(true)}<h1 class="email-title" style="margin:20px 0 0;font-size:24px;line-height:1.4;color:#d32f2f;">${escapeHtml(title.toLocaleUpperCase('vi'))}</h1>
<p style="margin:8px 0 0;font-size:14px;">MindX Technology &amp; Startup School</p></td></tr>
<tr><td class="email-pad" style="padding:40px 40px 12px;">${BODY_START}${body}${BODY_END}
<p style="margin-bottom:0;">Trân trọng,<br><strong>${escapeHtml(contact.name)}</strong><br>---</p></td></tr>${resultFooter(contact)}`, width)
}

function resultBox(content: string): string {
  return `<div style="background:#f9fafb;border-left:4px solid #e53935;padding:20px;border-radius:8px;margin:24px 0;">
<p style="margin:0 0 10px;font-size:16px;"><strong style="color:#e53935;">Kết quả:</strong></p>${content}</div>`
}

function interviewEmail(candidate: NewCandidate, contact: RecruitmentHrContact): CandidateEmailContent {
  const name = escapeHtml(candidate.full_name)
  const subject = escapeHtml(candidate.subject)
  const detailRow = (label: string, content: string) => `<tr><th class="detail-label" scope="row" align="left" style="padding:12px 16px;font-weight:bold;background:#f8f9fa;width:30%;border-bottom:1px solid #eeeeee;vertical-align:top;">${label}</th><td class="detail-value" style="padding:12px 16px;border-bottom:1px solid #eeeeee;">${content}</td></tr>`
  return {
    subject: '[MindX School] Xác nhận phỏng vấn',
    html: documentHtml('Thư mời phỏng vấn tuyển dụng', `<tr><td class="email-pad" style="padding:24px 32px;color:#333333;">
<table role="presentation" width="100%"><tr><td align="center" style="padding-bottom:24px;">${logo(true)}
<h1 class="email-title" style="font-size:22px;line-height:1.4;font-weight:bold;color:#d0021b;letter-spacing:1px;margin:24px 0 6px;">THƯ MỜI PHỎNG VẤN TUYỂN DỤNG</h1>
<p style="font-size:14px;color:#555555;margin:4px 0 0;">Vị trí: Giáo Viên/ Trợ Giảng khối ${subject}</p></td></tr></table>
${BODY_START}<p>Thân chào <strong>${name}</strong>,</p>
<p>MindX chân thành cảm ơn bạn vì đã quan tâm và ứng tuyển vào vị trí <strong>Giáo Viên/ Trợ Giảng khối ${subject} tại MindX</strong>. Qua xem xét CV của bạn, chúng tôi nhận thấy bạn có đủ kiến thức, kỹ năng, kinh nghiệm và rất phù hợp với vị trí mà chúng tôi đang tuyển dụng.</p>
<p>Team MindX trân trọng mời bạn tham gia buổi meeting online để trao đổi cụ thể hơn về công việc theo thời gian dưới đây:</p>
<div style="border-left:4px solid #d0021b;border-radius:10px;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,0.06);margin:20px 0;">
<table width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:15px;font-family:Arial,sans-serif;">
${detailRow('Thời gian', formatCandidateInterviewTime(candidate))}
${detailRow('CV bản thân', link(candidate.cv_url, 'Xem tại đây'))}
${detailRow('Link phỏng vấn', `Tham gia phỏng vấn trực tuyến ${link(candidate.meet_url, 'tại đây')}`)}
</table></div>
<p style="margin-top:24px;"><strong>Vì bạn ứng tuyển vào vị trí giáo viên/ trợ giảng, nên trước khi tham gia buổi phỏng vấn, bạn cần chuẩn bị trước:</strong></p>
<ul style="padding-left:20px;">
<li>Phần dạy thử một đơn vị kiến thức (định nghĩa cơ bản, biến, câu lệnh, function, thuật toán,...) về 1 trong những ngôn ngữ lập trình mà bạn tự tin nhất (Scratch, JS, Python, JAVA, C/C++, SQL/noSQL...).</li>
<li><strong>Yêu cầu:</strong> Phần dạy bao gồm slide hoặc có thể sử dụng bảng trắng. Thời gian dạy thử không quá 15 phút.</li>
<li><strong style="background-color:#ffff00;color:#d0021b;">Đối với các bạn ứng tuyển khối Art, vui lòng bỏ qua phần dạy thử</strong></li></ul>
<p style="font-weight:bold;font-size:16px;color:#d0021b;margin:24px 0 8px;">! Lưu ý quan trọng:</p>
<ul style="text-align:left;background:#fff2f2;padding:14px 18px 14px 30px;border-radius:10px;border:1px solid #ffcfcf;margin:0;">
<li>Thời gian hẹn có thể thay đổi phù hợp với lịch của hai bên.</li>
<li>Nếu không phản hồi email này, lịch hẹn của bạn sẽ bị hủy.</li>
<li>Mọi thông tin liên hệ số điện thoại: <strong>${escapeHtml(contact.name)} - ${escapeHtml(contact.phone)}</strong></li>
<li style="margin-bottom:0;">Nếu vượt qua giờ phỏng vấn 10p nhưng vẫn chưa được duyệt vào link thì vui lòng liên hệ cho <strong>${escapeHtml(contact.name)}</strong>.</li></ul>
<p style="text-align:center;margin:30px 0;font-size:18px;color:#d0021b;font-weight:bold;text-transform:uppercase;">Bạn vui lòng xác nhận tham gia phỏng vấn bằng cách trả lời email này</p>
<p>Hẹn gặp bạn ở buổi phỏng vấn!</p><p>Trân trọng,</p>${BODY_END}
<p style="font-weight:bold;margin-bottom:30px;">MindX School - Team Teaching</p>
<div style="text-align:left;background:#fafafa;padding:12px 18px;border-radius:10px;border-left:4px solid #d0021b;margin:20px 0;">
<p style="margin:0 0 4px;"><strong style="color:#d0021b;">M</strong> ${escapeHtml(contact.signaturePhone)}</p>
<p style="margin:0;"><strong style="color:#d0021b;">E</strong> <a href="mailto:${CANDIDATE_EMAIL_SENDER.email}" style="color:#333333;text-decoration:none;">${CANDIDATE_EMAIL_SENDER.email}</a></p></div>
<div style="margin-top:26px;padding-top:16px;border-top:1px solid #eeeeee;font-size:14px;color:#444444;line-height:1.7;">
${officeDetails()}<div style="margin:16px 0;">${logo(false, 100)}</div>
<p style="margin:0;"><strong>Trường học Công nghệ MindX</strong></p><p style="margin:0;font-style:italic;">Be extraordinary</p>
</div></td></tr>`, 768),
  }
}

function passEmail(candidate: NewCandidate, contact: RecruitmentHrContact): CandidateEmailContent {
  return {
    subject: '[MindX School] Thông báo kết quả phỏng vấn',
    html: recruitmentNoticeHtml(`<p><strong><u>${escapeHtml(candidate.full_name)}</u></strong> thân mến,</p>
<p>Lời đầu tiên, MindX Teaching Team xin chân thành cảm ơn bạn vì đã dành thời gian tham gia buổi phỏng vấn cho vị trí <strong>Giáo viên/Trợ giảng</strong> tại MindX.</p>
<p>MindX đánh giá cao sự nghiêm túc, tinh thần hợp tác và những gì bạn đã thể hiện trong quá trình phỏng vấn. Sau đây, Bộ phận tuyển dụng thông báo đến bạn kết quả sau buổi phỏng vấn:</p>
${resultBox(`<p style="margin:0;">Xin chúc mừng! Bạn đã <strong>trúng tuyển vị trí Giảng viên/Trợ giảng khối ${escapeHtml(candidate.subject)}</strong>.</p>`)}
<p>Ở bước tiếp theo, bạn sẽ tham gia vào chuỗi chương trình training <strong><span style="color:#d32f2f;">X</span>-Teacher</strong> nhằm hoàn thiện kỹ năng giảng dạy và nghiệp vụ sư phạm cũng như chuyên môn.</p>
<p>Để theo dõi nội dung đào tạo và các quy trình tiếp theo, bạn vui lòng:</p>
<div style="margin:28px 0;padding:24px;border:1px solid #e5e7eb;border-radius:10px;background:#fcfcfc;">
<p><strong>Kết nối công việc:</strong></p>
<p>Liên hệ công việc qua Zalo (${escapeHtml(contact.name)}): <strong style="color:#d32f2f;">${escapeHtml(contact.phone)}</strong></p>
<p style="margin-bottom:0;">Điền thông tin training tại: ${link('https://www.tpsmindx.com/hr-candidate-application', 'Link biểu mẫu')}</p></div>
<p>Nếu có bất kỳ thắc mắc nào, bạn có thể phản hồi trực tiếp qua email này.</p>
<p>Một lần nữa, MindX Teaching chúc bạn thật nhiều thành công trong chặng đường sắp tới.</p>`, contact),
  }
}

function failEmail(candidate: NewCandidate, contact: RecruitmentHrContact): CandidateEmailContent {
  return {
    subject: '[MindX School] Thông báo kết quả phỏng vấn',
    html: recruitmentNoticeHtml(`<p>Chào <strong><u>${escapeHtml(candidate.full_name)}</u></strong>,</p>
<p>Trước hết, MindX - Technology &amp; Startup School chân thành cảm ơn bạn đã dành thời gian tham gia phỏng vấn cho vị trí <strong>Giáo viên / Trợ giảng</strong>.</p>
<p>MindX đánh giá cao sự cố gắng, nhiệt tình của bạn cùng những gì bạn đã thể hiện trong buổi phỏng vấn và cam kết đóng góp của bạn đối với mục tiêu của công ty. Chúng tôi cũng rất ấn tượng với kỹ năng và những thành tích mà bạn đã đạt được.</p>
${resultBox(`<p style="margin:0;">Rất tiếc, hiện tại MindX <strong>chưa thể lựa chọn bạn trở thành Giáo viên / Trợ giảng</strong>.</p>
<p style="margin:12px 0 0;">Những mục tiêu, định hướng và khả năng của bạn chưa thật sự phù hợp với tiêu chí được đề ra của MindX.</p>`)}
<p>Bạn có thể liên hệ lại với MindX qua email này nếu có bất kỳ thắc mắc nào.</p>
<p>Xin chúc bạn thật nhiều may mắn và thành công trong chặng đường sự nghiệp sắp tới.</p>`, contact, 'Thông báo kết quả phỏng vấn', 728),
  }
}

/** A separate message for the interviewer, with the same interview details and brand layout. */
export function interviewerInterviewEmail(candidate: NewCandidate, contact: RecruitmentHrContact): CandidateEmailContent {
  const interviewer = escapeHtml(candidate.interviewer_name || 'anh/chị')
  const detailRow = (label: string, value: string) => `<tr><th class="detail-label" scope="row" align="left" style="padding:12px 16px;background:#f8f9fa;width:30%;border-bottom:1px solid #eeeeee;vertical-align:top;">${label}</th><td class="detail-value" style="padding:12px 16px;border-bottom:1px solid #eeeeee;">${value}</td></tr>`
  return {
    subject: '[MindX School] Lịch phỏng vấn ứng viên',
    html: documentHtml('Lịch phỏng vấn ứng viên', `<tr><td class="email-pad" style="padding:24px 32px;color:#333333;">
<div style="text-align:center;margin-bottom:24px;">${logo(true)}<h1 class="email-title" style="font-size:22px;line-height:1.4;color:#d0021b;letter-spacing:1px;margin:24px 0 6px;">LỊCH PHỎNG VẤN ỨNG VIÊN</h1>
<p style="font-size:14px;color:#555555;margin:4px 0 0;">Giáo Viên/ Trợ Giảng khối ${escapeHtml(candidate.subject)}</p></div>
${BODY_START}<p>Thân chào <strong>${interviewer}</strong>,</p>
<p>MindX Teaching Team mời anh/chị tham gia buổi phỏng vấn ứng viên <strong>${escapeHtml(candidate.full_name)}</strong> cho vị trí Giáo Viên/ Trợ Giảng khối <strong>${escapeHtml(candidate.subject)}</strong>.</p>
<div style="border-left:4px solid #d0021b;border-radius:10px;overflow:hidden;margin:20px 0;box-shadow:0 2px 6px rgba(0,0,0,0.06);">
<table width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:15px;font-family:Arial,sans-serif;">
${detailRow('Ứng viên', escapeHtml(candidate.full_name))}
${detailRow('Bộ môn', escapeHtml(candidate.subject))}
${detailRow('Cơ sở', escapeHtml(candidate.center_name))}
${detailRow('Thời gian', formatCandidateInterviewTime(candidate))}
${detailRow('CV ứng viên', link(candidate.cv_url, 'Xem tại đây'))}
${detailRow('Link phỏng vấn', `Tham gia trực tuyến ${link(candidate.meet_url, 'tại đây')}`)}
</table></div>
<p>Vui lòng xem CV và tham gia đúng thời gian trên. Nếu cần điều chỉnh lịch, anh/chị phản hồi trực tiếp email này hoặc liên hệ <strong>${escapeHtml(contact.name)} - ${escapeHtml(contact.phone)}</strong>.</p>
<p>Trân trọng,<br><strong>MindX School - Team Teaching</strong></p>${BODY_END}
<div style="background:#fafafa;padding:12px 18px;border-left:4px solid #d0021b;border-radius:10px;">
<p style="margin:0 0 4px;"><strong style="color:#d0021b;">M</strong> ${escapeHtml(contact.signaturePhone)}</p>
<p style="margin:0;"><strong style="color:#d0021b;">E</strong> <a href="mailto:${CANDIDATE_EMAIL_SENDER.email}" style="color:#333333;">${CANDIDATE_EMAIL_SENDER.email}</a></p></div>
<div style="margin-top:26px;padding-top:16px;border-top:1px solid #eeeeee;font-size:14px;">${officeDetails()}<p style="margin:12px 0 0;"><strong>Trường học Công nghệ MindX</strong> · Be extraordinary</p></div>
</td></tr>`, 768),
  }
}

/** Content supplied by HR in the three .eml files on 15/12/2026. */
export const CANDIDATE_EMAIL_TEMPLATES: Record<CandidateEmailType, CandidateEmailTemplate | null> = {
  interview: interviewEmail,
  pass: passEmail,
  fail: failEmail,
}
