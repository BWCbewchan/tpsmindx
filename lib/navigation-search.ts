import type { ElementType } from 'react'

export interface SearchNavigationItem {
  label?: string
  groupLabel?: string
  href?: string
  icon?: ElementType
  submenu?: SearchNavigationItem[]
  items?: SearchNavigationItem[]
  searchChildren?: SearchNavigationItem[]
}

export interface SearchItem {
  label: string
  href: string
  icon: ElementType
  group: string
  keywords?: string[]
}

export function indexNavigationItems(items: SearchNavigationItem[], oldItems: SearchItem[], fallbackIcon: ElementType): SearchItem[] {
  const oldByHref = new Map(oldItems.map((item) => [item.href, item]))
  const indexed = new Map<string, SearchItem>()

  const visit = (nodes: SearchNavigationItem[], parents: string[] = [], icon: ElementType = fallbackIcon) => {
    for (const node of nodes) {
      const label = node.label || node.groupLabel || ''
      const nextIcon = node.icon || icon
      const group = parents[0] || 'Trang chính'
      if (node.href) {
        const old = oldByHref.get(node.href)
        const existing = indexed.get(node.href)
        if (existing) {
          existing.keywords = [...(existing.keywords || []), label, ...parents]
        } else {
          indexed.set(node.href, {
            label, href: node.href, icon: nextIcon, group: old?.group || group,
            keywords: [...(old?.keywords || []), ...(old && old.label !== label ? [old.label] : []), ...parents],
          })
        }
      }
      const childParents = label ? [...parents, label] : parents
      if (node.submenu) visit(node.submenu, childParents, nextIcon)
      if (node.items) visit(node.items, childParents, nextIcon)
      if (node.searchChildren) visit(node.searchChildren, childParents, nextIcon)
    }
  }

  visit(items)
  return Array.from(indexed.values())
}
