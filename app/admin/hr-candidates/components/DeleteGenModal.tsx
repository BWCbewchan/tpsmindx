'use client';

import { useState } from 'react';
import { AlertTriangle, Calendar, Loader2, ShieldAlert, Trash2, Users } from 'lucide-react';
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal';
import { toast } from '@/lib/app-toast';
import { authHeaders } from '@/lib/auth-headers';
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils';
import { GenEntry } from '../types';

interface DeleteGenModalProps {
  gen: GenEntry | null;
  token: string | null;
  onClose: () => void;
  onDeleted: (deletedGen: GenEntry) => void;
  onBlockedRefresh?: () => void;
}

export default function DeleteGenModal({
  gen,
  token,
  onClose,
  onDeleted,
  onBlockedRefresh,
}: DeleteGenModalProps) {
  const [deleting, setDeleting] = useState(false);

  if (!gen) return null;

  const displayLabel = formatGenDisplayLabel(gen.genCode);
  const candidateCount = gen.totalCandidates ?? gen.count ?? 0;
  const sessionCount = gen.totalSessions ?? gen.trainingProgress?.sessionCount ?? 0;
  const isBlocked = candidateCount > 0 || sessionCount > 0;

  const handleConfirmDelete = async () => {
    if (!gen.id || isBlocked) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/hr/gens?id=${gen.id}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          onBlockedRefresh?.();
        }
        throw new Error(data.error || `Không thể xóa ${displayLabel}.`);
      }

      toast.success(`Đã xóa ${displayLabel}.`);
      onDeleted(gen);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi không xác định');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal open={Boolean(gen)} onClose={() => { if (!deleting) onClose(); }} size="md">
      <ModalHeader>
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isBlocked ? 'bg-amber-50 text-amber-600' : 'bg-red-50 text-red-600'
            }`}
          >
            {isBlocked ? <ShieldAlert className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
          </span>
          <ModalTitle>{isBlocked ? `Không thể xóa ${displayLabel}` : `Xác nhận xóa ${displayLabel}`}</ModalTitle>
        </div>
        <ModalClose onClick={() => { if (!deleting) onClose(); }} />
      </ModalHeader>

      <ModalBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              <Users className="h-3.5 w-3.5 text-gray-400" />
              Ứng viên đang gắn
            </div>
            <p className={`mt-1.5 text-xl font-black ${candidateCount > 0 ? 'text-red-600' : 'text-gray-900'}`}>
              {candidateCount}
            </p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              <Calendar className="h-3.5 w-3.5 text-gray-400" />
              Buổi lịch training
            </div>
            <p className={`mt-1.5 text-xl font-black ${sessionCount > 0 ? 'text-amber-600' : 'text-gray-900'}`}>
              {sessionCount}
            </p>
          </div>
        </div>

        {isBlocked ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <p className="font-bold">Chưa thể xóa trực tiếp</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              <strong>{displayLabel}</strong> hiện đang có dữ liệu liên kết (
              {candidateCount > 0 ? `${candidateCount} ứng viên` : ''}
              {candidateCount > 0 && sessionCount > 0 ? ' và ' : ''}
              {sessionCount > 0 ? `${sessionCount} buổi lịch training` : ''}
              ). Vui lòng chuyển toàn bộ ứng viên sang GEN/Tỉnh khác hoặc gỡ lịch training trước khi xóa.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-red-100 bg-red-50/50 p-3.5 text-sm text-gray-700">
            <p>
              Bạn có chắc chắn muốn xóa <strong className="text-gray-900">{displayLabel}</strong> khỏi danh sách GEN/Tỉnh không?
            </p>
            <p className="mt-1.5 text-xs text-gray-500">
              {displayLabel} hiện chưa có ứng viên và chưa có lịch training nên có thể xóa an toàn.
            </p>
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          onClick={onClose}
          disabled={deleting}
          className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
        >
          {isBlocked ? 'Đóng' : 'Hủy'}
        </button>
        {!isBlocked && (
          <button
            type="button"
            onClick={handleConfirmDelete}
            disabled={deleting || !gen.id}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-60"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Xác nhận xóa
          </button>
        )}
      </ModalFooter>
    </Modal>
  );
}
