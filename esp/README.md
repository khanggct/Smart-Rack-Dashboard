# Quạt GPIO33

setupFan đặt GPIO33 LOW khi khởi động. Node-RED gửi JSON {"desiredState":"on"} hoặc {"desiredState":"off"}; controlFan đặt HIGH hoặc LOW. Không có ACK, chờ phản hồi hay timeout lệnh ở phần quạt.

Topic: smart-rack/qa/qa-rack-01/command/fan. Broker: broker.hivemq.com:1883. Sửa topic theo APP_ENV/DEFAULT_DEVICE_ID khi triển khai; lệnh không retained. MQTT status online/offline vẫn là thông tin kết nối, không phải xác nhận quạt quay.

Web hiển thị “Đã yêu cầu bật/tắt quạt”; nhật ký ghi fan.command.requested. Auto dùng yêu cầu gần nhất để tránh gửi lặp trong cùng ngưỡng, không dùng nó làm bằng chứng trạng thái relay thật.

Mở esp/esp.ino, chọn đúng ESP32 board; cài PubSubClient 2.8.x, ArduinoJson 7.x, MFRC522 và ESP32Servo. Điền Wi-Fi trong wifi_secrets.h cục bộ theo mẫu; file thật không đưa lên GitHub. Firmware chỉ dùng một WiFiClient và một MQTT client.

Khi ghép vào firmware nhóm: thêm fan_control.ino, gọi setupFan trước Wi-Fi/MQTT; callback MQTT gọi controlFan cho TOPIC_FAN_COMMAND và subscribe topic này khi kết nối. Giữ các module và handler khác của nhóm.

Chưa compile/nạp board trong môi trường agent. Arduino CLI trước đó bị Windows Application Control chặn. Cần kiểm tra thật: boot OFF, on bật/off tắt, mất và nối lại MQTT. Không dùng mock để kết luận phần cứng PASS. ACK không còn nên trạng thái web là yêu cầu; cần quan sát relay/quạt thật để xác nhận thực thi.
