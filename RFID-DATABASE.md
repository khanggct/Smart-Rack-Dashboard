# RFID — Bàn giao tầng dữ liệu của Hồ Sĩ Hoàng

## Phạm vi đã xác nhận ngày 08/12/2026

Theo đề xuất đồ án trang 14–15: Hoàng phụ trách CB1, NC4, NC5, NC11; Khang phụ trách CB3 (đọc RFID), NC3 (khóa/servo), NC6 (Telegram), NC9 (đăng nhập và kiểm tra quyền). Phần RFID bổ sung của Hoàng chỉ là database và các hàm thao tác dữ liệu thẻ, theo yêu cầu mới nhất của người dùng.

Hoàng làm: schema/index Atlas, lưu UID/tên/permission, thêm/liệt kê/sửa/truy vấn thẻ, validation dữ liệu và lỗi DB. Giá trị permission được lưu/đọc đúng như được cung cấp; module không quyết định mở khóa.

Khang/bên tích hợp làm: Firebase/admin role, xác thực nguồn quét, đối chiếu nghiệp vụ, cho phép/từ chối, mở khóa/servo, MQTT, Telegram và UI Node-RED. Các mục này không phải điều kiện chặn nghiệm thu phần DB của Hoàng.

## Schema và thao tác

Collection `rfid_cards`: `_id`, `uid` (uppercase hex 8/14/20 ký tự), `userName` (trim 1–100 Unicode code point), `permission` (boolean). Không hash, không cardRef; unique index `uniq_rfid_cards_uid` trên `{ uid: 1 }`; validator strict/error, không field thừa.

`createRfidService({ db })` trong `shared/logic/rfid-service.js` cung cấp:

- `createCard({ uid, userName, permission })`: thêm và trả `{ ok: true, card }`.
- `listCards({ limit, cursor })`: trả `{ ok: true, items, nextCursor }`.
- `updateCard(id, { userName?, permission? })`: cập nhật dữ liệu theo `_id`; UID bất biến, không upsert.
- `getCardByUid(uid)`: trả `{ ok: true, card }`; không tìm thấy trả `{ ok: true, card: null }`.

`card` là `{ id, uid, userName, permission }`. Cả thẻ có permission true và false đều được trả đầy đủ dữ liệu; không có status allowed/denied hoặc lệnh khóa. Lỗi trả `{ ok: false, errorCode, message }`, phân biệt VALIDATION_ERROR, CARD_ALREADY_EXISTS, CARD_NOT_FOUND khi update, DB_ERROR.

API lookupCardPermission trước đây đã được thay bằng getCardByUid. Bên tích hợp phải đổi cách gọi và tự xử lý nghiệp vụ; không dùng wrapper ngầm chuyển permission thành quyết định trong module DB của Hoàng.

Không thêm chức năng delete trong lượt sửa phạm vi này. Nếu nhóm cần xóa bản ghi, thống nhất thêm hợp đồng DB riêng; nút Delete UI chưa phải hàm đã triển khai.

## Ranh giới sử dụng

Các hàm trên chỉ chạy ở server và tái sử dụng Db/MongoClient. Không phải API HTTP công khai. Bên gọi chịu trách nhiệm xác thực/phân quyền trước khi gọi; không đưa URI ra trình duyệt. Node-RED có thể lấy service qua `global.get("hoangRuntime").getRfidService()` ở phía server; bên gọi vẫn chịu trách nhiệm xác thực và quyết định mở khóa.

QA của Hoàng: chuẩn hóa/giữ số 0, validation, unique/concurrent insert, update đúng id, phân trang, getCardByUid trả đúng true/false/null, lỗi DB, cleanup và guard QA. QA Firebase/RC522/servo thuộc bên tích hợp.

Các báo cáo PASS Atlas cũ là lịch sử trước đổi API; chưa chạy lại Atlas trong lượt điều chỉnh phạm vi này. Migration và schema không thay đổi ở lượt này.
