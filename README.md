# MikroTik Traffic Dashboard v3.2.3

Dashboard Node.js theo dõi Download/Upload qua SNMP Counter64, có biểu đồ giờ/ngày/tháng/năm và báo cáo Telegram. Số liệu và giao diện dùng múi giờ Việt Nam (`Asia/Ho_Chi_Minh`), độc lập với múi giờ máy chủ và trình duyệt.

[Release v3.2.3](https://github.com/manh9992/mikrotik-traffic-dashboard/releases/tag/v3.2.3) · [English](#english)

![MikroTik Traffic Dashboard 3.2 — dữ liệu minh họa](screenshot.png)

*Ảnh sử dụng dữ liệu minh họa, không phải số liệu của một hệ thống thật.*

## Điểm mới trong 3.2.3

- **Báo cáo Telegram năm:** gửi tổng kết năm dương lịch vừa kết thúc từ 00:02 ngày 01/01 theo giờ Việt Nam, cùng mẫu một dòng mỗi WAN như báo cáo tháng. Bật trong **Hệ thống → Báo cáo Telegram → Báo cáo năm** rồi lưu cấu hình.
- **Tự đổi đơn vị:** thẻ tổng, bảng, biểu đồ và báo cáo Telegram ngày, tháng, năm hiển thị TB cho các giá trị từ 1024 GB trở lên. File Excel dùng GB để tính toán.

Tin Telegram đã vào hàng đợi giữ nguyên nội dung khi gửi lại sau lỗi. Quy đổi TB áp dụng cho các báo cáo mới tạo.

## Báo cáo Excel và cấu hình trong 3.2

Bản 3.2 bổ sung xuất `.xlsx` theo cả bốn tab, bộ lọc thời gian, lựa chọn WAN đang theo dõi hoặc WAN lịch sử, và cấu hình Telegram trên giao diện. Bảng giữ màu riêng của từng WAN, cột tổng có màu xanh dễ phân biệt và nút xuất Excel dùng màu xanh nổi bật. Trên điện thoại, bộ lọc tự xếp thành một cột, các tab chia thành lưới 2×2 và ô ngày/tháng không còn tràn khung trên Safari/iOS.

### Xuất Excel

1. Chọn tab **Theo giờ / Theo ngày / Theo tháng / Theo năm**.
2. Chọn khoảng thời gian hoặc dùng lựa chọn nhanh; bấm **Áp dụng**. Tab giờ chọn một ngày, các tab khác chọn từ/đến.
3. Trong **Chọn đường truyền**, chọn tối đa 32 WAN. WAN đã tắt theo dõi hoặc bị xóa khỏi cấu hình cũ được đánh dấu **lịch sử**.
4. Bấm **Xuất Excel (.xlsx)**. File có sheet **Tổng quan** và **Chi tiết**, với ô số thật, ngày/giờ Excel, hàng tổng, bộ lọc và cố định tiêu đề.
5. Bật **Kèm sheet So sánh** nếu cần; chọn kỳ đối chiếu. Mặc định gợi ý kỳ trước và giới hạn đến ngày/giờ tương ứng nếu kỳ hiện tại chưa kết thúc. Có thể bỏ chọn giới hạn này để so toàn bộ kỳ.

Bảng trên giao diện và file Excel dùng chung cách lọc, cộng số liệu. Báo cáo dùng múi giờ Việt Nam. Dashboard và Telegram tự hiển thị TB từ 1024 GB trở lên. File Excel giữ cột số theo GB (1024³ byte) để tính toán. Ô trống/dấu **—** nghĩa là chưa có dữ liệu, không phải lưu lượng bằng 0. Tổng chỉ cộng dữ liệu đã ghi nhận; mất kết nối có thể khiến số liệu thiếu hoặc được dồn vào giờ lấy mẫu tiếp theo. Ngày/giờ đang chạy được ghi rõ **chưa kết thúc kỳ**. Khi kỳ đối chiếu bằng 0, báo cáo không tính tỷ lệ phần trăm.

Báo cáo ngày giới hạn 3.660 ngày/lần; báo cáo tháng/năm giới hạn 100 năm. Các API đọc và xuất Excel dùng cùng phạm vi truy cập với trang dashboard. Để bảo vệ tài nguyên, mỗi máy được tạo tối đa 10 file/phút và máy chủ tạo tối đa 2 file đồng thời.

### Cấu hình trên giao diện

Mở **Hệ thống**, nhập mã quản trị rồi bấm **Mở cấu hình**. Cấu hình riêng chỉ tải sau khi xác thực; community và Bot token đã lưu không được trả về trình duyệt.

- **MikroTik:** đổi IP cần community mới; lưu kết nối trước khi tải danh sách interface hoặc kiểm tra router mới.
- **Đường truyền:** bấm **Tải danh sách interface**, rồi tìm/chọn tên cổng. ID mới được tạo tự động. Đổi tên/màu vẫn giữ lịch sử; dùng **Đổi cổng, giữ lịch sử** khi thay interface cho cùng một WAN. Tắt **Theo dõi** sẽ dừng lấy mẫu và giữ dữ liệu. Bật lại bắt đầu từ mốc counter mới, không cộng lưu lượng trong thời gian đã tắt.
- **Telegram:** bật/tắt gửi báo cáo, nhập Bot token/Chat ID, chọn báo cáo ngày, tháng hoặc năm. Để trống Bot token để giữ nguyên token cũ. **Gửi tin thử** gửi một tin riêng đến thông tin đang nhập và không thay đổi cấu hình đã lưu. Bấm **Lưu cấu hình** để áp dụng ngay, không cần restart.

Tắt Telegram hoặc một loại báo cáo sẽ tạm dừng gửi, giữ hàng đợi và các xác nhận. Khi bật lại, các kỳ chưa được xác nhận từ thời điểm kích hoạt bộ báo cáo có thể được gửi bù.

## Các cải tiến nền tảng từ 3.1

- Không reset lặp vào 00:00–00:01 và không cộng tổng hôm trước sang ngày mới khi bỏ lỡ thời điểm nửa đêm.
- Giữ counter hợp lệ riêng cho Download/Upload khi một chiều SNMP bị lỗi; không thay counter lỗi bằng 0. Dùng uptime và counter discontinuity để nhận biết reset; đối chiếu tên interface và dò lại mapping khi cần.
- Thống kê giờ chỉ lấy baseline trong cùng ngày. Giữ phần lẻ dưới 1 KB. Bộ lọc ngày/tháng có giới hạn thời gian đúng.
- API thay đổi cấu hình, kiểm tra kết nối và gửi Telegram yêu cầu mã quản trị; có giới hạn tần suất, kích thước JSON và kiểm tra dữ liệu đầu vào.
- Kiểm tra kết nối bằng SNMP trên router đã lưu. Không dùng REST API, không gửi username/password router. Đổi IP cần nhập community mới rồi lưu trước khi kiểm tra.
- Chặn chèn HTML từ tên đường truyền, bỏ inline JavaScript và bật Content Security Policy. Chart.js phục vụ từ máy chủ, không phụ thuộc CDN hoặc Google Fonts.
- Telegram theo danh sách đường truyền thực tế, gồm cả ID lịch sử đã ẩn; lưu hàng đợi, retry có backoff và chỉ ghi nhận đã gửi sau khi Telegram xác nhận.
- Một checkpoint thống nhất chứa lịch sử, counter và trạng thái báo cáo; có backup, ghi nguyên tử và không âm thầm xóa dữ liệu khi file hỏng.
- Poll không chạy chồng nhau, không nhận kết quả của cấu hình cũ sau khi lưu cấu hình mới. Ngày xem trên giao diện tự chuyển qua ngày mới khi đang theo dõi hôm nay.
- Bỏ nút tạo script MikroTik; căn thẳng hàng các ô cấu hình khi nhãn xuống dòng, có bố cục phù hợp màn hình nhỏ.
- `body-parser` được cập nhật lên bản đã vá 1.20.6; bổ sung kiểm thử hồi quy cho số liệu, lưu trữ, SNMP, API và Telegram.

## Cài mới

Yêu cầu Node.js **22 trở lên**, RouterOS có SNMP Counter64 và kết nối UDP 161 từ máy chủ tới router. Không cần REST API hoặc dịch vụ `api`, `api-ssl`, `www` trên router.

```bash
git clone https://github.com/manh9992/mikrotik-traffic-dashboard.git
cd mikrotik-traffic-dashboard
npm ci
cp config.example.json config.json
```

Bật SNMP trên router, cho phép IP máy chủ đọc UDP 161, sau đó sửa `config.json`: đặt IP router, `snmp_community`, danh sách interface. `id` là khóa lịch sử ổn định; `mk_name` là tên cổng thực tế trên MikroTik. Mỗi ID và tên cổng chỉ xuất hiện một lần. Tối đa 32 interface đang theo dõi.

| Trường | Cách điền |
| --- | --- |
| `mikrotik.ip` | IPv4 hoặc IPv6 của router, không phải URL/domain |
| `mikrotik.snmp_community` | Community có quyền đọc trên router |
| `interfaces[].id` | Mã cố định, ví dụ `wan1`; giữ nguyên để liên kết lịch sử |
| `interfaces[].mk_name` | Tên cổng trên MikroTik, ví dụ `ether1` hoặc `pppoe-out1` |
| `interfaces[].label` | Tên hiển thị trên dashboard và Telegram |
| `interfaces[].color` | Màu dạng `#RRGGBB` |
| `interfaces[].enabled` | `true` để lấy mẫu; `false` để tạm dừng nhưng vẫn giữ lịch sử |
| `telegram.enabled` | Bật/tắt toàn bộ báo cáo Telegram |
| `telegram.daily` | Bật/tắt báo cáo ngày |
| `telegram.monthly` | Bật/tắt báo cáo tháng |
| `telegram.yearly` | Bật/tắt báo cáo năm, mặc định tắt |

```bash
npm start
```

Mở `http://<ip-may-chu>:3001`. Dashboard chỉ đọc có thể xem trong mạng được phép truy cập máy chủ. Mọi API quản trị cần Bearer token.

## Mã quản trị và kết nối an toàn

Lần chạy đầu, ứng dụng tạo file `.admin-token` trong thư mục dữ liệu, chỉ chủ file được đọc/ghi (`0600`). Đọc file này trên máy chủ rồi nhập vào ô **Mã quản trị Dashboard** trong phần **Hệ thống**. Khi chạy trực tiếp trong thư mục dự án, dùng `cat .admin-token`; với service mẫu, dùng `sudo cat /var/lib/traffic-dashboard/.admin-token`. Mã không được gửi qua API cấu hình hoặc lưu trong localStorage; đóng cửa sổ cấu hình sẽ xóa mã khỏi ô nhập.

Có thể đặt biến môi trường `DASHBOARD_ADMIN_TOKEN` thay cho file, dài 32–256 ký tự ASCII không chứa khoảng trắng. Không đưa token vào URL hay commit vào Git. Xoay token bằng cách thay biến môi trường hoặc nội dung file rồi restart.

Token bảo vệ thao tác quản trị; trang xem và các API đọc vẫn công khai với những máy truy cập được cổng dashboard. Dùng firewall/VPN để giới hạn người xem; khi truy cập ngoài mạng tin cậy, đặt dashboard sau reverse proxy HTTPS có kiểm soát truy cập. Đặt `HOST=127.0.0.1` nếu proxy nằm trên cùng máy.

SNMP v2c truyền community không mã hóa: chỉ dùng trên mạng quản trị tin cậy hoặc qua VPN, giới hạn nguồn bằng IP và chỉ cấp quyền đọc. Hướng dẫn: [MikroTik SNMP](https://help.mikrotik.com/docs/spaces/ROS/pages/8978519/SNMP).

## Nâng cấp lên 3.2.x

### Từ 3.2.2 lên 3.2.3

Dừng dịch vụ và sao lưu thư mục ứng dụng cùng thư mục dữ liệu. Cập nhật mã nguồn, chạy `npm ci` rồi khởi động lại với thư mục dữ liệu hiện có. Bật **Báo cáo năm** trong cài đặt Telegram nếu muốn nhận tổng kết. Nếu quay lại 3.2.2 sau khi hệ thống đã tạo báo cáo năm, khôi phục checkpoint từ bản sao lưu trước nâng cấp vì 3.2.2 chưa đọc được mục báo cáo năm.

### Từ 3.1

1. Dừng tiến trình và sao lưu mã nguồn, `config.json`, `state.json`, `state.json.bak` cùng `.admin-token`.
2. Cập nhật mã nguồn, bảo đảm Node.js >=22 rồi chạy lại `npm ci` để cài thư viện tạo file Excel.
3. Giữ nguyên `config.json`, thư mục dữ liệu và ID interface. Interface chưa có trường `enabled` vẫn được bật; cấu hình Telegram 3.1 chưa có các công tắc mới vẫn giữ lịch gửi ngày/tháng trước đó.
4. Khởi động lại ứng dụng, kiểm tra trạng thái Online, mở các tab lịch sử và thử xuất một file `.xlsx`.

Định dạng `state.json` tương thích với 3.1. Tắt một WAN chỉ dừng lấy mẫu và giữ lịch sử; khi bật lại, ứng dụng lấy một baseline counter mới để không cộng lưu lượng trong thời gian đã tắt.

### Từ 3.0.x

**Thay đổi cần chú ý:** Node.js >=22, API quản trị cần token, dữ liệu mới lưu trong `state.json`, và service mẫu chuyển từ user `root` sang user riêng với `DATA_DIR=/var/lib/traffic-dashboard`.

1. Dừng tiến trình cũ và sao lưu `config.json`, `history.json`, `hourly.json`; nếu đã có, sao lưu cả `state.json` và `state.json.bak`. Không chạy hai tiến trình cùng thư mục dữ liệu.
2. Cập nhật mã nguồn, bảo đảm Node.js >=22 rồi chạy `npm ci`.
3. Giữ nguyên `config.json` và các ID interface. Cấu hình cũ có `user`/`pass` vẫn đọc được nhưng ứng dụng không dùng các credentials đó; lần lưu qua giao diện tiếp theo sẽ bỏ các trường REST không còn dùng.
4. Chạy ứng dụng với cùng thư mục dữ liệu. Khi **chưa có checkpoint**, ứng dụng nhập `history.json` và `hourly.json` định dạng 3.x vào `state.json`; giữ nguyên các file gốc để đối chiếu/rollback.
5. Lấy mã quản trị từ `.admin-token` mới tạo. Xác minh trạng thái Online và thử các tab lịch sử.

`state.json` trở thành nguồn dữ liệu chính từ bản này; hai file lịch sử cũ không được cập nhật tiếp. Không xóa `state.json` để “reset” vì có thể làm ứng dụng nhập lại bản lịch sử cũ. Dữ liệu dạng cũ hơn 3.x với trường `fptDl`/`vttDl` cần sao lưu và chạy `migrate.js` trước khi nâng cấp.

Lần bật bộ báo cáo mới bắt đầu từ hôm trước thời điểm nâng cấp, không gửi lại toàn bộ lịch sử. Do bản cũ không lưu xác nhận Telegram xuống đĩa, có thể nhận lại một báo cáo hôm trước trong lần nâng cấp đầu.

## Lưu trữ, backup và giới hạn đo đạc

- `state.json` chứa lịch sử ngày/giờ, mốc counter từng chiều và hàng đợi/xác nhận Telegram. Counter64 lưu dưới dạng chuỗi để giữ độ chính xác.
- Checkpoint mặc định mỗi 5 phút; ghi sớm khi đổi giờ, gửi báo cáo và dừng bằng SIGINT/SIGTERM. Mỗi lần ghi có file tạm, `fsync` file và đổi tên; `.bak` giữ checkpoint hợp lệ trước đó.
- Khi restart, mốc counter và tổng lưu lượng được phục hồi cùng nhau. Nếu router vẫn giữ counter thì delta kể từ checkpoint được bù ở lần đọc mới.
- Khi checkpoint chính hỏng, ứng dụng thử `.bak` và báo cảnh báo. Nếu cả hai hỏng, hoặc file legacy không hợp lệ, ứng dụng dừng để bảo toàn dữ liệu. Sao chép các file lỗi ra nơi khác trước khi phục hồi từ backup ngoài máy.
- Backup đi kèm chỉ là một phiên bản trước; cần sao lưu riêng thư mục dữ liệu để chống hỏng ổ đĩa. Token/config có bí mật nên bảo vệ quyền đọc của bản backup.
- Delta được ghi vào ngày/giờ của lần lấy mẫu thành công. Khi mất kết nối qua ranh giới giờ/ngày, không thể biết chính xác phần lưu lượng thuộc từng khoảng. Khi router reset trước khi counter chưa lưu được đọc lại, phần đã mất không thể khôi phục.
- Các số liệu sai đã được bản cũ ghi lại không thể tự sửa chính xác nếu thiếu nguồn đối chiếu. Bản này không tự chỉnh lại lịch sử cũ.
- Xóa một đường truyền trên giao diện chỉ ẩn khỏi danh sách đang theo dõi; lịch sử vẫn giữ nguyên. Thêm lại đúng ID để xem lại. Không đổi ID khi đổi router/cổng.

## Telegram

Cấu hình trong **Hệ thống → Báo cáo Telegram** để áp dụng ngay. Nếu chỉnh `config.json` thủ công, restart ứng dụng sau khi thay đổi. `enabled` điều khiển toàn bộ báo cáo. `daily`, `monthly` và `yearly` điều khiển từng loại. Cấu hình cũ mặc định tắt báo cáo năm.

Báo cáo ngày đến hạn sau khi qua 00:00; báo cáo tháng đến hạn từ 00:01 ngày đầu tháng. Scheduler chạy khoảng 30 giây một vòng, gửi tối đa một phần tin nhắn mỗi vòng. SNMP lỗi không làm tắt việc gửi các số liệu đã ghi nhận. Khởi động muộn hoặc mạng Telegram lỗi sẽ gửi bù những báo cáo chưa được xác nhận từ thời điểm kích hoạt bộ báo cáo.

Báo cáo năm tổng kết năm dương lịch vừa kết thúc, theo mẫu báo cáo tháng và đến hạn lúc **00:02 ngày 01/01 theo giờ Việt Nam**. Nếu dashboard không chạy đúng giờ, lần chạy tiếp theo sẽ gửi báo cáo năm gần nhất đã đến hạn nếu có dữ liệu và báo cáo chưa được xác nhận.

Hàng đợi lưu nội dung cố định và tiến độ từng phần tin nhắn. Chỉ đánh dấu đã gửi khi HTTP thành công **và** Telegram trả `ok: true`. Lỗi được retry tăng dần, có tôn trọng `retry_after`. Endpoint `POST /api/trigger-telegram` cũng dùng hàng đợi này và cần Bearer token, không gửi lặp báo cáo đã xác nhận.

Telegram không cung cấp khóa idempotency cho `sendMessage`: nếu Telegram nhận tin nhưng phản hồi bị mất, hoặc tiến trình chết trước khi lưu xác nhận, retry có thể tạo tin trùng. Tham khảo [Telegram Bot API](https://core.telegram.org/bots/api#making-requests).

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Địa chỉ lắng nghe HTTP |
| `PORT` | `3001` | Cổng HTTP |
| `DATA_DIR` | Thư mục mã nguồn | Chứa config, checkpoint, backup và token |
| `DASHBOARD_ADMIN_TOKEN` | Đọc/tạo `.admin-token` | Mã quản trị; tối thiểu 32 ký tự |

## systemd

Mẫu `traffic-dashboard.service` chạy bằng user riêng, dùng `/usr/bin/node`, mã nguồn ở `/opt/traffic-dashboard`, dữ liệu ở `/var/lib/traffic-dashboard`. Nếu Node.js được cài ở đường dẫn khác, sửa `ExecStart` tương ứng. Trước khi dùng service, tạo user hệ thống `traffic-dashboard`, cài mã nguồn/dependencies và chép cấu hình cùng **toàn bộ dữ liệu hiện có** vào `/var/lib/traffic-dashboard`. Cấp quyền thư mục dữ liệu cho user/group đó. Sau đó cài service vào `/etc/systemd/system/`, chạy `systemctl daemon-reload` và `systemctl enable --now traffic-dashboard`.

Các lệnh kiểm tra sau khi cài service:

```bash
sudo systemctl status traffic-dashboard --no-pager
sudo journalctl -u traffic-dashboard -n 50 --no-pager
curl http://127.0.0.1:3001/api/status
```

Nếu nâng cấp từ service cũ chạy `root`, dừng service trước khi chuyển dữ liệu. Không khởi động với một thư mục dữ liệu trống rồi bỏ lại lịch sử ở `/opt/traffic-dashboard`. Xem log bằng `journalctl -u traffic-dashboard`.

## Rollback

Trước nâng cấp, sao lưu cả thư mục mã nguồn/runtime, file systemd và thư mục dữ liệu thực tế. Để trở lại bản cũ:

1. Dừng service mới để ghi checkpoint cuối cùng.
2. Sao lưu riêng toàn bộ dữ liệu và cấu hình vừa phát sinh, đặc biệt `state.json`, `.admin-token` và hàng đợi Telegram.
3. Khôi phục mã nguồn, service và dữ liệu từ cùng một bản backup trước nâng cấp; chạy `systemctl daemon-reload` nếu dùng systemd.
4. Khởi động bản cũ, kiểm tra `/api/status` và các biểu đồ.

Bản 3.0.x đọc `history.json`/`hourly.json`, không đọc `state.json`. Khôi phục snapshot cũ sẽ đưa số liệu về thời điểm backup; giữ bản sao dữ liệu mới để đối chiếu hoặc chuyển đổi sau.

## Kiểm thử

```bash
npm test
npm run check
npm audit --omit=dev
```

Bộ kiểm thử dùng dữ liệu tạm và mock SNMP/Telegram; HTTP integration test chỉ bind loopback. Bao gồm chốt ngày ở nhiều timezone, lỗi một chiều, reboot/reset, đổi mapping, giờ đầu ngày, restart/backup hỏng, xác thực/validation/rate limit, report retry và ngăn poll chạy chồng.

## English

MikroTik Traffic Dashboard tracks WAN download/upload volume through SNMP Counter64. It provides hourly, daily, monthly and yearly charts, plus Telegram reports. Time buckets use Vietnam time (UTC+7), independently of the server/browser timezone. Chart.js is served locally, so the interface does not require a CDN connection.

### What's new in 3.2.3

- **Yearly Telegram reports.** Enable **Báo cáo năm** (Yearly report) in Telegram settings to receive the previous calendar year's totals from 00:02 on January 1, Vietnam time. The report uses the monthly one-line-per-WAN layout and can catch up after downtime when data is available.
- **Automatic TB display.** Dashboard summary cards, tables, charts, and new daily, monthly, and yearly Telegram reports display totals of 1024 GB or more in TB. Excel columns use GB for calculations.

Queued Telegram messages retain their original content during retries.

### What's new in 3.2

Each Hourly, Daily, Monthly and Yearly tab supports `.xlsx` export. Select a date/month/year range and up to 32 current or archived WANs, then export Overview and Detail worksheets. The optional Comparison sheet supports a custom reference period and an elapsed-period limit. Dates and amounts are native Excel values; totals, frozen headers and filters are included. Empty cells indicate missing observations, not zero traffic. Incomplete periods are labelled and zero reference totals do not produce a percentage change. All timestamps use Vietnam time. Dashboard and Telegram values switch to TB at 1024 GB. Excel columns use GB (1024³ bytes) for calculations.

Open System settings, enter the administrator token, and unlock settings to load private configuration. Discover interfaces from the saved router and select them by name. Interface IDs are generated automatically and retained when renaming or changing ports. Disabling tracking preserves history; re-enabling starts a fresh counter baseline. Configure Telegram and its daily, monthly, and yearly switches from the same dialog without restarting. A blank bot-token field preserves the saved token. Send Test sends a separate message using the entered destination; Save applies automatic-report settings. Paused reports can catch up when re-enabled. Stored SNMP communities and Telegram tokens are never returned by the settings API.

WAN columns retain their configured colors, total columns use green accents, and Excel actions use a brighter green button. On phones, filters stack into a single column, tabs form a 2×2 grid, and Safari/iOS date and month inputs stay inside the viewport.

### Quick start

Requires **Node.js 22+** and a MikroTik router with SNMP Counter64 enabled. Allow the dashboard server to read UDP 161 and configure a read-only community. REST API access and router login credentials are not required.

```bash
git clone https://github.com/manh9992/mikrotik-traffic-dashboard.git
cd mikrotik-traffic-dashboard
npm ci
cp config.example.json config.json
# Edit config.json with your router IP, SNMP community and interfaces.
npm start
```

Open `http://<server-ip>:3001`. Administrative POST endpoints require a Bearer token from `DASHBOARD_ADMIN_TOKEN` or the auto-generated, mode-0600 `.admin-token` file in `DATA_DIR`. Paste that token into the administration field in the system settings dialog. Read-only dashboard access remains available to clients that can reach the server; restrict access with your firewall/VPN/proxy and use HTTPS over untrusted networks.

### Foundation introduced in 3.1

- Fixed repeated midnight resets, missed rollover windows and incorrect cross-day hourly baselines.
- Preserve independent RX/TX counters on partial SNMP failures; detect reboot/reset and re-discover changed interface mappings.
- Protected administration, validated configuration, escaped user-provided HTML and added a restrictive script policy.
- Persistent checkpoints include counters and traffic totals; retain a backup and reject corrupt data instead of silently starting empty.
- Telegram reports cover configured/history interfaces and use a persistent outbox with retries and acknowledged delivery state.
- Removed the MikroTik script button and aligned configuration inputs across responsive layouts.
- Added regression tests and updated the affected `body-parser` dependency.

### Upgrading to 3.2.x and rollback

From 3.2.2, stop the service and back up the application and data directory. Update the source, run `npm ci`, and restart with the existing data directory. Turn on yearly reports in Telegram settings if you want them. When rolling back to 3.2.2 after a yearly report has been queued or sent, restore the pre-upgrade checkpoint because 3.2.2 cannot read yearly report entries.

From 3.1, stop the process and back up the application, `config.json`, `state.json`, `state.json.bak` and `.admin-token`. Keep the existing data directory and interface IDs, update the source, then run `npm ci` to install the Excel dependency. Node.js 22 or newer is still required. Interfaces without an `enabled` field remain enabled, and legacy Telegram configuration keeps its daily/monthly schedule. The checkpoint format remains compatible with 3.1.

From 3.0.x, keep interface IDs unchanged. On first startup without a checkpoint, the app imports the 3.x `history.json` and `hourly.json` files into `state.json`, leaving the original files untouched. Subsequent updates go to `state.json`; `.bak` retains the previous valid checkpoint. Do not delete a checkpoint as a way to reset the app: that can import stale legacy files again.

The supplied systemd unit runs as `traffic-dashboard` with data in `/var/lib/traffic-dashboard`. Create that service account and move **all existing data and configuration** before enabling the new unit. The first upgrade may repeat yesterday's Telegram report because older releases did not persist delivery receipts.

For rollback, stop the new process, preserve its latest checkpoint/configuration separately, and restore the application, service and data from the same pre-upgrade backup. Version 3.0.x does not read `state.json`; restoring an old snapshot also restores its point-in-time totals.

### Measurement and delivery limits

Counters and totals are checkpointed together every five minutes and at hour boundaries, report delivery and shutdown. Traffic measured after an outage is assigned to the successful sample's time bucket; exact historical splits and counters lost before a router reset cannot be reconstructed. Older inaccurate totals are preserved rather than guessed. Telegram retries after failures and restarts, but a lost acknowledgement can still cause a duplicate message.

Run `npm test`, `npm run check` and `npm audit --omit=dev` to verify an installation. Tests use temporary data and mocked SNMP/Telegram; API integration tests bind only to loopback.

## License

MIT.
