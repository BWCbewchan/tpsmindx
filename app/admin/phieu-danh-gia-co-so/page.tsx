'use client'

import { PageContainer } from '@/components/PageContainer'
import { useAuth } from '@/lib/auth-context'
import { FacilityEvaluationTab } from '../quan-ly-qc/components/FacilityEvaluationTab'

export default function FacilityEvaluationPage() {
  const { token } = useAuth()

  return (
    <PageContainer>
      <FacilityEvaluationTab token={token} />
    </PageContainer>
  )
}
