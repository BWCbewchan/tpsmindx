export const NEW_CANDIDATES_PATH = '/admin/hr-new-candidates'
export const NEW_CANDIDATES_API = '/api/hr/new-candidates'
export const NEW_CANDIDATES_TITLE = 'Thông tin ứng viên mới'
export const INTERVIEWER_ROLES = ['TE', 'CL', 'AL', 'RL'] as const
export const CANDIDATE_SUBJECTS = ['Coding', 'Robotics', 'Art', '4+'] as const
export const CANDIDATE_GENDERS = ['Nam', 'Nữ', 'Khác'] as const
export const CANDIDATE_ACTIONS = ['', 'Đã hẹn PV', 'Đã TB kết quả', 'Chuyển Xart', 'Chuyển K12 MB', 'Chuyển K12 MN', 'Chuyển k18+'] as const
export const RECRUITMENT_STEPS = [
  { key: 'interview_scheduled', label: 'Hẹn PV' },
  { key: 'interview_completed', label: 'Đã PV' },
  { key: 'passed', label: 'Pass' },
  { key: 'failed', label: 'Fail' },
] as const
export const CANDIDATE_STATUSES = {
  new: { label: 'Chưa hẹn PV', variant: 'slate' },
  scheduled: { label: 'Đang hẹn PV', variant: 'warning' },
  awaiting_result: { label: 'Đang chờ KQ pass/fail', variant: 'info' },
  passed: { label: 'Pass PV', variant: 'success' },
  failed: { label: 'Fail PV', variant: 'danger' },
} as const
export const CANDIDATE_EMAIL_TYPES = [
  { value: 'interview', label: 'Hẹn phỏng vấn' },
  { value: 'pass', label: 'Thông báo Pass' },
  { value: 'fail', label: 'Thông báo Fail' },
] as const
export type CandidateEmailType = typeof CANDIDATE_EMAIL_TYPES[number]['value']
export type RecruitmentStep = typeof RECRUITMENT_STEPS[number]['key']
export type RecruitmentProgress = Record<RecruitmentStep, boolean>
export const INITIAL_CANDIDATE_PROGRESS: RecruitmentProgress = {
  interview_scheduled: true, interview_completed: false, passed: false, failed: false,
}
export type CandidateStatus = keyof typeof CANDIDATE_STATUSES
export type CandidateFields = RecruitmentProgress & {
  application_date: string
  full_name: string
  email: string
  phone: string
  cv_url: string
  birth_year: number | null
  gender: string
  subject: string
  center_id: number
  action: string
  note: string
  interviewer_code: string
  interview_date: string
  interview_time: string
  meet_url: string
}
export type NewCandidate = CandidateFields & {
  id: number
  version: number
  calendar_url?: string | null
  center_name: string
  center_region: string
  center_tag: string
  center_short_code: string
  interviewer_name: string
  interviewer_email: string
  created_at: string
  updated_at: string
  created_by_email: string
  updated_by_email: string
}
export type CandidateReferences = {
  leaders: { code: string; full_name: string; role_code: string; email: string | null }[]
  centers: { id: number; full_name: string; display_name: string | null; short_code: string | null; region: string | null }[]
}

export function candidateStatus(progress: RecruitmentProgress): CandidateStatus {
  if (progress.passed) return 'passed'
  if (progress.failed) return 'failed'
  if (progress.interview_completed) return 'awaiting_result'
  return progress.interview_scheduled ? 'scheduled' : 'new'
}

/** Checking later stages completes prerequisites; undoing a stage clears its dependants. */
export function toggleRecruitmentStep(progress: RecruitmentProgress, key: RecruitmentStep, checked: boolean): RecruitmentProgress {
  const next: RecruitmentProgress = {
    interview_scheduled: progress.interview_scheduled, interview_completed: progress.interview_completed,
    passed: progress.passed, failed: progress.failed, [key]: checked,
  }
  if (checked && (key === 'passed' || key === 'failed')) {
    next[key === 'passed' ? 'failed' : 'passed'] = false
    next.interview_completed = true
    next.interview_scheduled = true
  }
  if (key === 'interview_completed') {
    if (checked) next.interview_scheduled = true
    else { next.passed = false; next.failed = false }
  }
  if (key === 'interview_scheduled' && !checked) {
    next.interview_completed = false; next.passed = false; next.failed = false
  }
  return next
}

export function emptyCandidate(): CandidateFields {
  const application_date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
  return { application_date, full_name: '', email: '', phone: '', cv_url: '', birth_year: null, gender: '', subject: '', center_id: 0,
    action: '', note: '', interviewer_code: '', interview_date: '', interview_time: '', meet_url: '',
    ...INITIAL_CANDIDATE_PROGRESS }
}

export class CandidateValidationError extends Error {}
export const CANDIDATE_EDIT_FIELDS = Object.keys(emptyCandidate()) as (keyof CandidateFields)[]
export const CANDIDATE_LEADER_FIELDS = [...RECRUITMENT_STEPS.map(step => step.key), 'note'] as const

export function isDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
export function isEmail(value: string): boolean {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) && value.length <= 254
}
export function isWebUrl(value: string): boolean {
  try { return ['https:', 'http:'].includes(new URL(value).protocol) } catch { return false }
}

export function validateCandidate(input: Record<string, unknown>): CandidateFields {
  const fail = (message: string): never => { throw new CandidateValidationError(message) }
  const text = (key: string, max: number) => {
    const value = input[key]
    if (typeof value !== 'string' || value.length > max) return fail(`Trường ${key} không hợp lệ hoặc quá dài.`)
    return value.trim()
  }
  const result = {
    application_date: text('application_date', 10), full_name: text('full_name', 200), email: text('email', 254).toLowerCase(),
    phone: input.phone === undefined ? '' : text('phone', 32),
    cv_url: text('cv_url', 2000), gender: text('gender', 20), subject: text('subject', 30), action: text('action', 100),
    note: text('note', 10000), interviewer_code: text('interviewer_code', 100), interview_date: text('interview_date', 10),
    interview_time: text('interview_time', 5), meet_url: text('meet_url', 2000), center_id: input.center_id,
    birth_year: input.birth_year,
  } as CandidateFields
  for (const { key } of RECRUITMENT_STEPS) {
    if (typeof input[key] !== 'boolean') fail('Dấu tích quy trình không hợp lệ.')
    result[key] = input[key] as boolean
  }
  if (!result.full_name || !isEmail(result.email)) fail('Vui lòng nhập tên và email ứng viên hợp lệ.')
  if (result.phone && !/^\+?[\d ().-]+$/.test(result.phone)) fail('Số điện thoại không hợp lệ.')
  if (result.phone && !/^\d{7,16}$/.test(result.phone.replace(/\D/g, ''))) fail('Số điện thoại cần có từ 7 đến 16 chữ số.')
  if (!isDateOnly(result.application_date)) fail('Ngày ứng tuyển không hợp lệ.')
  if (!CANDIDATE_SUBJECTS.includes(result.subject as typeof CANDIDATE_SUBJECTS[number])) fail('Vui lòng chọn bộ môn.')
  if (result.gender && !CANDIDATE_GENDERS.includes(result.gender as typeof CANDIDATE_GENDERS[number])) fail('Giới tính không hợp lệ.')
  if (!CANDIDATE_ACTIONS.includes(result.action as typeof CANDIDATE_ACTIONS[number])) fail('Hành động không hợp lệ.')
  if (!Number.isSafeInteger(result.center_id) || result.center_id <= 0) fail('Vui lòng chọn cơ sở.')
  if (result.birth_year !== null && (!Number.isInteger(result.birth_year) || result.birth_year < 1900 || result.birth_year > new Date().getFullYear())) fail('Năm sinh không hợp lệ.')
  if (result.interview_date && !isDateOnly(result.interview_date)) fail('Ngày phỏng vấn không hợp lệ.')
  if (result.interview_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(result.interview_time)) fail('Giờ phỏng vấn phải có dạng HH:mm (24 giờ).')
  if ([result.cv_url, result.meet_url].some(value => value && !isWebUrl(value))) fail('Link CV và Meet phải bắt đầu bằng http:// hoặc https://.')
  if (result.passed && result.failed) fail('Không thể chọn đồng thời Pass và Fail.')
  if ((result.passed || result.failed) && !result.interview_completed) fail('Cần đánh dấu Đã PV trước khi chọn kết quả.')
  if (result.interview_completed && !result.interview_scheduled) fail('Cần đánh dấu Hẹn PV trước khi chọn Đã PV.')
  return result
}

export const RICH_CANDIDATE_NOTE = '<!--candidate-note-->'

export function candidateNoteText(note: string): string {
  const visible = note.startsWith(RICH_CANDIDATE_NOTE) ? note.slice(RICH_CANDIDATE_NOTE.length)
    .replace(/<\/(?:p|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|#160|#x0*a0);/gi, ' ')
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, entity =>
      ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'" })[entity] ?? entity)
    : note
  return visible.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()
}

export function requiresInterviewNote(next: CandidateFields, previous: CandidateFields): boolean {
  return (next.passed || next.failed) &&
    (next.passed !== previous.passed || next.failed !== previous.failed || next.note !== previous.note.trim()) &&
    !candidateNoteText(next.note)
}

export function candidateEmailRecipients(candidate: Pick<NewCandidate, 'email' | 'interviewer_email'>, type: CandidateEmailType): string[] {
  if (!CANDIDATE_EMAIL_TYPES.some(item => item.value === type)) throw new CandidateValidationError('Loại email không hợp lệ.')
  const email = candidate.email?.trim().toLowerCase()
  if (!email || !isEmail(email)) throw new CandidateValidationError('Thiếu email hợp lệ của ứng viên.')
  if (type !== 'interview') return [email]
  const interviewerEmail = candidate.interviewer_email?.trim().toLowerCase()
  if (!interviewerEmail || !isEmail(interviewerEmail)) throw new CandidateValidationError('Vui lòng phân công người phỏng vấn có email hợp lệ.')
  if (interviewerEmail === email) throw new CandidateValidationError('Email ứng viên và người phỏng vấn phải khác nhau.')
  return [email, interviewerEmail]
}
