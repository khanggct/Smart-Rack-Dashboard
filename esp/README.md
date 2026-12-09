# Quạt GPIO33

- setupFan đặt GPIO33 LOW khi khởi động.
- Node-RED gửi chuỗi on/off vào smart-rack/fan/set.
- controlFan đặt HIGH khi on, LOW khi off; sau đó gửi cùng chuỗi vào smart-rack/fan/status.
- fan/status báo đầu ra vừa đặt theo lệnh, không phải cảm biến chứng minh quạt quay. Không dùng commandId, JSON ACK, khóa chờ hoặc timer phản hồi.

Broker vẫn là broker.hivemq.com:1883. Firmware dùng một MQTT client chung. Không sửa module RFID/servo/Wi-Fi của nhóm.

Mở esp/esp.ino trên Arduino IDE; chọn đúng ESP32 board và cài PubSubClient, MFRC522, ESP32Servo. Phần quạt không cần ArduinoJson nữa. Wi-Fi điền trong wifi_secrets.h cục bộ, không push file này.

Khi ghép vào firmware nhóm: thêm fan_control.ino, gọi setupFan trước Wi-Fi/MQTT; callback lấy payload thành String rồi gọi controlFan cho TOPIC_FAN_COMMAND. Khi kết nối thì subscribe topic này; giữ các handler khác.

Flow Node-RED cũ trên nhánh này chưa đổi vì nhóm đang sửa riêng: nó còn dùng topic dài và JSON. Firmware mới chỉ chạy cùng flow đã chuyển sang fan/set với chuỗi on/off; flow cần subscribe fan/status để hiện đầu ra đã báo. Hai phía chưa được nghiệm thu chung.

Chưa compile/nạp board trong môi trường agent. Cần kiểm tra trên mạch thật: boot OFF, on bật, off tắt, status đúng, mất và nối lại MQTT. Không có báo cáo PASS phần cứng bằng mock.
