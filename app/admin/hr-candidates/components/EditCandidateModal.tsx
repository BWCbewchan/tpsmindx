'use client';

import { useEffect, useMemo, useState } from 'react';
import { Layers, Loader2, MapPin } from 'lucide-react';
import { Modal, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/modal';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { toast } from '@/lib/app-toast';
import { authHeaders } from '@/lib/auth-headers';
import { formatGenDisplayLabel } from '@/lib/hr-gen-utils';
import { REGION_CODES, REGION_LABELS } from '../constants';
import { GenCatalogItem, HrCandidateRow } from '../types';

interface EditCandidateModalProps {
  candidate: HrCandidateRow | null;
  genCatalog: GenCatalogItem[];
  token: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditCandidateModal({
  candidate,
  genCatalog,
  token,
  onClose,
  onSaved,
}: EditCandidateModalProps) {
  const [selectedGenId, setSelectedGenId] = useState<string>('');
  const [regionCode, setRegionCode] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!candidate) return;
    setSelectedGenId(candidate.gen_id ? String(candidate.gen_id) : '');
    setRegionCode(candidate.region_code || '2');
  }, [candidate]);

  const genOptions = useMemo<SearchableSelectOption[]>(() => {
    const sorted = [...genCatalog].sort((a, b) =>
      formatGenDisplayLabel(b.gen_name).localeCompare(formatGenDisplayLabel(a.gen_name), 'vi', {
        numeric: true,
      }),
    );

    const labelCounts = new Map<string, number>();
    for (const item of sorted) {
      const label = formatGenDisplayLabel(item.gen_name);
      labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    }

    return [
      {
        value: '',
        label: '-- Chưa xếp GEN --',
        searchText: 'chua xep gen bo gan',
      },
      ...sorted.map((item) => {
        const displayLabel = formatGenDisplayLabel(item.gen_name);
        const hasDuplicateLabel = (labelCounts.get(displayLabel) ?? 0) > 1;
        return {
          value: String(item.id),
          label: displayLabel,
          subtext: hasDuplicateLabel ? `Mã gốc: ${item.gen_name}` : undefined,
          searchText: `${displayLabel} ${item.gen_name}`,
        };
      }),
    ];
  }, [genCatalog]);

  const regionOptions = useMemo<SearchableSelectOption[]>(() => {
    return REGION_CODES.map((code) => {
      const label = `KV ${code} - ${REGION_LABELS[code]}`;
      return {
        value: code,
        label,
        searchText: `${label} ${code} ${REGION_LABELS[code]}`,
      };
    });
  }, []);

  if (!candidate) return null;

  const currentGenIdStr = candidate.gen_id ? String(candidate.gen_id) : '';
  const hasChanges = selectedGenId !== currentGenIdStr || regionCode !== (candidate.region_code || '');

  const handleSave = async () => {
    if (!regionCode) {
      toast.error('Vui lòng chọn khu vực cho ứng viên.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/hr/candidates', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify({
          candidateId: candidate.id,
          genId: selectedGenId ? Number(selectedGenId) : null,
          regionCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật thông tin ứng viên.');
      }

      toast.success(`Đã cập nhật GEN và khu vực cho ${candidate.full_name || 'ứng viên'}.`);
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi không xác định');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(candidate)} onClose={() => { if (!saving) onClose(); }} size="md">
      <ModalHeader>
        <div>
          <ModalTitle>Sửa thông tin ứng viên</ModalTitle>
          <p className="mt-0.5 text-xs text-gray-500">Chỉ cập nhật GEN/Tỉnh và khu vực của ứng viên.</p>
        </div>
        <ModalClose onClick={() => { if (!saving) onClose(); }} />
      </ModalHeader>

      <ModalBody className="space-y-4">
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3.5">
          <p className="text-sm font-bold text-gray-900">{candidate.full_name || 'Chưa có tên'}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
            {candidate.candidate_code && (
              <span className="font-bold text-[#a1001f]">Mã UV: {candidate.candidate_code}</span>
            )}
            {candidate.email && <span className="truncate">{candidate.email}</span>}
          </div>
        </div>

        <div className="space-y-3.5">
          <div>
            <label
              htmlFor="edit-candidate-gen"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600"
            >
              <Layers className="h-3.5 w-3.5 text-gray-400" />
              GEN / Tỉnh
            </label>
            <SearchableSelect
              id="edit-candidate-gen"
              value={selectedGenId}
              options={genOptions}
              placeholder="-- Chọn GEN / Tỉnh --"
              searchPlaceholder="Tìm GEN hoặc Tỉnh (VD: GEN 235, Tỉnh 22)..."
              disabled={saving}
              onChange={setSelectedGenId}
              ariaLabel="Chọn GEN hoặc Tỉnh"
            />
          </div>

          <div>
            <label
              htmlFor="edit-candidate-region"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600"
            >
              <MapPin className="h-3.5 w-3.5 text-gray-400" />
              Khu vực
            </label>
            <SearchableSelect
              id="edit-candidate-region"
              value={regionCode}
              options={regionOptions}
              placeholder="-- Chọn khu vực --"
              searchPlaceholder="Tìm khu vực (VD: KV 1, Hồ Chí Minh, Hà Nội)..."
              disabled={saving}
              onChange={setRegionCode}
              ariaLabel="Chọn khu vực"
            />
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !hasChanges}
          className="inline-flex items-center gap-2 rounded-xl bg-[#a1001f] px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-[#880019] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Lưu thay đổi
        </button>
      </ModalFooter>
    </Modal>
  );
}
