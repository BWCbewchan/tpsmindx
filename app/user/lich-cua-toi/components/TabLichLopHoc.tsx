'use client';
import { useQueryDate } from '@/lib/use-query-date'

import StudentInsightsPanel from './StudentInsightsPanel';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { BookOpen, Building2, CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Users, Sparkles } from 'lucide-react';
import { Fragment, memo, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ClassSlot {
  id: string;
  classId: string;
  className: string;
  students: Array<{ id: string; fullName: string }>;
  courseName: string;
  courseLineName: string;  // tên course line từ LMS (Coding/Robotics/Art)
  centreName: string;
  date: string;            // YYYY-MM-DD (local VN)
  startTime: string;       // ISO string hoặc "HH:MM+07:00"
  endTime: string;
  status: string;
  sessionHour: number | null;
  summary?: string;
  homework?: string;
  teacherNames?: string[];
  classSlots?: ClassSlot[];
  studentAttendance?: Array<{
    _id?: string;
    status?: string;
    comment?: string;
    sendCommentStatus?: string;
    commentByAreas?: Array<{
      content?: string;
      grade?: number | null;
      commentAreaId?: string;
      type?: string;
      courseProcessFinalEvaluationTitle?: string | null;
    }>;
    student?: {
      id: string;
      fullName?: string;
      email?: string;
      phoneNumber?: string;
      imageUrl?: string;
    };
  }>;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const DAYS_OF_WEEK = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Parse ISO → local VN time string HH:MM */
function fmtTime(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch { return iso; }
}

/** Parse ISO → local VN date key YYYY-MM-DD */
function toLocalDateKey(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso.split('T')[0] ?? iso;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch { return iso.split('T')[0] ?? iso; }
}

/** Monday of the week containing `date` */
function getWeekMonday(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // 0=Sun
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

/** Array of 7 dates starting from Monday */
function getWeekDates(monday: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getTimeRangeKey(slot: Pick<ClassSlot, 'startTime' | 'endTime'>): string {
  return `${fmtTime(slot.startTime)} - ${fmtTime(slot.endTime)}`;
}

function getTimeRangeSortValue(timeRange: string): number {
  const [start] = timeRange.split(' - ');
  const [hour = '0', minute = '0'] = start.split(':');
  return Number(hour) * 60 + Number(minute);
}

function getTimeRangeLabel(timeRange: string): string {
  const minutes = getTimeRangeSortValue(timeRange);
  if (minutes < 12 * 60) return 'Sáng';
  if (minutes < 18 * 60) return 'Chiều';
  return 'Tối';
}

/** Detect course category — ưu tiên courseLineName từ LMS, fallback về text matching */
function getCourseCategory(courseLineName: string, courseName: string, className: string): 'Coding' | 'Robotics' | 'Art' | 'Other' {
  // Ưu tiên courseLine name từ LMS (chính xác nhất)
  const line = courseLineName.toLowerCase();
  if (line.includes('robot') || line.includes('vex') || line.includes('lego') || line.includes('rob')) return 'Robotics';
  if (line.includes('art') || line.includes('x-art') || line.includes('xart')) return 'Art';
  if (line.includes('cod') || line.includes('scratch') || line.includes('python') ||
      line.includes('web') || line.includes('game') || line.includes('javascript') ||
      line.includes('c4k') || line.includes('c4t') || line.includes('jsa') || line.includes('jsi') ||
      line.includes('cs') || line.includes('pro')) return 'Coding';

  // Fallback: text matching trên courseName + className
  const text = `${courseName} ${className}`.toLowerCase();
  if (text.includes('robot') || text.includes('vex') || text.includes('lego') || text.includes('rob')) return 'Robotics';
  if (text.includes('art') || text.includes('x-art') || text.includes('xart') || text.includes('mỹ thuật')) return 'Art';
  if (text.includes('cod') || text.includes('scratch') || text.includes('python') ||
      text.includes('web') || text.includes('game') || text.includes('javascript') ||
      text.includes('c4k') || text.includes('c4t') || text.includes('jsa') || text.includes('jsi')) return 'Coding';
  return 'Other';
}

/** Accent + border colors per category */
function getCategoryColors(category: ReturnType<typeof getCourseCategory>) {
  switch (category) {
    case 'Coding':   return { accent: '#047857', border: '#6ee7b7', bg: 'rgba(5,150,105,0.06)' };
    case 'Robotics': return { accent: '#1e40af', border: '#93c5fd', bg: 'rgba(30,64,175,0.06)' };
    case 'Art':      return { accent: '#b45309', border: '#fcd34d', bg: 'rgba(180,83,9,0.06)' };
    default:         return { accent: '#6b7280', border: '#d1d5db', bg: 'rgba(107,114,128,0.04)' };
  }
}

function getStatusStyle(status: string): { bg: string; color: string; label: string } {
  switch (status?.toUpperCase()) {
    case 'RUNNING':    return { bg: 'rgba(5,150,105,0.1)',  color: '#047857', label: 'Đang mở' };
    case 'PREPARING':  return { bg: 'rgba(59,130,246,0.1)', color: '#1d4ed8', label: 'Chuẩn bị' };
    case 'FINISHED':
    case 'COMPLETED':  return { bg: 'rgba(107,114,128,0.1)', color: '#6b7280', label: 'Đã kết thúc' };
    case 'ABANDONED':  return { bg: 'rgba(220,38,38,0.08)', color: '#dc2626', label: 'Đã hủy' };
    default:           return { bg: 'rgba(107,114,128,0.08)', color: '#6b7280', label: status || '—' };
  }
}

// ─── ClassCard ────────────────────────────────────────────────────────────────

interface ClassCardProps {
  slot: ClassSlot;
  onClick: () => void;
}

const ClassCard = memo(({ slot, onClick }: ClassCardProps) => {
  const category = useMemo(
    () => getCourseCategory(slot.courseLineName, slot.courseName, slot.className),
    [slot.courseLineName, slot.courseName, slot.className]
  );
  const colors = useMemo(() => getCategoryColors(category), [category]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full text-left bg-white rounded-lg border border-gray-200 hover:border-gray-300 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-[#a1001f]/30 transition-all duration-200"
      style={{'--category-border': colors.border} as React.CSSProperties}
    >
      <div className="border-l-4 rounded-l-md" style={{borderLeftColor: colors.accent}}>
        <div className="p-2.5 sm:p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-sm text-gray-900 line-clamp-1 group-hover:text-[#a1001f] transition-colors">
              {slot.className}
            </p>
            {slot.students?.length > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">
                <Users className="w-2.5 h-2.5" />
                {slot.students.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-500">
            <Clock className="w-3 h-3 shrink-0" />
            <span>{fmtTime(slot.startTime)} - {fmtTime(slot.endTime)}</span>
          </div>
          <div className="flex items-center gap-1.5 mt-1 text-xs text-gray-500">
            <Building2 className="w-3 h-3 shrink-0" />
            <span className="line-clamp-1">{slot.centreName}</span>
          </div>
        </div>
      </div>
    </button>
  );
});
ClassCard.displayName = 'ClassCard';


// ─── ClassDetailPanel ─────────────────────────────────────────────────────────

function ClassDetailPanel({
  slot,
  fromDate,
  toDate,
}: {
  slot: ClassSlot;
  fromDate: string;
  toDate: string;
}): React.ReactNode {
  const router = useRouter();
  const [activeSlot, setActiveSlot] = useState<ClassSlot>(slot);
  const classSlots = useMemo(
    () => (slot.classSlots && slot.classSlots.length > 0 ? slot.classSlots : [slot])
      .slice()
      .sort((a, b) => new Date(a.date || a.startTime).getTime() - new Date(b.date || b.startTime).getTime()),
    [slot]
  );

  // Tìm buổi học mới nhất (buổi gần nhất với hôm nay hoặc trong tương lai)
  const latestSessionIndex = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    
    // Tìm buổi đầu tiên >= hôm nay
    const futureIndex = classSlots.findIndex(s => {
      const sessionDate = new Date(s.date || s.startTime);
      sessionDate.setHours(0, 0, 0, 0);
      return sessionDate >= now;
    });
    
    // Nếu có buổi trong tương lai, trả về buổi đó
    if (futureIndex !== -1) return futureIndex;
    
    // Nếu không, trả về buổi cuối cùng (buổi gần nhất trong quá khứ)
    return classSlots.length - 1;
  }, [classSlots]);

  useEffect(() => {
    setActiveSlot(slot);
  }, [slot]);

  const category = useMemo(
    () => getCourseCategory(slot.courseLineName, slot.courseName, slot.className),
    [slot.courseLineName, slot.courseName, slot.className]
  );
  const colors = useMemo(() => getCategoryColors(category), [category]);
  const statusStyle = useMemo(() => getStatusStyle(slot.status), [slot.status]);

  // Hàm xử lý khi bấm nút AI
  const handleAIAnalysis = async () => {
    const sessionNumber = latestSessionIndex + 1;
    
    // Tạo URL với query params để tìm giáo trình
    const params = new URLSearchParams({
      course: slot.courseName || '',
      session: `buoi${sessionNumber}`,
      class: slot.classId || '',
      className: slot.className || '',
      analyze: 'true', // Flag để trigger AI analysis
    });
    
    router.push(`/user/giao-trinh-chuyen-mon?${params.toString()}`);
  };

  return (
    <div className="relative space-y-3.5 sm:space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-gray-200 bg-gray-50/90 p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-gray-900 break-words min-w-0">
            {slot.className}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] sm:text-xs font-semibold"
              style={{ backgroundColor: statusStyle.bg, color: statusStyle.color }}
            >
              {statusStyle.label}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-0.5 text-[11px] sm:text-xs font-semibold text-gray-800">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: colors.accent }}
              />
              {category}
            </span>
          </div>
        </div>
        <div className="mt-2.5 sm:mt-3.5 grid grid-cols-2 lg:grid-cols-3 gap-x-3 gap-y-2 text-xs sm:text-sm text-gray-600">
          <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 sm:gap-2 min-w-0">
            <CalendarDays className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-gray-400" />
            <span className="truncate capitalize">
              {new Date(activeSlot.date).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' })}
            </span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-gray-400" />
            <span className="truncate">{fmtTime(activeSlot.startTime)} - {fmtTime(activeSlot.endTime)}</span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-gray-400" />
            <span className="truncate">{slot.centreName}</span>
          </div>
          <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 sm:gap-2 min-w-0">
            <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-gray-400" />
            <span className="truncate">{slot.courseName}</span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-gray-400" />
            <span className="truncate">{slot.students?.length || 0} học viên</span>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-3.5 sm:mb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs sm:text-sm font-semibold text-gray-900">Danh sách buổi học</h3>
            <span className="text-xs font-medium text-gray-500">{classSlots.length} buổi</span>
          </div>
          <div className="-mx-0.5 flex gap-2 overflow-x-auto px-0.5 pb-2 snap-x snap-mandatory">
            {classSlots.map((sessionSlot, index) => {
              const isActive = sessionSlot.id === activeSlot.id;
              const isLatest = index === latestSessionIndex;
              const attendanceCount = sessionSlot.studentAttendance?.length || 0;
              return (
                <div key={sessionSlot.id} className="w-[128px] sm:w-[138px] shrink-0 snap-start flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveSlot(sessionSlot)}
                    className={`w-full rounded-xl border-2 px-2.5 py-2 sm:px-3 text-left transition ${
                      isActive
                        ? 'border-blue-500 bg-blue-50 text-blue-800 shadow-sm'
                        : isLatest
                        ? 'border-green-500 bg-white text-gray-700 shadow-sm'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold">Buổi {index + 1}</span>
                      <span className="text-[11px] font-medium text-current opacity-75">
                        {new Date(sessionSlot.date || sessionSlot.startTime).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-current opacity-75 truncate">
                      {fmtTime(sessionSlot.startTime)} - {fmtTime(sessionSlot.endTime)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-current opacity-70 truncate">
                      {attendanceCount}/{sessionSlot.students?.length || 0} điểm danh
                    </div>
                  </button>
                  {isLatest && (
                    <Button
                      size="xs"
                      variant="default"
                      className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white shadow-sm"
                      onClick={handleAIAnalysis}
                    >
                      <Sparkles className="w-3 h-3" />
                      Phân tích AI
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <StudentInsightsPanel
          students={activeSlot.students}
          studentAttendance={activeSlot.studentAttendance || []}
          summary={activeSlot.summary}
          homework={activeSlot.homework}
          teacherNames={activeSlot.teacherNames || []}
        />
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function TabLichLopHoc() {
  const [weekMonday, setWeekMonday] = useQueryDate('week', () => getWeekMonday(new Date()));
  const [slots, setSlots] = useState<ClassSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noLmsToken, setNoLmsToken] = useState(false);
  const [selectedClass, setSelectedClass] = useState<ClassSlot | null>(null);
  const [mobileDayKey, setMobileDayKey] = useState<string>('all');

  // Fetch khi tuần thay đổi — dùng from/to để cover đúng 7 ngày của tuần
  // (tránh mất dữ liệu khi tuần span qua ranh giới 2 tháng)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setNoLmsToken(false);

    const weekEnd = new Date(weekMonday);
    weekEnd.setDate(weekMonday.getDate() + 6);

    const fromParam = formatDateKey(weekMonday);
    const toParam   = formatDateKey(weekEnd);

    fetch(`/api/user/lich-lop-hoc?from=${fromParam}&to=${toParam}`)
      .then(r => r.json())
      .then(json => {
        if (cancelled) return;
        if (json.noLmsToken) { setNoLmsToken(true); setSlots([]); return; }
        if (!json.success) { setErrorMsg(json.message || 'Không thể tải lịch lớp học.'); setSlots([]); return; }

        // Normalize dữ liệu từ API
        const fixed: ClassSlot[] = (json.slots || []).map((s: any) => ({
          ...s,
          courseLineName: s.courseLineName || '',
          date: toLocalDateKey(s.date || s.startTime),
          students: (s.students || []).slice().sort((a: any, b: any) =>
            String(a.fullName || '').localeCompare(String(b.fullName || '')),
          ),
        }));

        setSlots(fixed);
      })
      .catch(() => { if (!cancelled) setErrorMsg('Lỗi kết nối. Vui lòng thử lại.'); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [weekMonday]);

  const weekDates = useMemo(() => getWeekDates(weekMonday), [weekMonday]);
  const timeRanges = useMemo(() => {
    return Array.from(new Set(slots.map(getTimeRangeKey)))
      .filter(range => range !== ' - ')
      .sort((a, b) => getTimeRangeSortValue(a) - getTimeRangeSortValue(b));
  }, [slots]);

  const slotsByDateTime = useMemo(() => {
    return slots.reduce((acc, slot) => {
      const timeRange = getTimeRangeKey(slot);
      acc[slot.date] = acc[slot.date] || {};
      acc[slot.date][timeRange] = acc[slot.date][timeRange] || [];
      acc[slot.date][timeRange].push(slot);
      return acc;
    }, {} as Record<string, Record<string, ClassSlot[]>>);
  }, [slots]);

  const slotsByDate = useMemo(() => {
    const map: Record<string, ClassSlot[]> = {};
    slots.forEach(slot => {
      (map[slot.date] = map[slot.date] || []).push(slot);
    });
    Object.keys(map).forEach(key => {
      map[key].sort((a, b) => getTimeRangeSortValue(getTimeRangeKey(a)) - getTimeRangeSortValue(getTimeRangeKey(b)));
    });
    return map;
  }, [slots]);

  // Reset mobile day selector when week changes
  useEffect(() => {
    const todayKey = formatDateKey(new Date());
    const inWeek = weekDates.some(d => formatDateKey(d) === todayKey);
    if (inWeek && (slotsByDate[todayKey]?.length || 0) > 0) {
      setMobileDayKey(todayKey);
    } else {
      setMobileDayKey('all');
    }
  }, [weekMonday, weekDates, slotsByDate]);

  const stepWeek = (direction: -1 | 1) => {
    setWeekMonday(prev => {
      const next = new Date(prev);
      setSelectedClass(null); // Đóng modal khi chuyển tuần
      next.setDate(prev.getDate() + 7 * direction);
      return next;
    });
  };

  const goToday = () => {
    setSelectedClass(null); // Đóng modal
    setWeekMonday(getWeekMonday(new Date()));
  };

  const weekEndDate = useMemo(() => {
    const d = new Date(weekMonday);
    d.setDate(weekMonday.getDate() + 6);
    return d;
  }, [weekMonday]);

  const mobileDisplayDates = useMemo(() => {
    if (mobileDayKey === 'all') {
      return weekDates.filter(d => (slotsByDate[formatDateKey(d)]?.length || 0) > 0);
    }
    return weekDates.filter(d => formatDateKey(d) === mobileDayKey);
  }, [mobileDayKey, weekDates, slotsByDate]);

  return (
    <>
      {/* Week navigator & legend */}
      <div className="mb-4 rounded-xl border border-gray-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-gray-900">
                Tuần {weekMonday.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })} – {weekEndDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </h3>
              {!loading && slots.length > 0 && (
                <span className="inline-flex items-center rounded-full bg-[#a1001f]/10 px-2.5 py-0.5 text-xs font-semibold text-[#a1001f]">
                  {slots.length} buổi học
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-gray-500">
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#047857]" />Coding</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#1e40af]" />Robotics</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#b45309]" />Art</span>
            </div>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2">
            <button type="button" onClick={() => stepWeek(-1)} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tuần trước"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={goToday} className="flex-1 sm:flex-none px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition">Hôm nay</button>
            <button type="button" onClick={() => stepWeek(1)} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition" aria-label="Tuần sau"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {/* Calendar container */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 h-64">
            <div className="w-8 h-8 border-2 border-[#a1001f] border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs text-gray-500">Đang tải lịch lớp học...</p>
          </div>
        ) : (
          noLmsToken ? (
            <div className="p-8 text-center text-gray-600 bg-gray-50/60">
              <CalendarDays className="w-10 h-10 mx-auto text-gray-400" />
              <h4 className="mt-3 font-semibold text-gray-800">Chưa kết nối LMS</h4>
              <p className="mt-1 text-sm text-gray-500">Vui lòng đăng nhập bằng tài khoản LMS để xem lịch lớp học.</p>
            </div>
          ) :
          errorMsg ? (
            <div className="p-6 text-center text-red-600 bg-red-50">{errorMsg}</div>
          ) : slots.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <CalendarDays className="w-10 h-10 mx-auto text-gray-300" />
              <p className="mt-3 text-sm font-medium text-gray-700">Không có lớp học nào trong tuần này</p>
              <p className="mt-1 text-xs text-gray-400">Thử chuyển sang tuần trước hoặc tuần sau để kiểm tra lịch dạy.</p>
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Agenda View (< lg) */}
              <div className="lg:hidden">
                <div className="border-b border-gray-200 bg-gray-50/80 p-2.5">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
                    <button
                      type="button"
                      onClick={() => setMobileDayKey('all')}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        mobileDayKey === 'all'
                          ? 'bg-[#a1001f] text-white shadow-xs'
                          : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      Cả tuần ({slots.length})
                    </button>
                    {weekDates.map((date) => {
                      const key = formatDateKey(date);
                      const count = slotsByDate[key]?.length || 0;
                      const isToday = formatDateKey(new Date()) === key;
                      const isSelected = mobileDayKey === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setMobileDayKey(key)}
                          className={`shrink-0 flex flex-col items-center rounded-lg px-2.5 py-1.5 min-w-[52px] transition ${
                            isSelected
                              ? 'bg-[#a1001f] text-white shadow-xs'
                              : isToday
                              ? 'bg-red-50 border border-[#a1001f]/30 text-[#a1001f]'
                              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          <span className="text-[10px] font-semibold opacity-80">{DAYS_OF_WEEK[date.getDay()]}</span>
                          <span className="text-xs font-bold">{String(date.getDate()).padStart(2, '0')}</span>
                          <span className={`mt-0.5 h-1.5 w-1.5 rounded-full ${count > 0 ? (isSelected ? 'bg-white' : 'bg-emerald-500') : 'bg-transparent'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="divide-y divide-gray-100">
                  {mobileDisplayDates.length === 0 ? (
                    <div className="py-10 px-4 text-center text-sm text-gray-500">
                      Không có lớp học nào trong ngày đã chọn.
                    </div>
                  ) : (
                    mobileDisplayDates.map((date) => {
                      const dateKey = formatDateKey(date);
                      const daySlots = slotsByDate[dateKey] || [];
                      const isToday = formatDateKey(new Date()) === dateKey;
                      return (
                        <div key={dateKey} className="p-3.5 sm:p-4">
                          <div className="mb-2.5 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold ${isToday ? 'bg-[#a1001f] text-white' : 'bg-gray-100 text-gray-700'}`}>
                                {DAYS_OF_WEEK[date.getDay()]}
                              </span>
                              <div>
                                <p className="text-sm font-bold text-gray-900 capitalize">
                                  {date.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })}
                                </p>
                              </div>
                            </div>
                            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600">
                              {daySlots.length} lớp
                            </span>
                          </div>
                          <div className="space-y-2">
                            {daySlots.map((slot) => (
                              <ClassCard
                                key={slot.id}
                                slot={slot}
                                onClick={() => setSelectedClass(slot)}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Desktop Timetable Grid (lg+) */}
              <div className="hidden lg:block overflow-x-auto">
                <div className="min-w-[1040px] grid grid-cols-[112px_repeat(7,minmax(130px,1fr))] gap-px bg-gray-200">
                  <div className="sticky left-0 z-10 bg-gray-50 px-3 py-3 text-sm font-semibold text-gray-700">
                    Khung giờ
                  </div>
                  {weekDates.map((date) => {
                    const isToday = formatDateKey(new Date()) === formatDateKey(date);
                    return (
                      <div key={formatDateKey(date)} className={`px-3 py-3 text-center ${isToday ? 'bg-red-50/70' : 'bg-gray-50'}`}>
                        <p className={`text-xs font-medium ${isToday ? 'text-[#a1001f]' : 'text-gray-500'}`}>{DAYS_OF_WEEK[date.getDay()]}</p>
                        <p className={`mt-1 text-sm font-bold ${isToday ? 'text-[#a1001f]' : 'text-gray-900'}`}>
                          {date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}
                        </p>
                      </div>
                    );
                  })}

                  {timeRanges.map((timeRange) => (
                    <Fragment key={timeRange}>
                      <div className="sticky left-0 z-10 bg-gray-50 px-3 py-4 border-r border-gray-200">
                        <div className="text-sm font-semibold text-gray-900">{timeRange}</div>
                        <div className="mt-1 text-[11px] uppercase tracking-wide text-gray-400">
                          {getTimeRangeLabel(timeRange)}
                        </div>
                      </div>

                      {weekDates.map((date) => {
                        const dateKey = formatDateKey(date);
                        const cellSlots = slotsByDateTime[dateKey]?.[timeRange] || [];
                        const groupedByCentre = cellSlots.reduce((acc, slot) => {
                          const key = slot.centreName || 'Không rõ cơ sở';
                          (acc[key] = acc[key] || []).push(slot);
                          return acc;
                        }, {} as Record<string, ClassSlot[]>);

                        return (
                          <div key={`${dateKey}-${timeRange}`} className="bg-white min-h-[124px] p-2">
                            {cellSlots.length === 0 ? (
                              <div className="h-full min-h-[96px] flex items-center justify-center text-xs text-gray-300">—</div>
                            ) : (
                              <div className="space-y-2">
                                {Object.entries(groupedByCentre).map(([centreName, centreSlots]) => (
                                  <div key={centreName} className="rounded-lg border border-gray-200 bg-gray-50/80 p-2">
                                    <div className="mb-2 flex items-center justify-between gap-2 border-b border-gray-200 pb-1">
                                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500 truncate">
                                        {centreName}
                                      </span>
                                      <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">
                                        {centreSlots.length}
                                      </span>
                                    </div>
                                    <div className="space-y-1.5">
                                      {centreSlots.map(slot => (
                                        <ClassCard
                                          key={slot.id}
                                          slot={slot}
                                          onClick={() => setSelectedClass(slot)}
                                        />
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </Fragment>
                  ))}
                </div>
              </div>
            </>
          )
        )}
      </div>

      {/* Modal chi tiết lớp học & insights học viên */}
      {selectedClass && (
        <Modal
          size="7xl"
          open={!!selectedClass}
          onClose={() => setSelectedClass(null)}
          title="Chi tiết lớp học"
        >
          <ClassDetailPanel
            slot={selectedClass}
            fromDate={formatDateKey(weekMonday)}
            toDate={formatDateKey(weekEndDate)}
          />
        </Modal>
      )}
    </>
  );
}
