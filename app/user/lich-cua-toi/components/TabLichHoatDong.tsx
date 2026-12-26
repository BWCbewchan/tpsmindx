'use client'
import { useQueryDate } from '@/lib/use-query-date'
import { useQueryState } from '@/lib/use-query-state'


import { Card } from '@/components/Card'
import { useAuth } from '@/lib/auth-context'
import { authHeaders } from '@/lib/auth-headers'
import {
  formatShortVietnameseDate,
  getNextWeekRange,
  parseTeacherTracks,
  slotsToDaySelection,
  type DayScheduleSelection,
  type ShiftKey,
  type TeachingTrack,
} from '@/lib/work-schedule-next-week'
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Trash2, X, CalendarPlus, FileText, Clock, MapPin } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import AvailabilitySlotModal, { type AvailabilityCenterOption } from './AvailabilitySlotModal'

const WEEKDAY_LABELS = ['T2','T3','T4','T5','T6','T7','CN']
const HOUR_OPTIONS = Array.from({length:15},(_,i)=>`${String(i+7).padStart(2,'0')}:00`)
type CalendarView = 'day' | 'week' | 'month'

type CenterOption = AvailabilityCenterOption
type LichRanhSlot = {
  id:number
  date:string
  batDau:string
  ketThuc:string
  coSo:string[]
  coSoLinhHoat:string[]
  linhHoat:boolean
  source:string|null
  sourceScheduleId:number|null
}
type LichRanhByDate = Record<string, LichRanhSlot[]>
type LeaveInfo = { id:number; leave_date:string; status:string; class_code?:string; campus?:string; reason?:string }
type LeaveByDate = Record<string, LeaveInfo[]>

type EventSchedule = {
  id: string
  title: string
  event_type: string
  start_at: string
  end_at: string
  center_name?: string | null
  center_address?: string | null
  center_full_address?: string | null
  center_map_url?: string | null
  room?: string | null
  lecture_reviewer?: string | null
  teacher_name?: string | null
  teacher_email?: string | null
  teacher_center?: string | null
  review_lesson?: string | null
}
type ParticipantRow = { event_id: string; response_status: string }

function startOfDay(d:Date){const x=new Date(d);x.setHours(0,0,0,0);return x}
function isSameDate(a:Date,b:Date){return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate()}
function formatDateKey(d:Date){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function getWeekStartMonday(d:Date){const x=startOfDay(d);const day=x.getDay();const diff=x.getDate()-day+(day===0?-6:1);x.setDate(diff);return x}

function buildMonthCells(f:Date){
  const ms=new Date(f.getFullYear(),f.getMonth(),1)
  const gs=new Date(ms);const day=ms.getDay();gs.setDate(ms.getDate()+(day===0?-6:1-day))
  return Array.from({length:42},(_,i)=>{const d=new Date(gs);d.setDate(gs.getDate()+i);return{date:d,inCurrentMonth:d.getMonth()===f.getMonth()}})
}

const TIME_SLOT_HEIGHT=48
const TIMELINE_START_HOUR=7

function timeToMinutes(time:string):number{
  const [h,m]=time.split(':').map(Number)
  return h*60+m
}

function getSlotPosition(batDau:string,ketThuc:string){
  const startMin=timeToMinutes(batDau)
  const endMin=timeToMinutes(ketThuc)
  const timelineStartMin=TIMELINE_START_HOUR*60
  const topPx=Math.max(0,(startMin-timelineStartMin)/60*TIME_SLOT_HEIGHT)
  const heightPx=(endMin-startMin)/60*TIME_SLOT_HEIGHT
  return {topPx,heightPx}
}

interface Props { onRefreshBadge?:()=>void; onOpenLeaveRequest?:(date:string)=>void }

export default function TabLichHoatDong({ onRefreshBadge, onOpenLeaveRequest }:Props) {
  const { user } = useAuth()
  const [focusDate,setFocusDate]=useQueryDate('date', () => new Date())
  const [view,setView]=useQueryState<CalendarView>('calendarView', 'month', { values: ["day","week","month"] })
  const [lichRanhByDate,setLichRanhByDate]=useState<LichRanhByDate>({})
  const [weeklyModalOpen,setWeeklyModalOpen]=useState(false)
  const [highlightDateKey,setHighlightDateKey]=useState<string|null>(null)
  const [weekLoading,setWeekLoading]=useState(false)
  const [daySelections,setDaySelections]=useState<Record<string,DayScheduleSelection>>({})
  const [teamTeachingDateKeys,setTeamTeachingDateKeys]=useState<Set<string>>(new Set())
  const [dayDetailDate,setDayDetailDate]=useState<Date|null>(null)
  const dayDetailBodyRef=useRef<HTMLDivElement|null>(null)
  const slotFormBodyRef=useRef<HTMLDivElement|null>(null)
  const [selectedWeekDateKeys,setSelectedWeekDateKeys]=useState<string[]>([])
  const [leaveByDate,setLeaveByDate]=useState<LeaveByDate>({})
  const [centers,setCenters]=useState<CenterOption[]>([])
  const [centersLoading,setCentersLoading]=useState(true)
  const [userRegion,setUserRegion]=useState<string|null>(null)
  const [userRegions,setUserRegions]=useState<string[]>([])
  const [userMainCentre,setUserMainCentre]=useState<string|null>(null)
  const [maGv,setMaGv]=useState('')
  const [saving,setSaving]=useState(false)
  const [eventSchedules,setEventSchedules]=useState<EventSchedule[]>([])
  const [registeredExamScheduleIds,setRegisteredExamScheduleIds]=useState<Set<string>>(new Set())
  const [lectureReviewByDate,setLectureReviewByDate]=useState<Record<string,EventSchedule[]>>({})
  const [coSoChon,setCoSoChon]=useState<string[]>([])
  const [coSoLinhHoat,setCoSoLinhHoat]=useState<string[]>([])
  const [defaultTracks,setDefaultTracks]=useState<TeachingTrack[]>([])
  const [khoiChon,setKhoiChon]=useState<TeachingTrack[]>([])
  const [formError,setFormError]=useState('')

  const nextWeekRange=useMemo(()=>getNextWeekRange(),[])
  const nextWeekDateSet=useMemo(()=>new Set(nextWeekRange.dates),[nextWeekRange])

  useEffect(()=>{if(!user?.email)return;(async()=>{try{const r=await fetch(`/api/teachers/info?email=${encodeURIComponent(user.email)}`);const d=await r.json();if(d?.teacher){if(d.teacher.code)setMaGv(d.teacher.code);else setMaGv(user.email.split('@')[0]||'');const parsedTracks=parseTeacherTracks(d.teacher.khoi_check,d.teacher.khoi_final,d.teacher.course_line);setDefaultTracks(parsedTracks)}else{setMaGv(user.email.split('@')[0]||'')}}catch{setMaGv(user.email.split('@')[0]||'')}})()},[user?.email])
  useEffect(()=>{if(!user?.email)return;(async()=>{setCentersLoading(true);try{const r=await fetch(`/api/centers-by-user?email=${encodeURIComponent(user.email)}&includeAll=1`);const d=await r.json();if(r.ok&&d.success){setCenters(d.centers||[]);setUserRegion(d.region||null);setUserRegions(Array.isArray(d.userRegions)?d.userRegions:d.region&&d.region!=='ALL'?[d.region]:[]);setUserMainCentre(d.mainCentre&&d.mainCentre!=='ALL'?d.mainCentre:null)}else{setCenters([]);setUserRegions([]);setUserMainCentre(null)} }catch{setCenters([]);setUserRegions([]);setUserMainCentre(null)}finally{setCentersLoading(false)}})()},[user?.email])

  const fetchLeaveRequests=useCallback(async()=>{
    if(!user?.email)return
    try{
      const r=await fetch(`/api/leave-requests?email=${encodeURIComponent(user.email)}`,{headers:authHeaders(undefined)})
      const d=await r.json()
      if(r.ok&&d.success){
        const byDate:LeaveByDate={};(d.data||[]).forEach((row:any)=>{const ngay=typeof row.leave_date==='string'?row.leave_date.slice(0,10):'';if(!byDate[ngay])byDate[ngay]=[];byDate[ngay].push({id:row.id,leave_date:ngay,status:row.status,class_code:row.class_code,campus:row.campus,reason:row.reason})})
        setLeaveByDate(byDate)
      }
    }catch{}
  },[user?.email])
  useEffect(()=>{fetchLeaveRequests()},[fetchLeaveRequests])

  const fetchLichRanh=async(date:Date)=>{
    if(!maGv)return
    const thang=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`
    try{const r=await fetch(`/api/dangky-lich-lam?ma_gv=${encodeURIComponent(maGv)}&thang=${thang}`);const d=await r.json()
    if(r.ok&&d.success){const byDate:LichRanhByDate={};(d.data||[]).forEach((row:any)=>{const ngay=typeof row.ngay==='string'?row.ngay.slice(0,10):'';if(!byDate[ngay])byDate[ngay]=[];byDate[ngay].push({id:row.id,date:ngay,batDau:row.gio_bat_dau?.slice(0,5),ketThuc:row.gio_ket_thuc?.slice(0,5),coSo:row.co_so_uu_tien||[],coSoLinhHoat:Array.isArray(row.co_so_linh_hoat)?row.co_so_linh_hoat:[],linhHoat:row.linh_hoat||false,source:row.schedule_source||null,sourceScheduleId:row.source_schedule_id?Number(row.source_schedule_id):null})});setLichRanhByDate(byDate)}}catch{}
  }
  useEffect(()=>{if(maGv)fetchLichRanh(focusDate)},[maGv,focusDate])

  useEffect(()=>{
    if(!maGv) return
    const month = `${focusDate.getFullYear()}-${String(focusDate.getMonth()+1).padStart(2,'0')}`
    let aborted = false
    ;(async()=>{
      try{
        const r = await fetch(`/api/event-schedules?month=${month}`, { headers: authHeaders(undefined) })
        const d = await r.json()
        if(aborted) return
        if(r.ok && d.success){
          const rows: EventSchedule[] = d.data || []
          setEventSchedules(rows)
          // Fetch exam / registration records for this teacher in the same month.
          const regRes = await fetch(`/api/exam-registrations?teacher_code=${encodeURIComponent(maGv)}&month=${month}`, { headers: authHeaders(undefined) })
          const regData = await regRes.json()
          if(regRes.ok && regData.success){
            const allowedTypes = new Set(['official', 'additional'])
            const registeredIds = new Set<string>()
            ;(regData.data || []).forEach((row: any) => {
              if (!allowedTypes.has(String(row.registration_type || '').trim().toLowerCase())) return
              if (!row.schedule_id) return
              registeredIds.add(String(row.schedule_id))
            })
            setRegisteredExamScheduleIds(registeredIds)
          } else {
            setRegisteredExamScheduleIds(new Set())
          }
        }
      }catch(e){
        // ignore
      }
    })()
    return ()=>{aborted=true}
  },[maGv, focusDate])

  useEffect(()=>{
    if(!user?.email || user.role !== 'teacher') {
      setLectureReviewByDate({})
      return
    }
    const monthPrefix = `${focusDate.getFullYear()}-${String(focusDate.getMonth()+1).padStart(2,'0')}`
    let aborted = false
    ;(async()=>{
      try{
        const r = await fetch(`/api/lecture-review-registrations?teacher_email=${encodeURIComponent(user.email)}`, { headers: authHeaders(undefined) })
        const d = await r.json()
        if(aborted) return
        if(r.ok && d?.success){
          const byDate: Record<string, EventSchedule[]> = {}
          ;(d.data || []).forEach((row:any)=>{
            const startAt = row?.bat_dau_luc || row?.start_at
            if(!startAt || String(startAt).slice(0,7) !== monthPrefix) return
            const endAt = row?.ket_thuc_luc || row?.end_at || startAt
            const title = `Duyệt giảng: ${row?.event_title || row?.ten || 'Duyệt giảng'}${row?.review_lesson ? ` · Slide: ${row.review_lesson}` : ''}`
            const key = formatDateKey(new Date(startAt))
            if(!byDate[key]) byDate[key] = []
            byDate[key].push({
              id: `lrr-${row.id}`,
              title,
              event_type: 'teaching_review',
              start_at: startAt,
              end_at: endAt,
              center_name: row?.center_name || null,
              center_address: row?.center_address || null,
              center_full_address: row?.center_full_address || null,
              center_map_url: row?.center_map_url || null,
              room: row?.room || null,
              lecture_reviewer: row?.lecture_reviewer || null,
              teacher_name: row?.teacher_name || null,
              teacher_email: row?.teacher_email || null,
              teacher_center: row?.teacher_center || null,
              review_lesson: row?.review_lesson || null,
            })
          })
          setLectureReviewByDate(byDate)
        } else {
          setLectureReviewByDate({})
        }
      }catch{
        if(!aborted) setLectureReviewByDate({})
      }
    })()
    return ()=>{aborted=true}
  },[user?.email, focusDate])

  const allEventsByDate = useMemo(() => {
    const merged: Record<string, EventSchedule[]> = {}

    eventSchedules.forEach((ev) => {
      const eventType = String(ev.event_type || '').trim().toLowerCase()
      if ((eventType === 'exam' || eventType === 'registration') && !registeredExamScheduleIds.has(String(ev.id))) {
        return
      }
      const key = formatDateKey(new Date(ev.start_at))
      if (!merged[key]) merged[key] = []
      merged[key].push(ev)
    })

    Object.entries(lectureReviewByDate).forEach(([dateKey, events]) => {
      if (!merged[dateKey]) merged[dateKey] = []
      const existingIds = new Set(merged[dateKey].map((ev) => String(ev.id)))
      events.forEach((ev) => {
        if (!existingIds.has(String(ev.id))) {
          merged[dateKey].push(ev)
        }
      })
    })

    Object.keys(merged).forEach((dateKey) => {
      merged[dateKey] = merged[dateKey].sort(
        (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
      )
    })

    return merged
  }, [eventSchedules, lectureReviewByDate, registeredExamScheduleIds])

  const monthCells=useMemo(()=>buildMonthCells(focusDate),[focusDate])
  const weekDates=useMemo(()=>{
    const start=getWeekStartMonday(focusDate)
    return Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return d})
  },[focusDate])
  
  useEffect(()=>{
    if(view!=='week') return
    const weekKeys=weekDates.map(d=>formatDateKey(d))
    const focusKey=formatDateKey(focusDate)
    const firstIndex=weekKeys.includes(focusKey)?weekKeys.indexOf(focusKey):0
    const firstKey=weekKeys[firstIndex]
    const secondIndex=firstIndex<weekKeys.length-1?firstIndex+1:firstIndex>0?firstIndex-1:-1
    if(secondIndex>=0){
      const minIndex=Math.min(firstIndex,secondIndex)
      const maxIndex=Math.max(firstIndex,secondIndex)
      setSelectedWeekDateKeys([weekKeys[minIndex],weekKeys[maxIndex]])
      return
    }
    setSelectedWeekDateKeys([firstKey])
  },[focusDate,view,weekDates])
  
  const periodLabel=useMemo(()=>{
    if(view==='day') return focusDate.toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'long',year:'numeric'})
    if(view==='week'){
      const start=getWeekStartMonday(focusDate)
      const end=new Date(start);end.setDate(start.getDate()+6)
      return `${start.toLocaleDateString('vi-VN')} - ${end.toLocaleDateString('vi-VN')}`
    }
    return focusDate.toLocaleDateString('vi-VN',{month:'long',year:'numeric'})
  },[focusDate,view])

  const stepWeek=(d:number)=>{
    setFocusDate(p=>{
      const next=new Date(p)
      next.setDate(next.getDate()+d*7)
      return next
    })
  }

  const stepDay=(d:number)=>{
    setFocusDate(p=>{
      const next=new Date(p)
      next.setDate(next.getDate()+d)
      return next
    })
  }

  const stepMonth=(d:number)=>{
    setFocusDate(p=>{
      const next=new Date(p)
      next.setMonth(next.getMonth()+d,1)
      return next
    })
  }

  const goToday=()=>{
    setFocusDate(new Date())
  }

  useEffect(()=>{
    if(!weeklyModalOpen&&!dayDetailDate) return
    const prevOverflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    if(dayDetailDate&&dayDetailBodyRef.current){
      dayDetailBodyRef.current.scrollTop=0
    }
    if(weeklyModalOpen&&slotFormBodyRef.current){
      slotFormBodyRef.current.scrollTop=0
    }
    const onKeyDown=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(weeklyModalOpen) setWeeklyModalOpen(false)
        else if(dayDetailDate) setDayDetailDate(null)
      }
    }
    window.addEventListener('keydown',onKeyDown)
    return ()=>{
      document.body.style.overflow=prevOverflow
      window.removeEventListener('keydown',onKeyDown)
    }
  },[weeklyModalOpen,dayDetailDate])

  const buildEmptyWeekSelections=useCallback(():Record<string,DayScheduleSelection>=>{
    const map:Record<string,DayScheduleSelection>={}
    nextWeekRange.dates.forEach((d)=>{map[d]={mode:'none',shifts:[]}})
    return map
  },[nextWeekRange.dates])

  const openWeeklyModal=async(focusKey?:string|null)=>{
    setHighlightDateKey(focusKey&&nextWeekDateSet.has(focusKey)?focusKey:null)
    setFormError('')
    setDaySelections(buildEmptyWeekSelections())
    setTeamTeachingDateKeys(new Set())
    setKhoiChon(defaultTracks)
    setCoSoChon([])
    setCoSoLinhHoat([])
    setWeeklyModalOpen(true)

    if(!maGv)return
    setWeekLoading(true)
    try{
      const r=await fetch(
        `/api/dangky-lich-lam?ma_gv=${encodeURIComponent(maGv)}&from=${nextWeekRange.startKey}&to=${nextWeekRange.endKey}`,
      )
      const d=await r.json()
      if(r.ok&&d.success){
        const manualByDate:Record<string,Array<{batDau:string;ketThuc:string}>>={}
        const ttDates=new Set<string>()
        const coSoSet=new Set<string>()
        const coSoLinhHoatSet=new Set<string>()
        const savedKhoiSet=new Set<TeachingTrack>()

        ;(d.data||[]).forEach((row:any)=>{
          const ngay=typeof row.ngay==='string'?row.ngay.slice(0,10):''
          if(!nextWeekDateSet.has(ngay))return
          if(row.source_schedule_id){
            ttDates.add(ngay)
            return
          }
          if(!manualByDate[ngay])manualByDate[ngay]=[]
          manualByDate[ngay].push({
            batDau:String(row.gio_bat_dau||'').slice(0,5),
            ketThuc:String(row.gio_ket_thuc||'').slice(0,5),
          })
          ;(row.co_so_uu_tien||[]).forEach((cs:string)=>{if(cs)coSoSet.add(cs)})
          ;(Array.isArray(row.co_so_linh_hoat)?row.co_so_linh_hoat:[]).forEach((cs:string)=>{if(cs)coSoLinhHoatSet.add(cs)})
          parseTeacherTracks(row.khoi_giang_day).forEach((track)=>savedKhoiSet.add(track))
        })

        const nextSelections:Record<string,DayScheduleSelection>={}
        nextWeekRange.dates.forEach((dateKey)=>{
          nextSelections[dateKey]=slotsToDaySelection(manualByDate[dateKey]||[])
        })

        setDaySelections(nextSelections)
        setTeamTeachingDateKeys(ttDates)
        setKhoiChon(savedKhoiSet.size>0?parseTeacherTracks(Array.from(savedKhoiSet)):defaultTracks)
        setCoSoChon(Array.from(coSoSet))
        setCoSoLinhHoat(Array.from(coSoLinhHoatSet).filter((cs)=>!coSoSet.has(cs)))
      }
    }catch{
      // keep empty defaults if fetch fails
    }finally{
      setWeekLoading(false)
    }
  }

  const handleToggleShift=(dateKey:string,shift:ShiftKey)=>{
    setFormError('')
    setDaySelections((prev)=>{
      const current=prev[dateKey]||{mode:'none',shifts:[]}
      if(current.mode==='full_day'||current.mode==='busy')return prev
      const exists=current.shifts.includes(shift)
      const nextShifts=exists
        ? current.shifts.filter((s)=>s!==shift)
        : [...current.shifts,shift]
      return {
        ...prev,
        [dateKey]:nextShifts.length>0?{mode:'shifts',shifts:nextShifts}:{mode:'none',shifts:[]},
      }
    })
  }

  const handleToggleFullDay=(dateKey:string)=>{
    setFormError('')
    setDaySelections((prev)=>{
      const current=prev[dateKey]||{mode:'none',shifts:[]}
      if(current.mode==='busy')return prev
      return {
        ...prev,
        [dateKey]:current.mode==='full_day'?{mode:'none',shifts:[]}:{mode:'full_day',shifts:[]},
      }
    })
  }

  const handleToggleBusy=(dateKey:string)=>{
    setFormError('')
    setDaySelections((prev)=>{
      const current=prev[dateKey]||{mode:'none',shifts:[]}
      if(current.mode==='full_day')return prev
      return {
        ...prev,
        [dateKey]:current.mode==='busy'?{mode:'none',shifts:[]}:{mode:'busy',shifts:[]},
      }
    })
  }

  const handleResetWeek=()=>{
    setFormError('')
    setDaySelections(buildEmptyWeekSelections())
  }

  const toggleKhoi=(track:TeachingTrack)=>{
    setFormError('')
    setKhoiChon((prev)=>prev.includes(track)?prev.filter((t)=>t!==track):parseTeacherTracks([...prev,track]))
  }

  const toggleCoSo=(cs:string)=>{
    setFormError('')
    const isAdding=!coSoChon.includes(cs)
    setCoSoChon((prev)=>prev.includes(cs)?prev.filter((x)=>x!==cs):[...prev,cs])
    if(isAdding){
      setCoSoLinhHoat((flexPrev)=>flexPrev.filter((x)=>x!==cs))
    }
  }

  const toggleCoSoLinhHoat=(cs:string)=>{
    setFormError('')
    setCoSoLinhHoat((prev)=>prev.includes(cs)?prev.filter((x)=>x!==cs):[...prev,cs])
  }
  
  const toggleWeekDateSelection=(date:Date)=>{
    const weekKeys=weekDates.map(d=>formatDateKey(d))
    const dateKey=formatDateKey(date)
    const getIndex=(key:string)=>weekKeys.indexOf(key)
    const sortByWeekOrder=(keys:string[])=>[...keys].sort((first,second)=>getIndex(first)-getIndex(second))
    
    if(selectedWeekDateKeys.includes(dateKey)){
      if(selectedWeekDateKeys.length<=1){
        return
      }
      setSelectedWeekDateKeys(selectedWeekDateKeys.filter(k=>k!==dateKey))
      return
    }
    
    if(selectedWeekDateKeys.length===0){
      setSelectedWeekDateKeys([dateKey])
      return
    }
    
    if(selectedWeekDateKeys.length===1){
      const previousIndex=getIndex(selectedWeekDateKeys[0])
      const nextIndex=getIndex(dateKey)
      const isAdjacent=Math.abs(previousIndex-nextIndex)===1
      setSelectedWeekDateKeys(isAdjacent?sortByWeekOrder([selectedWeekDateKeys[0],dateKey]):[dateKey])
      return
    }
    
    const adjacentCurrent=selectedWeekDateKeys.find(key=>{
      const idx=getIndex(key)
      return Math.abs(idx-getIndex(dateKey))===1
    })
    
    if(adjacentCurrent){
      setSelectedWeekDateKeys([adjacentCurrent,dateKey].sort((a,b)=>getIndex(a)-getIndex(b)))
    }
  }

  const handleSave=async()=>{
    if(!maGv){setFormError('Chưa xác định được mã giáo viên.');return}
    const daysPayload=nextWeekRange.dates.map((ngay)=>{
      const sel=daySelections[ngay]||{mode:'none',shifts:[]}
      return {ngay,mode:sel.mode,shifts:sel.shifts}
    })
    const hasAvailable=daysPayload.some(
      (d)=>d.mode==='full_day'||(d.mode==='shifts'&&d.shifts.length>0),
    )
    if(hasAvailable&&khoiChon.length===0){
      setFormError('Vui lòng chọn ít nhất một khối giảng dạy (Coding, Robotics hoặc Art).')
      return
    }
    if(hasAvailable&&coSoChon.length===0){
      setFormError('Vui lòng chọn ít nhất một cơ sở ưu tiên cho các ca rảnh.')
      return
    }
    setSaving(true)
    setFormError('')
    try{
      const r=await fetch('/api/dangky-lich-lam',{
        method:'PUT',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          ma_gv:maGv,
          khoi_giang_day:khoiChon,
          co_so_uu_tien:coSoChon,
          co_so_linh_hoat:coSoLinhHoat,
          linh_hoat:coSoLinhHoat.length>0,
          days:daysPayload,
        }),
      })
      const d=await r.json()
      if(!r.ok||!d.success)throw new Error(d.error||'Lỗi khi lưu lịch tuần sau')
      await fetchLichRanh(focusDate)
      setWeeklyModalOpen(false)
    }catch(e:any){setFormError(e.message||'Lỗi khi lưu, vui lòng thử lại.')}finally{setSaving(false)}
  }

  const handleDeleteSlot=async(id:number,date:string)=>{
    try{
      const r=await fetch(`/api/dangky-lich-lam?id=${id}`,{method:'DELETE'})
      if(!r.ok)return
      setLichRanhByDate(p=>{const s=(p[date]||[]).filter(s=>s.id!==id);if(s.length===0){const n={...p};delete n[date];return n}return{...p,[date]:s}})
    }catch{}
  }

  const handleDayClick=(date:Date,inCurrentMonth:boolean)=>{
    if(!inCurrentMonth)return
    setDayDetailDate(date)
  }

  const activeDate=dayDetailDate||focusDate
  const activeDateKey=formatDateKey(activeDate)
  const activeSlots=lichRanhByDate[activeDateKey]||[]
  const activeLeaves=leaveByDate[activeDateKey]||[]
  const activeAllEvents = useMemo(() => {
    return allEventsByDate[activeDateKey] || []
  }, [activeDateKey, allEventsByDate])

  return (
    <>
      <Card className="overflow-hidden !p-0" padding="sm">
        {/* Top Header */}
        <div className="border-b border-gray-200 bg-gradient-to-r from-white to-gray-50/80 px-3.5 py-3.5 sm:px-5 sm:py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#a1001f]/10 text-[#a1001f]">
                  <CalendarDays className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900 sm:text-lg leading-tight">Lịch cá nhân</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-gray-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Lịch rảnh
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-blue-500" />
                      Sự kiện
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                      Xin nghỉ
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={()=>{setDayDetailDate(null);openWeeklyModal(null)}}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#a1001f] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#870019] active:scale-[0.98] cursor-pointer"
              >
                <CalendarPlus className="h-4 w-4" />
                Đăng ký lịch tuần sau
              </button>
              <div className="grid grid-cols-3 sm:inline-flex rounded-lg border border-gray-200 bg-white p-1 shadow-sm">
                {([
                  ['day','Ngày'],
                  ['week','Tuần'],
                  ['month','Tháng'],
                ] as const).map(([value,label])=> (
                  <button
                    key={value}
                    type="button"
                    onClick={()=>setView(value)}
                    className={`rounded-md px-3 py-1.5 text-xs sm:text-sm font-semibold transition ${view===value?'bg-[#a1001f] text-white shadow-xs':'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {view==='day' ? (
          <div className="bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-2.5 sm:px-4">
              <div className="flex flex-1 sm:flex-none items-center justify-between sm:justify-start gap-2 min-w-0">
                <button type="button" onClick={()=>stepDay(-1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Hôm trước"><ChevronLeft className="h-4 w-4" /></button>
                <span className="min-w-0 truncate text-xs sm:text-sm font-semibold text-gray-800 capitalize text-center sm:min-w-52">{periodLabel}</span>
                <button type="button" onClick={()=>stepDay(1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Hôm sau"><ChevronRight className="h-4 w-4" /></button>
              </div>
              <button
                type="button"
                onClick={goToday}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs sm:text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
              >
                Hôm nay
              </button>
            </div>
            <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="max-h-[560px] overflow-y-auto">
                <div className="grid grid-cols-[54px_1fr] sm:grid-cols-[64px_1fr] bg-white">
                  <div className="border-r border-gray-200 bg-gray-50/80">
                    {HOUR_OPTIONS.map((hour)=> (
                      <div key={hour} className="relative border-b border-gray-200 last:border-b-0" style={{height:'48px'}}>
                        <span className="absolute top-1 right-2 text-[11px] font-medium text-gray-500">{hour}</span>
                      </div>
                    ))}
                  </div>
                  <div className="relative" style={{minHeight:`${HOUR_OPTIONS.length*TIME_SLOT_HEIGHT}px`}}>
                    {HOUR_OPTIONS.map((hour)=> (
                      <div key={hour} className="border-b border-gray-200/80" style={{height:`${TIME_SLOT_HEIGHT}px`}}/>
                    ))}
                    <div className="absolute inset-0 pointer-events-none">
                      {activeSlots.map((slot)=>{
                        const {topPx,heightPx}=getSlotPosition(slot.batDau,slot.ketThuc)
                        return (
                          <button
                            type="button"
                            key={slot.id}
                            onClick={()=>setDayDetailDate(activeDate)}
                            className="absolute left-0 right-0 pointer-events-auto mx-1.5 sm:mx-2 rounded-md overflow-hidden cursor-pointer text-left hover:brightness-95 transition"
                            style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'26px'}}
                          >
                            <Badge variant="emerald" size="sm" className="flex h-full w-full items-center justify-between px-2.5 py-1" title={`${slot.batDau}–${slot.ketThuc}`}>
                              <span className="truncate font-semibold">{slot.batDau}–{slot.ketThuc}</span>
                              {slot.coSo.length > 0 && <span className="hidden sm:inline truncate text-[10px] opacity-80 ml-2">{slot.coSo.join(', ')}</span>}
                            </Badge>
                          </button>
                        )
                      })}
                      {activeAllEvents.map((ev)=>{
                        const start = new Date(ev.start_at)
                        const end = new Date(ev.end_at)
                        const startStr = `${String(start.getHours()).padStart(2,'0')}:${String(start.getMinutes()).padStart(2,'0')}`
                        const endStr = `${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`
                        const {topPx,heightPx}=getSlotPosition(startStr,endStr)
                        const now=new Date()
                        const isOngoing = now>=start && now<end
                        const isUpcoming = start>now
                        const variant = isOngoing ? 'info' : isUpcoming ? 'slate' : 'info'
                        return (
                          <button
                            type="button"
                            key={`ev-${ev.id}`}
                            onClick={()=>setDayDetailDate(activeDate)}
                            className="absolute left-0 right-0 pointer-events-auto mx-1.5 sm:mx-2 rounded-md overflow-hidden cursor-pointer text-left hover:brightness-95 transition"
                            style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'26px'}}
                          >
                            <Badge variant={variant} size="sm" className="flex h-full w-full items-center px-2.5 py-1 font-semibold truncate" title={ev.title}>
                              <span className="truncate">{ev.title}</span>
                            </Badge>
                          </button>
                        )
                      })}
                      {activeLeaves.map((lv)=>(
                        <button
                          type="button"
                          key={lv.id}
                          onClick={()=>setDayDetailDate(activeDate)}
                          className="absolute left-0 right-0 pointer-events-auto mx-1.5 sm:mx-2 rounded-md overflow-hidden cursor-pointer text-left hover:brightness-95 transition"
                          style={{top:'8px',height:'32px'}}
                        >
                          <Badge variant="warning" size="sm" className="flex h-full w-full items-center px-2.5 py-1" title={`Nghỉ: ${lv.class_code||'—'}`}>
                            <span className="truncate">Nghỉ: {lv.class_code||'—'}</span>
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Day Summary Sidebar */}
              <div className="border-t border-gray-200 bg-gray-50/70 p-3.5 sm:p-4 lg:border-t-0 lg:border-l">
                <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Chi tiết ngày</p>
                      <h4 className="mt-1 text-base font-bold text-gray-900 capitalize">
                        {activeDate.toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'})}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={()=>setDayDetailDate(activeDate)}
                      className="shrink-0 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-[#a1001f] hover:bg-[#a1001f]/5 transition"
                    >
                      Mở đầy đủ
                    </button>
                  </div>
                  <div className="mt-4 space-y-3">
                    <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-3">
                      <p className="text-xs font-semibold text-emerald-800">Lịch rảnh ({activeSlots.length})</p>
                      {activeSlots.length === 0 ? (
                        <p className="mt-1 text-xs text-gray-500">Chưa đăng ký lịch rảnh.</p>
                      ) : (
                        <div className="mt-2 space-y-1.5">
                          {activeSlots.map(slot => (
                            <div key={slot.id} className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs border border-emerald-100">
                              <div className="min-w-0">
                                <span className="font-semibold text-gray-900">{slot.batDau} – {slot.ketThuc}</span>
                                {slot.coSo.length > 0 && <p className="truncate text-[11px] text-gray-500">{slot.coSo.join(', ')}</p>}
                              </div>
                              {nextWeekDateSet.has(slot.date) && !slot.sourceScheduleId && (
                                <div className="flex shrink-0 gap-0.5">
                                  <button type="button" onClick={()=>openWeeklyModal(slot.date)} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-[#a1001f]" title="Chỉnh sửa lịch tuần sau"><Pencil className="h-3.5 w-3.5" /></button>
                                  <button type="button" onClick={()=>handleDeleteSlot(slot.id,slot.date)} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600" title="Xóa"><Trash2 className="h-3.5 w-3.5" /></button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-blue-200/70 bg-blue-50/40 p-3">
                      <p className="text-xs font-semibold text-blue-800">Sự kiện ({activeAllEvents.length})</p>
                      {activeAllEvents.length === 0 ? (
                        <p className="mt-1 text-xs text-gray-500">Không có sự kiện nào.</p>
                      ) : (
                        <div className="mt-2 space-y-1.5">
                          {activeAllEvents.map(ev => (
                            <button
                              type="button"
                              key={ev.id}
                              onClick={()=>setDayDetailDate(activeDate)}
                              className="w-full rounded-md bg-white px-2.5 py-1.5 text-left text-xs border border-blue-100 hover:border-blue-300 transition"
                            >
                              <p className="font-semibold text-gray-900 line-clamp-1">{ev.title}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-amber-200/70 bg-amber-50/40 p-3">
                      <p className="text-xs font-semibold text-amber-800">Đơn xin nghỉ ({activeLeaves.length})</p>
                      {activeLeaves.length === 0 ? (
                        <p className="mt-1 text-xs text-gray-500">Không có đơn xin nghỉ.</p>
                      ) : (
                        <div className="mt-2 space-y-1.5">
                          {activeLeaves.map(lv => (
                            <div key={lv.id} className="rounded-md bg-white px-2.5 py-1.5 text-xs border border-amber-100">
                              <p className="font-semibold text-gray-900">Mã lớp: {lv.class_code || '—'}</p>
                              {lv.campus && <p className="text-[11px] text-gray-500 truncate">{lv.campus}</p>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : view==='week' ? (
          <div className="bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-2.5 sm:px-4">
              <div className="flex flex-1 sm:flex-none items-center justify-between sm:justify-start gap-2 min-w-0">
                <button type="button" onClick={()=>stepWeek(-1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tuần trước"><ChevronLeft className="h-4 w-4" /></button>
                <span className="min-w-0 truncate text-xs sm:text-sm font-semibold text-gray-800 text-center sm:min-w-44">{periodLabel}</span>
                <button type="button" onClick={()=>stepWeek(1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tuần sau"><ChevronRight className="h-4 w-4" /></button>
              </div>
              <button
                type="button"
                onClick={goToday}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs sm:text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
              >
                Hôm nay
              </button>
            </div>

            {/* Mobile & Tablet Week View */}
            <div className="lg:hidden">
              <div className="border-b border-gray-100 bg-gray-50/80 px-3 py-1.5 text-[11px] text-gray-500">
                Chạm vào ngày để xem hoặc so sánh tối đa 2 ngày liền kề
              </div>
              <div className="grid grid-cols-7 border-b border-gray-200 bg-gray-50">
                {weekDates.map((date)=>{
                  const key=formatDateKey(date)
                  const isSelected=selectedWeekDateKeys.includes(key)
                  const isToday=isSameDate(startOfDay(date),startOfDay(new Date()))
                  const hasSlot=(lichRanhByDate[key]||[]).length>0
                  const hasEvent=(allEventsByDate[key]||[]).length>0
                  const hasLeave=(leaveByDate[key]||[]).length>0
                  return (
                    <button key={key} type="button" onClick={()=>toggleWeekDateSelection(date)} className={`border-r last:border-r-0 border-gray-200 px-1 py-2 text-center transition-colors ${isSelected?'bg-[#a1001f]/8 ring-1 ring-inset ring-[#a1001f]/25':'bg-white hover:bg-gray-50'}`}>
                      <p className="text-[11px] font-semibold text-gray-500">{WEEKDAY_LABELS[date.getDay()===0?6:date.getDay()-1]}</p>
                      <p className={`mt-1 text-sm font-bold ${isToday?'text-[#a1001f]':isSelected?'text-gray-900':'text-gray-700'}`}>{String(date.getDate()).padStart(2,'0')}</p>
                      <div className="mt-1 flex items-center justify-center gap-0.5 h-1.5">
                        {hasSlot && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                        {hasEvent && <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />}
                        {hasLeave && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                      </div>
                    </button>
                  )
                })}
              </div>
              <div className="max-h-[540px] overflow-y-auto">
                <div className="grid gap-0" style={{gridTemplateColumns:`50px repeat(${selectedWeekDateKeys.length}, minmax(0, 1fr))`}}>
                  <div className="border-r border-gray-200 bg-gray-50/80">
                    {HOUR_OPTIONS.map((hour)=>(
                      <div key={hour} className="relative border-b border-gray-200 last:border-b-0" style={{height:`${TIME_SLOT_HEIGHT}px`}}>
                        <span className="absolute top-1 right-1.5 text-[10px] font-medium text-gray-500">{hour}</span>
                      </div>
                    ))}
                  </div>
                  {selectedWeekDateKeys.map((dateKey)=>{
                    const date=weekDates.find(d=>formatDateKey(d)===dateKey)
                    if(!date) return null
                    const daySlots=lichRanhByDate[dateKey]||[]
                    const dayLeaves=leaveByDate[dateKey]||[]
                    return (
                      <div key={dateKey} className="border-r last:border-r-0 border-gray-200 relative bg-white" style={{minHeight:`${HOUR_OPTIONS.length*TIME_SLOT_HEIGHT}px`}}>
                        {HOUR_OPTIONS.map((hour)=>(
                          <div key={`${dateKey}-${hour}`} className="border-b border-gray-200/80" style={{height:`${TIME_SLOT_HEIGHT}px`}}/>
                        ))}
                        <div className="absolute inset-0 pointer-events-none">
                          {daySlots.map(slot=>{
                            const {topPx,heightPx}=getSlotPosition(slot.batDau,slot.ketThuc)
                            return (
                              <button type="button" key={slot.id} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left" style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'22px'}}>
                                <Badge variant="emerald" size="sm" className="flex h-full w-full items-center px-1.5 py-0.5" title={`${slot.batDau}–${slot.ketThuc}`}>{slot.batDau}–{slot.ketThuc}</Badge>
                              </button>
                            )
                          })}
                          {(allEventsByDate[dateKey]||[]).map(ev=>{
                            const start=new Date(ev.start_at)
                            const end=new Date(ev.end_at)
                            const startStr = `${String(start.getHours()).padStart(2,'0')}:${String(start.getMinutes()).padStart(2,'0')}`
                            const endStr = `${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`
                            const {topPx,heightPx}=getSlotPosition(startStr,endStr)
                            const now=new Date()
                            const isOngoing = now>=start && now<end
                            return (
                              <button type="button" key={`ev-${ev.id}`} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left" style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'22px'}}>
                                <Badge variant={isOngoing? 'info':'slate'} size="sm" className="flex h-full w-full items-center px-1.5 py-0.5 truncate" title={ev.title}><span className="truncate">{ev.title}</span></Badge>
                              </button>
                            )
                          })}
                          {dayLeaves.map(lv=>(
                            <button type="button" key={lv.id} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left" style={{top:'4px',height:'24px'}}>
                              <Badge variant="warning" size="sm" className="flex h-full w-full items-center px-1.5 py-0.5" title="Nghỉ">Nghỉ</Badge>
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Desktop Week View */}
            <div className="hidden lg:block">
              <div className="grid border-b border-gray-200 bg-gray-50" style={{gridTemplateColumns:`64px repeat(7, minmax(0, 1fr))`}}>
                <div className="border-r border-gray-200 bg-gray-50"></div>
                {weekDates.map((date)=> {
                  const isToday=isSameDate(date,new Date())
                  const key=formatDateKey(date)
                  return (
                    <button key={key} type="button" onClick={()=>setDayDetailDate(date)} className={`border-r last:border-r-0 border-gray-200 px-2 py-2.5 text-center transition-colors ${isToday?'bg-red-50/70':'bg-white hover:bg-gray-50'}`}>
                      <p className="text-[11px] font-semibold text-gray-500">{WEEKDAY_LABELS[date.getDay()===0?6:date.getDay()-1]}</p>
                      <p className={`mt-1 text-sm font-bold ${isToday?'text-[#a1001f]':'text-gray-800'}`}>{String(date.getDate()).padStart(2,'0')}</p>
                    </button>
                  )
                })}
              </div>
              <div className="max-h-[600px] overflow-y-auto">
                <div className="grid" style={{gridTemplateColumns:`64px repeat(7, minmax(0, 1fr))`}}>
                  <div className="border-r border-gray-200 bg-gray-50/80">
                    {HOUR_OPTIONS.map((hour)=> (
                      <div key={hour} className="relative border-b border-gray-200 last:border-b-0" style={{height:`${TIME_SLOT_HEIGHT}px`}}>
                        <span className="absolute top-1 right-2 text-[11px] font-medium text-gray-500">{hour}</span>
                      </div>
                    ))}
                  </div>
                  {weekDates.map((date)=> {
                    const key=formatDateKey(date)
                    const daySlots=lichRanhByDate[key]||[]
                    const dayLeaves=leaveByDate[key]||[]
                    return (
                      <div key={key} className="border-r last:border-r-0 border-gray-200 relative bg-white" style={{minHeight:`${HOUR_OPTIONS.length*TIME_SLOT_HEIGHT}px`}}>
                        {HOUR_OPTIONS.map((hour)=>(
                          <div key={`${key}-${hour}`} className="border-b border-gray-200/80" style={{height:`${TIME_SLOT_HEIGHT}px`}}/>
                        ))}
                        <div className="absolute inset-0 pointer-events-none">
                          {daySlots.map(slot=>{
                            const {topPx,heightPx}=getSlotPosition(slot.batDau,slot.ketThuc)
                            return (
                              <button type="button" key={slot.id} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left hover:brightness-95 transition" style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'22px'}}>
                                <Badge variant="emerald" size="sm" className="flex h-full w-full items-center px-1.5 py-0.5" title={`${slot.batDau}–${slot.ketThuc}`}>{slot.batDau}–{slot.ketThuc}</Badge>
                              </button>
                            )
                          })}
                          {(allEventsByDate[key]||[]).map(ev=>{
                            const start=new Date(ev.start_at)
                            const end=new Date(ev.end_at)
                            const startStr = `${String(start.getHours()).padStart(2,'0')}:${String(start.getMinutes()).padStart(2,'0')}`
                            const endStr = `${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`
                            const {topPx,heightPx}=getSlotPosition(startStr,endStr)
                            const now=new Date()
                            const isOngoing = now>=start && now<end
                            return (
                              <button type="button" key={`ev-${ev.id}`} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left hover:brightness-95 transition" style={{top:`${topPx}px`,height:`${heightPx}px`,minHeight:'22px'}}>
                                <Badge variant={isOngoing? 'info':'slate'} size="sm" className="flex h-full w-full items-center px-1.5 py-0.5 truncate" title={ev.title}><span className="truncate">{ev.title}</span></Badge>
                              </button>
                            )
                          })}
                          {dayLeaves.map(lv=>(
                            <button type="button" key={lv.id} onClick={()=>setDayDetailDate(date)} className="absolute left-0 right-0 pointer-events-auto mx-1 rounded overflow-hidden cursor-pointer text-left hover:brightness-95 transition" style={{top:'4px',height:'24px'}}>
                              <Badge variant="warning" size="sm" className="flex h-full w-full items-center px-1.5 py-0.5" title="Nghỉ">Nghỉ</Badge>
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : (
        <div className="bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-2.5 sm:px-4">
            <div className="flex flex-1 sm:flex-none items-center justify-between sm:justify-start gap-2 min-w-0">
              <button type="button" onClick={()=>stepMonth(-1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tháng trước"><ChevronLeft className="h-4 w-4" /></button>
              <span className="min-w-0 truncate text-xs sm:text-sm font-semibold text-gray-800 capitalize text-center sm:min-w-40">{periodLabel}</span>
              <button type="button" onClick={()=>stepMonth(1)} className="shrink-0 rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tháng sau"><ChevronRight className="h-4 w-4" /></button>
            </div>
            <button
              type="button"
              onClick={goToday}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs sm:text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
            >
              Hôm nay
            </button>
          </div>
          <div className="grid grid-cols-7 bg-white">
          {WEEKDAY_LABELS.map(l=><div key={l} className="h-9 border-r last:border-r-0 border-b border-gray-200 bg-gray-50 text-[11px] sm:text-xs font-semibold text-gray-600 flex items-center justify-center">{l}</div>)}
          {monthCells.map(({date,inCurrentMonth})=>{
            const isToday=isSameDate(date,new Date())
            const key=formatDateKey(date)
            const slots=lichRanhByDate[key]||[]
            const leaves=leaveByDate[key]||[]
            const events=allEventsByDate[key]||[]
            const isPast=startOfDay(date)<startOfDay(new Date())
            const evs: Array<{type:'slot'|'event'|'leave'; id:string; label:string}> = []
            if (inCurrentMonth) {
              slots.forEach(s=>evs.push({type:'slot', id:`slot-${s.id}`, label:`${s.batDau}–${s.ketThuc}`}))
              events.forEach(e=>evs.push({type:'event', id:`ev-${e.id}`, label:e.title}))
              leaves.forEach(l=>evs.push({type:'leave', id:`leave-${l.id}`, label:'Nghỉ'}))
            }
            const visible = evs.slice(0,3)
            const more = evs.length-visible.length

            return(
              <button
                type="button"
                key={key}
                onClick={()=>handleDayClick(date,inCurrentMonth)}
                disabled={!inCurrentMonth}
                className={`flex flex-col items-stretch text-left border-r [&:nth-child(7n)]:border-r-0 border-b border-gray-200 p-1.5 sm:p-2 min-h-[60px] sm:min-h-[96px] lg:min-h-[112px] overflow-hidden transition-colors ${!inCurrentMonth?'bg-gray-50/70 opacity-35 cursor-default':'cursor-pointer hover:bg-gray-50/80'}${isPast&&inCurrentMonth?' opacity-65':''}${isToday?' bg-red-50/40 ring-1 ring-inset ring-[#a1001f]/25':''}`}
              >
                <div className="flex items-center justify-between mb-1">
                  {isToday?<span className="rounded-full bg-[#a1001f] w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center text-[10px] sm:text-xs font-bold text-white">{date.getDate()}</span>
                  :<span className={`text-xs font-semibold ${inCurrentMonth?'text-gray-800':'text-gray-400'}`}>{date.getDate()}</span>}
                  {inCurrentMonth && evs.length > 0 && (
                    <span className="sm:hidden text-[10px] font-semibold text-gray-400">{evs.length}</span>
                  )}
                </div>

                {/* Mobile compact dot indicators */}
                {inCurrentMonth && evs.length > 0 && (
                  <div className="flex sm:hidden flex-wrap items-center gap-1 mt-auto pt-1">
                    {slots.length > 0 && <span className="h-2 w-2 rounded-full bg-emerald-500" title="Lịch rảnh" />}
                    {events.length > 0 && <span className="h-2 w-2 rounded-full bg-blue-500" title="Sự kiện" />}
                    {leaves.length > 0 && <span className="h-2 w-2 rounded-full bg-amber-500" title="Xin nghỉ" />}
                  </div>
                )}

                {/* Tablet & Desktop full badges */}
                {inCurrentMonth && evs.length > 0 && (
                  <div className="hidden sm:flex flex-col gap-1 overflow-hidden mt-0.5">
                    {visible.map(item=> (
                      <Badge key={item.id} variant={item.type==='slot'?'emerald':item.type==='leave'?'warning':'slate'} size="sm" className="rounded px-1.5 py-0.5 w-full justify-start" title={item.label}>
                        <span className="text-[11px] font-semibold leading-tight truncate">{item.label}</span>
                      </Badge>
                    ))}
                    {more>0 && (
                      <div className="rounded px-1.5 py-0.5 bg-gray-100 text-gray-600 text-[10px] font-semibold leading-tight">
                        +{more} thêm
                      </div>
                    )}
                  </div>
                )}
              </button>
            )
          })}
          </div>
          <div className="sm:hidden border-t border-gray-100 bg-gray-50/70 px-3 py-2 text-center text-[11px] text-gray-500">
            Chạm vào một ngày bất kỳ để xem chi tiết hoạt động hoặc đăng ký lịch.
          </div>
        </div>
        )}
      </Card>

      {/* Day Detail Modal */}
      {typeof document!=='undefined'&&dayDetailDate&&createPortal((()=>{
        const key=formatDateKey(dayDetailDate)
        const daySlots=lichRanhByDate[key]||[]
        const dayLeaves=leaveByDate[key]||[]
        const dayEvents=allEventsByDate[key]||[]
        const isPast=startOfDay(dayDetailDate)<startOfDay(new Date())
        const statusLabel=(s:string)=>{switch(s){case 'pending_admin':return{text:'Chờ duyệt',cls:'bg-amber-100 text-amber-700'};case 'approved_unassigned':case 'approved_assigned':return{text:'Đã duyệt',cls:'bg-blue-100 text-blue-700'};case 'substitute_confirmed':return{text:'Hoàn tất',cls:'bg-emerald-100 text-emerald-700'};case 'rejected':return{text:'Từ chối',cls:'bg-red-100 text-red-700'};default:return{text:s,cls:'bg-gray-100 text-gray-700'}}}
        return(
        <div className="fixed inset-0 z-modal-backdrop-custom flex items-end sm:items-center justify-center overflow-hidden bg-black/45 backdrop-blur-[2px] p-0 sm:p-4" onClick={()=>setDayDetailDate(null)}>
          <div className="flex max-h-[92dvh] sm:max-h-[calc(100dvh-2rem)] w-full sm:max-w-md flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl animate-tab-enter" onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="flex shrink-0 items-center justify-between bg-[#a1001f] px-4 py-3 sm:px-5 sm:py-4">
              <div className="min-w-0 pr-3">
                <h3 className="text-sm sm:text-base font-bold text-white leading-snug">Hoạt động ngày</h3>
                <p className="text-xs text-white/85 mt-0.5 capitalize">{dayDetailDate.toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'})}</p>
              </div>
              <button type="button" onClick={()=>setDayDetailDate(null)} className="shrink-0 rounded-lg p-1.5 text-white/80 hover:text-white hover:bg-white/10 transition" aria-label="Đóng"><X className="h-5 w-5" /></button>
            </div>
            <div ref={dayDetailBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5 sm:py-4 space-y-3 sm:space-y-4">
              {/* Lịch rảnh đã đăng ký */}
              <div>
                <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wide text-gray-400 mb-1.5 sm:mb-2">Lịch rảnh đã đăng ký</p>
                {daySlots.length===0?(
                  <p className="text-xs sm:text-sm text-gray-400 italic">Chưa đăng ký lịch rảnh ngày này.</p>
                ):(
                  <div className="space-y-2">
                    {daySlots.map(slot=>(
                      <div key={slot.id} className="flex items-center gap-2.5 sm:gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5 sm:p-3">
                        <div className="shrink-0 rounded-lg bg-emerald-100 p-1.5 sm:p-2"><Clock className="h-4 w-4 text-emerald-700" /></div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] sm:text-sm font-bold text-gray-900">{slot.batDau} – {slot.ketThuc}</p>
                          {slot.coSo.length>0&&<p className="text-xs text-gray-600 mt-0.5 flex items-center gap-1"><MapPin className="h-3 w-3 shrink-0 text-emerald-600" /><span className="break-words">{slot.coSo.join(', ')}</span></p>}
                          {slot.coSoLinhHoat.length>0&&(
                            <span className="inline-block mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-100/80 px-1.5 py-0.5 rounded">
                              Linh hoạt: {slot.coSoLinhHoat.join(', ')}
                            </span>
                          )}
                          {(slot.source==='teaching_monthly'||slot.source==='teaching_weekly')&&<span className="ml-1 inline-block mt-1 text-[10px] font-semibold text-[#a1001f] bg-red-50 px-1.5 py-0.5 rounded">Lịch Team Teaching</span>}
                        </div>
                        {nextWeekDateSet.has(slot.date)&&!slot.sourceScheduleId&&(
                          <div className="flex shrink-0 gap-1">
                            <button onClick={()=>{setDayDetailDate(null);openWeeklyModal(slot.date)}} className="rounded-lg p-1.5 sm:p-2 text-gray-500 hover:bg-[#a1001f]/10 hover:text-[#a1001f] transition-colors" title="Chỉnh sửa lịch tuần sau"><Pencil className="h-4 w-4" /></button>
                            <button onClick={()=>{handleDeleteSlot(slot.id,slot.date)}} className="rounded-lg p-1.5 sm:p-2 text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors" title="Xóa"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Đơn xin nghỉ */}
              {dayLeaves.length>0&&(
                <div>
                  <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wide text-gray-400 mb-1.5 sm:mb-2">Đơn xin nghỉ</p>
                  <div className="space-y-2">
                    {dayLeaves.map(lv=>{
                      const st=statusLabel(lv.status)
                      return(
                        <div key={lv.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-2.5 sm:p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[13px] sm:text-sm font-semibold text-gray-900">Mã lớp: {lv.class_code||'—'}</p>
                            <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.text}</span>
                          </div>
                          {lv.campus&&<p className="text-xs text-gray-500 mt-1">Cơ sở: {lv.campus}</p>}
                          {lv.reason&&<p className="text-xs text-gray-500 mt-0.5 break-words">Lý do: {lv.reason}</p>}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              {/* Sự kiện trong ngày */}
              <div>
                <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wide text-gray-400 mb-1.5 sm:mb-2">Sự kiện trong ngày</p>
                {dayEvents.length===0?(
                  <p className="text-xs sm:text-sm text-gray-400 italic">Không có sự kiện nào trong ngày này.</p>
                ):(
                  <div className="space-y-2">
                    {dayEvents.map(ev=>{
                      const start = new Date(ev.start_at)
                      const end = new Date(ev.end_at)
                      const timeLabel = `${String(start.getHours()).padStart(2,'0')}:${String(start.getMinutes()).padStart(2,'0')} - ${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`
                      return(
                        <div key={ev.id} className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5 sm:p-3">
                          <div className="flex items-start gap-2.5 sm:gap-3">
                            <div className="shrink-0 rounded-lg bg-blue-100 p-1.5 sm:p-2"><CalendarDays className="h-4 w-4 text-blue-700" /></div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] sm:text-sm font-semibold text-gray-900 break-words leading-snug">{ev.title}</p>
                              <p className="text-xs text-gray-600 mt-1">{timeLabel}</p>
                              {String(ev.event_type || '').toLowerCase() === 'teaching_review' && (
                                <div className="mt-2 space-y-1.5 text-xs text-gray-700">
                                  <p>
                                    <span className="font-semibold text-gray-500">Cơ sở: </span>
                                    {ev.center_name || ev.teacher_center || '—'}
                                    {ev.center_map_url && (
                                      <a
                                        href={ev.center_map_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="ml-2 inline-flex items-center gap-1 rounded-full border border-[#a1001f]/20 bg-[#a1001f]/5 px-2 py-0.5 font-semibold text-[#a1001f] hover:border-[#a1001f]/30 hover:bg-[#a1001f]/10 hover:text-[#870019]"
                                        title="Xem map"
                                      >
                                        <MapPin className="h-3 w-3" />
                                        <span>Xem map</span>
                                      </a>
                                    )}
                                  </p>
                                  <p>
                                    <span className="font-semibold text-gray-500">Phòng duyệt giảng: </span>
                                    {ev.room || '—'}
                                  </p>
                                  <p>
                                    <span className="font-semibold text-gray-500">Người duyệt giảng: </span>
                                    {ev.lecture_reviewer || '—'}
                                  </p>
                                  {(ev.center_full_address || ev.center_address) && (
                                    <p className="text-gray-500">
                                      <span className="font-semibold text-gray-500">Địa chỉ: </span>
                                      {ev.center_full_address || ev.center_address}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
            {/* Pinned Quick Actions Footer */}
            {!isPast&&(
              <div className="shrink-0 space-y-2 border-t border-gray-200 bg-gray-50/80 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3">
                {!nextWeekDateSet.has(key)&&(
                  <p className="text-center text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                    Đăng ký lịch rảnh chỉ mở cho tuần sau ({formatShortVietnameseDate(nextWeekRange.startKey)} – {formatShortVietnameseDate(nextWeekRange.endKey)}).
                  </p>
                )}
                <div className={`grid gap-2 ${nextWeekDateSet.has(key)?'grid-cols-2':'grid-cols-1'}`}>
                  {nextWeekDateSet.has(key)&&(
                    <button type="button" onClick={()=>{setDayDetailDate(null);openWeeklyModal(key)}} className="flex min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl border border-gray-200 bg-white px-2.5 py-2 sm:px-3 sm:py-2.5 hover:bg-[#a1001f]/5 hover:border-[#a1001f]/30 transition-colors group cursor-pointer">
                      <CalendarPlus className="h-4 w-4 shrink-0 text-[#a1001f]" />
                      <span className="text-xs sm:text-sm font-semibold text-gray-900 group-hover:text-[#a1001f] leading-tight text-center">Đăng ký lịch tuần sau</span>
                    </button>
                  )}
                  <button type="button" onClick={()=>{const dateStr=key;setDayDetailDate(null);onOpenLeaveRequest?.(dateStr)}} className="flex min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl border border-gray-200 bg-white px-2.5 py-2 sm:px-3 sm:py-2.5 hover:bg-amber-50 hover:border-amber-300 transition-colors group cursor-pointer">
                    <FileText className="h-4 w-4 shrink-0 text-amber-600" />
                    <span className="text-xs sm:text-sm font-semibold text-gray-900 group-hover:text-amber-700 leading-tight text-center">Tạo đơn xin nghỉ</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        )
      })(), document.body)}

      {/* Weekly Next-Week Availability Modal */}
      {weeklyModalOpen && (
        <AvailabilitySlotModal
          open={weeklyModalOpen}
          weekDates={nextWeekRange.dates}
          highlightDateKey={highlightDateKey}
          daySelections={daySelections}
          teamTeachingDateKeys={teamTeachingDateKeys}
          weekLoading={weekLoading}
          centers={centers}
          centersLoading={centersLoading}
          userRegion={userRegion}
          userRegions={userRegions}
          userMainCentre={userMainCentre}
          defaultTracks={defaultTracks}
          khoiChon={khoiChon}
          coSoChon={coSoChon}
          coSoLinhHoat={coSoLinhHoat}
          formError={formError}
          saving={saving}
          bodyRef={slotFormBodyRef}
          onToggleShift={handleToggleShift}
          onToggleFullDay={handleToggleFullDay}
          onToggleBusy={handleToggleBusy}
          onResetWeek={handleResetWeek}
          onToggleKhoi={toggleKhoi}
          onToggleCoSo={toggleCoSo}
          onClearCoSo={()=>{setFormError('');setCoSoChon([])}}
          onToggleCoSoLinhHoat={toggleCoSoLinhHoat}
          onClearCoSoLinhHoat={()=>{setFormError('');setCoSoLinhHoat([])}}
          onClose={()=>setWeeklyModalOpen(false)}
          onSave={handleSave}
        />
      )}
    </>
  )
}
