import { NextRequest, NextResponse } from 'next/server'
import { requireRecruitmentAccess, recruitmentError } from '@/lib/new-candidates-server'
import { getRecruitmentReferences } from '@/lib/recruitment-references'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest) {
  try {
    const access = await requireRecruitmentAccess(request)
    if (!access.ok) return access.response
    const data = await getRecruitmentReferences()
    if (!access.canManage) data.centers = data.centers.filter(center => access.accessibleCenters.some(item => item.id === center.id))
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return recruitmentError(error) }
}
