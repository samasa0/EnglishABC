# Đưa website tuyển sinh lên mạng

Dự án có **hai bản** dùng chung mã nguồn:

| | Phần mềm nội bộ | Website tuyển sinh |
|---|---|---|
| Lệnh | `npm run build` → thư mục `dist` | `npm run build:web` → thư mục `dist-web` |
| Ai dùng | Nhân viên, tại máy trung tâm (`localhost:5173`) | Khách trên mạng |
| Có đăng nhập, quản lý | Có | **Không** (chỉ có trang chủ) |
| Dữ liệu khóa học, lớp | Lấy trực tiếp từ phần mềm | Từ tệp `public/site-data.json` bạn xuất ra |
| Form tư vấn | Nhập khách vào mục **Tư vấn** từ tệp Excel hoặc CSV | Gửi tới **Google Sheets** (hoặc dịch vụ form) |
| Lên Google | Không (`noindex`) | Có (thẻ SEO, `robots.txt`, `sitemap.xml`) |

Phần mềm nội bộ mở thẳng màn hình đăng nhập. Khi đưa website tuyển sinh lên mạng, dùng thư mục `dist-web`.

## Bước 1. Điền thông tin thật vào `src/site.config.js`
- `hotline`, `zalo`, `email`, `facebook`, `hours`, `url`.
- Ảnh: chép vào `public/images/`, rồi điền `heroImage` và `gallery`.
- `testimonials` (cảm nhận), `results` (kết quả thi), `outcomeGuarantee` (cam kết đầu ra). Chỉ ghi thông tin có thật và đã được học viên/phụ huynh đồng ý.
- `extraStats`: con số thật trung tâm tự nhập (vd "10+ năm kinh nghiệm"). Con số tự tính chỉ hiện khi đạt ngưỡng `statsMin`, nên trang không còn hiện "0 lượt hoàn thành".

Website ẩn các mục chưa có nội dung. Xem trước bằng `npm run preview:web` sau khi đóng gói.

Ảnh, bằng cấp và điểm IELTS của giáo viên nhập trong phần mềm: **Danh mục → Giáo viên → Sửa**.

## Bước 2. Tạo nơi nhận form bằng Google Sheets (miễn phí)
1. Tạo một Google Sheet mới, chọn **Tiện ích mở rộng → Apps Script**.
2. Xóa mã có sẵn, dán đoạn dưới. Muốn nhận email mỗi khi có khách thì điền `NOTIFY_EMAIL`.
3. Bấm **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**. Mục "Thực thi với tư cách" chọn **Tôi**, mục "Ai có quyền truy cập" chọn **Bất kỳ ai**. Cấp quyền khi được hỏi.
4. Sao chép **URL ứng dụng web** (kết thúc bằng `/exec`) và dán vào `src/site.config.js`:
   `lead: { type: 'google-sheets', endpoint: 'https://script.google.com/macros/s/.../exec' }`

```js
const SHEET = 'Khách tư vấn';
const NOTIFY_EMAIL = ''; // vd 'tuvan@abcenglish.vn' – để trống nếu không cần email báo

function doPost(e) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
    if (sh.getLastRow() === 0) sh.appendRow(['Thời gian', 'Họ tên', 'Điện thoại', 'Nhu cầu', 'Khóa học', 'Cơ sở', 'Lớp quan tâm', 'Ghi chú', 'Trang']);
    const t = (v) => { const s = String(v || '').slice(0, 500); return /^[=+\-@]/.test(s) ? "'" + s : s; }; // chặn chèn công thức
    const phone = String(d.phone || '').replace(/[^\d+]/g, '').slice(0, 15);
    if (!d.name || phone.length < 9) return out('invalid');
    const when = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm');
    sh.appendRow(["'" + when, t(d.name), "'" + phone, t(d.need), t(d.course), t(d.branch), t(d.classCode), t(d.note), t(d.page)]);
    if (NOTIFY_EMAIL) MailApp.sendEmail(NOTIFY_EMAIL, `Khách mới: ${d.name} – ${d.need || 'Tư vấn'}`,
      `${d.name} – ${phone}\nNhu cầu: ${d.need}\nKhóa: ${d.course}\nCơ sở: ${d.branch}\nGhi chú: ${d.note || ''}`);
    return out('ok');
  } finally { lock.releaseLock(); }
}
function out(s) { return ContentService.createTextOutput(JSON.stringify({ result: s })).setMimeType(ContentService.MimeType.JSON); }
```

Dùng Formspree, Getform hoặc backend riêng thì đặt `type: 'json'` và dán URL nhận dữ liệu (JSON, POST).

**Đưa khách vào phần mềm:** trong Google Sheets chọn **Tệp → Tải xuống → .xlsx**, rồi vào phần mềm **Tư vấn → Nhập từ Google Sheets / Excel**. Khách đã nhập trước đó (cùng số điện thoại, cùng ngày) tự được bỏ qua, nên cứ tải cả bảng về mỗi lần.

## Bước 3. Xuất dữ liệu khóa học, lớp, cơ sở, giáo viên
Đăng nhập tài khoản Quản lý, vào **Danh mục → Xuất dữ liệu website**, và chép tệp `site-data.json` vào thư mục `public/`. Tệp chỉ có thông tin công khai (không có học viên, điện thoại hay email giáo viên). Làm lại bước này mỗi khi mở lớp mới hoặc đổi học phí.

## Bước 4. Đóng gói và đưa lên mạng
```bash
npm run build:web      # tạo thư mục dist-web (có cảnh báo nếu thiếu site-data.json hoặc nơi nhận form)
npm run preview:web    # xem thử tại http://localhost:5180
```
Tải **toàn bộ nội dung thư mục `dist-web`** lên một dịch vụ web tĩnh như Netlify (kéo thả thư mục), Cloudflare Pages, GitHub Pages hoặc hosting thường. Sau đó gắn tên miền và điền `url` trong `site.config.js` để có sitemap.

Lên Google: đăng ký trang tại Google Search Console và gửi `sitemap.xml`. Nên tạo thêm **Google Business Profile** cho từng cơ sở: khách tìm "trung tâm tiếng Anh gần đây" sẽ thấy bản đồ, số điện thoại và đánh giá.

## Việc vẫn cần máy chủ (backend)
- Nhiều máy cùng dùng một dữ liệu, đăng nhập và phân quyền bảo mật thật.
- Gửi Zalo/SMS **tự động** hàng loạt (Zalo OA/ZNS, SMS brandname). Hiện trang **Nhắc phụ huynh** soạn sẵn tin để nhân viên gửi từng tin.
- Khách gửi form đi thẳng vào phần mềm. Hiện khách đi qua Google Sheets rồi được nhập vào phần mềm.
