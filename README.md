# MikroTik Traffic Dashboard v3.1.0

Dashboard Node.js theo dõi Download/Upload qua SNMP Counter64, có biểu đồ giờ/ngày/tháng/năm và báo cáo Telegram. Số liệu và giao diện dùng múi giờ Việt Nam (`Asia/Ho_Chi_Minh`), độc lập với múi giờ máy chủ và trình duyệt.

[Release v3.1.0](https://github.com/manh9992/mikrotik-traffic-dashboard/releases/tag/v3.1.0) · [English](#english)

![MikroTik Traffic Dashboard 3.1 — dữ liệu minh họa](screenshot.png)

*Ảnh sử dụng dữ liệu minh họa, không phải số liệu của một hệ thống thật.*

## Điểm mới trong 3.1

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
- `body-parser` được cập nhật lên bản đã vá 1.20.6; bổ sung 26 kiểm thử hồi quy cho số liệu, lưu trữ, SNMP, API và Telegram.

## Cài mới

Yêu cầu Node.js **22 trở lên**, RouterOS có SNMP Counter64 và kết nối UDP 161 từ máy chủ tới router. Không cần REST API hoặc dịch vụ `api`, `api-ssl`, `www` trên router.

```bash
git clone --branch v3.1.0 https://github.com/manh9992/mikrotik-traffic-dashboard.git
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

```bash
npm start
```

Mở `http://<ip-may-chu>:3001`. Dashboard chỉ đọc có thể xem trong mạng được phép truy cập máy chủ. Mọi API quản trị cần Bearer token.

## Mã quản trị và kết nối an toàn

Lần chạy đầu, ứng dụng tạo file `.admin-token` trong thư mục dữ liệu, chỉ chủ file được đọc/ghi (`0600`). Đọc file này trên máy chủ rồi nhập vào ô **Mã quản trị Dashboard** trong phần **Hệ thống**. Khi chạy trực tiếp trong thư mục dự án, dùng `cat .admin-token`; với service mẫu, dùng `sudo cat /var/lib/traffic-dashboard/.admin-token`. Mã không được gửi qua API cấu hình hoặc lưu trong localStorage; đóng cửa sổ cấu hình sẽ xóa mã khỏi ô nhập.

Có thể đặt biến môi trường `DASHBOARD_ADMIN_TOKEN` thay cho file, dài 32–256 ký tự ASCII không chứa khoảng trắng. Không đưa token vào URL hay commit vào Git. Xoay token bằng cách thay biến môi trường hoặc nội dung file rồi restart.

Token bảo vệ thao tác quản trị; trang xem và các API đọc vẫn công khai với những máy truy cập được cổng dashboard. Dùng firewall/VPN để giới hạn người xem; khi truy cập ngoài mạng tin cậy, đặt dashboard sau reverse proxy HTTPS có kiểm soát truy cập. Đặt `HOST=127.0.0.1` nếu proxy nằm trên cùng máy.

SNMP v2c truyền community không mã hóa: chỉ dùng trên mạng quản trị tin cậy hoặc qua VPN, giới hạn nguồn bằng IP và chỉ cấp quyền đọc. Hướng dẫn: [MikroTik SNMP](https://help.mikrotik.com/docs/spaces/ROS/pages/8978519/SNMP).

## Nâng cấp từ 3.0.x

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

Điền `telegram.bot_token` và `telegram.chat_id` trong `config.json`, rồi restart. Để trống cả hai để tắt báo cáo.

Báo cáo ngày đến hạn sau khi qua 00:00; báo cáo tháng đến hạn từ 00:01 ngày đầu tháng. Scheduler chạy khoảng 30 giây một vòng, gửi tối đa một phần tin nhắn mỗi vòng. SNMP lỗi không làm tắt việc gửi các số liệu đã ghi nhận. Khởi động muộn hoặc mạng Telegram lỗi sẽ gửi bù những báo cáo chưa được xác nhận từ thời điểm kích hoạt bộ báo cáo.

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

### Quick start

Requires **Node.js 22+** and a MikroTik router with SNMP Counter64 enabled. Allow the dashboard server to read UDP 161 and configure a read-only community. REST API access and router login credentials are not required.

```bash
git clone --branch v3.1.0 https://github.com/manh9992/mikrotik-traffic-dashboard.git
cd mikrotik-traffic-dashboard
npm ci
cp config.example.json config.json
# Edit config.json with your router IP, SNMP community and interfaces.
npm start
```

Open `http://<server-ip>:3001`. Administrative POST endpoints require a Bearer token from `DASHBOARD_ADMIN_TOKEN` or the auto-generated, mode-0600 `.admin-token` file in `DATA_DIR`. Paste that token into the administration field in the system settings dialog. Read-only dashboard access remains available to clients that can reach the server; restrict access with your firewall/VPN/proxy and use HTTPS over untrusted networks.

### What changed in 3.1

- Fixed repeated midnight resets, missed rollover windows and incorrect cross-day hourly baselines.
- Preserve independent RX/TX counters on partial SNMP failures; detect reboot/reset and re-discover changed interface mappings.
- Protected administration, validated configuration, escaped user-provided HTML and added a restrictive script policy.
- Persistent checkpoints include counters and traffic totals; retain a backup and reject corrupt data instead of silently starting empty.
- Telegram reports cover configured/history interfaces and use a persistent outbox with retries and acknowledged delivery state.
- Removed the MikroTik script button and aligned configuration inputs across responsive layouts.
- Added 26 regression tests and updated the affected `body-parser` dependency.

### Upgrading and rollback

Stop the old process and back up the application, service definition and data before upgrading. Keep interface IDs unchanged. On first startup without a checkpoint, the app imports the 3.x `history.json` and `hourly.json` files into `state.json`, leaving the original files untouched. Subsequent updates go to `state.json`; `.bak` retains the previous valid checkpoint. Do not delete a checkpoint as a way to reset the app: that can import stale legacy files again.

The supplied systemd unit runs as `traffic-dashboard` with data in `/var/lib/traffic-dashboard`. Create that service account and move **all existing data and configuration** before enabling the new unit. The first upgrade may repeat yesterday's Telegram report because older releases did not persist delivery receipts.

For rollback, stop the new process, preserve its latest checkpoint/configuration separately, and restore the application, service and data from the same pre-upgrade backup. Version 3.0.x does not read `state.json`; restoring an old snapshot also restores its point-in-time totals.

### Measurement and delivery limits

Counters and totals are checkpointed together every five minutes and at hour boundaries, report delivery and shutdown. Traffic measured after an outage is assigned to the successful sample's time bucket; exact historical splits and counters lost before a router reset cannot be reconstructed. Older inaccurate totals are preserved rather than guessed. Telegram retries after failures and restarts, but a lost acknowledgement can still cause a duplicate message.

Run `npm test`, `npm run check` and `npm audit --omit=dev` to verify an installation. Tests use temporary data and mocked SNMP/Telegram; API integration tests bind only to loopback.

## License

MIT.
