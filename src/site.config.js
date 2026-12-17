/* =====================================================================
 * site.config.js – THÔNG TIN WEBSITE TUYỂN SINH (sửa tệp này, không cần sửa mã khác)
 *
 * Nguyên tắc: chỉ điền thông tin THẬT. Mục nào để trống thì trang chủ tự ẩn mục đó
 * (không hiện chỗ trống, không hiện số liệu demo).
 *
 * Ảnh: chép ảnh vào thư mục  public/images/  rồi ghi đường dẫn dạng 'images/ten-anh.jpg'.
 * Nên dùng ảnh ngang 1600x1000 (lớp học) hoặc vuông 600x600 (giáo viên, học viên), dưới 300 KB.
 * Sau khi sửa: chạy lại  npm run build  (hoặc  npm run build:web  cho website công khai).
 * Hướng dẫn đầy đủ: WEBSITE.md
 * ===================================================================== */
export const SITE = {
  name: 'ABC English',
  fullName: 'Trung tâm tiếng Anh ABC',
  slogan: 'Learn Today, Lead Tomorrow.',
  description: 'Trung tâm tiếng Anh ABC tại Hà Nội: tiếng Anh thiếu nhi, giao tiếp, luyện thi IELTS. Lớp nhỏ tối đa 20 học viên, học thử và kiểm tra trình độ miễn phí.',
  url: '',            // địa chỉ website khi đưa lên mạng, vd 'https://abcenglish.vn' (dùng cho Google, sitemap)
  city: 'Hà Nội',

  /* ---- Liên hệ nhanh: nút gọi / Zalo cố định ở góc màn hình ----
   * Để trống hotline thì dùng số điện thoại của cơ sở đầu tiên. */
  hotline: '',        // vd '0912 345 678'
  zalo: '',           // số điện thoại Zalo (vd '0912345678') hoặc link Zalo OA (vd 'https://zalo.me/1234567890'). Trống = dùng hotline
  email: '',          // vd 'tuvan@abcenglish.vn'
  facebook: '',       // link fanpage
  youtube: '',
  tiktok: '',
  hours: 'Thứ 2 – Chủ nhật, 8:00 – 21:00',

  /* ---- Nơi nhận form tư vấn ----
   * Trang công khai trên mạng KHÔNG lưu được vào máy của trung tâm, nên form phải gửi đến một nơi bạn đọc được.
   * type 'google-sheets': dán URL Web App của Google Apps Script (mã mẫu trong WEBSITE.md) → mỗi khách là 1 dòng
   *                       trong Google Sheets, có thể tự gửi email báo cho trung tâm.
   * type 'json':          gửi JSON tới dịch vụ form (Formspree, Getform...) hoặc backend riêng.
   * Để trống: website hướng khách liên hệ với trung tâm. */
  lead: { type: 'google-sheets', endpoint: '' },

  /* ---- Ảnh thật ---- */
  heroImage: '',      // ảnh lớn đầu trang, vd 'images/lop-hoc.jpg'
  gallery: [
    // { src: 'images/lop-giao-tiep.jpg', caption: 'Lớp Giao tiếp A2 – cơ sở Cầu Giấy' },
  ],

  /* ---- Kết quả học viên (chỉ ghi kết quả có thật, có sự đồng ý của học viên/phụ huynh) ---- */
  results: [
    // { name: 'Nguyễn Minh A.', photo: 'images/hv-minh-anh.jpg', exam: 'IELTS', before: '5.0', after: '6.5', months: 4, course: 'IELTS Foundation 5.0', note: 'Học sinh lớp 11, THPT ...' },
  ],

  /* ---- Cảm nhận phụ huynh / học viên ---- */
  testimonials: [
    // { name: 'Chị Lan', role: 'Phụ huynh bé Bảo An (9 tuổi)', photo: 'images/ph-lan.jpg', text: 'Sau 3 tháng con tự tin giới thiệu bản thân bằng tiếng Anh...', rating: 5 },
  ],

  /* ---- Cam kết đầu ra: chỉ ghi khi trung tâm thực sự cam kết (có văn bản/hợp đồng) ----
   * vd 'Cam kết đầu ra IELTS 6.0 bằng văn bản; không đạt học lại miễn phí.' */
  outcomeGuarantee: '',

  /* ---- Con số trên trang chủ ----
   * Số tính tự động từ phần mềm chỉ hiện khi đạt ngưỡng dưới đây (tránh hiện "0 lượt hoàn thành").
   * Đặt ngưỡng rất lớn (vd 1e9) để luôn ẩn một chỉ số. */
  statsMin: { branches: 2, courses: 3, teachers: 5, students: 100, completions: 100 },
  extraStats: [
    // Số liệu thật trung tâm tự nhập, vd { value: '10+', label: 'Năm kinh nghiệm' }, { value: '3.000+', label: 'Học viên đã theo học' }
  ],
};

/* Liên kết tiện dụng (không cần sửa) */
export const digits = (s) => String(s || '').replace(/\D/g, '');
export const telHref = (s) => (digits(s) ? `tel:${digits(s)}` : '');
export const zaloHref = (s) => (/^https?:\/\//.test(String(s || '')) ? s : digits(s) ? `https://zalo.me/${digits(s)}` : '');
export const mapHref = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || '')}`;
export const mapEmbed = (address) => `https://www.google.com/maps?q=${encodeURIComponent(address || '')}&output=embed`;
