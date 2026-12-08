# AI Worker — cấu hình tài khoản chỉ đọc và nghiệm thu

Worker và predict:once dùng MONGODB_AI_URI riêng, không tự dùng MONGODB_URI của backend ghi. Backend Node-RED tiếp tục dùng URI cũ và không bị bắt buộc có URI AI.

## Tạo tài khoản trên Atlas

1. Vào Database Users, tạo user riêng ví dụ ai_worker_reader.
2. Chỉ cấp role read trên smart_rack_qa (hoặc đúng database triển khai), không kèm readWrite/dbAdmin/Atlas Admin/readAnyDatabase.
3. Máy Worker cần có IP nguồn được phép kết nối. Lấy URI bằng Drivers, thay user/password riêng và lưu cục bộ vào MONGODB_AI_URI trong .env; không gửi URI/password vào chat hoặc Git.
4. Giữ MONGODB_DB_NAME là database tương ứng. Worker kiểm tra connectionStatus để xác nhận chỉ có role read đúng DB và thử truy vấn temperature_readings; không thử insert để chứng minh bị chặn.
5. Tại thư mục backend chạy npm run check:ai-db, npm run predict:once rồi npm run dev:ai. Kết quả stale_data/insufficient_data là trạng thái dữ liệu, không phải bằng chứng lỗi kết nối. Không cần seed/chèn dữ liệu để vượt kiểm tra quyền.

Khi chưa có MONGODB_AI_URI, Worker từ chối khởi động. Nếu user có quyền dư, kiểm tra cũng từ chối và đóng kết nối. Không được gán URI của writer vào biến AI để bỏ qua yêu cầu này. role custom không được chấp nhận trong phiên bản kiểm tra hiện tại; dùng read chuẩn đúng DB.

## QA thực hiện 08/12/2026

- Unit: 72/72 PASS, gồm lựa chọn URI riêng, chặn role dư/sai DB, đóng client khi lỗi và che thông tin lỗi.
- Integration: 29/29 PASS, gồm Atlas kiểm chứng thuật toán không ghi dự đoán và vòng đời/Socket.IO qua dependency injection.
- Cập nhật 08/12/2026: tài khoản AI read-only thật đã cấu hình và check:ai-db PASS (read trên smart_rack_qa, không thử ghi). predict:once và Worker thật + Socket.IO connect/reconnect đều PASS; nhận stale_data với 35 mẫu seed cũ ngày 02/12. Worker dừng sạch sau khi drain scheduler. Không seed dữ liệu giả mới để tạo kết quả ok.
- Đã xác minh đường kết nối Worker thật bằng user read trên database QA. Chưa suy ra nghiệm thu production, Dashboard/browser hoặc thiết bị thật. Máy triển khai khác vẫn cần cấu hình URI riêng, không chia sẻ .env qua Git.

Các báo cáo cũ dùng predict:once với URI writer là lịch sử trước khi tách tài khoản, không áp dụng cho cách cấu hình mới.
