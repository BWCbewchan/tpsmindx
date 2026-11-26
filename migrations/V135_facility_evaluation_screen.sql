INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
VALUES (
  '/admin/phieu-danh-gia-co-so',
  'Phiếu đánh giá cơ sở',
  'Quản lý Giáo viên & Vận hành',
  25,
  'Tạo link public và theo dõi phiếu CM/CSL đánh giá leader theo cơ sở TPS',
  true
)
ON CONFLICT (route_path) DO UPDATE SET
  label = EXCLUDED.label,
  group_name = EXCLUDED.group_name,
  sort_order = EXCLUDED.sort_order,
  description = EXCLUDED.description,
  is_active = true;

UPDATE app_screens
SET sort_order = 26
WHERE route_path = '/admin/phieu-danh-gia-giao-vien';

-- Screen catalog only. Grant access explicitly in user management.
