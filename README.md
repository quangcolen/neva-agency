# NEVA AGENCY

Web tạo video chuyển động bằng AI: ghép ảnh nhân vật với video mẫu, chữ → video, ảnh → video, nâng chất lượng ×2/×4. Có tài khoản, lượt (credit), thanh toán QR ngân hàng tự động, mã kích hoạt, giới thiệu nhận hoa hồng và trang quản trị.

## Dùng với Claude

Tải file ZIP này lên cuộc trò chuyện với Claude và nói: *"Đọc CLAUDE.md và hướng dẫn tôi đưa app NEVA AGENCY lên mạng để dùng."* File `CLAUDE.md` có đủ các bước triển khai (Render.com, VPS Docker, chạy trên máy), bật thanh toán và bật AI thật.

## Chạy thử

Cần Node.js ≥ 22.5 và ffmpeg (ffmpeg chỉ dùng cho chế độ demo `mock`).

```bash
npm install
cp .env.example .env    # sửa giá trị
node --env-file=.env src/server.js
```

Mở http://localhost:3000. Tài khoản đăng ký bằng `ADMIN_EMAIL` sẽ là quản trị viên (Cài đặt → Quản trị).

Ở chế độ `AI_PROVIDER=mock`, máy chủ tự tạo video MP4 thật bằng ffmpeg (không phải AI) để bạn thử trọn luồng mà không tốn tiền.

## Bật AI thật

1. Tạo token ở replicate.com, đặt `AI_PROVIDER=replicate` và `REPLICATE_API_TOKEN`.
2. Chọn model cho từng loại (`REPLICATE_MODEL_*`). Tên trường input mỗi model khác nhau: sửa hàm `buildInput()` trong `src/providers.js` cho khớp trang model.
3. `BASE_URL` phải là địa chỉ công khai (https) để Replicate tải được ảnh/video đầu vào qua link có chữ ký.

Muốn dùng nhà cung cấp khác (Kling, fal.ai, API tự host Wan Animate…): viết thêm một object có `submit()` và `poll()` trong `src/providers.js`.

## Thanh toán

- Người dùng chọn gói → hệ thống tạo đơn với nội dung chuyển khoản `NVxxxxxxxx` và ảnh QR VietQR.
- Cấu hình webhook của SePay (hoặc Casso) trỏ về `POST /api/payments/webhook`, header `Authorization: Apikey <PAYMENT_WEBHOOK_KEY>`. Khi tiền về, đơn được đánh dấu đã trả, lượt được cộng và người giới thiệu nhận hoa hồng.
- Quản trị viên cũng có thể bấm xác nhận đơn bằng tay.

## Cấu trúc

```
src/config.js     giá, gói lượt, loại video, ngân hàng, model
src/db.js         SQLite (node:sqlite), bảng và hàm cộng/trừ lượt
src/server.js     API REST (auth, uploads, jobs, credits, orders, referral, admin)
src/worker.js     vòng nền: gửi job cho AI, kiểm tra kết quả, hoàn lượt khi lỗi
src/providers.js  mock (ffmpeg) và Replicate
public/           giao diện SPA (HTML/CSS/JS thuần, route dạng #/create)
data/             database, file tải lên, video kết quả (tự tạo)
```

## API chính

| Method | Path | Mô tả |
|---|---|---|
| POST | /api/auth/register, /api/auth/login, /api/auth/logout | Tài khoản (cookie JWT) |
| GET | /api/session, /api/me/stats | Phiên, thống kê |
| POST | /api/uploads | Tải ảnh/video (multipart `file`) |
| POST | /api/jobs | `{ kind: motion\|t2v\|i2v\|upscale, prompt, options, items: [{imageId, videoId, sourceJobId}] }` |
| GET | /api/jobs, /api/jobs/:id, /api/jobs/:id/download | Danh sách, chi tiết, tải video |
| POST | /api/jobs/:id/retry, /api/jobs/:id/hide | Tạo lại, ẩn |
| GET/POST | /api/credits, /api/credits/redeem | Số dư/lịch sử, nhập mã |
| POST/GET | /api/orders, /api/orders/:id | Tạo đơn QR, kiểm tra trạng thái |
| POST | /api/payments/webhook | Webhook ngân hàng |
| GET/POST | /api/referral, /api/referral/convert | Giới thiệu, đổi hoa hồng |
| GET/POST | /api/admin/overview, /api/admin/codes, /api/admin/orders/:id/confirm | Quản trị |

## Trước khi đưa lên thật

- Đổi `JWT_SECRET`, `PAYMENT_WEBHOOK_KEY`; chạy sau HTTPS (Nginx/Caddy).
- Thêm giới hạn tần suất (rate limit) cho đăng nhập/đăng ký, và captcha nếu bị spam tài khoản để lấy lượt tặng.
- Sao lưu thư mục `data/`. Thêm việc dọn file cũ nếu ổ đĩa đầy.
- Video kết quả ở `/files/o/<uuid>.mp4` ai có link cũng xem được (tên ngẫu nhiên, khó đoán).
