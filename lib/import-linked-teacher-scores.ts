import { authHeaders } from './auth-headers'

export function importTeacherScores(code?: string, token?: string | null) {
  if (!code) return
  void fetch('/api/internal/import-teacher-scores', {
    method: 'POST', headers: { ...authHeaders(token || null), 'Content-Type': 'application/json' },
    body: JSON.stringify({ teacherCode: code }), keepalive: true,
  }).catch(() => console.warn('Chưa thể cập nhật điểm đào tạo'))
}
