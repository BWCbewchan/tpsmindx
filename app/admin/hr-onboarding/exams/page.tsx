'use client'

import { Card } from '@/components/Card'
import { EmptyState } from '@/components/EmptyState'
import { PageContainer } from '@/components/PageContainer'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/lib/app-toast'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { Clock3, Edit, List, Plus, Trash2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'

type Exam = { id: number; assignment_title: string; description: string | null; question_count: number }
type ExamStats = { started: number; graded: number; average_score: number | null }

const PAGE_PATH = '/admin/hr-onboarding/exams'

export default function OnboardingExamLibraryPage() {
  const { token } = useAuth()
  const router = useRouter()
  const [exam, setExam] = useState<Exam | null>(null)
  const [stats, setStats] = useState<ExamStats>({ started: 0, graded: 0, average_score: null })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('Kiểm tra lý thuyết sư phạm')
  const [description, setDescription] = useState('Bài kiểm tra lý thuyết sau khi hoàn thành 4 video đầu vào. Thời gian 60 phút, một lượt làm.')

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/hr/onboarding/final-exam', { headers: authHeaders(token), cache: 'no-store' })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không thể tải thư viện đề.')
      setExam(data.exam)
      setStats(data.stats || { started: 0, graded: 0, average_score: null })
      setTitle(data.exam?.assignment_title || 'Kiểm tra lý thuyết sư phạm')
      setDescription(data.exam?.description || '')
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tải thư viện đề.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => { void load() }, [load])

  const openQuestions = (id: number) => {
    router.push(`/admin/assignment-questions?assignment_id=${id}&return_to=${encodeURIComponent(PAGE_PATH)}`)
  }

  const save = async () => {
    if (!title.trim()) { toast.error('Vui lòng nhập tên đề.'); return }
    setBusy(true)
    try {
      const response = await fetch('/api/hr/onboarding/final-exam', {
        method: exam ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ title: title.trim(), description: description.trim() }),
      })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không thể lưu đề.')
      toast.success(exam ? 'Đã cập nhật đề.' : 'Đã tạo đề mới.')
      setEditing(false)
      await load()
      if (!exam && data.exam?.id) openQuestions(data.exam.id)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Không thể lưu đề.')
    } finally { setBusy(false) }
  }

  const remove = async () => {
    if (!exam || !window.confirm('Xóa đề đang dùng cho bài kiểm tra cuối lộ trình? Đề sẽ ngừng hiển thị; lịch sử làm bài vẫn được giữ.')) return
    setBusy(true)
    try {
      const response = await fetch('/api/hr/onboarding/final-exam', { method: 'DELETE', headers: authHeaders(token) })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không thể xóa đề.')
      toast.success('Đã lưu trữ đề và ngừng sử dụng trong bài kiểm tra.')
      setEditing(false)
      await load()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Không thể xóa đề.')
    } finally { setBusy(false) }
  }

  return <PageContainer title="Thư viện đề" description="Quản lý đề kiểm tra sau bốn video đào tạo đầu vào." maxWidth="full" padding="md">
    <div className="space-y-5 pb-16">
      {!loading && !exam && <div className="flex justify-end"><Button onClick={() => setEditing(true)}><Plus className="h-4 w-4" /> Tạo đề mới</Button></div>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      <Card>
        {loading ? <p className="p-6 text-sm text-muted-foreground">Đang tải thư viện đề...</p> : !exam ? <EmptyState icon={List} title="Chưa có đề kiểm tra" description="Tạo đề rồi thêm câu hỏi để giáo viên làm sau bốn video." action={{ label: 'Tạo đề mới', onClick: () => setEditing(true) }} /> : <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead className="w-12">#</TableHead><TableHead>Video</TableHead><TableHead>Tên bài kiểm tra</TableHead><TableHead>Loại</TableHead><TableHead className="text-center">Câu hỏi</TableHead><TableHead className="text-center">Hành động</TableHead></TableRow></TableHeader>
            <TableBody><TableRow>
              <TableCell>1</TableCell>
              <TableCell className="whitespace-nowrap">4 video đầu vào</TableCell>
              <TableCell><p className="font-semibold text-foreground">{exam.assignment_title}</p><p className="mt-1 max-w-lg text-xs text-muted-foreground">{exam.description || 'Bài kiểm tra lý thuyết sau bốn video.'}</p></TableCell>
              <TableCell><span className="whitespace-nowrap rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">Bài đánh giá · 60 phút</span></TableCell>
              <TableCell className="text-center font-semibold">{exam.question_count}</TableCell>
              <TableCell><div className="flex justify-center gap-1">
                <button type="button" onClick={() => openQuestions(exam.id)} className="rounded bg-purple-100 p-1.5 text-purple-700 hover:bg-purple-200" title="Xem và quản lý câu hỏi" aria-label="Xem và quản lý câu hỏi"><List className="h-4 w-4" /></button>
                <button type="button" onClick={() => setEditing(true)} className="rounded bg-yellow-100 p-1.5 text-yellow-700 hover:bg-yellow-200" title="Sửa đề" aria-label="Sửa đề"><Edit className="h-4 w-4" /></button>
                <button type="button" disabled={busy} onClick={remove} className="rounded bg-red-100 p-1.5 text-red-700 hover:bg-red-200 disabled:opacity-50" title="Xóa đề" aria-label="Xóa đề"><Trash2 className="h-4 w-4" /></button>
              </div></TableCell>
            </TableRow></TableBody>
          </Table>
        </div>}
      </Card>
      {!loading && exam && <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-white p-4"><p className="text-sm text-muted-foreground">Câu hỏi</p><p className="mt-1 text-2xl font-bold">{exam.question_count}</p></div>
        <div className="rounded-lg border border-border bg-white p-4"><p className="text-sm text-muted-foreground">Đã bắt đầu</p><p className="mt-1 text-2xl font-bold">{stats.started}</p></div>
        <div className="rounded-lg border border-border bg-white p-4"><p className="text-sm text-muted-foreground">Điểm LT trung bình</p><p className="mt-1 text-2xl font-bold text-primary">{stats.average_score == null ? '—' : Number(stats.average_score).toFixed(2)}</p></div>
      </div>}
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="h-4 w-4" /> Đề mở sau khi xem đủ bốn video; bài tự đóng sau 60 phút và lưu Điểm LT.</p>
    </div>
    {editing && <div className="fixed inset-0 z-modal-backdrop-custom flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(false) }}>
      <div className="w-full max-w-2xl" role="dialog" aria-modal="true" aria-label={exam ? 'Sửa đề' : 'Tạo đề'}><Card className="max-h-[90vh] overflow-y-auto">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">{exam ? 'Sửa đề kiểm tra' : 'Tạo đề kiểm tra'}</h2><button type="button" onClick={() => setEditing(false)} className="rounded p-1 hover:bg-muted" aria-label="Đóng"><X className="h-5 w-5" /></button></div>
        <div className="grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium">Tên đề<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} className="h-10 rounded-lg border border-input bg-background px-3 outline-none focus:border-primary" /></label>
          <label className="grid gap-1.5 text-sm font-medium">Mô tả<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} className="rounded-lg border border-input bg-background p-3 outline-none focus:border-primary" /></label>
        </div>
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setEditing(false)}>Hủy</Button><Button disabled={busy} onClick={save}>{busy ? 'Đang lưu...' : exam ? 'Cập nhật' : 'Tạo mới'}</Button></div>
      </Card></div>
    </div>}
  </PageContainer>
}
