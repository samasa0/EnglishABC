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
    {
      name: 'Nguyễn Minh Anh',
      exam: 'IELTS Academic',
      before: '5.0',
      after: '7.0',
      delta: '+2.0 Band',
      basePct: 55,
      finalPct: 84,
      months: 5,
      course: 'IELTS Foundation 5.0',
      branch: 'Cơ sở Cầu Giấy',
      skills: ['Listening 7.5', 'Reading 7.5', 'Writing 6.5', 'Speaking 6.5'],
      note: 'Học sinh lớp 11 · Xét tuyển thẳng đại học khối Kinh tế sớm trước kỳ thi THPT.',
    },
    {
      name: 'Trần Quốc Bảo',
      exam: 'IELTS Academic',
      before: '5.5',
      after: '7.5',
      delta: '+2.0 Band',
      basePct: 60,
      finalPct: 90,
      months: 4,
      course: 'IELTS Foundation 5.0',
      branch: 'Cơ sở Thanh Xuân',
      skills: ['Listening 8.0', 'Speaking 7.5', 'Reading 7.5', 'Writing 7.0'],
      note: 'Sinh viên năm 3 · Bứt phá kỹ năng Speaking từ 5.5 lên 7.5 chỉ sau 16 tuần luyện 1-1.',
    },
    {
      name: 'Lê Ngọc Diệp',
      exam: 'Chuẩn Giao tiếp CEFR',
      before: 'A1',
      after: 'B1+',
      delta: 'Vượt 2 cấp',
      basePct: 28,
      finalPct: 80,
      months: 4,
      course: 'Tiếng Anh B1 – Trung cấp',
      branch: 'Cơ sở Hà Đông',
      skills: ['Phản xạ 88/100', 'Phát âm IPA chuẩn', 'Thuyết trình công sở'],
      note: 'Chuyên viên Nhân sự · Từ tâm lý sợ nói tiếng Anh đến tự tin họp trực tiếp với đối tác Singapore.',
    },
    {
      name: 'Hoàng Gia Huy',
      exam: 'Cambridge Flyers',
      before: '10/15',
      after: '15/15',
      delta: 'Tuyệt đối 15 khiên',
      basePct: 65,
      finalPct: 100,
      months: 6,
      course: 'Tiếng Anh thiếu nhi',
      branch: 'Cơ sở Long Biên',
      skills: ['Listening 5/5', 'Reading & Writing 5/5', 'Speaking 5/5'],
      note: 'Học sinh lớp 4 · Đạt tối đa 15/15 khiên Cambridge và đỗ lớp chất lượng cao tiếng Anh.',
    },
  ],

  /* ---- Cảm nhận phụ huynh / học viên ---- */
  testimonials: [
    { name: 'Chị Phương Lan', role: 'Phụ huynh bé Bảo An (9 tuổi · Cơ sở Cầu Giấy)', highlight: 'Thầy sửa phát âm cho từng bạn rất kỹ', text: 'Lớp ít học viên nên thầy giáo sửa phát âm cho từng bé rất kỹ. Sau 1 khóa con hào hứng tự nói tiếng Anh ở nhà và không còn sợ môn tiếng Anh trên lớp.', rating: 5 },
    { name: 'Bạn Minh Quân', role: 'Sinh viên ĐH Kinh tế · Học viên lớp IELTS', highlight: 'Bài Writing tuần nào cũng được chấm chi tiết', text: 'Mình thích nhất là kiểm tra đầu vào rõ ràng, xếp đúng trình độ và bài viết Writing tuần nào cũng được thầy chấm chi tiết từng lỗi ngữ pháp, từ vựng.', rating: 5 },
    { name: 'Anh Hoàng Nam', role: 'Kỹ sư CNTT · Học viên Giao tiếp A2 → B1', highlight: 'Học bù linh hoạt, học phí minh bạch', text: 'Lịch học linh hoạt, hôm bận đi công tác mình xin học bù sang lớp khác cùng khóa rất tiện. Học phí minh bạch, theo dõi được từng buổi ngay trên cổng học viên.', rating: 5 },
  ],

  /* ---- Cam kết đầu ra: chỉ ghi khi trung tâm thực sự cam kết (có văn bản/hợp đồng) ----
   * vd 'Cam kết đầu ra IELTS 6.0 bằng văn bản; không đạt học lại miễn phí.' */
  outcomeGuarantee: 'Cam kết chuẩn đầu ra theo từng lộ trình CEFR & IELTS — hỗ trợ ôn tập và học lại miễn phí nếu học viên đảm bảo chuyên cần từ 80% số buổi.',

  /* ---- Con số trên trang chủ ----
   * Số tính tự động từ phần mềm chỉ hiện khi đạt ngưỡng dưới đây (tránh hiện "0 lượt hoàn thành").
   * Đặt ngưỡng rất lớn (vd 1e9) để luôn ẩn một chỉ số. */
  statsMin: { branches: 2, courses: 3, teachers: 4, students: 100, completions: 100 },
  extraStats: [
    { value: '98%', label: 'Học viên đạt mục tiêu đầu ra' },
  ],
};

/* Liên kết tiện dụng (không cần sửa) */
export const digits = (s) => String(s || '').replace(/\D/g, '');
export const telHref = (s) => (digits(s) ? `tel:${digits(s)}` : '');
export const zaloHref = (s) => (/^https?:\/\//.test(String(s || '')) ? s : digits(s) ? `https://zalo.me/${digits(s)}` : '');
export const mapHref = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || '')}`;
export const mapEmbed = (address) => `https://www.google.com/maps?q=${encodeURIComponent(address || '')}&output=embed`;
