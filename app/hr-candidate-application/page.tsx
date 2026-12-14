'use client';

import type { FormEvent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
  MapPin,
  Phone,
  UserRound,
} from 'lucide-react';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';

const REGION_OPTIONS = [
  { value: '1', label: 'Hồ Chí Minh' },
  { value: '2', label: 'Hà Nội' },
  { value: '3', label: 'Tỉnh Nam' },
  { value: '4', label: 'Tỉnh Bắc' },
  { value: '5', label: 'Tỉnh Trung' },
];

const WORK_BLOCK_OPTIONS = [
  'Coding',
  'Robotics',
  'Art',
  'Business',
  'Khác',
];

const GENDER_OPTIONS = ['Nam', 'Nữ', 'Khác'];

const HR_CONTACTS = [
  {
    region: 'Miền Nam',
    name: 'Lê Thị Thảo',
    phone: '(+84) 346 489 435',
    email: 'hr-teaching@mindx.edu.vn',
  },
  {
    region: 'Miền Bắc',
    name: 'Lê Thanh Thảo',
    phone: '(+84) 966 834 885',
    email: 'hr-teachingk12hn@mindx.edu.vn',
  },
];

type CenterOption = {
  id: string | number;
  shortCode?: string;
  name: string;
  address: string;
  mapUrl: string;
  mapQuery?: string;
  mapSource?: 'coordinates' | 'address' | 'name_fallback' | 'none';
  region: string;
  regionCode?: string;
};

type ApplicationFormState = {
  full_name: string;
  email: string;
  phone: string;
  region_code: string;
  desired_campus: string;
  work_block: string;
  birth_year: string;
  gender: string;
  current_address: string;
  facebook_url: string;
  teaching_experience: string;
  pedagogy_certificate_url: string;
  website: string;
};

const initialForm: ApplicationFormState = {
  full_name: '',
  email: '',
  phone: '',
  region_code: '',
  desired_campus: '',
  work_block: '',
  birth_year: '',
  gender: '',
  current_address: '',
  facebook_url: '',
  teaching_experience: '',
  pedagogy_certificate_url: '',
  website: '',
};

function FieldLabel({ children, required = false }: { children: ReactNode; required?: boolean }) {
  return (
    <label className="text-sm font-bold text-slate-800">
      {children}
      {required ? <span className="ml-1 text-[#a1001f]">*</span> : null}
    </label>
  );
}

function inputClassName(hasIcon = false) {
  return `h-11 w-full rounded-lg border border-slate-200 bg-white text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#a1001f] focus:ring-4 focus:ring-[#a1001f]/10 ${
    hasIcon ? 'pl-10 pr-3' : 'px-3'
  }`;
}

export default function HrCandidateApplicationPage() {
  const [form, setForm] = useState<ApplicationFormState>(initialForm);
  const [centers, setCenters] = useState<CenterOption[]>([]);
  const [centersLoading, setCentersLoading] = useState(true);
  const [coordsByKey, setCoordsByKey] = useState<Record<string, { lat: number; lng: number } | null>>({});
  const [mapRenderVersion, setMapRenderVersion] = useState(0);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/public/hr-candidate-application/centers', { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) throw new Error(data.error || 'Không thể tải danh sách cơ sở.');
        if (!cancelled) setCenters(Array.isArray(data.centers) ? data.centers : []);
      })
      .catch(() => {
        if (!cancelled) setCenters([]);
      })
      .finally(() => {
        if (!cancelled) setCentersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectedCenter = useMemo(
    () =>
      centers.find(
        (center) =>
          (center.address ? `${center.name} | ${center.address}` : center.name) === form.desired_campus ||
          `${center.name} | ${center.address || 'Chưa cập nhật địa chỉ'}` === form.desired_campus ||
          center.name === form.desired_campus,
      ) ?? null,
    [centers, form.desired_campus],
  );

  const regionSelectOptions = useMemo<SearchableSelectOption[]>(
    () => REGION_OPTIONS.map((region) => ({ value: region.value, label: region.label })),
    [],
  );

  const centerSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    const prioritized = [...centers].sort((a, b) => {
      if (form.region_code) {
        const matchA = a.regionCode === form.region_code ? 0 : 1;
        const matchB = b.regionCode === form.region_code ? 0 : 1;
        if (matchA !== matchB) return matchA - matchB;
      }
      return 0;
    });

    return prioritized.map((center) => {
      const address = center.address || 'Chưa cập nhật địa chỉ';
      const value = center.address ? `${center.name} | ${center.address}` : center.name;
      return {
        value,
        label: center.name,
        subtext: center.address ? center.address : center.region || address,
        searchText: `${center.name} ${center.shortCode || ''} ${center.address || ''} ${center.region || ''}`,
      };
    });
  }, [centers, form.region_code]);

  const workBlockSelectOptions = useMemo<SearchableSelectOption[]>(
    () => WORK_BLOCK_OPTIONS.map((option) => ({ value: option, label: option })),
    [],
  );

  const genderSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: 'Không chọn' },
      ...GENDER_OPTIONS.map((option) => ({ value: option, label: option })),
    ],
    [],
  );

  const currentCenterMapKey = useMemo(() => {
    if (!selectedCenter || selectedCenter.mapSource === 'none') return '';
    const query = selectedCenter.mapQuery?.trim() || `${selectedCenter.name}, Việt Nam`;
    const shortCode = selectedCenter.shortCode || '';
    return `${shortCode}::${query}`;
  }, [selectedCenter]);

  const isCurrentCenterResolved = Boolean(
    currentCenterMapKey && Object.prototype.hasOwnProperty.call(coordsByKey, currentCenterMapKey),
  );

  useEffect(() => {
    if (!selectedCenter || !currentCenterMapKey || isCurrentCenterResolved) return;

    const query = selectedCenter.mapQuery?.trim() || `${selectedCenter.name}, Việt Nam`;
    const shortCode = selectedCenter.shortCode || '';
    let cancelled = false;

    const params = new URLSearchParams({
      geocode: query,
      name: selectedCenter.name,
    });
    if (shortCode) params.set('shortCode', shortCode);

    fetch(`/api/public/hr-candidate-application/centers?${params.toString()}`, { cache: 'no-store' })
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        if (cancelled) return;
        const coords =
          typeof data.lat === 'number' && typeof data.lng === 'number'
            ? { lat: data.lat, lng: data.lng }
            : null;
        setCoordsByKey((prev) => ({ ...prev, [currentCenterMapKey]: coords }));
      })
      .catch(() => {
        if (!cancelled) {
          setCoordsByKey((prev) => ({ ...prev, [currentCenterMapKey]: null }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCenter, currentCenterMapKey, isCurrentCenterResolved]);

  const activeCoords = isCurrentCenterResolved ? coordsByKey[currentCenterMapKey] : null;

  const selectedCenterEmbedUrl = useMemo(() => {
    if (!selectedCenter || !currentCenterMapKey || !isCurrentCenterResolved) return '';
    if (activeCoords) {
      return `https://maps.google.com/maps?hl=vi&q=${activeCoords.lat},${activeCoords.lng}&z=16&output=embed`;
    }
    const query = selectedCenter.mapQuery?.trim() || `${selectedCenter.name}, Việt Nam`;
    if (!query) return '';
    return `https://maps.google.com/maps?hl=vi&q=${encodeURIComponent(query)}&z=16&output=embed`;
  }, [selectedCenter, currentCenterMapKey, isCurrentCenterResolved, activeCoords]);

  // Remount Google Maps embed when the container resizes or devicePixelRatio changes
  // (prevents Google Maps canvas from clipping to the previous viewport size/scale).
  useEffect(() => {
    if (!selectedCenterEmbedUrl) return;
    const container = mapContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    let lastWidth = Math.round(container.getBoundingClientRect().width);
    let lastDpr = window.devicePixelRatio || 1;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRemount = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setMapRenderVersion((v) => v + 1);
      }, 220);
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      const nextDpr = window.devicePixelRatio || 1;
      if (
        (lastWidth > 0 && Math.abs(nextWidth - lastWidth) > 16) ||
        Math.abs(nextDpr - lastDpr) > 0.05
      ) {
        lastWidth = nextWidth;
        lastDpr = nextDpr;
        scheduleRemount();
      }
    });

    observer.observe(container);

    const handleWindowChange = () => {
      const nextWidth = Math.round(container.getBoundingClientRect().width);
      const nextDpr = window.devicePixelRatio || 1;
      if (
        (lastWidth > 0 && Math.abs(nextWidth - lastWidth) > 16) ||
        Math.abs(nextDpr - lastDpr) > 0.05
      ) {
        lastWidth = nextWidth;
        lastDpr = nextDpr;
        scheduleRemount();
      }
    };

    window.addEventListener('orientationchange', handleWindowChange);
    window.addEventListener('resize', handleWindowChange);

    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', handleWindowChange);
      window.removeEventListener('resize', handleWindowChange);
      if (timer) clearTimeout(timer);
    };
  }, [selectedCenterEmbedUrl]);

  const hasTeachingExperience = form.teaching_experience.trim().length > 0;

  const updateField = (field: keyof ApplicationFormState, value: string) => {
    setError('');
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    if (!form.region_code) {
      setError('Vui lòng chọn khu vực.');
      return;
    }
    if (!form.desired_campus) {
      setError('Vui lòng chọn cơ sở mong muốn.');
      return;
    }
    if (!form.work_block) {
      setError('Vui lòng chọn khối / môn ứng tuyển.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/public/hr-candidate-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Không thể gửi thông tin lúc này.');
      }
      setSuccess(true);
      setForm(initialForm);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Không thể gửi thông tin lúc này.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#f7f9fc] text-slate-900">
      <main className="mx-auto grid min-h-screen w-full max-w-6xl grid-cols-1 gap-4 px-3 py-3 sm:gap-5 sm:px-5 sm:py-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <div className="flex items-center gap-3">
            <img src="/logo.svg" alt="MindX Technology School" className="h-9 w-auto shrink-0 sm:h-10" />
            <div className="min-w-0">
              <p className="text-sm font-black text-slate-950">MindX</p>
              <p className="truncate text-xs font-semibold text-slate-500">Teaching Portal System</p>
            </div>
          </div>

          <div className="mt-5 sm:mt-6 lg:mt-8">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#a1001f]">
              Đăng ký ứng viên
            </p>
            <h1 className="mt-2 text-2xl font-black leading-tight text-slate-950 sm:mt-3 sm:text-[26px] lg:text-3xl">
              Thông tin ứng viên sau phỏng vấn
            </h1>
            <p className="mt-2.5 text-sm leading-6 text-slate-600 sm:mt-3">
              Vui lòng điền đầy đủ thông tin để đội HR/TE sắp xếp GEN và lịch đào tạo đầu vào phù hợp.
            </p>
          </div>

          <div className="mt-5 space-y-2.5 sm:mt-6 lg:mt-8">
            <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
              Thông tin HR
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 lg:gap-3">
              {HR_CONTACTS.map((contact) => (
                <div key={contact.region} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-sm font-black text-slate-950">{contact.region}</p>
                  <div className="mt-2 space-y-1.5 text-xs font-semibold text-slate-600">
                    <p>HR: <span className="text-slate-900">{contact.name}</span></p>
                    <p>SĐT: <a className="text-[#a1001f] hover:underline" href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>{contact.phone}</a></p>
                    <p>Email: <a className="break-all text-[#a1001f] hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a></p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          {success ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center px-5 py-10 text-center sm:min-h-[560px] sm:px-6">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h2 className="mt-5 text-xl font-black text-slate-950 sm:text-2xl">Đã ghi nhận thông tin</h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
                Cảm ơn bạn. Đội ngũ MindX sẽ kiểm tra hồ sơ và liên hệ theo thông tin đã đăng ký.
              </p>
              <button
                type="button"
                onClick={() => setSuccess(false)}
                className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-[#a1001f] px-5 text-sm font-bold text-white transition hover:bg-[#870018]"
              >
                Gửi hồ sơ khác
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-4 sm:p-6 lg:p-8">
              <div className="flex flex-col gap-1.5 border-b border-slate-100 pb-4 sm:flex-row sm:items-end sm:justify-between sm:gap-2 sm:pb-5">
                <div className="min-w-0">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                    Candidate Intake
                  </p>
                  <h2 className="mt-1.5 text-xl font-black text-slate-950 sm:mt-2 sm:text-2xl">
                    Phiếu thông tin ứng viên
                  </h2>
                </div>
                <p className="shrink-0 text-xs font-bold text-slate-500">
                  <span className="text-[#a1001f]">*</span> Bắt buộc
                </p>
              </div>

              {error ? (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 sm:mt-5 sm:px-4 sm:py-3">
                  {error}
                </div>
              ) : null}

              <div className="mt-5 grid grid-cols-1 gap-4 sm:mt-6 sm:gap-5 md:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <FieldLabel required>Họ và tên</FieldLabel>
                  <div className="relative">
                    <UserRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      required
                      value={form.full_name}
                      onChange={(event) => updateField('full_name', event.target.value)}
                      className={inputClassName(true)}
                      placeholder="Nguyễn Văn A"
                    />
                  </div>
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel required>Email</FieldLabel>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      required
                      type="email"
                      value={form.email}
                      onChange={(event) => updateField('email', event.target.value)}
                      className={inputClassName(true)}
                      placeholder="email@example.com"
                    />
                  </div>
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel required>Số điện thoại</FieldLabel>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      required
                      value={form.phone}
                      onChange={(event) => updateField('phone', event.target.value)}
                      className={inputClassName(true)}
                      placeholder="09xxxxxxxx"
                    />
                  </div>
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel required>Khu vực</FieldLabel>
                  <SearchableSelect
                    value={form.region_code}
                    onChange={(val) => updateField('region_code', val)}
                    options={regionSelectOptions}
                    placeholder="Chọn khu vực"
                    searchPlaceholder="Tìm khu vực..."
                    buttonClassName="h-11 rounded-lg border-slate-200"
                    ariaLabel="Chọn khu vực"
                  />
                </div>

                <div className="min-w-0 space-y-2 md:col-span-2">
                  <FieldLabel required>Cơ sở mong muốn</FieldLabel>
                  <SearchableSelect
                    value={form.desired_campus}
                    onChange={(val) => updateField('desired_campus', val)}
                    options={centerSelectOptions}
                    disabled={centersLoading}
                    placeholder={centersLoading ? 'Đang tải danh sách cơ sở...' : 'Chọn cơ sở mong muốn'}
                    searchPlaceholder="Tìm tên cơ sở, đường, quận..."
                    emptyText="Không tìm thấy cơ sở phù hợp"
                    buttonClassName="h-11 rounded-lg border-slate-200"
                    ariaLabel="Chọn cơ sở mong muốn"
                  />
                  {selectedCenter ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                      <div className="flex flex-col gap-1 border-b border-slate-200/80 bg-white px-3 py-2.5 sm:px-3.5">
                        <p className="flex items-start gap-1.5 text-xs font-black text-slate-900">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a1001f]" />
                          <span className="break-words">{selectedCenter.name}</span>
                        </p>
                        {selectedCenter.address ? (
                          <p className="break-words text-xs font-medium leading-5 text-slate-500">
                            {selectedCenter.address}
                          </p>
                        ) : selectedCenter.mapSource === 'none' ? (
                          <p className="text-xs font-medium leading-5 text-slate-500">
                            Hình thức giảng dạy trực tuyến (Online) — không yêu cầu di chuyển đến cơ sở.
                          </p>
                        ) : null}
                      </div>

                      {selectedCenter.mapSource !== 'none' ? (
                        <div
                          ref={mapContainerRef}
                          className="relative h-60 w-full overflow-hidden bg-slate-100 sm:h-64 lg:h-72"
                        >
                          {!isCurrentCenterResolved ? (
                            <div className="flex h-full w-full items-center justify-center gap-2 px-4 text-xs font-semibold text-slate-500">
                              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#a1001f]" />
                              <span>Đang tải vị trí trên bản đồ...</span>
                            </div>
                          ) : selectedCenterEmbedUrl ? (
                            <iframe
                              key={`${selectedCenterEmbedUrl}::${mapRenderVersion}`}
                              src={selectedCenterEmbedUrl}
                              title={`Bản đồ ${selectedCenter.name}`}
                              width="100%"
                              height="100%"
                              loading="lazy"
                              referrerPolicy="no-referrer-when-downgrade"
                              className="absolute inset-0 block h-full w-full border-0"
                              allowFullScreen
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel required>Khối / môn ứng tuyển</FieldLabel>
                  <SearchableSelect
                    value={form.work_block}
                    onChange={(val) => updateField('work_block', val)}
                    options={workBlockSelectOptions}
                    placeholder="Chọn khối / môn"
                    searchPlaceholder="Tìm khối / môn..."
                    buttonClassName="h-11 rounded-lg border-slate-200"
                    ariaLabel="Chọn khối hoặc môn ứng tuyển"
                  />
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel>Năm sinh</FieldLabel>
                  <input
                    inputMode="numeric"
                    value={form.birth_year}
                    onChange={(event) => updateField('birth_year', event.target.value)}
                    className={inputClassName()}
                    placeholder="VD: 2000"
                  />
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel>Giới tính</FieldLabel>
                  <SearchableSelect
                    value={form.gender}
                    onChange={(val) => updateField('gender', val)}
                    options={genderSelectOptions}
                    placeholder="Chọn giới tính"
                    searchPlaceholder="Tìm giới tính..."
                    buttonClassName="h-11 rounded-lg border-slate-200"
                    ariaLabel="Chọn giới tính"
                  />
                </div>

                <div className="min-w-0 space-y-2">
                  <FieldLabel>Facebook / hồ sơ cá nhân</FieldLabel>
                  <input
                    type="url"
                    value={form.facebook_url}
                    onChange={(event) => updateField('facebook_url', event.target.value)}
                    className={inputClassName()}
                    placeholder="https://facebook.com/..."
                  />
                </div>

                <div className="min-w-0 space-y-2 md:col-span-2">
                  <FieldLabel>Địa chỉ hiện tại</FieldLabel>
                  <input
                    value={form.current_address}
                    onChange={(event) => updateField('current_address', event.target.value)}
                    className={inputClassName()}
                    placeholder="Quận/huyện, thành phố đang sinh sống"
                  />
                </div>

                <div className="min-w-0 space-y-2 md:col-span-2">
                  <FieldLabel>Kinh nghiệm giảng dạy</FieldLabel>
                  <textarea
                    value={form.teaching_experience}
                    onChange={(event) => updateField('teaching_experience', event.target.value)}
                    className="min-h-28 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#a1001f] focus:ring-4 focus:ring-[#a1001f]/10"
                    placeholder="Tóm tắt kinh nghiệm, lớp đã dạy, nhóm tuổi học viên..."
                  />
                </div>

                <div className="min-w-0 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:p-4 md:col-span-2">
                  <div className="space-y-2">
                    <FieldLabel required={hasTeachingExperience}>
                      Văn bằng, chứng chỉ sư phạm (nếu có kinh nghiệm)
                    </FieldLabel>
                    <p className="text-xs font-semibold leading-5 text-slate-500">
                      Nếu có kinh nghiệm, vui lòng gửi link Google Drive/OneDrive chứa văn bằng hoặc một trong các chứng chỉ sau.
                    </p>
                    <ul className="space-y-1 text-xs font-semibold leading-5 text-slate-600">
                      <li>- Chứng chỉ nghiệp vụ sư phạm mầm non.</li>
                      <li>- Chứng chỉ nghiệp vụ sư phạm cấp tiểu học.</li>
                      <li>- Chứng chỉ nghiệp vụ sư phạm cấp THCS&THPT.</li>
                    </ul>
                  </div>
                  <input
                    required={hasTeachingExperience}
                    type="url"
                    value={form.pedagogy_certificate_url}
                    onChange={(event) => updateField('pedagogy_certificate_url', event.target.value)}
                    className={inputClassName()}
                    placeholder="https://drive.google.com/..."
                  />
                </div>

                <input
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(event) => updateField('website', event.target.value)}
                  className="hidden"
                  aria-hidden="true"
                />
              </div>

              <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:mt-7 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs font-semibold leading-5 text-slate-500">
                  Bằng việc gửi form, bạn xác nhận thông tin cung cấp là chính xác.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-[#a1001f] px-6 text-sm font-black text-white shadow-sm transition hover:bg-[#870018] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {submitting ? 'Đang gửi' : 'Gửi thông tin'}
                  {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
