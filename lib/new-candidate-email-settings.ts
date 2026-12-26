import type { RecruitmentHrContact } from './new-candidate-hr-contacts'
import type { CandidateEmailContent } from './new-candidate-email-templates'

export const RECRUITMENT_EMAIL_AREAS = [
  { value: 'north', label: 'Miền Bắc & Trung' },
  { value: 'south', label: 'Miền Nam' },
] as const

export const RECRUITMENT_EMAIL_KINDS = [
  { value: 'interview', label: 'Hẹn phỏng vấn · Ứng viên' },
  { value: 'interview_leader', label: 'Hẹn phỏng vấn · Người phỏng vấn' },
  { value: 'pass', label: 'Thông báo Pass' },
  { value: 'fail', label: 'Thông báo Fail' },
] as const

export type RecruitmentEmailArea = typeof RECRUITMENT_EMAIL_AREAS[number]['value']
export type RecruitmentEmailKind = typeof RECRUITMENT_EMAIL_KINDS[number]['value']
export type RecruitmentEmailTemplates = Partial<Record<RecruitmentEmailKind, CandidateEmailContent>>
export type RecruitmentEmailSettings = {
  version: number
  contact: RecruitmentHrContact
  templates: RecruitmentEmailTemplates
}
export type RecruitmentEmailEditorData = RecruitmentEmailSettings & {
  defaults: Record<RecruitmentEmailKind, CandidateEmailContent>
}

export const RECRUITMENT_EMAIL_FIELDS = {
  candidate_name: 'Tên ứng viên',
  interviewer_name: 'Tên người phỏng vấn',
  subject: 'Bộ môn',
  center: 'Cơ sở',
  interview_time: 'Lịch phỏng vấn',
  hr_name: 'Tên HR phụ trách',
  hr_phone: 'Số liên hệ HR',
  hr_signature_phone: 'Số điện thoại chữ ký',
  cv: 'Link CV',
  meet: 'Link Meet',
} as const

export const RECRUITMENT_EMAIL_LINKS = {
  cv: 'https://tps-email-field.invalid/cv',
  meet: 'https://tps-email-field.invalid/meet',
} as const

export const RECRUITMENT_EMAIL_BODY_LIMIT = 25_000
