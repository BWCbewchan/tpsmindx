export type RecruitmentHrContact = {
  area: 'north' | 'south'
  name: string
  email: string
  phone: string
  signaturePhone: string
}

export const RECRUITMENT_HR_CONTACTS: Record<RecruitmentHrContact['area'], RecruitmentHrContact> = {
  north: {
    area: 'north',
    name: 'Thanh Thảo',
    email: 'thaolt01@mindx.com.vn',
    phone: '+84 966 834 885',
    signaturePhone: '+84 966 834 885',
  },
  south: {
    area: 'south',
    name: 'Lê Thị Thảo',
    email: 'thaolt02@mindx.com.vn',
    phone: '+84 346 489 435',
    signaturePhone: '+84 835 220 730',
  },
}

type CenterLocation = {
  center_tag?: string | null
  center_region?: string | null
  center_short_code?: string | null
  center_name?: string | null
}

function normalize(value: string | null | undefined): string {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').trim().toLowerCase()
}

/** Use the center's current tag first, then region and location-specific code/name. */
export function resolveRecruitmentHrContact(center: CenterLocation): RecruitmentHrContact | null {
  const tag = normalize(center.center_tag).replace(/\s+/g, ' ')
  const region = normalize(center.center_region).replace(/\s+/g, ' ')
  if (/^(hn\s*[12]|tinh\s*(bac|trung)|mini\s*hub\s*bac|mien\s*bac)$/.test(tag)) return RECRUITMENT_HR_CONTACTS.north
  if (/^(hcm(?:\s*\d+)?|tinh\s*(phia\s*)?nam|mini\s*hub\s*nam|mien\s*nam)$/.test(tag)) return RECRUITMENT_HR_CONTACTS.south
  if (/^(hn\s*[12]|tinh\s*(bac|trung)|mien\s*bac)$/.test(region)) return RECRUITMENT_HR_CONTACTS.north
  if (/^(hcm(?:\s*\d+)?|tinh\s*(phia\s*)?nam|mien\s*nam)$/.test(region)) return RECRUITMENT_HR_CONTACTS.south

  const location = `${normalize(center.center_short_code)} ${normalize(center.center_name)}`
  if (/(^|[^a-z])(hn[-\s]|ha\s*noi|tinh\s*bac|tinh\s*trung|da\s*nang)/.test(location)) return RECRUITMENT_HR_CONTACTS.north
  if (/(^|[^a-z])(hcm[-\s]|ho\s*chi\s*minh|sai\s*gon|tinh\s*nam)/.test(location)) return RECRUITMENT_HR_CONTACTS.south
  return null
}
