'use client'

import Link from 'next/link'
import { useAuth } from '@/lib/auth-context'
import { checkHrefPermission } from '@/lib/menu-permissions'
import {
  LECTURE_REVIEW_TABS,
  type LectureReviewTabId,
} from '@/lib/lecture-review-tabs'

interface LectureReviewTabNavProps {
  activeTab: LectureReviewTabId
}

export function LectureReviewTabNav({ activeTab }: LectureReviewTabNavProps) {
  const { user } = useAuth()

  const visibleTabs = user
    ? LECTURE_REVIEW_TABS.filter((tab) => checkHrefPermission(tab.href, user))
    : LECTURE_REVIEW_TABS

  if (visibleTabs.length === 0) return null

  return (
    <div
      role="tablist"
      aria-label="Quản lý duyệt giảng"
      className="flex gap-6 overflow-x-auto border-b border-slate-200"
    >
      {visibleTabs.map((tab) => {
        const isActive = tab.id === activeTab
        return (
          <Link
            key={tab.id}
            href={tab.href}
            prefetch={false}
            role="tab"
            aria-selected={isActive}
            className={`shrink-0 whitespace-nowrap border-b-2 px-2 pb-3 text-sm font-bold transition-colors ${
              isActive
                ? 'border-[#a1001f] text-[#a1001f]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}
