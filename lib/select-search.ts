export type SearchSelectOption = {
  value: string
  label: string
  subtext?: string
  searchTerms?: readonly string[]
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim()
}

/** Match names, explicit reference codes and initials such as LBB → Lũy Bán Bích. */
export function matchesSelectSearch(option: SearchSelectOption, query: string): boolean {
  const terms = normalize(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const values = [option.label, option.value, option.subtext || '', ...(option.searchTerms || [])].map(normalize)
  const initials = values.map(value => value.split(/[^a-z0-9]+/).filter(Boolean).map(word => word[0]).join(''))
  return terms.every(term => values.some(value => value.includes(term)) || initials.some(value => value.includes(term)))
}
