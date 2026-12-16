# Thông tin ứng viên mới

## Mục tiêu

Quản lý hồ sơ trước phỏng vấn ở `/admin/hr-new-candidates`, nằm ngay trước “Thông tin ứng viên sau phỏng vấn”. Không tự động tạo tài khoản hoặc chuyển hồ sơ sang onboarding khi chọn Pass: chức năng hiện tại chỉ quản lý tuyển dụng theo yêu cầu.

## Luồng dữ liệu

Form/bảng → API `/api/hr/new-candidates` → xác thực phiên và quyền từ database → validate dữ liệu và phạm vi cơ sở/người phỏng vấn → bảng `hr_new_candidates` → cập nhật danh sách/modal.

- Ngày ứng tuyển, tên, email, bộ môn, cơ sở là bắt buộc. CV, năm sinh, giới tính, lịch PV, Meet, người PV và ghi chú có thể bổ sung sau.
- Khi tạo phiếu, không hiển thị nhóm checkbox quy trình. UI và POST luôn khởi tạo Hẹn PV = true, các bước còn lại = false; trạng thái ban đầu “Đang hẹn PV”. Vẫn có thể sửa quy trình ở bảng hoặc modal hồ sơ sau khi tạo.
- Form tạo phiếu không hiển thị Hành động và Ghi chú; hai trường này được chỉnh tại bảng hoặc modal sau khi tạo. Bảng desktop và thẻ mobile có liên kết CV dạng biểu tượng/chữ, đặt bên trái Meet.
- Giữ title trình duyệt kế thừa layout: “Teaching Portal System (TPS)”. Dropdown cơ sở tìm theo tên không dấu, tên đầy đủ, mã cơ sở và chữ viết tắt (LBB → Lũy Bán Bích). Ô ngày/giờ cùng chiều cao; ô nhập trong react-select dùng prefix ID chuẩn để tránh nhận viền focus của input toàn cục.
- Bộ môn: Coding, Robotics, Art, 4+. Hành động theo danh sách mẫu: Đã hẹn PV, Đã TB kết quả, Chuyển Xart, Chuyển K12 MB/MN, Chuyển k18+.
- Người phỏng vấn lấy từ `teaching_leaders` và các tài khoản đang hoạt động trong `app_users`/`user_roles`, khử trùng theo email như đăng ký duyệt giảng; chỉ TE/CL/AL/RL.
- Cơ sở dùng `centers`, ưu tiên `display_name`, cùng quy tắc loại cơ sở testmail của đăng ký duyệt giảng.
- API kiểm tra bản ghi tham chiếu trước khi tạo/thay đổi. Tên/email người PV được lấy ở server.

## Quyền và tính toàn vẹn

- HR/Super Admin: xem toàn bộ, tạo và chỉnh đầy đủ, gửi email.
- TE/CL/AL/RL/Leader/TEGL/TEGL+: chỉ xem hồ sơ ở cơ sở được phân công hoặc có email người PV trùng phiên đăng nhập; chỉ sửa 4 dấu tích và ghi chú. Không suy ra quyền quản lý từ grant URL hay vai trò admin chung.
- Cùng hàm `newCandidatePermissions` kiểm soát menu, tìm kiếm, trang và API. Tìm kiếm lấy dữ liệu navigation đang được phép hiển thị.
- Tích bước sau tự hoàn thành bước trước. Pass/Fail loại trừ nhau; bỏ bước trước xóa kết quả phụ thuộc. Mỗi lần tích/bỏ tích cần xác nhận. Trạng thái được suy ra, không nhập thủ công.
- Database có CHECK constraints cho tiến trình. PATCH dùng `version` để phát hiện cập nhật đồng thời (409); lưu người tạo/người sửa và thời điểm.
- Ngày lưu DATE, giờ TIME 24h theo giờ Việt Nam. Link chỉ HTTP/HTTPS. SQL tham số hóa, whitelist trường sửa, phân trang 25 bản ghi.

## Email

Chọn loại → GET `/:id/email?type=...` kiểm tra người nhận, trạng thái và template → xem trước người gửi/người nhận/nội dung → POST với `requestId` và `version` → kiểm tra tài khoản gửi → ghi nhận yêu cầu duy nhất → `sendMail` dùng tài khoản đã chọn → cập nhật trạng thái gửi và email monitor.

- Hẹn PV: gửi **hai thư riêng** cho ứng viên và người phỏng vấn được phân công. Thư người phỏng vấn có tên ứng viên, bộ môn, cơ sở, lịch, CV và Meet; xác thực lại tài khoản TE/CL/AL/RL đang hoạt động cùng email trước khi gửi. Cần lịch, giờ, Meet hợp lệ và đánh dấu Hẹn PV.
- Pass/Fail: chỉ email ứng viên, yêu cầu kết quả tương ứng.
- `lib/new-candidate-email-templates.ts` chứa 3 mẫu ứng viên từ các file `.eml` HR cung cấp và mẫu riêng cho người phỏng vấn. Giữ nội dung, tiêu đề, các khối và chữ ký; điền tên/bộ môn/ngày giờ/CV/Meet từ phiếu. Escape giá trị động, chỉ cho phép link HTTP/HTTPS. Ngày giờ giữ nguyên giờ Việt Nam, thiếu dữ liệu hiện “Chưa cập nhật”, không sinh `NaN`. Không tự tạo Google Calendar; link phỏng vấn trỏ trực tiếp đến Meet của phiếu. Link form training trong thư Pass: `https://www.tpsmindx.com/hr-candidate-application`.
- Liên hệ HR được chọn theo tag cơ sở (ưu tiên), khu vực và mã/tên cơ sở: Thanh Thảo cho HN1, HN2, Tỉnh Bắc, Tỉnh Trung; Lê Thị Thảo cho HCM, Tỉnh phía Nam và Mini Hub Nam. Giữ số liên hệ và số chữ ký riêng như các email HR đã cung cấp. Chưa xác định được khu vực thì chặn gửi để tránh thông tin liên hệ sai.
- Cố định mailbox **TPS HR Teaching — hr-teaching@mindx.edu.vn** qua `senderAccountEmail` của transport chung. Đọc mật khẩu đã lưu trong `email_sender_accounts`; không có tài khoản hoặc sai cấu hình thì dừng, không luân phiên hay fallback sang tài khoản khác. Kiểm tra cấu hình trước khi claim để có thể thử lại sau khi sửa cấu hình.
- Logo dùng `public/email/mindx-logo-ai-transparent.png`, bản sao nguyên trạng của `logo_tech_ai_trong_suot.png` đang có trong dự án. Preview dùng ảnh public; mail gửi dùng attachment PNG inline CID qua `logoVariant: 'tech-ai'`. Các luồng email khác giữ logo mặc định. HTML có table layout, inline CSS và media query cho màn hình nhỏ.
- Không nhận địa chỉ nhận/nội dung/người gửi tùy ý từ client. Cùng hồ sơ/loại/người nhận/phiên bản chỉ được gửi một lần, tránh double-click. Thư ứng viên và người phỏng vấn có claim độc lập; nếu thư thứ hai thất bại rõ ràng, lần thử lại chỉ gửi thư còn thiếu. Lỗi SMTP chắc chắn chưa nhận thư (ví dụ xác thực) chuyển claim sang failed để thử lại; lỗi không rõ đã giao thư hay chưa giữ đang xử lý, kiểm tra Giám sát Email trước khi xử lý lại.
- Không tự đổi tiến trình hoặc hành động sau khi gửi thư.

## File chính

- `lib/new-candidates.ts`: fields, trạng thái, validate, recipients.
- `lib/new-candidates-server.ts`, `lib/recruitment-references.ts`: quyền, scope, nguồn dropdown.
- `lib/new-candidates-schema.ts` và migration `hr_new_candidates_v154`: schema hai bảng; migration V156 cho phép loại mail `interview_leader` trong nhật ký gửi. Khởi động app để áp dụng cơ chế migration hiện có.
- `app/admin/hr-new-candidates/`: bảng desktop, thẻ mobile, modal, ghi chú và xác nhận tiến trình.
- `components/ui/search-select.tsx`: combobox tìm kiếm, bàn phím, portal tránh cắt dropdown.

## Kiểm tra

`node --test tests/new-candidates.test.mjs tests/email-reliability.test.mjs tests/menu-parent-navigation.test.mjs tests/center-management-navigation.test.mjs`

Kiểm tra type/lint và logic bằng mock: quyền, phạm vi hồ sơ, phiên bản cũ, mẫu thư, chống chèn HTML/link, ngày giờ, logo, đúng người nhận/tài khoản gửi và chống gửi trùng. Theo yêu cầu, các cập nhật mới không test trực tiếp giao diện/SMTP; người dùng tự mở và thử gửi.
