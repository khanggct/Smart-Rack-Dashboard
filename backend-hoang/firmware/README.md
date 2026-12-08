# Firmware quạt CB1 — source bàn giao 08/12/2026

## Phạm vi

GPIO 33: HIGH bật, LOW tắt. Khởi tạo LOW đầu tiên trước Wi-Fi/MQTT. Không có cảm biến giả, ACK giả, tự blink hay mã RFID/servo mới. Khi mất mạng, giữ mức đầu ra cuối; reset đưa về OFF khi setup chạy. Khoảng reset/bootloader trước setup cần kiểm tra điện thực tế.

## Hợp đồng

Broker theo main hiện tại: broker.hivemq.com:1883, không TLS. Đây là broker công cộng; deviceId/topic riêng không thay thế xác thực. Không mô tả kết nối này là đã có bảo mật broker riêng.

Topic: smart-rack/<SMART_RACK_ENV>/<SMART_RACK_DEVICE_ID>/command/fan; ack/fan; status. Status online/offline dùng LWT retained theo thiết bị; command và ACK không retained. Cập nhật MQTT In status trên UI sang topic có môi trường/thiết bị nếu dùng status mới.

Command bắt buộc schemaVersion integer 1, commandId 1–64 ký tự a-z/A-Z/0-9/underscore/dot/hyphen, deviceId đúng, desiredState on/off, reason manual/auto, issuedAt/expiresAt ISO UTC. TTL tối đa 60 giây; expiresAt phải lớn hơn issuedAt. Chưa có NTP, lệnh tương lai quá 5 giây hoặc lệnh hết hạn đều bị từ chối, không đổi GPIO. Không tự chuyển thuật toán Auto từ backend xuống ESP32.

Dùng ArduinoJson 7.x, giới hạn payload 512 byte và MQTT buffer 1024 byte. Cache 16 commandId còn hạn; không đẩy ID còn hạn ra khỏi cache. ID dùng lại với nội dung khác bị từ chối. Lệnh trùng hợp lệ chỉ gửi lại ACK của lần thực hiện ban đầu, không đổi GPIO. ACK có acknowledgedAt; publish thất bại được thử lại khi còn hạn. ACK xác nhận đầu ra đã đặt ở thời điểm thực hiện, không phải cảm biến chứng minh quạt đang quay.

MQTT reconnect dùng lịch retry 5 giây, bỏ vòng while/delay vô hạn; lời gọi connect của PubSubClient vẫn đồng bộ, không được gọi là hoàn toàn non-blocking. Đã đặt socket timeout 1 giây; cần đo độ trễ trên mạng thật khi tích hợp các ngoại vi.

## Cấu hình và build thật

- Cài ESP32 Arduino core, PubSubClient 2.8.x và ArduinoJson 7.x.
- Copy wifi_secrets.h.example thành wifi_secrets.h tại thư mục sketch rồi điền SSID/password riêng. File thật phải được ignore, không gửi credential vào chat/GitHub.
- Chốt SMART_RACK_ENV và SMART_RACK_DEVICE_ID trong fan_control.h giống backend. GPIO33 chỉ do module quạt sở hữu.
- Bản độc lập gồm main controller + fan_control.h/ino + mqtt_control.ino + wifi_control.ino. Khi dùng Arduino IDE, thư mục sketch phải cùng tên file main. Bản export có sẵn fan_controller/fan_controller.ino đúng quy ước này.
- Biên dịch ví dụ cho ESP32 Dev Module cổ điển: arduino-cli compile --fqbn esp32:esp32:esp32 <thu-muc-fan_controller>. Chọn đúng board thực tế nếu khác, không dùng board ESP32-C3 chỉ vì tên gần giống.
- Upload lên cổng USB đúng board, kiểm tra GPIO/mạch thật. Không có thao tác upload nào được chạy từ agent trong lượt này.

## Ghép firmware nhóm

Copy fan_control.h và fan_control.ino vào esp/. Ghép thay đổi mqtt_control.ino và wifi_control.ino có review, không tạo client/setup/loop thứ hai. Mẫu esp.ino gọi setupFanRelayEarly đầu tiên, setupFanTopics trước setupMqtt, và giữ các lời gọi RFID/servo của Khang. loopMqtt gọi loopFanModule để flush ACK. Không copy mẫu esp.ino sang sketch quạt độc lập nếu thiếu setupMfrc/setupServo/loopMfrc.

Không sửa việc chuyển UID hoặc chính sách servo trong lượt này; phần đó của Khang.

## Trạng thái QA trung thực

Đã hoàn thiện source và rà các đường xử lý. CHƯA COMPILE trong môi trường agent: Arduino CLI chính thức đã tải nhưng Windows Application Control chặn thực thi. Chưa nạp hoặc nghiệm thu mạch thật. Không dùng mock/stub/mô phỏng phần cứng để báo PASS.

Trên máy cho phép compiler: cần compile; kiểm tra boot/reset OFF; HIGH/LOW thật; command sai device/kiểu/ngày/hết hạn; chưa có NTP; duplicate không tác động lại; ACK/reconnect; mất Wi-Fi và nguồn. Ghi kết quả thực tế trước khi gọi là nghiệm thu phần cứng.
