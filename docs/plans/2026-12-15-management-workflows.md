# Các cập nhật quản lý tháng 12/2026

## Phạm vi

Tổng hợp các thay đổi đang có trong workspace để commit cùng đợt tuyển dụng ứng viên mới. Chi tiết tuyển dụng và email nằm trong `2026-12-14-new-candidate-recruitment.md`.

## Quản lý cơ sở

- Màn hình `/admin/quan-ly-co-so` nằm dưới Quản lý tài khoản, chỉ Super Admin được truy cập. Sidebar/Dock và tìm kiếm dùng cùng navigation được lọc quyền.
- UI → `/api/app-auth/centers` → xác thực Super Admin → kiểm tra mã, tên, URL bản đồ và mã trùng → bảng `centers` → audit log và xóa cache phân quyền.
- Hỗ trợ thêm/sửa thông tin, chuyển trạng thái, tìm kiếm, lọc theo tag/khu vực/trạng thái/địa chỉ, thống kê. Giữ tương thích các cặp trường address/full_address và map_link/map_url.
- Import cơ sở tại `/api/app-auth/data` nhận thêm tag. Migration 151 bổ sung cột/index tag, điền tag còn thiếu và đăng ký màn hình. Migration 152 đồng bộ các phân công Leader/TEGL đã xác định trong mã nguồn, gồm `manager_centers`, `teaching_leaders` và role TEGL+ liên quan.

## Đào tạo đầu vào TA

- Layout giáo viên → API `/api/user/onboarding-ta-priority` → xác thực phiên → đối chiếu tài khoản TA và thời điểm tạo → lấy tiến độ 4 video và bài kiểm tra → trả về đích tiếp theo cho banner.
- Banner áp dụng cho TA mới từ mốc cấu hình `ONBOARDING_TA_BANNER_CUTOFF_AT` (mặc định 11/12/2026 10:46, giờ Việt Nam). Tài khoản cũ được đồng bộ muộn không tự trở thành TA mới nếu ngày tham gia trước mốc.
- Banner mở video chưa hoàn tất, sau đó chuyển sang bài kiểm tra; tự ẩn khi hoàn thành và trong màn hình phát video. Sự kiện hoàn thành video/kiểm tra làm mới banner.
- API xử lý bài thi hết hạn bằng luồng đóng bài hiện có. Dữ liệu tiến độ và kết quả vẫn được tính phía server.
- Thư viện video có ba nhóm: Đào tạo đầu vào (mặc định), Đào tạo tập trung, Tập huấn sư phạm; menu mở thư viện trực tiếp, tìm kiếm vẫn thấy các đích query-string theo nhóm.

## Xác nhận lương và thưởng

- Phiếu gửi tới TEGL được phân công → TEGL xác nhận/từ chối → TEGL+ hoặc Super Admin xác nhận/từ chối bước cuối.
- API xác thực vai trò, người được giao và trạng thái hiện tại trước khi cập nhật `salary_deals`; lưu ghi chú, người xác nhận và thời điểm, gửi thông báo trong hệ thống. Luồng phiếu cũ vẫn dùng Admin ở bước cuối.
- Migration 150 mở rộng CHECK constraint cho `tegl_plus_approved` và `tegl_plus_rejected`. Việc xác nhận này không bổ sung cơ chế tự cập nhật rate.
- Modal dùng Stepper và badge, hiển thị tiến trình và các ghi chú xác nhận; đồng nhất nhãn “Xác nhận” trên màn hình đăng ký, theo dõi và thông báo.

## Kiểm tra và giới hạn

- Các suite mock liên quan: `new-candidates`, `email-reliability`, `menu-parent-navigation`, `center-management-navigation`, `onboarding-ta-banner`, `salary-management-page`.
- Kiểm tra TypeScript, lint các file thay đổi và whitespace trước khi commit. Không gửi mail thật, không kiểm thử trực tiếp giao diện theo yêu cầu hiện tại của người dùng.
- Lint toàn bộ phần thay đổi còn 6 lỗi `react-hooks/immutability` tại `components/training/TrainingLessonViewer.tsx`. Đối chiếu `git show HEAD:...` với cùng cấu hình ESLint xác nhận cả 6 lỗi đã có ở bản trước; thay đổi trong file này chỉ thêm sự kiện cập nhật tiến độ TA.
- Migration được lưu cùng source theo cơ chế hiện có. Việc chuẩn bị commit không tự áp dụng migration lên database hay push lên remote.
