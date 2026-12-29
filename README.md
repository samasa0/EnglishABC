# Trung tâm Tiếng Anh ABC English – Hệ thống Quản lý Đào tạo, Tuyển sinh & Học phí

> **Nói tự tin, bắt đầu từ hôm nay.**

Hệ thống gồm **3 thành phần chạy đồng bộ**:
- **Cổng quản trị nội bộ** (`http://localhost:5173`) — React 19 + Vite 8 + Tailwind CSS 4.
- **Website tuyển sinh công khai, Kiểm tra đầu vào AI & Cổng Phụ huynh/Học sinh** (`http://localhost:5180`).
- **Máy chủ Backend Node.js** (`http://127.0.0.1:3001`) — xử lý thanh toán **VietQR SePay đếm ngược 15 phút**, đồng bộ 2 chiều Cổng Phụ huynh và **4 API AI** (Google Gemini 2.5 Flash kèm bộ phân tích học thuật nội bộ dự phòng, không cần cài thư viện ngoài).

---

## 1. Yêu cầu môi trường & Cấu hình nhanh

1. Cài **Node.js bản LTS (khuyến nghị Node 20+ / 24)** tại https://nodejs.org.
2. Cài thư viện lần đầu:
   ```bash
   npm install
   ```
3. *(Tùy chọn)* Tạo file `.env` từ mẫu [`.env.example`](.env.example) nếu muốn bật **Webhook SePay thật** hoặc **Google Gemini AI thật**:
   ```env
   # Thanh toán VietQR & Webhook SePay
   PAYMENT_PORT=3001
   SEPAY_BANK=MB
   SEPAY_ACCOUNT=so_tai_khoan_ngan_hang
   SEPAY_ACCOUNT_NAME=TRUNG TAM TIENG ANH ABC ENGLISH
   SEPAY_API_KEY=chuoi_bi_mat_khop_webhook_sepay
   QR_TTL_MINUTES=15
   ALLOW_SIMULATE=1

   # Tích hợp Google Gemini AI (bỏ trống sẽ chạy bộ AI học thuật nội bộ)
   GEMINI_API_KEY=
   GEMINI_MODEL=gemini-2.5-flash
   ```
   Xem hướng dẫn chi tiết gắn Webhook SePay tại [`docs/HUONG-DAN-SEPAY-QR.md`](docs/HUONG-DAN-SEPAY-QR.md).

---

## 2. Các lệnh chạy hệ thống

### Chạy đầy đủ chế độ phát triển (khuyến nghị khi demo)
Mở **2 cửa sổ terminal** tại thư mục gốc dự án:

- **Terminal 1** — Chạy đồng thời **Backend cổng `3001`** + **Cổng nội bộ cổng `5173`**:
  ```bash
  npm run dev:all
  ```
- **Terminal 2** — Chạy **Website công khai, Kiểm tra đầu vào AI & Cổng Phụ huynh cổng `5180`**:
  ```bash
  npm run dev:web
  ```
- **Terminal 3 *(tùy chọn, chỉ khi test chuyển khoản ngân hàng thật qua SePay Webhook)*** — Mở đường hầm HTTPS trỏ về cổng `3001`:
  ```bash
  npm run tunnel
  ```

### Bảng tổng hợp toàn bộ lệnh `npm`
| Lệnh | Công dụng |
|---|---|
| `npm run dev:all` | Khởi động đồng thời Backend thanh toán/AI (`3001`) và Cổng nội bộ (`5173`) |
| `npm run dev:web` | Khởi động Website tuyển sinh công khai, Kiểm tra đầu vào AI & Cổng Phụ huynh (`5180`) |
| `npm run dev` | Chỉ chạy giao diện Cổng nội bộ (`5173`) |
| `npm run server` | Chỉ chạy máy chủ Backend Node.js (`3001`) |
| `npm run tunnel` | Mở Cloudflare Tunnel HTTPS trỏ tới `http://127.0.0.1:3001` cho SePay Webhook |
| `npm test` | Chạy **151 ca kiểm thử tự động** luật nghiệp vụ, phân quyền & cô lập 4 cơ sở |
| `npm run test:qr` | Chạy kiểm thử tự động **Backend VietQR SePay, Bảo mật Tunnel, Cổng Phụ huynh & 4 API AI** |
| `npm run build` | Đóng gói bản production Cổng nội bộ (thư mục `dist/`) |
| `npm run build:web` | Đóng gói bản production Website công khai (thư mục `dist-web/`) |
| `npm run preview` | Chạy xem trước bản đóng gói Cổng nội bộ (`dist/`) |
| `npm run preview:web` | Chạy xem trước bản đóng gói Website công khai (`dist-web/`) |

### Các địa chỉ truy cập chính
- **Cổng quản trị nội bộ:** http://localhost:5173/
- **Website tuyển sinh + Trợ lý AI 24/7:** http://localhost:5180/
- **Kiểm tra đầu vào online (chấm Writing + lộ trình 3 tháng AI):** http://localhost:5180/#/kiem-tra-dau-vao
- **Cổng Phụ huynh & Học sinh (TKB · Điểm danh · AI tiến độ · Thông báo · Nộp học phí VietQR):** http://localhost:5180/#/nop-hoc-phi
- **Kiểm tra trạng thái Backend / SePay / AI:** http://127.0.0.1:3001/api/health

> **Mẹo trên Windows PowerShell:** Nếu gặp lỗi trùng cổng `3001` / `5173` khi mở terminal mới mà quên tắt cửa sổ cũ, chạy lệnh sau rồi chạy lại `npm run dev:all`:
> ```powershell
> Get-NetTCPConnection -LocalPort 3001,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
> ```

---

## 3. Tài khoản demo

### Cổng nội bộ (`http://localhost:5173` · mật khẩu mẫu: `123456`)
| Nhóm vai trò | Tên đăng nhập | Phạm vi dữ liệu |
|---|---|---|
| **Chủ trung tâm** | `chutrungtam` | Toàn hệ thống (4 cơ sở), quản lý nhân sự, danh mục, báo cáo, sao lưu, duyệt đơn liên cơ sở |
| **Kế toán** | `ketoan` | Toàn hệ thống — thu học phí, VietQR SePay, chia đợt, nhắc học phí (`fee`), thu chi & bảng thù lao |
| **Giáo viên** | `gv1`, `gv2` | Lịch dạy, điểm danh + điểm BTVN, bảng điểm 4 kỹ năng & nút **AI viết** nhận xét |
| **Ghi danh cơ sở** | `ghidanhcoso1` (Cầu Giấy), `ghidanhcoso2` (Hà Đông), `ghidanhcoso3` (Thanh Xuân), `ghidanhcoso4` (Long Biên) | Cô lập hoàn toàn theo đúng cơ sở (khách tư vấn, học viên riêng, đăng ký, yêu cầu, nhắc lịch khai giảng & vắng học) |
| **Quản lý cơ sở** | `quanlycoso1`..`quanlycoso4` | Cô lập theo đúng cơ sở — tạo/mở/hủy lớp, chấm công GV, duyệt đơn nội bộ *(Chủ trung tâm đặt mật khẩu lần đầu tại mục **Nhân viên**)* |

### Cổng Phụ huynh & Học sinh (`http://localhost:5180/#/nop-hoc-phi`)
- **Phụ huynh:** Mã `HV0002` · SĐT `0913100102` (có sẵn dữ liệu điểm danh, điểm 4 kỹ năng, lời nhắc & AI cảnh báo tiến độ).
- **Học sinh:** Mã `HV0011` · SĐT `0470` (có công nợ để thử thanh toán VietQR 15 phút & đồng bộ nhắc học phí từ Kế toán).
- **Học sinh:** Mã `HV0018` · SĐT `0729` (có lớp đã đóng đủ và lớp đợt mới chờ đóng phí).

---

## 4. Tính năng nổi bật

- **Nghiệp vụ trung tâm đầy đủ & chặt chẽ:** Quản lý 4 cơ sở Hà Nội (Cầu Giấy, Hà Đông, Thanh Xuân, Long Biên), 6 khóa học (KID, A1, A2, B1, B2, IELTS Foundation 5.0), sĩ số 10–20 HV/lớp, xác nhận chỗ khi đóng ≥ 50%, giữ chỗ 7 ngày, chia đợt tối đa 12 đợt, giảm giá/học bổng, chuyển lớp, bảo lưu 3 tháng, học bù tối đa 2 buổi, chấm công GV & tính thù lao theo ca đã duyệt, xuất/nhập Excel (`.xlsx`), sao lưu tự động & nhật ký kiểm toán.
- **Phân quyền & cô lập đa cơ sở nhiều lớp:** Khóa cả ở tầng giao diện (`branchView`) lẫn tầng lõi nghiệp vụ (`rules.js`), tự động ẩn hồ sơ liên cơ sở ở danh sách Học viên cơ sở và khóa `403` toàn bộ API nội bộ khi đi qua Cloudflare Tunnel.
- **Thanh toán VietQR SePay 15 phút & Cổng Phụ huynh 2 chiều:** Tự tạo mã VietQR có nội dung chuyển khoản `ABCxxxxxx`, đồng hồ đếm ngược 15 phút, SSE thời gian thực, xử lý đủ 5 tình huống Webhook (đúng tiền, thiếu tiền, thừa tiền cộng số dư, chuyển muộn, chống trùng giao dịch `idempotency`), tự đồng bộ lời nhắc từ Kế toán/Ghi danh sang Cổng Phụ huynh.
- **4 điểm chạm AI thực tế (kèm dòng Căn cứ đối chiếu số liệu thật):**
  1. **Trợ lý AI Tư vấn Tuyển sinh 24/7** trên Website công khai (`5180`).
  2. **AI Kiểm tra đầu vào (`5180/#/kiem-tra-dau-vao`)**: chấm phần Viết (Writing), chỉ lỗi ngữ pháp/từ vựng + bài mẫu cải thiện, phân tích mạnh/yếu từng kỹ năng, lọc lớp theo khung giờ & ngân sách, lập lộ trình 3 tháng theo từng tuần.
  3. **AI Viết nhận xét tự động cho Giáo viên** (`5173` → Bảng điểm → Nhận xét → nút `AI viết`).
  4. **AI Theo dõi tiến độ, Điều chỉnh lộ trình & Cảnh báo mục tiêu** cho Phụ huynh & Học sinh (`5180/#/nop-hoc-phi` → tab *Điểm danh & Học tập*).

---

## 5. Cấu trúc dự án

- `src/lib/rules.js` — toàn bộ luật nghiệp vụ, kiểm tra chéo cơ sở & phân quyền lõi; `seed.js` dữ liệu mẫu; `tests.js` 151 ca kiểm thử tự động (`npm test`).
- `src/lib/branch-db.js`, `src/lib/balance.js`, `src/lib/audit.js` — cô lập dữ liệu cơ sở, sổ số dư FIFO và nhật ký kiểm toán.
- `src/store.jsx` — quản lý trạng thái, `localStorage`, sao lưu tự động và đồng bộ 2 chiều với máy chủ cổng `3001`.
- `src/pages/` — các màn hình nội bộ (`pages.jsx`, `master.jsx`, `ops.jsx`, `admission.jsx`, `public.jsx`) và công khai (`landing.jsx`, `placement-test.jsx`, `parent-portal.jsx`).
- `src/ai-advisor.jsx`, `src/qr-checkout.jsx`, `src/lib/ai-client.js`, `src/lib/qr-payment.js`, `src/lib/portal-snapshot.js` — giao diện & client kết nối AI, VietQR và Cổng Phụ huynh.
- `server/` — máy chủ Backend Node.js (`index.js`, `config.js`, `qr-store.js`, `portal-store.js`, `ai-service.js`, `dev-all.mjs`, `test-qr.mjs`).
- `docs/` — tài liệu Use Case (`USECASE.md`), Activity Diagram (`ACTIVITY.md`) và hướng dẫn SePay (`HUONG-DAN-SEPAY-QR.md`).
