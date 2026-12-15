'use client'

import { PageContainer } from '@/components/PageContainer'
import { Button } from '@/components/ui/button'
import { authHeaders } from '@/lib/auth-headers'
import { useAuth } from '@/lib/auth-context'
import { ONBOARDING_TA_PROGRESS_UPDATED_EVENT } from '@/lib/onboarding-ta-banner'
import { sanitizeHtml } from '@/lib/sanitize-html'
import { setVideo } from '@/lib/redux/features/trainingSlice'
import { useAppDispatch } from '@/lib/redux/hooks'
import { TEACHER_ONBOARDING_TABS, type TeacherOnboardingTab } from '@/lib/teacher-onboarding-tabs'
import { useQueryState } from '@/lib/use-query-state'
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, LockKeyhole, Play, Send } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

type Lesson = { id: number; lessonNumber: number; title: string; complete: boolean; accessible?: boolean; completedAt: string | null }
type VideoItem = { id: number; title: string; description?: string | null; video_link: string; duration_seconds?: number | null; duration_minutes?: number | null }
type Question = { id: number; question_text: string; question_type: string; options: string[] | string | null; image_url?: string | null; points: number }
type Attempt = { id: number; status: string; deadlineAt: string; closedAt: string | null; expired: boolean; questionCount: number; answeredCount: number; score: number | null; answers: Record<string, string>; questions: Question[] }
type TheoryState = { lessons: Lesson[]; unlocked: boolean; assignment: { id: number; title: string } | null; attempt: Attempt | null }

function parseOptions(options: Question['options']): string[] {
  if (Array.isArray(options)) return options.map(String)
  if (typeof options !== 'string') return []
  try {
    const parsed = JSON.parse(options)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return options.split('|').map((value) => value.trim()).filter(Boolean)
  }
}

function parseSelected(answer: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(answer || '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

function hasAnswer(question: Question, answers: Record<string, string>): boolean {
  const answer = answers[String(question.id)]
  return question.question_type === 'multiple_select'
    ? parseSelected(answer).length > 0
    : Boolean(answer?.trim())
}

export default function TeacherOnboardingPage() {
  const { token } = useAuth()
  const dispatch = useAppDispatch()
  const router = useRouter()
  const [state, setState] = useState<TheoryState | null>(null)
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [remaining, setRemaining] = useState(0)
  const [examOpen, setExamOpen] = useState(false)
  const [tab, setTab] = useQueryState<TeacherOnboardingTab>('tab', 'lessons', { values: TEACHER_ONBOARDING_TABS.map((item) => item.id), history: 'push' })
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const saveQueue = useRef<Promise<void>>(Promise.resolve())

  const load = useCallback(async () => {
    try {
      const [examResponse, videoResponse] = await Promise.all([
        fetch('/api/user/onboarding-theory', { headers: authHeaders(token), cache: 'no-store' }),
        fetch('/api/hr/onboarding/videos?stage=teacher_onboarding', { headers: authHeaders(token), cache: 'no-store' }),
      ])
      const [examData, videoData] = await Promise.all([examResponse.json(), videoResponse.json()])
      if (!examResponse.ok || !examData.success) throw new Error(examData.error || 'Không thể tải lộ trình đào tạo đầu vào.')
      if (!videoResponse.ok || !videoData.success) throw new Error(videoData.error || 'Không thể tải video đào tạo đầu vào.')
      setState(examData)
      setVideos(Array.isArray(videoData.data) ? videoData.data : [])
      setAnswers(examData.attempt?.answers || {})
      if (examData.attempt?.status === 'graded') setExamOpen(false)
      setMessage('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể tải đào tạo đầu vào.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const attempt = state?.attempt
    if (!attempt || attempt.status !== 'in_progress') return
    let closing = false
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000))
      setRemaining(seconds)
      if (seconds === 0 && !closing) { closing = true; void load() }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [state?.attempt?.id, state?.attempt?.status, state?.attempt?.deadlineAt, load])

  const openVideo = (video: VideoItem) => {
    dispatch(setVideo({
      id: video.id, link: video.video_link, title: video.title,
      duration: video.duration_minutes || Math.ceil(Number(video.duration_seconds || 0) / 60) || 1,
      segments: [{ id: video.id, url: video.video_link, duration_minutes: video.duration_minutes || 0, duration_seconds: video.duration_seconds ?? null }],
    }))
    router.push(`/user/dao-tao-dau-vao/lesson?id=${video.id}`)
  }

  const beginExam = async () => {
    if (state?.attempt?.status === 'in_progress') { setExamOpen(true); return }
    setBusy(true)
    try {
      const response = await fetch('/api/user/onboarding-theory', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không thể mở bài kiểm tra.')
      await load()
      window.dispatchEvent(new Event(ONBOARDING_TA_PROGRESS_UPDATED_EVENT))
      if (data.attempt?.status === 'in_progress') setExamOpen(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể mở bài kiểm tra.')
    } finally { setBusy(false) }
  }

  const answerQuestion = (questionId: number, answer: string) => {
    const id = String(questionId)
    setAnswers((current) => ({ ...current, [id]: answer }))
    saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
      try {
        const response = await fetch('/api/user/onboarding-theory', {
          method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
          body: JSON.stringify({ action: 'save', answers: { [id]: answer } }),
        })
        const data = await response.json()
        if (!response.ok || !data.success) throw new Error(data.error || 'Không thể lưu câu trả lời.')
        if (data.attempt?.status === 'graded') {
          setState((current) => current ? { ...current, attempt: data.attempt } : current)
          setExamOpen(false)
          window.dispatchEvent(new Event(ONBOARDING_TA_PROGRESS_UPDATED_EVENT))
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Không thể lưu câu trả lời.')
      }
    })
  }

  const submit = async () => {
    const unanswered = state?.attempt?.questions.filter((question) => !hasAnswer(question, answers)).length || 0
    if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Bạn vẫn muốn nộp bài?`)) return
    setBusy(true)
    try {
      const response = await fetch('/api/user/onboarding-theory', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ action: 'submit', answers }),
      })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.error || 'Không thể nộp bài.')
      await load()
      window.dispatchEvent(new Event(ONBOARDING_TA_PROGRESS_UPDATED_EVENT))
      setExamOpen(false)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể nộp bài.')
    } finally { setBusy(false) }
  }

  const completeCount = state?.lessons.filter((lesson) => lesson.complete).length || 0
  const completionPercent = Math.round(completeCount / 4 * 100)
  const examQuestions = state?.attempt?.questions || []
  const answeredCount = examQuestions.filter((question) => hasAnswer(question, answers)).length
  const answeredPercent = examQuestions.length ? Math.round(answeredCount / examQuestions.length * 100) : 0
  const timerText = `${Math.floor(remaining / 60).toString().padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}`

  const videoDuration = (video?: VideoItem) => {
    if (!video) return null
    const seconds = Math.round(Number(video.duration_seconds) || Number(video.duration_minutes || 0) * 60)
    if (seconds <= 0) return null
    return `${Math.floor(seconds / 60)}p ${String(seconds % 60).padStart(2, '0')}s`
  }

  return <PageContainer title="Đào tạo đầu vào" description="Hoàn thành 4 video đầu vào rồi làm bài kiểm tra lý thuyết trong 60 phút." maxWidth="full" padding="md">
    <div className="space-y-6 pb-16">
      {message && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">{message}</p>}
      <div role="tablist" aria-label="Đào tạo đầu vào" className="flex gap-6 overflow-x-auto border-b border-primary/20">
        {TEACHER_ONBOARDING_TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`shrink-0 whitespace-nowrap border-b-2 px-2 pb-3 font-bold transition-colors ${tab === item.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`} onClick={() => { setExamOpen(false); setTab(item.id) }}>{item.label}</button>)}
      </div>
      {loading ? <div className="rounded-xl border border-slate-200 bg-white p-8 text-slate-600">Đang tải lộ trình...</div> : !state ? null : examOpen && state.attempt?.status === 'in_progress' ? <>
        <Button variant="outline" onClick={() => setExamOpen(false)}>Quay lại lộ trình</Button>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <main className="min-w-0 flex-1 space-y-4">
            <section className="rounded-xl border border-border bg-white p-5 shadow-sm sm:p-6">
              <p className="text-xs font-bold uppercase tracking-wide text-primary">Bài kiểm tra lý thuyết đầu vào</p>
              <h2 className="mt-1 text-xl font-bold text-foreground sm:text-2xl">{state.assignment?.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">Đáp án được lưu trong lúc làm. Bài tự đóng sau 60 phút kể từ khi bắt đầu.</p>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <span>{answeredCount}/{examQuestions.length} câu đã trả lời</span>
                <span className="rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">{answeredPercent}%</span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${answeredPercent}%` }} /></div>
            </section>
            <div className={`sticky top-0 z-10 flex items-center justify-between rounded-lg border px-4 py-3 shadow-sm lg:hidden ${remaining < 300 ? 'border-red-300 bg-red-50 text-red-700' : 'border-primary/20 bg-white text-primary'}`}>
              <span className="inline-flex items-center gap-2 text-sm font-semibold"><Clock3 className="h-4 w-4" /> Thời gian còn lại</span>
              <span role="timer" className="font-mono text-xl font-bold tabular-nums">{timerText}</span>
            </div>
            {examQuestions.map((question, index) => {
              const options = question.question_type === 'true_false' ? ['Đúng', 'Sai'] : parseOptions(question.options)
              const selected = question.question_type === 'multiple_select' ? parseSelected(answers[String(question.id)]) : []
              return <section key={question.id} id={`question-${question.id}`} className="scroll-mt-24 rounded-xl border border-border bg-white p-5 shadow-sm sm:p-6">
                <fieldset disabled={remaining === 0 || busy}>
                  <legend className="mb-4 w-full text-base font-bold text-foreground"><span className="mr-2 text-primary">Câu {index + 1}.</span><span className="prose prose-sm inline max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.question_text) }} /></legend>
                  {question.image_url && <img src={question.image_url} alt={`Hình minh họa câu ${index + 1}`} className="mb-4 max-h-80 max-w-full rounded-lg border border-border object-contain" />}
                  <div className="space-y-2">{options.map((option, optionIndex) => {
                    const checked = question.question_type === 'multiple_select' ? selected.includes(option) : answers[String(question.id)] === option
                    return <label key={`${optionIndex}-${option}`} className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 p-3 text-sm transition-colors sm:p-4 ${checked ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>
                      <input className="mt-0.5 h-4 w-4 accent-primary" type={question.question_type === 'multiple_select' ? 'checkbox' : 'radio'} name={`question-${question.id}`} checked={checked} onChange={() => answerQuestion(question.id, question.question_type === 'multiple_select' ? JSON.stringify(selected.includes(option) ? selected.filter((value) => value !== option) : [...selected, option]) : option)} />
                      <span className="flex-1"><span className="mr-2 font-semibold text-primary">{String.fromCharCode(65 + optionIndex)}.</span><span className="prose prose-sm inline max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(option) }} /></span>
                    </label>
                  })}{options.length === 0 && <textarea className="min-h-24 w-full rounded-lg border border-input p-3 text-sm focus:border-primary focus:outline-none" value={answers[String(question.id)] || ''} onChange={(event) => answerQuestion(question.id, event.target.value)} placeholder="Nhập câu trả lời..." />}</div>
                </fieldset>
              </section>
            })}
            <div className="sticky bottom-0 rounded-xl border border-border bg-white/95 p-4 shadow-lg backdrop-blur lg:static lg:shadow-sm">
              {answeredCount < examQuestions.length && <p className="mb-3 flex items-center gap-2 text-sm font-medium text-amber-700"><AlertCircle className="h-4 w-4" /> Còn {examQuestions.length - answeredCount} câu chưa trả lời</p>}
              <Button className="w-full sm:w-auto" disabled={busy || remaining === 0} onClick={submit}><Send className="h-4 w-4" />{busy ? 'Đang nộp...' : 'Nộp bài'}</Button>
            </div>
          </main>
          <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-4 lg:w-72" aria-label="Tiến độ bài kiểm tra">
            <div className={`hidden rounded-xl border-2 p-4 shadow-sm lg:block ${remaining < 300 ? 'border-red-300 bg-red-50 text-red-700' : 'border-primary/20 bg-primary/5 text-primary'}`}>
              <p className="flex items-center gap-2 text-sm font-semibold"><Clock3 className="h-4 w-4" /> Thời gian còn lại</p>
              <p role="timer" className="mt-1 font-mono text-3xl font-bold tabular-nums">{timerText}</p>
            </div>
            <div className="rounded-xl border border-border bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between text-sm font-semibold"><span>Tiến độ</span><span className="text-primary">{answeredPercent}%</span></div>
              <p className="mt-1 text-xs text-muted-foreground">{answeredCount}/{examQuestions.length} câu đã trả lời</p>
              <div className="mt-4 border-t border-border pt-4"><p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Ma trận câu hỏi</p>
                <div className="grid grid-cols-8 gap-2 sm:grid-cols-10 lg:grid-cols-5">{examQuestions.map((question, index) => <button key={question.id} type="button" onClick={() => document.getElementById(`question-${question.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} aria-label={`Đi tới câu ${index + 1}: ${hasAnswer(question, answers) ? 'đã làm' : 'chưa làm'}`} className={`flex h-9 items-center justify-center rounded-md text-xs font-bold transition-colors ${hasAnswer(question, answers) ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-primary/10'}`}>{index + 1}</button>)}</div>
              </div>
            </div>
          </aside>
        </div>
      </> : <>
        {tab === 'lessons' && <section className="rounded-lg bg-white p-5 shadow-md sm:p-6" aria-labelledby="onboarding-lessons-title">
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 id="onboarding-lessons-title" className="text-xl font-bold text-primary">Danh sách bài học</h2>
              <p className="mt-1 text-sm text-muted-foreground">Xem hết từng video để hoàn thành lesson. Không thể tua qua phần chưa xem.</p>
            </div>
            <div className="w-full shrink-0 sm:w-48 sm:text-right">
              <p className="text-sm text-muted-foreground">Tiến độ: <strong className="text-primary">{completeCount}/4</strong></p>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Tiến độ đào tạo đầu vào" aria-valuenow={completeCount} aria-valuemin={0} aria-valuemax={4}>
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${completionPercent}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{completionPercent}% hoàn thành</p>
            </div>
          </div>

          <div className="space-y-4">{[1, 2, 3, 4].map((number) => {
            const lesson = state.lessons.find((item) => item.lessonNumber === number)
            const video = videos.find((item) => item.id === lesson?.id)
            const complete = Boolean(lesson?.complete)
            const accessible = lesson?.accessible ?? (complete || number <= completeCount + 1)
            const locked = !accessible
            return <article key={number} className={`flex flex-col gap-4 rounded-lg border p-4 transition-shadow sm:flex-row ${complete ? 'border-green-300 bg-green-50/30 hover:shadow-md' : locked ? 'border-slate-200 bg-slate-50/70 opacity-80' : 'border-border bg-white hover:shadow-md'}`}>
              <div className="relative flex h-28 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-200 text-sm text-gray-500 sm:h-24 sm:w-40">
                <span>{locked ? <LockKeyhole className="h-6 w-6 text-slate-400" /> : 'Video'}</span>
                {complete && <span className="absolute left-1 top-1 rounded-full bg-green-500 p-1 text-white"><CheckCircle2 className="h-4 w-4" aria-label="Đã hoàn thành" /></span>}
                {videoDuration(video) && <span className="absolute bottom-1 right-1 rounded bg-black px-2 py-1 text-xs text-white">{videoDuration(video)}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-foreground">{video?.title || lesson?.title || 'Lesson chưa sẵn sàng'}</h3>
                    <span className="mt-2 inline-block rounded bg-rose-100 px-2 py-1 text-xs font-medium text-primary">LESSON {String(number).padStart(2, '0')}</span>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${complete ? 'bg-green-100 text-green-800' : locked ? 'bg-slate-200 text-slate-600' : video ? 'bg-gray-100 text-gray-700' : 'bg-amber-50 text-amber-800'}`}>
                    {complete ? '✓ Hoàn thành' : locked ? <><LockKeyhole className="h-3 w-3" /> Đã khóa</> : video ? 'Chưa hoàn thành' : 'Chưa sẵn sàng'}
                  </span>
                </div>
                {locked && <p className="mt-2 text-sm text-slate-500">Hoàn thành Lesson {String(number - 1).padStart(2, '0')} để mở khóa video này.</p>}
                {!locked && !video && <p className="mt-2 text-sm text-muted-foreground">Video của lesson này hiện chưa thể xem.</p>}
                {!locked && video?.description && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{video.description}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button size="sm" variant={complete ? 'outline' : 'default'} disabled={!video || locked} onClick={() => video && !locked && openVideo(video)}>
                    {locked ? <LockKeyhole className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {locked ? 'Chưa mở khóa' : complete ? 'Xem lại video' : 'Xem video'}
                  </Button>
                  {complete && lesson?.completedAt && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" /> Hoàn thành: {new Date(lesson.completedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</span>}
                </div>
              </div>
            </article>
          })}</div>
          {state.unlocked && <div className="mt-6 flex flex-col gap-4 rounded-lg border border-green-300 bg-green-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600" /><div><p className="font-bold text-green-800">Đã hoàn thành 4/4 video đầu vào</p><p className="mt-1 text-sm text-green-700">{state.attempt?.status === 'graded' ? 'Bài kiểm tra đã đóng. Xem kết quả lý thuyết của bạn.' : 'Bài kiểm tra lý thuyết đã mở. Bạn có 60 phút kể từ khi bắt đầu.'}</p></div></div>
            <Button className="shrink-0" onClick={() => setTab('exam')}>{state.attempt?.status === 'graded' ? 'Xem kết quả' : state.attempt?.status === 'in_progress' ? 'Tiếp tục bài kiểm tra' : 'Đến bài kiểm tra'}</Button>
          </div>}
        </section>}

        {tab === 'stats' && <section className="rounded-lg bg-white p-5 shadow-md sm:p-6" aria-labelledby="onboarding-stats-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><h2 id="onboarding-stats-title" className="text-xl font-bold text-primary">Thống kê điểm số</h2><p className="mt-1 text-sm text-muted-foreground">Tiến độ xem video và điểm bài kiểm tra lý thuyết đầu vào.</p></div>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary">{completionPercent}% hoàn thành video</span>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border p-4"><p className="text-sm text-muted-foreground">Video hoàn thành</p><p className="mt-2 text-3xl font-bold text-foreground">{completeCount}<span className="text-lg text-muted-foreground">/4</span></p></div>
            <div className="rounded-lg border border-border p-4"><p className="text-sm text-muted-foreground">Bài kiểm tra</p><p className="mt-2 text-base font-bold text-foreground">{state.attempt?.status === 'graded' ? 'Đã đóng' : state.attempt?.status === 'in_progress' ? 'Đang làm' : state.unlocked ? 'Có thể bắt đầu' : 'Chưa mở'}</p></div>
            <div className="rounded-lg border border-border p-4"><p className="text-sm text-muted-foreground">Điểm LT</p><p className="mt-2 text-3xl font-bold text-primary">{state.attempt?.status === 'graded' ? Number(state.attempt.score || 0).toFixed(2) : '—'}<span className="text-lg text-muted-foreground">/10</span></p></div>
          </div>
          <div className="mt-5 divide-y divide-border rounded-lg border border-border">
            {[1, 2, 3, 4].map((number) => {
              const lesson = state.lessons.find((item) => item.lessonNumber === number)
              return <div key={number} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="min-w-0 truncate"><strong className="mr-2 text-primary">LESSON {String(number).padStart(2, '0')}</strong>{lesson?.title || 'Chưa có video đang giao'}</span><span className={`shrink-0 font-semibold ${lesson?.complete ? 'text-emerald-700' : 'text-muted-foreground'}`}>{lesson?.complete ? '✓ Hoàn thành' : 'Chưa hoàn thành'}</span></div>
            })}
          </div>
        </section>}

        {tab === 'exam' && <section className="rounded-lg bg-white p-5 shadow-md sm:p-6" aria-labelledby="onboarding-exam-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {state.unlocked ? <Clock3 className="mt-0.5 h-6 w-6 text-primary" /> : <LockKeyhole className="mt-0.5 h-6 w-6 text-muted-foreground" />}
              <div><h2 id="onboarding-exam-title" className="text-xl font-bold text-primary">Bài kiểm tra lý thuyết</h2><p className="mt-1 font-medium text-foreground">{state.assignment?.title || 'Kiểm tra lý thuyết sư phạm'}</p><p className="mt-1 text-sm text-muted-foreground">Mở sau 4 video · 60 phút · một lượt làm</p></div>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-medium ${state.unlocked ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>{state.unlocked ? 'Đã mở' : `Cần hoàn thành ${4 - completeCount} video`}</span>
          </div>
          {state.attempt?.status === 'graded' ? <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
            <p className="text-sm font-semibold text-emerald-800">{state.attempt.expired ? 'Bài đã tự đóng khi hết 60 phút' : 'Bài đã nộp và chốt điểm'}</p>
            <p className="mt-2 text-3xl font-bold text-foreground">{Number(state.attempt.score || 0).toFixed(2)}<span className="text-base font-medium text-muted-foreground">/10 Điểm LT</span></p>
            <p className="mt-2 text-sm text-muted-foreground">Đã trả lời {state.attempt.answeredCount}/{state.attempt.questionCount} câu · Một lượt làm</p>
            {state.attempt.closedAt && <p className="mt-1 text-xs text-muted-foreground">Đóng bài: {new Date(state.attempt.closedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>}
          </div> : <Button className="mt-5" disabled={!state.unlocked || !state.assignment || busy} onClick={beginExam}>{state.attempt ? 'Tiếp tục làm bài' : 'Bắt đầu bài kiểm tra'}</Button>}
        </section>}
      </>}
    </div>
  </PageContainer>
}
