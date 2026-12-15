'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal';
import { toast } from '@/lib/app-toast';
import { authHeaders } from '@/lib/auth-headers';
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils';
import { HrCandidateRow } from '../types';

interface DeleteCandidateModalProps {
  candidate: HrCandidateRow | null;
  token: string | null;
  onClose: () => void;
  onDeleted: () => void;
}

export default function DeleteCandidateModal({
  candidate,
  token,
  onClose,
  onDeleted,
}: DeleteCandidateModalProps) {
  const [deleting, setDeleting] = useState(false);

  if (!candidate) return null;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/hr/candidates?candidateId=${candidate.id}&mode=delete`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Không thể xóa ứng viên.');
      }

      toast.success(`Đã xóa ứng viên ${candidate.full_name || ''}.`);
      onDeleted();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi không xác định');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal open={Boolean(candidate)} onClose={() => { if (!deleting) onClose(); }} size="md">
      <ModalHeader>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <ModalTitle>Xác nhận xóa ứng viên</ModalTitle>
        </div>
        <ModalClose onClick={() => { if (!deleting) onClose(); }} />
      </ModalHeader>

      <ModalBody className="space-y-3">
        <p className="text-sm text-gray-600">
          Bạn có chắc chắn muốn xóa ứng viên này khỏi danh sách quản lý? Tài khoản cổng ứng viên (nếu có) cũng sẽ bị vô hiệu hóa.
        </p>

        <div className="rounded-xl border border-red-100 bg-red-50/50 p-3.5 text-sm">
          <p className="font-bold text-gray-900">{candidate.full_name || 'Chưa có tên'}</p>
          <div className="mt-1.5 space-y-1 text-xs text-gray-600">
            <p>
              <span className="font-semibold text-gray-500">Mã UV:</span>{' '}
              <span className="font-bold text-[#a1001f]">{candidate.candidate_code || 'Chưa có'}</span>
            </p>
            <p>
              <span className="font-semibold text-gray-500">Email:</span> {candidate.email || 'Không có'}
            </p>
            <p>
              <span className="font-semibold text-gray-500">GEN hiện tại:</span>{' '}
              <span className="font-semibold text-gray-800">
                {candidate.gen_name ? formatGenDisplayLabel(candidate.gen_name) : 'Chưa xếp GEN'}
              </span>
            </p>
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          onClick={onClose}
          disabled={deleting}
          className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={handleConfirmDelete}
          disabled={deleting}
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-60"
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          Xác nhận xóa
        </button>
      </ModalFooter>
    </Modal>
  );
}
