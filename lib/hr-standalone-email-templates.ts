import { isWebUrl } from '@/lib/new-candidates'
import type { RecruitmentHrContact } from '@/lib/new-candidate-hr-contacts'
import { escapeHtml, recruitmentNoticeHtml } from '@/lib/new-candidate-email-templates'
import { trainingEmailDay, type HrStandaloneEmailType } from '@/lib/hr-standalone-email'

export type HrTrainingEmailSession = {
  date: string
  startTime: string
  endTime: string
  location: string
  address: string | null
  mapUrl: string | null
  mentorName: string
  mentorEmail: string | null
  mode: string
}

function emailLink(url: string, label: string) {
  return `<a href="${escapeHtml(url)}" style="color:#a1001f;font-weight:600;">${label}</a>`
}

export function renderHrStandaloneEmail({
  type, name, contact, gen, session, referenceUrl,
}: {
  type: HrStandaloneEmailType
  name?: string
  contact: RecruitmentHrContact
  gen?: string
  session?: HrTrainingEmailSession
  referenceUrl: string
}) {
  const greeting = `<p>Thân gửi ${name ? `<strong>${escapeHtml(name)}</strong>` : 'bạn'},</p>`
  const thanks = '<p>MindX cảm ơn bạn đã quan tâm và gửi hồ sơ ứng tuyển vị trí Giảng viên/Trợ giảng.</p>'
  const help = `<p>Nếu cần hỗ trợ, bạn có thể liên hệ bộ phận tuyển dụng qua số ${escapeHtml(contact.phone)}.</p>`
  const notices = {
    cv_fail: {
      title: 'Phản hồi hồ sơ ứng tuyển',
      subject: '[MindX School] Thông báo kết quả vòng CV',
      body: `${thanks}<p>Sau khi xem xét hồ sơ, MindX nhận thấy kinh nghiệm và kỹ năng hiện tại của bạn chưa phù hợp với tiêu chí của vị trí này. MindX xin phép lưu hồ sơ và sẽ liên hệ lại khi có cơ hội phù hợp hơn.</p><p>Cảm ơn bạn đã dành thời gian ứng tuyển. Chúc bạn nhiều thành công trên chặng đường sắp tới.</p>`,
    },
    cv_unreachable: {
      title: 'Thông báo trạng thái hồ sơ',
      subject: '[MindX School] Thông báo trạng thái CV',
      body: `${thanks}<p>MindX đã liên hệ với bạn nhiều lần để sắp xếp phỏng vấn nhưng chưa nhận được phản hồi. Vì vậy, MindX sẽ tạm dừng xử lý hồ sơ và lưu lại cho các đợt tuyển dụng sau.</p>${help}<p>MindX hy vọng sẽ có cơ hội gặp lại bạn trong tương lai.</p>`,
    },
    cv_no_slots: {
      title: 'Thông báo lịch phỏng vấn',
      subject: '[MindX School] Thông báo trạng thái CV – Lịch phỏng vấn',
      body: `${thanks}<p>Hồ sơ của bạn đã được tiếp nhận và duyệt. Các khung giờ phỏng vấn của đợt hiện tại đã kín. MindX sẽ liên hệ khi có lịch phù hợp và dự kiến phản hồi trong 1–2 tuần.</p>${help}<p>Bạn vui lòng kiểm tra email để cập nhật lịch sắp tới.</p>`,
    },
  }

  if (type in notices) {
    const notice = notices[type as keyof typeof notices]
    return { subject: notice.subject, html: recruitmentNoticeHtml(greeting + notice.body, contact, notice.title) }
  }

  if (type === 'training_result') {
    const body = `${greeting}<p>Teaching K12 chúc mừng các bạn ${escapeHtml(gen || '')} đã hoàn thành chương trình đào tạo tập trung.</p>
      <p>Vui lòng ${emailLink(referenceUrl, 'xem kết quả training tại đây')}.</p>
      <p><strong>Các bước tiếp theo</strong></p><ol>
      <li>Ôn lại các nội dung đào tạo hội nhập, quy trình, sản phẩm, phương pháp giảng dạy và kỹ năng trải nghiệm.</li>
      <li>Hoàn thành các buổi dự thính và nộp báo cáo theo mẫu. Tạo bản sao Training Checklist để theo dõi tiến độ cá nhân.</li>
      <li>Tham gia kiểm tra technical và dạy thử tại cơ sở. Tham khảo quy trình, quy định dành cho giáo viên khi sử dụng LMS và Denise.</li></ol>
      <p>Nếu cần hỗ trợ về tài liệu hoặc các bước tiếp theo, vui lòng liên hệ TE/Leader trực thuộc.</p>`
    return { subject: `[MindX | Teaching] Tổng kết đào tạo tập trung – ${gen}`, html: recruitmentNoticeHtml(body, contact, 'Kết quả đào tạo tập trung') }
  }

  if (!session) throw new Error('Missing training session')
  const day = trainingEmailDay(type)
  const title = `Thư mời đào tạo giảng viên – Day ${day}`
  const isOnline = session.mode === 'online'
  const location = isWebUrl(session.location) ? emailLink(session.location, 'Tham gia buổi training') : escapeHtml(session.location)
  const offlineAddress = !isOnline && session.address ? ` · ${escapeHtml(session.address)}` : ''
  const map = !isOnline && session.mapUrl && isWebUrl(session.mapUrl) ? ` · ${emailLink(session.mapUrl, 'Xem bản đồ')}` : ''
  const body = `${greeting}<p>${day === 1
    ? 'Chúc mừng bạn đã vượt qua vòng phỏng vấn. MindX mời bạn tham gia buổi đào tạo đầu tiên trên lộ trình trở thành X-teacher.'
    : 'Cảm ơn bạn đã tham gia buổi đào tạo đầu tiên. MindX mời bạn tiếp tục tham gia buổi training Day 2.'}</p>
    <ul><li><strong>GEN</strong> · ${escapeHtml(gen || '')}</li>
    <li><strong>Thời gian</strong> · ${session.startTime}–${session.endTime}, ngày ${session.date.split('-').reverse().join('/')} (giờ Việt Nam)</li>
    <li><strong>${isOnline ? 'Link training' : 'Địa điểm'}</strong> · ${location}${offlineAddress}${map}</li>
    <li><strong>Người đào tạo</strong> · ${escapeHtml(session.mentorName)}${session.mentorEmail ? ` · ${escapeHtml(session.mentorEmail)}` : ''}</li></ul>
    <p><strong>Nội dung</strong></p>
    ${day === 1
      ? '<ul><li>Warm-up và giới thiệu bản thân.</li><li>Tổng quan về MindX và các bộ môn đang được giảng dạy.</li></ul><p>Trước buổi học, vui lòng kiểm tra thông tin cá nhân, cơ sở và tìm hiểu trước về MindX. Nếu cần điều chỉnh thông tin, hãy liên hệ HR.</p>'
      : '<p>Cùng ôn lại nội dung Day 1 và tiếp tục các hoạt động đào tạo theo lịch của GEN. Bạn vui lòng chuẩn bị các câu hỏi hoặc tình huống muốn trao đổi.</p>'}
    ${referenceUrl ? `<p>${emailLink(referenceUrl, 'Xem tài liệu chuẩn bị')}</p>` : ''}
    <p>Vui lòng liên hệ người đào tạo nếu cần hỗ trợ về nội dung training.</p>${help}`
  return { subject: `[MindX | Teaching] ${title} – ${gen}`, html: recruitmentNoticeHtml(body, contact, title) }
}
