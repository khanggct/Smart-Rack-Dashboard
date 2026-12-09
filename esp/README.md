# Quạt GPIO33 — bản rút gọn

Tham khảo main ef268d4 và new-tip 2c465fc. Phần quạt dùng cùng kiểu setup/loop và một MQTT client chung. Các module RFID/servo và Wi-Fi hiện tại của nhánh hoang được giữ nguyên; không merge toàn bộ firmware new-tip trong lượt này.

## Code cần đọc

- fan_control.ino: setupFan đặt GPIO33 LOW; controlFan đọc JSON đã thống nhất, đặt HIGH khi on hoặc LOW khi off, rồi gửi ACK.
- mqtt_control.ino: nhận lệnh, gọi controlFan, kết nối lại HiveMQ mỗi 5 giây.
- esp.ino: gọi setupFan trước Wi-Fi/MQTT và giữ setup/loop chung của nhóm.

Đã bỏ header riêng, cache 16 lệnh, parser UTC, đồng bộ NTP và hàng đợi gửi lại ACK. Auto/Manual và ngưỡng nhiệt độ vẫn do Node-RED quyết định; ESP32 thực hiện lệnh on/off.

## MQTT

Broker: broker.hivemq.com:1883, giống hai nhánh tham khảo. Command không retained. Status dùng smart-rack/status như new-tip và widget hiện tại.

Command: smart-rack/qa/qa-rack-01/command/fan. ACK: smart-rack/qa/qa-rack-01/ack/fan. Khi đổi thiết bị/môi trường, sửa hai topic và FAN_DEVICE_ID cho khớp APP_ENV/DEFAULT_DEVICE_ID ở backend.

Nhóm chịu trách nhiệm gửi đúng JSON với commandId và desiredState. Firmware chỉ đọc dữ liệu và rẽ nhánh on/off như module buzzer của new-tip; giá trị khác được bỏ qua. Không có lớp kiểm tra schema, ID, deviceId hoặc xử lý lỗi parse riêng; topic riêng xác định thiết bị. Các trường reason/issuedAt/expiresAt từ Node-RED không ảnh hưởng xử lý relay. ACK trả schemaVersion, commandId, deviceId, reportedState; flow hiện tại chấp nhận ACK không có acknowledgedAt và dùng thời gian nhận ở server.

Bản đơn giản không kiểm tra expiresAt tại ESP32, không khử lệnh trùng và không tự gửi lại ACK. Lệnh bật/tắt được áp dụng mỗi lần nhận; Không có nhánh xử lý lỗi gửi ACK riêng; UI có thể timeout dù đầu ra đã đổi. Timeout ở Node-RED không hủy lệnh đã nằm trong đường truyền. Không dùng retained cho lệnh quạt. Mất mạng giữ đầu ra cuối; setup đưa về OFF. Cần kiểm tra trạng thái lúc boot/reset trên mạch thật.

## Cài và ghép nhóm

Chọn đúng ESP32 board, cài PubSubClient 2.8.x, ArduinoJson 7.x, MFRC522 và ESP32Servo. Mở esp/esp.ino trong Arduino IDE. Wi-Fi dùng wifi_secrets.h cục bộ theo file mẫu; file thật bị ignore.

Nếu ghép vào new-tip: chỉ thêm fan_control.ino; dùng WiFiClient/PubSubClient đã có trong esp.ino của new-tip, gọi setupFan trước các setup khác. Trong callback MQTT thêm nhánh topic quạt gọi controlFan(message,length); trong nhánh kết nối thành công subscribe thêm TOPIC_FAN_COMMAND. Giữ callback và subscribe buzzer cùng các module DHT/LCD/Wi-Fi của new-tip, không ghi đè cả mqtt_control.ino bằng bản quạt-only này.

Lưu ý nhánh tham khảo new-tip đang gán buzzer_pin=25 và lcd_sda_pin=25. Nhóm cần chốt lại pin trước khi chạy đồng thời hai ngoại vi; phần quạt chỉ dùng GPIO33. Code DHT22 publish nhiệt độ thuộc new-tip, chưa được copy vào bản esp trên nhánh hoang.

## Kiểm tra thực tế còn phải làm

Chưa compile/nạp board trong lượt này. Toolchain Arduino CLI trước đó bị Windows Application Control chặn; không dùng mock để báo firmware PASS.

Sau khi build trên máy có toolchain: kiểm tra boot OFF, lệnh on bật và off tắt, ACK đúng commandId, JSON/sai device/sai state không đổi relay, mất và nối lại Wi-Fi/MQTT. Đối chiếu trạng thái web với GPIO/relay thật; ACK chỉ xác nhận phần mềm đã đặt chân, không chứng minh cánh quạt quay.
