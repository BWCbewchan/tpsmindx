import { revalidatePath } from 'next/cache'
import { requireBearerAdminOrSuperMutation } from '@/lib/auth-server'
import { clearK12DocsCache } from '@/lib/k12-docs'
import { clearK12LeaderDocsCache } from '@/lib/k12-leader-docs'
import { NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  try {
    const authGate = await requireBearerAdminOrSuperMutation(request);
    if (!authGate.ok) return authGate.response;

    clearK12DocsCache()
    clearK12LeaderDocsCache()
    revalidatePath('/user/quy-trinh-quy-dinh')
    revalidatePath('/user/quy-trinh-quy-dinh-leader')
    revalidatePath('/admin/page2')
    revalidatePath('/admin/quy-trinh-quy-dinh-leader')
    
    return NextResponse.json({ 
      revalidated: true, 
      message: 'K12 docs cache cleared successfully',
      timestamp: new Date().toISOString()
    })
  } catch (err) {
    return NextResponse.json({ 
      revalidated: false, 
      message: 'Error revalidating cache',
      error: err instanceof Error ? err.message : 'Unknown error'
    }, { status: 500 })
  }
}
