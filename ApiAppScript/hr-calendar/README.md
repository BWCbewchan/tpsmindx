# Kết nối Google Calendar cho TPS HR

Apps Script chạy bằng tài khoản sở hữu lịch đích. Dự án Apps Script dùng Google Cloud mặc định và dịch vụ Calendar nâng cao. Mỗi triển khai nhận yêu cầu đã ký từ TPS, thao tác trên đúng Calendar ID đã cấu hình và chỉ cập nhật hay hủy sự kiện do TPS tạo qua triển khai đó.

## Cài Apps Script

1. Dùng tài khoản tổ chức hoặc tài khoản thử mở [Google Apps Script](https://script.google.com/create). Tạo hoặc chọn một lịch do tài khoản này sở hữu.
2. Dán `Code.gs` trong thư mục này vào editor. Trong **Project Settings**, bật hiển thị manifest rồi thay `appsscript.json` bằng bản cùng thư mục.
3. Thêm hai **Script Properties**. Đặt `TPS_HR_CALENDAR_ID` bằng Calendar ID của lịch đích và `TPS_HR_CALENDAR_SECRET` bằng chuỗi 64 ký tự hexadecimal sinh ngẫu nhiên.
4. Chạy `verifyCalendarAccess` trong editor và cấp quyền bằng tài khoản sở hữu lịch. Khi hàm chạy xong, chọn **Deploy → New deployment → Web app**. Chọn **Execute as me** và **Who has access → Anyone** để máy chủ TPS gọi được URL `/exec`. Web app kiểm tra chữ ký trước khi gọi Calendar. [Tài liệu triển khai web app](https://developers.google.com/apps-script/guides/web)
5. Đặt các biến dưới đây trong môi trường máy chủ TPS. Lưu secret trong cấu hình riêng của môi trường.

```dotenv
HR_GOOGLE_CALENDAR_ID=
HR_GOOGLE_CALENDAR_APPS_SCRIPT_URL=
HR_GOOGLE_CALENDAR_APPS_SCRIPT_SECRET=
```

Calendar ID và secret cần khớp với Script Properties. Với môi trường thử, chỉ nạp cấu hình thử trong phiên kiểm tra. Với môi trường tuyển dụng thật, dùng lịch và tài khoản tổ chức đã chọn.

TPS ưu tiên kết nối OAuth trực tiếp khi môi trường đã có đủ Calendar ID, client ID, client secret và refresh token. Nếu dùng Apps Script, tạo một phiên bản triển khai mới sau mỗi thay đổi mã trên Google và giữ URL `/exec` của triển khai đã cấu hình.

## Xác minh

Tạo một phiếu thử với email giả, ngày và giờ phỏng vấn, để trống người phỏng vấn và link Meet. Mở Calendar từ phiếu và đối chiếu thời gian bắt đầu theo giờ Việt Nam, khung 30 phút và link Meet do Google trả về. Nếu Google còn đang tạo link, nhấn nút đồng bộ của phiếu để cập nhật.
