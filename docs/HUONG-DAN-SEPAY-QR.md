# Hướng dẫn chạy & liên kết thanh toán VietQR 15 phút (SePay)

## 1. Chạy thử ngay trên máy (chế độ DEV giả lập – chưa cần tài khoản ngân hàng)
Mở 2 cửa sổ terminal tại thư mục dự án:

```powershell
# Terminal 1 – Khởi động máy chủ thanh toán QR (cổng 3001)
npm run server

# Terminal 2 – Khởi động giao diện ABC English (cổng 5173, tự proxy /api -> 3001)
npm run dev
```

1. Đăng nhập tài khoản `ketoan` (mật khẩu `123456`).
2. Mở **Học phí** → bấm **Thu học phí** cho một học viên còn nợ → chọn Hình thức **Chuyển khoản** → bấm **Tạo mã QR 15 phút**.
3. Dùng các nút **Mô phỏng Webhook SePay** (*CK đủ*, *CK thiếu 50%*, *CK dư +200.000đ*, *CK muộn sau 15p*) để kiểm chứng toàn bộ luồng tự lập phiếu thu, xác nhận chỗ ≥ 50% và cộng phần dư vào Số dư học viên.

---

## 2. Liên kết ngân hàng THẬT qua SePay (`my.sepay.vn`)
1. Sao chép tệp `.env.example` thành `.env` tại thư mục gốc dự án và điền thông tin thật:
   ```env
   PAYMENT_PORT=3001
   SEPAY_BANK=MB
   SEPAY_ACCOUNT=0987654321
   SEPAY_ACCOUNT_NAME=NGUYEN VAN A
   SEPAY_API_KEY=chuoi_bi_mat_tu_dat_cua_ban
   QR_TTL_MINUTES=15
   ALLOW_SIMULATE=0
   ```
   *(Lưu ý: `.env` và `server/data/` đã có trong `.gitignore` nên không bị đẩy lên Git.)*

2. Chạy `npm run server`, sau đó mở đường hầm HTTPS công khai để SePay gọi được Webhook về máy bạn:
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:3001
   ```
   *(Hoặc dùng `ngrok http 3001`.)*

3. Đăng nhập **my.sepay.vn** → **Tích hợp Webhooks** → **Thêm Webhook**:
   - **URL nhận Webhook:** `https://<domain-tunnel-cua-ban>/api/webhooks/sepay`
   - **Kiểu chứng thực:** `API Key`
   - **API Key:** nhập đúng giá trị `SEPAY_API_KEY` trong tệp `.env`
   - **Sự kiện:** `Có tiền vào`

4. Tạo mã QR 15 phút trên phần mềm (có thể nhập thử `2000` đồng) và dùng app ngân hàng quét chuyển thật → sau 3–10 giây, màn hình tự nhảy **Thanh toán thành công** và lập phiếu thu `PTxxxxx`.
