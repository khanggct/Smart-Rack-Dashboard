# Smart Rack

Node-RED dùng flows.json và settings.js ở gốc; firmware nằm trong esp/. Phạm vi Hoàng: quạt CB1, cloud NC4, lịch sử NC5, AI Worker NC11 và database RFID.

## Cài đặt

Dùng Node.js >=20.19.0 và npm ci ở gốc. Cấu hình .env riêng trên máy; không push env, mật khẩu Wi-Fi, credential Node-RED, tools hay tests cá nhân.

Node-RED đang được nhóm chuyển sang node MongoDB. Lượt tinh chỉnh này giữ nguyên flows.json, settings.js và shared/. Flow cũ còn gọi shared nên chưa xóa thư mục này; AI Worker đã hoàn toàn độc lập với nó. Không chạy thêm một đường ghi DB song song khi flow mới được bàn giao.

## AI Worker

Chạy npm run dev:ai ở gốc. Worker tự đọc .env ở gốc repository, dùng MONGODB_AI_URI và MONGODB_DB_NAME. User Atlas cần role read trên database tương ứng; Worker không dùng URI ghi và không ép DNS riêng.

Cấu hình tối thiểu cho Worker: MONGODB_AI_URI, MONGODB_DB_NAME. Các biến APP_ENV (mặc định qa), DEFAULT_DEVICE_ID (qa-rack-01), DEFAULT_SOURCE (measured) chọn đúng bộ dữ liệu. File .env hiện có vẫn được giữ nguyên trên máy. Nếu đang dùng source=simulated thì cần chủ động đổi sang measured khi dùng dữ liệu cảm biến thật.

Mặc định Worker nghe 127.0.0.1:3001, CORS http://localhost:1880. Có thể đặt AI_WORKER_HOST, AI_WORKER_PORT, AI_WORKER_CORS_ORIGIN khi chạy khác máy. Các lựa chọn AI_PREDICT_INTERVAL_MS, AI_MIN_SAMPLES, AI_MAX_SAMPLES, AI_DATA_FRESHNESS_SEC, AI_HISTORY_WINDOW_MIN giữ mặc định 300000 ms / 30 / 60 / 60 giây / 30 phút.

Worker đọc temperature_readings với environment, deviceId, source, temperatureC và measuredAt kiểu Date. Cần chốt cùng cấu trúc này khi nhóm bàn giao flow MongoDB. Nó tự tính Linear Regression, dự đoán 5 phút tiếp theo và phát prediction:update qua Socket.IO; kết quả chỉ lưu RAM, không ghi DB. Thiếu mẫu/dữ liệu cũ trả trạng thái tương ứng, không tạo dữ liệu giả.

## Firmware quạt

Xem [hướng dẫn quạt](esp/README.md). Theo flow new-tip 76d35f8: smart-rack/fan/set nhận JSON state/mode; smart-rack/fan/status báo JSON cùng hai trường sau khi đặt GPIO33, retained=true. Đây là phản hồi trạng thái đơn giản, không phải cơ chế ACK theo mã lệnh.

Quan trọng khi tích hợp: flow hiện tại vẫn theo hợp đồng topic/JSON cũ và đang được nhóm sửa riêng. Cần dùng flow mới của nhóm theo hai topic và JSON state/mode trên trước khi điều khiển firmware mới. Lượt này chưa nghiệm thu ghép flow và thiết bị thật.

## Database RFID

Xem [hợp đồng dữ liệu RFID](RFID-DATABASE.md). UID lưu trực tiếp dạng chuỗi. Hoàng chỉ phụ trách lưu/tìm/sửa dữ liệu; logic quét thẻ, quyền mở khóa, servo và đăng nhập thuộc phần nhóm khác.

## Kiểm tra

Kiểm tra phần mềm cục bộ đã thực hiện; chưa chạy lại Atlas trong checkout này, chưa compile/upload firmware hoặc nghiệm thu Dashboard với phần cứng. Bộ QA và báo cáo chi tiết giữ riêng, không đưa lên GitHub.
