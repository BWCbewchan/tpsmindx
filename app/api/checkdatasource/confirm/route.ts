import { withApiProtection } from '@/lib/api-protection'
import { requireDatasourceBearer } from '@/lib/datasource-api-auth'
import { requireSameOriginMutation } from '@/lib/api-security'
import { linkTeacherProfile } from '@/lib/link-teacher-profile'
import { NextRequest, NextResponse } from 'next/server'

export const POST = withApiProtection(async (request: NextRequest) => {
  const denied = requireSameOriginMutation(request)
  if (denied) return denied
  const auth = await requireDatasourceBearer(request)
  if (!auth.ok) return auth.response
  if (auth.resolvedAccess.role !== 'teacher' || !auth.resolvedAccess.isActive) {
    return NextResponse.json({ success: false }, { status: 403 })
  }
  const result = await linkTeacherProfile(auth.sessionEmail)
  if (!result.exists && !result.awaitingProfile) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.dbUnavailable ? 503 : 409 })
  }
  return NextResponse.json({ success: true, awaitingProfile: result.awaitingProfile, importedCode: result.importedCode })
})
