# Quạt GPIO33 — theo flow new-tip

Hợp đồng được đối chiếu với new-tip commit 76d35f8 (flows.json và fan_control.ino). main 3793566 chưa có MQTT Out điều khiển quạt. Không sửa flow hoặc module phần cứng của các bạn khác trong lượt này.

- Topic nhận: smart-rack/fan/set; payload JSON gồm state=on/off và mode=auto/manual.
- Topic trả: smart-rack/fan/status; payload cùng hai trường, retained=true theo node đọc trạng thái của new-tip.
- GPIO33 HIGH bật, LOW tắt; khởi động OFF. Auto và ngưỡng vẫn do Node-RED xử lý.
- fan_control.ino giữ nguyên bản đã có trên new-tip. loopFan gửi trạng thái còn chờ; gửi thành công thì xóa cờ. MQTT reconnect đánh dấu báo lại trạng thái đầu ra hiện tại.
- Không có commandId, timer chờ phản hồi hoặc khóa lệnh. Mode trong trạng thái là mode của lệnh vừa thực hiện, không phải thuật toán Auto chạy tại ESP32. Trạng thái GPIO không chứng minh cánh quạt quay.

Mở esp/esp.ino, cài PubSubClient, ArduinoJson 7.x, MFRC522 và ESP32Servo; chọn đúng board ESP32. Điền Wi-Fi cục bộ theo file mẫu, không push mật khẩu.

Ghép firmware: setup gọi setupFan; loop gọi loopFan sau loopMqtt. Callback chuyển message/length vào controlFan; khi MQTT kết nối, subscribe TOPIC_FAN_COMMAND. Chỉ dùng một WiFiClient và một PubSubClient.

Flow cũ của hoang giữ nguyên theo phạm vi đã chốt. Để chạy chung, dùng nhánh flow mới của nhóm theo hợp đồng JSON trên; không dùng payload chuỗi on/off hoặc desiredState của những bản hoang trước đó.

Đã kiểm tra source và hợp đồng của các Function node trên new-tip. Chưa compile/nạp ESP32, chưa chạy Dashboard với mạch thật; không dùng mock phần cứng để báo PASS.
