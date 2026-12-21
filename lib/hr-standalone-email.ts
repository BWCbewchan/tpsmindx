import { isEmail } from '@/lib/new-candidates'

export const HR_STANDALONE_EMAIL_TYPES = [
  { value: 'cv_fail', label: 'Không đạt vòng CV' },
  { value: 'cv_unreachable', label: 'Đã liên hệ nhiều lần' },
  { value: 'cv_no_slots', label: 'Hết lịch phỏng vấn' },
  { value: 'training_result', label: 'Thông báo kết quả training' },
  { value: 'training_day_1', label: 'Thư mời training Day 1' },
  { value: 'training_day_2', label: 'Thư mời training Day 2' },
] as const

export type HrStandaloneEmailType = typeof HR_STANDALONE_EMAIL_TYPES[number]['value']
export const HR_STANDALONE_EMAIL_LIMIT = 100

export function parseHrEmailRecipients(value: string) {
  const mailboxList = value.replace(/(^|[,;\t\r\n])\s*(?:"[^"\r\n]*"|[^,;\t\r\n<>@]+)?\s*<([^<>\r\n]+)>/g, '$1$2')
  const addresses = [...new Set(mailboxList.trim().toLowerCase().split(/[\s,;]+/).filter(Boolean))]
  return { recipients: addresses.filter(isEmail), invalid: addresses.filter(address => !isEmail(address)) }
}

export function trainingEmailDay(type: HrStandaloneEmailType): 1 | 2 | null {
  if (type === 'training_day_1') return 1
  if (type === 'training_day_2') return 2
  return null
}
