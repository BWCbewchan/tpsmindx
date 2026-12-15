'use client';

import DOMPurify from 'isomorphic-dompurify';
import { BookOpen, CheckCircle2, ClipboardList, MessageSquareText, UserRound, XCircle } from 'lucide-react';

interface StudentAttendanceRow {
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
}

interface StudentInfo {
  id: string;
  fullName: string;
}

interface StudentInsightsPanelProps {
  students: StudentInfo[];
  studentAttendance?: StudentAttendanceRow[];
  summary?: string;
  homework?: string;
  teacherNames?: string[];
}

function statusMeta(status?: string) {
  const value = String(status || '').toUpperCase();
  if (['PRESENT', 'ATTENDED', 'DONE'].includes(value)) {
    return {
      label: 'Có mặt',
      icon: CheckCircle2,
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (value.includes('ABSENT')) {
    return {
      label: value.includes('NOTICE') ? 'Vắng có phép' : 'Vắng',
      icon: XCircle,
      className: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }
  return {
    label: status || 'Chưa điểm danh',
    icon: ClipboardList,
    className: 'bg-slate-50 text-slate-600 border-slate-200',
  };
}

function getCommentText(attendance?: StudentAttendanceRow): string {
  const direct = String(attendance?.comment || '').trim();
  if (direct) return direct;

  const areas = attendance?.commentByAreas || [];
  return areas
    .map(area => String(area.content || '').trim())
    .filter(Boolean)
    .join('\n');
}

function stripHtml(html?: string): string {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHtml(html?: string): string {
  return DOMPurify.sanitize(String(html || ''), {
    ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'span', 'div'],
    ALLOWED_ATTR: ['style'],
  });
}

export default function StudentInsightsPanel({
  students,
  studentAttendance = [],
  summary,
  homework,
  teacherNames = [],
}: StudentInsightsPanelProps) {
  const attendanceByStudent = new Map(
    studentAttendance
      .filter(row => row.student?.id)
      .map(row => [row.student!.id, row] as const),
  );

  const rows = students.map(student => {
    const attendance = attendanceByStudent.get(student.id);
    return {
      student,
      attendance,
      comment: getCommentText(attendance),
      status: statusMeta(attendance?.status),
    };
  });

  const commentedCount = rows.filter(row => row.comment).length;
  const absentCount = rows.filter(row => String(row.attendance?.status || '').toUpperCase().includes('ABSENT')).length;
  const summaryText = stripHtml(summary);
  const homeworkText = stripHtml(homework);

  return (
    <div className="space-y-3.5 sm:space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3">
          <div className="text-[11px] sm:text-xs text-slate-500">Học viên</div>
          <div className="mt-0.5 sm:mt-1 text-lg sm:text-xl font-bold text-slate-900">{students.length}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 sm:p-3">
          <div className="text-[11px] sm:text-xs text-emerald-700">Có nhận xét</div>
          <div className="mt-0.5 sm:mt-1 text-lg sm:text-xl font-bold text-emerald-800">{commentedCount}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 sm:p-3">
          <div className="text-[11px] sm:text-xs text-rose-700">Vắng</div>
          <div className="mt-0.5 sm:mt-1 text-lg sm:text-xl font-bold text-rose-800">{absentCount}</div>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-2.5 sm:p-3">
          <div className="text-[11px] sm:text-xs text-blue-700">Giáo viên</div>
          <div className="mt-0.5 sm:mt-1 text-xs sm:text-sm font-semibold text-blue-800 line-clamp-2 break-words">
            {teacherNames.length ? teacherNames.join(', ') : '—'}
          </div>
        </div>
      </div>

      {(summaryText || homeworkText) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900 mb-1.5 sm:mb-2">
              <BookOpen className="w-4 h-4 shrink-0 text-blue-600" />
              Nội dung buổi học
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed break-words">{summaryText || 'Chưa có nội dung'}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900 mb-1.5 sm:mb-2">
              <ClipboardList className="w-4 h-4 shrink-0 text-amber-600" />
              Bài tập về nhà
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed break-words">{homeworkText || 'Chưa có bài tập'}</p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900">
            <MessageSquareText className="w-4 h-4 shrink-0 text-blue-600" />
            Nhận xét học viên trong buổi
          </div>
          <div className="text-xs text-slate-500">{rows.length} học viên</div>
        </div>

        {rows.length === 0 ? (
          <div className="p-6 sm:p-8 text-center text-xs sm:text-sm text-slate-500">Chưa có danh sách học viên</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rows.map(({ student, attendance, comment, status }) => {
              const StatusIcon = status.icon;
              return (
                <div key={student.id} className="p-3 sm:p-4 hover:bg-slate-50 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-start gap-2.5 sm:gap-3">
                    <div className="flex items-start justify-between gap-2 lg:contents">
                      <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 lg:w-64 lg:shrink-0">
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                          <UserRound className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs sm:text-sm text-slate-900 truncate">
                            {attendance?.student?.fullName || student.fullName || 'Học viên'}
                          </div>
                          <div className="text-[11px] sm:text-xs text-slate-500 truncate">ID: {student.id}</div>
                        </div>
                      </div>

                      <div className="shrink-0 lg:w-36">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full border text-[11px] sm:text-xs font-semibold ${status.className}`}>
                          <StatusIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          {status.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      {comment ? (
                        <div
                          className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words [&_p]:mb-2 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1 [&_strong]:font-semibold [&_b]:font-semibold"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(comment) }}
                        />
                      ) : (
                        <p className="text-xs sm:text-sm text-slate-400 italic">Chưa có nhận xét cho học viên này</p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
