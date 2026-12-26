'use client'

import dynamic from 'next/dynamic'
import { RICH_CANDIDATE_NOTE } from '@/lib/new-candidates'

const RichEditor = dynamic(() => import('./CandidateEmailRichEditor').then(module => module.CandidateEmailRichEditor), {
  ssr: false,
  loading: () => <div className="min-h-44 rounded-lg border border-border" aria-busy="true" />,
})

export function CandidateInterviewNoteEditor({ value, onChange, disabled }: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  const html = value.startsWith(RICH_CANDIDATE_NOTE)
    ? value.slice(RICH_CANDIDATE_NOTE.length)
    : value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .split(/\r?\n/).map(line => `<p>${line}</p>`).join('')
  return <RichEditor mode="note" html={html} onChange={content => onChange(RICH_CANDIDATE_NOTE + content)} disabled={disabled} />
}
