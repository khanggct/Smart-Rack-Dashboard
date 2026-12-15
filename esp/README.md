# Cấu hình Wi-Fi cho ESP32

1. Nạp sketch `esp.ino` vào ESP32 rồi bật thiết bị.
2. Nếu chưa lưu Wi-Fi hoặc kết nối thất bại, ESP phát mạng **SmartRack-Setup**.
3. Trên điện thoại, kết nối mạng này với mật khẩu **racksetup123**.
4. Bấm thông báo **Đăng nhập vào mạng Wi-Fi** để mở trang cấu hình. Một số máy tự mở trang.
5. Nhập tên và mật khẩu Wi-Fi nhà, bấm **Ket noi va luu**, chờ tối đa 15 giây.
6. Trang báo kết nối thành công thì ESP đã lưu Wi-Fi cho lần khởi động sau. Nếu thất bại, kiểm tra thông tin và thử lại.

Nếu không hiện thông báo, mở trình duyệt và nhập **http://192.168.4.1** (dùng HTTP). Nếu điện thoại hỏi có giữ kết nối mạng không có Internet hay không, chọn giữ kết nối.

Để đổi Wi-Fi khi ESP đang chạy, mở Serial Monitor ở **115200 baud**, gửi ký tự **c**, rồi kết nối lại SmartRack-Setup.

## Code hoạt động thế nào?

Trong `wifi_control.ino`:

- `WebServer` phục vụ form nhập Wi-Fi và trạng thái kết nối.
- `DNSServer` trả các tên miền về IP của ESP trong mạng setup.
- `server.onNotFound()` chuyển các yêu cầu kiểm tra mạng của điện thoại về trang cấu hình.
- `loopWifi()` xử lý DNS và web liên tục để điện thoại mở được trang.

Việc tự hiện trang tùy điện thoại; địa chỉ thủ công luôn là cách dự phòng. Trang này dùng để cấu hình Wi-Fi cho ESP. Muốn xem dashboard Node-RED, chuyển điện thoại về mạng có thể truy cập máy chạy Node-RED và mở địa chỉ dashboard.
