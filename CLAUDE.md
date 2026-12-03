# Hướng dẫn cho Claude: NEVA AGENCY

Bạn (Claude) đang nhận mã nguồn hoàn chỉnh của **NEVA AGENCY**, web tạo video chuyển động bằng AI, giao diện tiếng Việt. App đã chạy được: KHÔNG viết lại từ đầu, KHÔNG chuyển sang framework khác, KHÔNG biến nó thành artifact HTML tĩnh. Việc của bạn là giúp chủ app **đưa app lên mạng để dùng thật**, rồi tuỳ chỉnh nếu được yêu cầu. Trả lời chủ app bằng tiếng Việt, từng bước, dễ hiểu cho người không chuyên.

## App gồm những gì

- Backend Node.js ≥ 22.5 + Express 5, database SQLite tích hợp sẵn (`node:sqlite`, không cần cài database riêng).
- Frontend HTML/CSS/JS thuần trong `public/` (không cần build), được chính server phục vụ.
- Tính năng: đăng ký/đăng nhập, tạo video (chuyển động theo video mẫu, chữ → video, ảnh → video, nâng chất lượng), danh sách tác vụ, lượt (credit), mua lượt qua QR ngân hàng (VietQR) + webhook tự cộng lượt, mã kích hoạt, giới thiệu nhận hoa hồng, trang quản trị.
- AI: `AI_PROVIDER=mock` tạo video demo bằng ffmpeg (miễn phí, không phải AI). `AI_PROVIDER=replicate` gọi AI thật trên Replicate.

**Quan trọng:** app cần một máy chủ chạy liên tục + ổ đĩa lưu trữ (database, ảnh, video). Nó KHÔNG chạy được trong cửa sổ chat Claude, trên GitHub Pages, Netlify/Vercel static. Hãy dùng một trong các cách dưới.

## Cách 1 (khuyên dùng): Render.com, gần như không cần gõ lệnh

File `render.yaml` và `Dockerfile` đã có sẵn.

1. Tạo tài khoản GitHub, tạo repo mới (Private), tải toàn bộ file trong ZIP này lên repo (kéo thả trên web GitHub được; KHÔNG tải thư mục `node_modules` hay `data`).
2. Tạo tài khoản render.com → **New → Blueprint** → chọn repo vừa tạo → Render đọc `render.yaml`.
3. Điền các biến được hỏi:
   - `ADMIN_EMAIL`: email chủ app (tài khoản đăng ký bằng email này thành quản trị viên).
   - `BANK_BIN`, `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME`: tài khoản nhận tiền. BIN là mã ngân hàng theo VietQR (ví dụ MB Bank 970422, Vietcombank 970436, Techcombank 970407, ACB 970416, VPBank 970432, BIDV 970418, VietinBank 970415, TPBank 970423).
   - `BASE_URL`: để trống (app tự nhận địa chỉ `.onrender.com`). Nếu gắn tên miền riêng thì điền `https://ten-mien.com`.
   - `REPLICATE_API_TOKEN`: để trống khi chạy demo.
4. Bấm Apply. Gói `starter` + ổ đĩa 5 GB có phí (khoảng 7–8 USD/tháng). Gói free của Render không có ổ đĩa nên dữ liệu sẽ mất khi khởi động lại: chỉ dùng để xem thử.
5. Mở địa chỉ Render cấp, đăng ký bằng `ADMIN_EMAIL` → vào **Cài đặt** thấy mục **Quản trị**.

## Cách 2: VPS (Ubuntu) có Docker

```bash
docker build -t neva-agency .
docker run -d --name neva -p 80:3000 -v neva-data:/data --restart unless-stopped \
  -e ADMIN_EMAIL=chu@app.com -e BASE_URL=https://ten-mien.com \
  -e JWT_SECRET=$(openssl rand -hex 32) -e PAYMENT_WEBHOOK_KEY=$(openssl rand -hex 16) \
  -e BANK_BIN=970422 -e BANK_ACCOUNT=123456789 -e BANK_ACCOUNT_NAME="NGUYEN VAN A" \
  neva-agency
```

Đặt Caddy hoặc Nginx phía trước để có HTTPS. Railway.app cũng chạy được (dùng Dockerfile, gắn Volume vào `/data`).

## Cách 3: chạy trên máy tính để thử

Cần Node.js 22.5 trở lên và ffmpeg.

```bash
npm install
cp .env.example .env
node --env-file=.env src/server.js
```

Mở http://localhost:3000.

## Bật thanh toán tự động

1. Đăng ký SePay (sepay.vn), liên kết tài khoản ngân hàng ở trên.
2. Trong SePay tạo Webhook: URL `<BASE_URL>/api/payments/webhook`, kiểu xác thực **API Key**, giá trị = biến `PAYMENT_WEBHOOK_KEY` (trên Render xem trong tab Environment).
3. Khách chuyển khoản đúng nội dung `NVxxxxxxxx` → lượt tự cộng. Không có webhook thì quản trị viên bấm "Xác nhận đã nhận tiền" trong trang Quản trị.

## Bật AI thật

1. Tạo tài khoản replicate.com, nạp tiền, lấy API token.
2. Đặt `AI_PROVIDER=replicate`, `REPLICATE_API_TOKEN=<token>`. `BASE_URL` phải là https công khai.
3. Model mặc định nằm trong `src/config.js` (`replicateModels`), có thể đổi bằng biến `REPLICATE_MODEL_MOTION`, `REPLICATE_MODEL_T2V`, `REPLICATE_MODEL_I2V`, `REPLICATE_MODEL_UPSCALE`.
4. **Việc bạn (Claude) phải làm khi bật AI thật:** mở trang model trên Replicate (tab API), đối chiếu tên trường input với hàm `buildInput()` trong `src/providers.js` và sửa cho khớp. Tên model và trường input mặc định CHƯA được kiểm chứng với tài khoản thật. Chạy thử một video, xem trang Tác vụ; nếu lỗi, đọc log server.
5. Đổi nhà cung cấp khác (fal.ai, Kling, API tự host...): thêm một object có `submit(job, inputs)` và `poll(job)` trong `src/providers.js` theo mẫu `replicate`, rồi chọn nó trong `export const provider`.

## Tuỳ chỉnh thường gặp (chỉ sửa đúng chỗ)

| Muốn đổi | Sửa ở |
|---|---|
| Tên app | biến `SITE_NAME` |
| Giá gói, số lượt mỗi gói | `packages` trong `src/config.js` |
| Số lượt tốn cho mỗi loại video | `kinds` trong `src/config.js` |
| Lượt tặng khi đăng ký, % hoa hồng | biến `SIGNUP_BONUS`, `REFERRAL_RATE` |
| Màu sắc | biến CSS đầu file `public/style.css` (`--accent`, `--bg`...) |
| Chữ trên giao diện | `public/app.js` |
| Link Zalo hỗ trợ | biến `SUPPORT_URL`, `COMMUNITY_URL` |

## Bản đồ mã nguồn

```
src/server.js     toàn bộ API (auth, uploads, jobs, credits, orders, webhook, referral, admin)
src/worker.js     vòng nền 3 giây: gửi job cho AI, lấy kết quả, hoàn lượt khi lỗi, hết hạn đơn
src/providers.js  mock (ffmpeg) và Replicate
src/db.js         bảng SQLite, hàm changeCredits()
src/config.js     mọi thiết lập kinh doanh
public/           giao diện SPA, route dạng #/home #/create #/jobs #/credits #/referral #/settings
data/             (tự tạo) app.db, uploads/, outputs/ — đây là dữ liệu thật, phải sao lưu
```

Quy tắc khi sửa: mọi thay đổi lượt đi qua `changeCredits()` bên trong `tx()`; trừ lượt trước khi tạo job, hoàn lượt khi job lỗi (đã có trong `worker.js`). Thông báo lỗi hiển thị cho người dùng viết bằng tiếng Việt.

## Trước khi mở cho khách thật

- `JWT_SECRET`, `PAYMENT_WEBHOOK_KEY` phải là chuỗi ngẫu nhiên (Render tự tạo).
- Bắt buộc HTTPS.
- Nên thêm giới hạn tần suất đăng nhập/đăng ký và captcha (Cloudflare Turnstile) để chống lập tài khoản ảo lấy lượt tặng; hiện chưa có.
- Sao lưu ổ `/data` định kỳ.
