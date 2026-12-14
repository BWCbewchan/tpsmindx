import { HrSummary } from '../types';

interface HrCandidateStatsProps {
  summary: HrSummary;
  statusFilter: string;
  onFilterChange: (status: string) => void;
}

export default function HrCandidateStats({ summary, statusFilter, onFilterChange }: HrCandidateStatsProps) {
  const assignedPercent = summary.total > 0 ? Math.round((summary.assigned / summary.total) * 100) : 0;

  return (
    <section className="space-y-4">
      {/* Progress bar */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Tổng quan phân GEN</p>
            <p className="mt-1 text-lg font-extrabold text-gray-900">Tiến độ xếp GEN cho ứng viên</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Đã xếp GEN</p>
            <p className="mt-1 text-xl font-black text-emerald-700">{assignedPercent}%</p>
          </div>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all" style={{ width: `${assignedPercent}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <button
            type="button"
            onClick={() => onFilterChange(statusFilter === 'unassigned' ? 'all' : 'unassigned')}
            className={`rounded-lg border px-3 py-2 text-left transition-all ${
              statusFilter === 'unassigned'
                ? 'border-red-300 bg-red-50/70 ring-1 ring-red-200'
                : 'border-gray-200 bg-white hover:border-red-200'
            }`}
          >
            <p className="font-semibold text-gray-500">Chưa có GEN</p>
            <p className="mt-1 text-base font-extrabold text-red-700">{summary.unassigned}</p>
          </button>
          <button
            type="button"
            onClick={() => onFilterChange(statusFilter === 'assigned' ? 'all' : 'assigned')}
            className={`rounded-lg border px-3 py-2 text-left transition-all ${
              statusFilter === 'assigned'
                ? 'border-emerald-300 bg-emerald-50/70 ring-1 ring-emerald-200'
                : 'border-gray-200 bg-white hover:border-emerald-200'
            }`}
          >
            <p className="font-semibold text-gray-500">Đã có GEN</p>
            <p className="mt-1 text-base font-extrabold text-emerald-700">{summary.assigned}</p>
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('all')}
            className={`rounded-lg border px-3 py-2 text-left transition-all ${
              statusFilter === 'all'
                ? 'border-gray-400 bg-gray-50 ring-1 ring-gray-200'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <p className="font-semibold text-gray-500">Tổng ứng viên</p>
            <p className="mt-1 text-base font-extrabold text-gray-900">{summary.total}</p>
          </button>
        </div>
      </div>
    </section>
  );
}
