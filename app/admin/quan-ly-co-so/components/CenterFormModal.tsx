'use client'

import { useEffect, useMemo, useState } from 'react'
import { Building2, ExternalLink, MapPin, Save, Tag } from 'lucide-react'
import { Text } from '@/components/ui/primitives'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/ui/modal'
import {
  CENTER_REGION_PRESETS,
  CENTER_STATUS,
  CENTER_TAG_PRESETS,
  resolveDefaultRegionFromTag,
  type CenterStatus,
  type ManagedCenter,
} from '@/lib/center-constants'
import { cn } from '@/lib/utils'
import { CenterStatusSwitch } from './CenterStatusSwitch'

export interface CenterFormValues {
  id?: number
  short_code: string
  full_name: string
  display_name: string
  tag: string
  region: string
  status: CenterStatus
  address: string
  map_link: string
  email: string
  hotline: string
}

interface CenterFormModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialCenter: ManagedCenter | null
  availableTags: string[]
  availableRegions: string[]
  saving: boolean
  onClose: () => void
  onSubmit: (values: CenterFormValues) => Promise<void>
}

const EMPTY_FORM: CenterFormValues = {
  short_code: '',
  full_name: '',
  display_name: '',
  tag: '',
  region: '',
  status: CENTER_STATUS.ACTIVE,
  address: '',
  map_link: '',
  email: '',
  hotline: '',
}

export function CenterFormModal({
  open,
  mode,
  initialCenter,
  availableTags,
  availableRegions,
  saving,
  onClose,
  onSubmit,
}: CenterFormModalProps) {
  const [form, setForm] = useState<CenterFormValues>(EMPTY_FORM)
  const [regionManuallyEdited, setRegionManuallyEdited] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<keyof CenterFormValues, string>>>({})

  useEffect(() => {
    if (!open) return
    setErrors({})
    if (mode === 'edit' && initialCenter) {
      setForm({
        id: initialCenter.id,
        short_code: initialCenter.short_code || '',
        full_name: initialCenter.full_name || '',
        display_name: initialCenter.display_name || '',
        tag: initialCenter.tag || '',
        region: initialCenter.region || '',
        status:
          initialCenter.status === CENTER_STATUS.DEACTIVE
            ? CENTER_STATUS.DEACTIVE
            : CENTER_STATUS.ACTIVE,
        address: initialCenter.address || initialCenter.full_address || '',
        map_link: initialCenter.map_link || initialCenter.map_url || '',
        email: initialCenter.email || '',
        hotline: initialCenter.hotline || '',
      })
      setRegionManuallyEdited(true)
    } else {
      setForm(EMPTY_FORM)
      setRegionManuallyEdited(false)
    }
  }, [open, mode, initialCenter])

  const tagSuggestions = useMemo(() => {
    const merged = new Set<string>([...CENTER_TAG_PRESETS, ...availableTags])
    return Array.from(merged)
  }, [availableTags])

  const regionOptions = useMemo(() => {
    const merged = new Set<string>([
      ...CENTER_REGION_PRESETS,
      ...availableRegions,
      ...(form.region.trim() ? [form.region.trim()] : []),
    ])
    return Array.from(merged)
  }, [availableRegions, form.region])

  const handleTagChange = (nextTag: string) => {
    setForm((prev) => {
      const autoRegion = resolveDefaultRegionFromTag(nextTag)
      const shouldAutoSyncRegion = !regionManuallyEdited || !prev.region.trim()
      return {
        ...prev,
        tag: nextTag,
        region: shouldAutoSyncRegion && autoRegion ? autoRegion : prev.region,
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const nextErrors: Partial<Record<keyof CenterFormValues, string>> = {}

    if (!form.short_code.trim()) {
      nextErrors.short_code = 'Vui lòng nhập mã cơ sở.'
    }
    if (!form.full_name.trim()) {
      nextErrors.full_name = 'Vui lòng nhập tên cơ sở.'
    }
    if (form.map_link.trim()) {
      try {
        const parsed = new URL(form.map_link.trim())
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          nextErrors.map_link = 'Link bản đồ cần bắt đầu bằng http:// hoặc https://.'
        }
      } catch {
        nextErrors.map_link = 'Đường dẫn bản đồ không hợp lệ.'
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    setErrors({})
    await onSubmit({
      ...form,
      short_code: form.short_code.trim(),
      full_name: form.full_name.trim(),
      display_name: form.display_name.trim() || form.full_name.trim(),
      tag: form.tag.trim(),
      region:
        form.region.trim() ||
        resolveDefaultRegionFromTag(form.tag.trim()) ||
        'Chưa phân khu vực',
      address: form.address.trim(),
      map_link: form.map_link.trim(),
      email: form.email.trim(),
      hotline: form.hotline.trim(),
    })
  }

  const isEdit = mode === 'edit'

  return (
    <Modal open={open} onClose={onClose} size="2xl" disableBackdropClick={saving}>
      <form onSubmit={handleSubmit}>
        <ModalHeader className="border-border">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <ModalTitle>
                {isEdit ? 'Chỉnh sửa thông tin cơ sở' : 'Thêm cơ sở mới'}
              </ModalTitle>
              <Text size="xs" color="secondary" className="block mt-0.5">
                {isEdit
                  ? 'Cập nhật mã, tên, địa chỉ, tag khu vực và trạng thái của cơ sở.'
                  : 'Điền đầy đủ thông tin cơ sở và gắn tag khu vực (ví dụ: HCM4, HN1, Mini Hub Nam).'}
              </Text>
            </div>
          </div>
          <ModalClose onClick={onClose} />
        </ModalHeader>

        <ModalBody className="max-h-[70vh] space-y-5 py-5">
          {/* Core Identity */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Mã cơ sở"
              required
              error={errors.short_code}
              helperText="Mã định danh ngắn theo LMS (VD: 322TT, 672A28PVT)"
            >
              <Input
                value={form.short_code}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, short_code: e.target.value }))
                  if (errors.short_code) setErrors((prev) => ({ ...prev, short_code: undefined }))
                }}
                placeholder="VD: 322TT"
                error={Boolean(errors.short_code)}
                autoFocus
              />
            </FormField>

            <FormField
              label="Trạng thái hoạt động"
              helperText="Bật/tắt để kích hoạt hoặc tạm ngưng cơ sở"
            >
              <div className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3">
                <CenterStatusSwitch
                  checked={form.status === CENTER_STATUS.ACTIVE}
                  label="Trạng thái hoạt động cơ sở"
                  onToggle={() =>
                    setForm((prev) => ({
                      ...prev,
                      status:
                        prev.status === CENTER_STATUS.ACTIVE
                          ? CENTER_STATUS.DEACTIVE
                          : CENTER_STATUS.ACTIVE,
                    }))
                  }
                />
              </div>
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Tên cơ sở đầy đủ"
              required
              error={errors.full_name}
              helperText="Tên chuẩn dùng trên hệ thống và báo cáo"
            >
              <Input
                value={form.full_name}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, full_name: e.target.value }))
                  if (errors.full_name) setErrors((prev) => ({ ...prev, full_name: undefined }))
                }}
                placeholder="VD: HCM - 322 Tây Thạnh"
                error={Boolean(errors.full_name)}
              />
            </FormField>

            <FormField
              label="Tên hiển thị ngắn"
              helperText="Để trống sẽ tự lấy theo tên đầy đủ"
            >
              <Input
                value={form.display_name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, display_name: e.target.value }))
                }
                placeholder="VD: Tây Thạnh"
              />
            </FormField>
          </div>

          {/* Tag & Region */}
          <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold text-foreground">
                Phân loại Tag & Khu vực
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Tag khu vực"
                helperText="Chọn nhanh bên dưới hoặc nhập tag mới (VD: HCM4, HN2)"
              >
                <Input
                  value={form.tag}
                  onChange={(e) => handleTagChange(e.target.value)}
                  placeholder="VD: HCM4"
                />
              </FormField>

              <FormField
                label="Khu vực hệ thống (Region)"
                helperText="Dùng cho phân quyền leader/TEGL theo vùng"
              >
                <select
                  value={form.region}
                  onChange={(e) => {
                    setRegionManuallyEdited(true)
                    setForm((prev) => ({ ...prev, region: e.target.value }))
                  }}
                  className={cn(
                    'h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  )}
                >
                  <option value="">-- Tự động theo Tag --</option>
                  {regionOptions.map((region) => (
                    <option key={region} value={region}>
                      {region}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <div className="space-y-1.5">
              <Text size="xs" color="secondary" className="block font-medium">
                Chọn nhanh tag khu vực có sẵn:
              </Text>
              <div className="flex flex-wrap gap-1.5">
                {tagSuggestions.map((preset) => {
                  const selected =
                    form.tag.trim().toLowerCase() === preset.toLowerCase()
                  return (
                    <Button
                      key={preset}
                      type="button"
                      size="xs"
                      variant={selected ? 'default' : 'outline'}
                      onClick={() => handleTagChange(selected ? '' : preset)}
                      className="rounded-full"
                    >
                      {preset}
                    </Button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Address & Map */}
          <div className="space-y-4">
            <FormField
              label="Địa chỉ cơ sở"
              helperText="Số nhà, tòa nhà, phường/xã, quận/huyện, tỉnh/thành phố"
            >
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={form.address}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, address: e.target.value }))
                  }
                  placeholder="VD: Tầng 4, Tòa nhà số 322 Tây Thạnh, Quận Tân Phú, TP HCM"
                  className="pl-9"
                />
              </div>
            </FormField>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Email cơ sở">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="contact.coso@mindx.com.vn"
                />
              </FormField>

              <FormField label="Hotline">
                <Input
                  value={form.hotline}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, hotline: e.target.value }))
                  }
                  placeholder="VD: 028 7771 7789"
                />
              </FormField>
            </div>

            <FormField
              label="Link Google Maps"
              error={errors.map_link}
              helperText="Liên kết vị trí bản đồ cho giáo viên tra cứu"
            >
              <div className="flex items-center gap-2">
                <Input
                  type="url"
                  value={form.map_link}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, map_link: e.target.value }))
                    if (errors.map_link) {
                      setErrors((prev) => ({ ...prev, map_link: undefined }))
                    }
                  }}
                  placeholder="https://maps.app.goo.gl/..."
                  error={Boolean(errors.map_link)}
                />
                {form.map_link.trim() && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    asChild
                    title="Mở bản đồ trong tab mới"
                  >
                    <a
                      href={form.map_link.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Mở liên kết Google Maps"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </Button>
                )}
              </div>
            </FormField>
          </div>
        </ModalBody>

        <ModalFooter className="border-border bg-muted/40">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            Hủy
          </Button>
          <Button type="submit" variant="mindx" loading={saving}>
            {!saving && <Save className="h-4 w-4" />}
            {isEdit ? 'Lưu thay đổi' : 'Thêm cơ sở'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
