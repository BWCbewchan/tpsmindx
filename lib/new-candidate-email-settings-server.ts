import DOMPurify from 'isomorphic-dompurify'
import pool from '@/lib/db'
import { CandidateValidationError, isWebUrl, type NewCandidate } from '@/lib/new-candidates'
import { RECRUITMENT_HR_CONTACTS, type RecruitmentHrContact } from '@/lib/new-candidate-hr-contacts'
import { CANDIDATE_EMAIL_TEMPLATES, formatCandidateInterviewTime, getCandidateEmailEditableBody, interviewerInterviewEmail, replaceCandidateEmailEditableBody, type CandidateEmailContent } from '@/lib/new-candidate-email-templates'
import { RECRUITMENT_EMAIL_BODY_LIMIT, RECRUITMENT_EMAIL_FIELDS, RECRUITMENT_EMAIL_KINDS, RECRUITMENT_EMAIL_LINKS, type RecruitmentEmailArea, type RecruitmentEmailKind, type RecruitmentEmailSettings } from '@/lib/new-candidate-email-settings'

const SAMPLE = {
  full_name: 'Nguyễn Minh An', interviewer_name: 'Trần Minh Hiếu', subject: 'Coding', center_name: 'Cơ sở MindX',
  interview_date: '2027-01-15', interview_time: '14:30', cv_url: 'https://example.com/cv', meet_url: 'https://meet.google.com/abc-defg-hij',
} as NewCandidate

function stockTemplate(kind: RecruitmentEmailKind, candidate: NewCandidate, contact: RecruitmentHrContact) {
  return (kind === 'interview_leader' ? interviewerInterviewEmail : CANDIDATE_EMAIL_TEMPLATES[kind])?.(candidate, contact)
}

const token = (name: keyof typeof RECRUITMENT_EMAIL_FIELDS) => `{{${name}}}`

export function defaultRecruitmentTemplate(kind: RecruitmentEmailKind): CandidateEmailContent {
  const sample = { ...SAMPLE, full_name: token('candidate_name'), interviewer_name: token('interviewer_name'), subject: token('subject'), center_name: token('center'), cv_url: RECRUITMENT_EMAIL_LINKS.cv, meet_url: RECRUITMENT_EMAIL_LINKS.meet }
  const contact: RecruitmentHrContact = { area: 'north', name: token('hr_name'), email: RECRUITMENT_HR_CONTACTS.north.email, phone: token('hr_phone'), signaturePhone: token('hr_signature_phone') }
  const stock = stockTemplate(kind, sample, contact)
  if (!stock) throw new Error('Missing recruitment email template')
  return { subject: stock.subject, html: getCandidateEmailEditableBody(stock.html).replaceAll(formatCandidateInterviewTime(sample), token('interview_time')) }
}

export function getRecruitmentTemplateDefaults() {
  return Object.fromEntries(RECRUITMENT_EMAIL_KINDS.map(({ value }) => [value, defaultRecruitmentTemplate(value)]))
}

export async function readRecruitmentEmailSettings(area: RecruitmentEmailArea): Promise<RecruitmentEmailSettings> {
  const { rows } = await pool.query<RecruitmentEmailSettings>(
    'SELECT version, contact, templates FROM hr_candidate_email_settings WHERE area = $1', [area],
  )
  const row = rows[0]
  return row ? { ...row, contact: { ...RECRUITMENT_HR_CONTACTS[area], ...row.contact, area } } : { version: 0, contact: RECRUITMENT_HR_CONTACTS[area], templates: {} }
}

const allowedStyles = {
  color: /^(?:#[0-9a-f]{3,8}|rgba?\([\d.,%\s]+\)|[a-z]+)$/i,
  'background-color': /^(?:#[0-9a-f]{3,8}|rgba?\([\d.,%\s]+\)|[a-z]+)$/i,
  'text-align': /^(left|center|right|justify)$/,
  'font-weight': /^(normal|bold|[1-9]00)$/,
  'font-size': /^(1[0-9]|2[0-9]|3[0-6])px$/,
}

function cleanFragment(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['p', 'div', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'hr', 'blockquote', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['href', 'style', 'colspan', 'rowspan', 'scope'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
  for (const node of fragment.querySelectorAll<HTMLElement>('[style]')) {
    const safeStyles = Object.entries(allowedStyles).flatMap(([property, pattern]) => {
      const value = node.style.getPropertyValue(property).trim()
      return pattern.test(value) ? [`${property}:${value}`] : []
    })
    if (safeStyles.length) node.setAttribute('style', safeStyles.join(';'))
    else node.removeAttribute('style')
  }
  for (const node of fragment.querySelectorAll('a[href]')) {
    const href = node.getAttribute('href') || ''
    if (!isWebUrl(href) && !/^(?:mailto:[^\s@?]+@[^\s@?]+|tel:\+?[\d -]+)$/i.test(href)) node.removeAttribute('href')
  }
  return fragment
}

function serialize(fragment: DocumentFragment) {
  const wrapper = fragment.ownerDocument.createElement('div')
  wrapper.append(fragment)
  return wrapper.innerHTML
}

export function validateRecruitmentTemplate(input: unknown): CandidateEmailContent {
  const source = input as Partial<CandidateEmailContent> | null
  if (typeof source?.subject !== 'string' || !source.subject.trim() || source.subject.length > 200 || /[\x00-\x1f\x7f]/.test(source.subject)) {
    throw new CandidateValidationError('Nhập tiêu đề email trên một dòng, tối đa 200 ký tự.')
  }
  if (typeof source.html !== 'string' || source.html.length > RECRUITMENT_EMAIL_BODY_LIMIT) throw new CandidateValidationError('Nội dung mẫu email không hợp lệ hoặc quá dài.')
  const fragment = cleanFragment(source.html)
  if (!fragment.textContent?.replace(/\u00a0/g, ' ').trim()) throw new CandidateValidationError('Vui lòng nhập nội dung email.')
  const html = serialize(fragment)
  if (html.length > RECRUITMENT_EMAIL_BODY_LIMIT) throw new CandidateValidationError('Nội dung mẫu email quá dài.')
  return { subject: source.subject.trim(), html }
}

function fillText(value: string, fields: Record<string, string>) {
  return value.replace(/\{\{([a-z_]+)\}\}/g, (match, key: string) => Object.hasOwn(fields, key) ? fields[key] : match)
}

export function renderRecruitmentEmail(kind: RecruitmentEmailKind, candidate: NewCandidate, settings: RecruitmentEmailSettings) {
  const stock = stockTemplate(kind, candidate, settings.contact)
  const custom = settings.templates[kind]
  if (!stock || !custom) return stock

  const { contact } = settings
  const fields = {
    candidate_name: candidate.full_name, interviewer_name: candidate.interviewer_name || 'anh/chị',
    subject: candidate.subject, center: candidate.center_name, interview_time: formatCandidateInterviewTime(candidate),
    hr_name: contact.name, hr_phone: contact.phone, hr_signature_phone: contact.signaturePhone,
    cv: 'Xem CV', meet: 'Mở Meet',
  }
  const fragment = cleanFragment(custom.html)
  const walker = fragment.ownerDocument.createTreeWalker(fragment, 4) // Text nodes only; no token expansion inside attributes.
  while (walker.nextNode()) walker.currentNode.nodeValue = fillText(walker.currentNode.nodeValue || '', fields)
  for (const anchor of fragment.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href')
    const url = href === RECRUITMENT_EMAIL_LINKS.cv ? candidate.cv_url : href === RECRUITMENT_EMAIL_LINKS.meet ? candidate.meet_url : null
    if (url !== null) {
      if (!isWebUrl(url)) { anchor.replaceWith('Chưa cập nhật'); continue }
      anchor.setAttribute('href', url)
    }
    anchor.setAttribute('target', '_blank')
    anchor.setAttribute('rel', 'noopener noreferrer')
  }
  return replaceCandidateEmailEditableBody(stock, {
    subject: fillText(custom.subject, fields).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 250),
    html: serialize(fragment),
  })
}

export function previewRecruitmentTemplate(kind: RecruitmentEmailKind, settings: RecruitmentEmailSettings) {
  return renderRecruitmentEmail(kind, SAMPLE, settings)
}
