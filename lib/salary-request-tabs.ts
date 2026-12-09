export const SALARY_REQUEST_TABS = [
  { value: 'salary_reduction', label: 'Hạ lương', href: '/admin/deal-luong?type=salary_reduction' },
  { value: 'salary_deal', label: 'Deal lương', href: '/admin/deal-luong?type=salary_deal' },
  { value: 'bonus', label: 'Bonus', href: '/admin/deal-luong?type=bonus' },
] as const

export type SalaryRequestType = (typeof SALARY_REQUEST_TABS)[number]['value']
