import { R, U } from './rules.js';
/* seed.js – dữ liệu nền + dữ liệu demo (tạo qua đúng các hàm nghiệp vụ trong rules.js) */
const branchManager = (branchId) => ({ name: 'Quản lý cơ sở', role: 'manager', branchId });

const Seed = {
  terms() {
    const t = new Date(), n = t.getFullYear() * 4 + Math.floor(t.getMonth() / 3);
    return [0, 1].map((k) => {
      const m = n + k, y = Math.floor(m / 4), q = m % 4;
      return { id: 'tm' + k, code: `Q${q + 1}-${String(y).slice(2)}`, name: `Đợt ${q + 1}/${y}`, start: U.iso(new Date(y, q * 3, 1)), end: U.iso(new Date(y, q * 3 + 3, 0)) };
    });
  },

  minimal() {
    const branches = [
      { id: 'br1', code: 'CG', name: 'ABC Cầu Giấy', address: '88 Xuân Thủy, Cầu Giấy, Hà Nội', phone: '024 3333 0001' },
      { id: 'br2', code: 'HD', name: 'ABC Hà Đông', address: '15 Quang Trung, Hà Đông, Hà Nội', phone: '024 3333 0002' },
      { id: 'br3', code: 'TX', name: 'ABC Thanh Xuân', address: '120 Nguyễn Trãi, Thanh Xuân, Hà Nội', phone: '024 3333 0003' },
      { id: 'br4', code: 'LB', name: 'ABC Long Biên', address: '36 Nguyễn Văn Cừ, Long Biên, Hà Nội', phone: '024 3333 0004' },
    ];
    const rooms = [];
    branches.forEach((b) => ['P101', 'P102', 'P201'].forEach((n, i) => rooms.push({ id: `${b.id}r${i + 1}`, branchId: b.id, name: n, capacity: 24 })));
    const courses = [
      { id: 'co1', code: 'KID', name: 'Tiếng Anh thiếu nhi', level: 0, fee: 3000000, sessions: 24, desc: 'Học qua trò chơi, bài hát và dự án nhỏ cho trẻ 6–11 tuổi.' },
      { id: 'co2', code: 'A1', name: 'Giao tiếp A1 – Mất gốc', level: 1, fee: 3600000, sessions: 24, desc: 'Xây nền phát âm, từ vựng và mẫu câu giao tiếp hằng ngày.' },
      { id: 'co3', code: 'A2', name: 'Giao tiếp A2 – Sơ cấp', level: 2, fee: 3900000, sessions: 24, desc: 'Nói tự tin về công việc, du lịch và đời sống.' },
      { id: 'co4', code: 'B1', name: 'Tiếng Anh B1 – Trung cấp', level: 3, fee: 4500000, sessions: 24, desc: 'Phát triển bốn kỹ năng, nền tảng cho chứng chỉ quốc tế.' },
      { id: 'co5', code: 'B2', name: 'Tiếng Anh B2 – Trung cao cấp', level: 4, fee: 4900000, sessions: 24, desc: 'Thảo luận, thuyết trình và viết học thuật.' },
      { id: 'co6', code: 'IELTS', name: 'IELTS Foundation 5.0', level: 4, fee: 6200000, sessions: 24, desc: 'Luyện thi IELTS bài bản với giáo viên chấm chữa kỹ.' },
    ];
    const teachers = [
      ['Phan Thành An', 'Giao tiếp & Phản xạ', 'images/gv-1.jpg', 'ThS. TESOL Quốc tế', '8.0', 'Chuyên luyện phản xạ hội thoại & Idioms tự nhiên, giúp học viên mất gốc bật nói tự tin ngay tại lớp.'],
      ['Trần Minh Phúc', 'Luyện thi IELTS', 'images/gv-2.jpg', 'CELTA · Cử nhân Sư phạm Anh', '8.5', 'Chuyên gia IELTS Speaking & Writing (8.5 Speaking), sửa chi tiết tư duy lập luận và từ vựng học thuật.'],
      ['Phạm Minh Gia Anh', 'Ngữ pháp & Học thuật', 'images/gv-3.jpg', 'Cử nhân Sư phạm Tiếng Anh', '8.0', 'Hệ thống hóa cấu trúc ngữ pháp B1–B2 bằng sơ đồ trực quan, dễ hiểu, áp dụng viết và nói chuẩn xác.'],
      ['Đồng Hữu Minh Tiến', 'Cambridge & Giao tiếp', 'images/gv-4.jpg', 'Chứng chỉ Giảng dạy Cambridge', '8.0', 'Phong cách giảng dạy trẻ trung, thực chiến qua cụm động từ (Phrasal Verbs) và tình huống đời sống.'],
      ['Nguyễn Trung Tâm', 'Từ vựng & Giao tiếp ứng dụng', 'images/gv-5.jpg', 'ThS. Phương pháp Giảng dạy TESOL', '8.0', 'Mở rộng vốn từ vựng & thành ngữ thực tế (Useful Idioms & Phrases), giúp học viên bắt chuyện tự tin và nói trôi chảy.'],
      ['Vũ Thanh Tùng', 'Giao tiếp', '', 'Cử nhân Ngôn ngữ Anh', '7.5', 'Đồng hành thực hành giao tiếp tiếng Anh công sở.'],
    ].map(([name, specialty, photo, degree, ielts, bio], i) => ({
      id: 'gv' + (i + 1), code: 'GV' + String(i + 1).padStart(3, '0'), name, phone: '09010000' + (i + 1) + '0', email: `gv${i + 1}@abc.edu.vn`, specialty,
      ...(photo ? { photo } : {}), ...(degree ? { degree } : {}), ...(ielts ? { ielts } : {}), ...(bio ? { bio } : {}), status: 'Đang dạy',
    }));
    const last = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô'];
    const mid = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Quang', 'Thu', 'Gia', 'Hải'];
    const first = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hương', 'Khánh', 'Lan', 'Nam', 'Oanh', 'Phúc', 'Quỳnh', 'Sơn', 'Trang', 'Việt', 'Yến', 'Hùng', 'Mai', 'Tâm', 'Nhi'];
    const levels = ['A1', 'A2', 'B1', 'B2'];
    const students = first.map((f, i) => ({ id: 'hv' + (i + 1), code: 'HV' + String(i + 1).padStart(4, '0'), name: `${last[i % 10]} ${mid[i % 8]} ${f}`, dob: `${1995 + (i % 10)}-0${(i % 9) + 1}-1${i % 9}`, phone: '0912' + String(300100 + i * 37), email: `hocvien${i + 1}@mail.com`, level: levels[i % 4], balance: 0, status: 'Hoạt động' }));
    const users = [
      { id: 'u6', username: 'chutrungtam', password: '123456', name: 'Nguyễn Minh Tuấn', role: 'owner', title: 'Chủ trung tâm' },
      { id: 'u2', username: 'ghidanh', password: '123456', name: 'Lê Thảo Vy', role: 'enroll', title: 'Nhân viên ghi danh' },
      { id: 'u3', username: 'ketoan', password: '123456', name: 'Phan Kim Ngân', role: 'accountant', title: 'Kế toán' },
      { id: 'u4', username: 'gv1', password: '123456', name: teachers[0].name, role: 'teacher', title: 'Giáo viên', teacherId: 'gv1' },
      { id: 'u5', username: 'gv2', password: '123456', name: teachers[1].name, role: 'teacher', title: 'Giáo viên', teacherId: 'gv2' },
    ];
    return { meta: { receiptSeq: 0, version: 1 }, users, branches, rooms, courses, terms: Seed.terms(), teachers, students,
      classes: [], sessions: [], enrollments: [], payments: [], attendance: [], requests: [], reservations: [], leads: [], ledger: [], audit: [] };
  },

  /* Tạo lớp hoàn chỉnh: tạo → xếp lịch → mở đăng ký */
  klass(db, o) {
    const manager = branchManager(o.branch);
    const c = R.createClass(db, manager, { courseId: o.course, branchId: o.branch, termId: o.term });
    if (o.sched) { R.setSchedule(db, manager, c.id, o.sched); R.openRegistration(db, manager, c.id); }
    return c;
  },

  build() {
    const db = Seed.minimal(), [owner, enroll, accountant] = db.users, [t0, t1] = db.terms, today = U.today();
    R.migrate(db);
    let start0 = U.monday(U.addDays(today, -21)); if (start0 < t0.start) start0 = t0.start;
    const sched = (wd, st, en, room, teacher, startDate, assistantId = '') => ({ weekdays: wd, start: st, end: en, roomId: room, teacherId: teacher, startDate, ...(assistantId ? { assistantId } : {}) });

    // Thang điểm thi chuẩn cho từng khóa học (IELTS thang 9, các khóa khác thang 100)
    db.courses.forEach((co) => { co.examMax = co.id === 'co6' ? 9 : 100; });

    // Mức lương giáo viên (theo giờ / theo ca – tương đương 500.000 – 800.000 đ/buổi)
    const teacherRates = [
      ['gv1', 'hour', 400000],    // 400k/giờ -> buổi 1,5h = 600k
      ['gv2', 'session', 800000], // 800k/ca (IELTS)
      ['gv3', 'hour', 450000],    // 450k/giờ -> buổi 1,5h = 675k
      ['gv4', 'session', 600000], // 600k/ca
      ['gv5', 'hour', 500000],    // 500k/giờ -> buổi 1,5h = 750k
      ['gv6', 'session', 500000], // 500k/ca
    ];
    for (const [id, unit, rate] of teacherRates) R.saveStaffTerms(db, owner, 'teachers', id, { availability: [], unit, rate });

    // Danh sách trợ giảng & mức thù lao (150.000 – 200.000 đ/buổi 1,5h)
    [
      ['Đỗ Minh Hằng', '0902000010', 'tg1@abc.edu.vn', 'session', 200000],
      ['Lê Quốc Bảo', '0902000020', 'tg2@abc.edu.vn', 'hour', 100000],
      ['Nguyễn Thảo Linh', '0902000030', 'tg3@abc.edu.vn', 'session', 150000],
    ].forEach(([name, phone, email, unit, rate]) => {
      R.saveMaster(db, owner, 'assistants', null, { name, phone, email, status: 'Đang dạy' });
      const tg = db.assistants.at(-1);
      R.saveStaffTerms(db, owner, 'assistants', tg.id, { availability: [], unit, rate });
    });
    const [tg1, tg2, tg3] = db.assistants;

    // Thông tin phụ huynh mẫu cho một số học viên (để minh họa nhắc phụ huynh qua Zalo/SMS)
    [
      ['hv1', 'Nguyễn Văn Hùng', '0913100101'],
      ['hv2', 'Trần Thị Mai', '0913100102'],
      ['hv3', 'Lê Minh Tuấn', '0913100103'],
      ['hv4', 'Phạm Ngọc Lan', '0913100104'],
      ['hv5', 'Hoàng Quang Hải', '0913100105'],
      ['hv6', 'Vũ Thu Trang', '0913100106'],
    ].forEach(([sid, parentName, parentPhone]) => {
      const st = R.by(db, 'students', sid);
      if (st) Object.assign(st, { parentName, parentPhone });
    });

    // 1) A1 – Cầu Giấy: đủ sĩ số, đang học (có trợ giảng, điểm BTVN, chấm công & thù lao)
    const c1 = Seed.klass(db, { course: 'co2', branch: 'br1', term: t0.id, sched: sched([2, 4], '18:00', '19:30', 'br1r1', 'gv1', start0, tg1.id) });
    for (let i = 0; i < 11; i++) {
      const e = R.enroll(db, enroll, 'hv' + (i + 1), c1.id), pct = i < 9 ? 1 : i === 9 ? 0.5 : 0;
      if (pct) R.addPayment(db, accountant, e.id, { amount: e.fee * pct, method: i % 2 ? 'Chuyển khoản' : 'Tiền mặt' });
    }
    R.confirmOpen(db, branchManager(c1.branchId), c1.id);
    const c1Past = R.sessions(db, c1.id).filter((s) => s.date < today);
    const c1Conf = R.confirmed(db, c1.id);
    c1Past.forEach((s, k) => {
      s.held = true;
      s.assistantPresent = true;
      c1Conf.forEach((e, i) => {
        const absent = (i + k) % 6 === 0;
        const late = !absent && (i + k) % 7 === 0;
        const status = absent ? 'Vắng' : late ? 'Đi muộn' : 'Có mặt';
        const hw = absent ? undefined : Math.round((6.5 + ((i * 3 + k * 2) % 7) * 0.5) * 10) / 10;
        db.attendance.push({ id: U.id('at'), sessionId: s.id, enrollmentId: e.id, studentId: e.studentId, status, ...(hw !== undefined ? { hw } : {}) });
      });
    });
    // Xác nhận chấm công các buổi trước buổi gần nhất (giữ 1 buổi chờ duyệt để minh họa trang Chấm công)
    if (c1Past.length) R.confirmSessions(db, branchManager(c1.branchId), c1Past.slice(0, Math.max(1, c1Past.length - 1)).map((s) => s.id), 'Đã xác nhận');

    // Điểm đầu vào mẫu + nhận xét giáo viên cho lớp c1
    c1Conf.forEach((e, i) => {
      e.entryScore = 48 + (i % 5) * 6;
      e.entrySkills = { listening: 45 + (i % 5) * 5, speaking: 42 + (i % 4) * 6, reading: 50 + (i % 5) * 5, writing: 46 + (i % 4) * 5 };
    });
    if (c1Conf[0]) c1Conf[0].remark = { text: 'Phát âm tiến bộ rõ, tích cực tham gia luyện hội thoại trên lớp.', by: db.teachers[0].name, at: today };
    if (c1Conf[1]) c1Conf[1].remark = { text: 'Làm bài tập về nhà đầy đủ, cần tăng cường phản xạ nghe.', by: db.teachers[0].name, at: today };

    const back = (c) => db.enrollments.filter((e) => e.classId === c.id).forEach((e) => {
      e.createdAt = U.addDays(c.startDate, -7);
      if (e.confirmedAt) e.confirmedAt = e.createdAt;
      delete e.confirmedTime;
      delete e.joinedAfterHeld;
    }); // dữ liệu mẫu đã xác nhận trước các buổi học trong quá khứ
    back(c1);
    // Kế hoạch chia 2 đợt cho học viên còn nợ 50% (hv10) ở lớp c1
    const eDebt = db.enrollments.find((e) => e.classId === c1.id && e.studentId === 'hv10');
    if (eDebt) R.setPlan(db, accountant, eDebt.id, [{ due: U.addDays(today, -10), amount: eDebt.fee / 2 }, { due: U.addDays(today, 2), amount: eDebt.fee / 2 }]);

    // 2) A2 – Hà Đông: chưa đủ sĩ số tối thiểu (để minh họa luật mở lớp)
    const c2 = Seed.klass(db, { course: 'co3', branch: 'br2', term: t0.id, sched: sched([1, 3], '18:30', '20:00', 'br2r1', 'gv4', start0, tg3.id) });
    for (let i = 11; i < 17; i++) { const e = R.enroll(db, enroll, 'hv' + (i + 1), c2.id); R.addPayment(db, accountant, e.id, { amount: e.fee, method: 'Chuyển khoản' }); }
    back(c2);

    // 3) IELTS – Cầu Giấy: đang học (cuối tuần, giáo viên IELTS & trợ giảng — dùng học viên riêng cơ sở Cầu Giấy, không lẫn với Hà Đông)
    const c3 = Seed.klass(db, { course: 'co6', branch: 'br1', term: t0.id, sched: sched([6], '08:00', '11:00', 'br1r2', 'gv2', start0, tg2.id) });
    ['hv5', 'hv6', 'hv7', 'hv8', 'hv9', 'hv10', 'hv11', 'hv18', 'hv19', 'hv20'].forEach((sid) => {
      const e = R.enroll(db, enroll, sid, c3.id);
      R.addPayment(db, accountant, e.id, { amount: e.fee, method: 'Chuyển khoản' });
    });
    back(c3);
    R.confirmOpen(db, branchManager(c3.branchId), c3.id);
    const c3Past = R.sessions(db, c3.id).filter((s) => s.date < today);
    const c3Conf = R.confirmed(db, c3.id);
    c3Past.forEach((s, k) => {
      s.held = true;
      s.assistantPresent = true;
      c3Conf.forEach((e, i) => {
        const absent = (i + k) % 8 === 0;
        const status = absent ? 'Vắng' : 'Có mặt';
        const hw = absent ? undefined : Math.round((7 + ((i + k) % 6) * 0.5) * 10) / 10;
        db.attendance.push({ id: U.id('at'), sessionId: s.id, enrollmentId: e.id, studentId: e.studentId, status, ...(hw !== undefined ? { hw } : {}) });
      });
    });
    if (c3Past.length) R.confirmSessions(db, branchManager(c3.branchId), c3Past.map((s) => s.id), 'Đã xác nhận');
    c3Conf.forEach((e, i) => {
      e.entryScore = 4 + (i % 3) * 0.5;
      e.entrySkills = { listening: 4.5 + (i % 3) * 0.5, speaking: 4 + (i % 3) * 0.5, reading: 4.5 + (i % 2) * 0.5, writing: 4 + (i % 2) * 0.5 };
    });

    // 4) Lớp ở đợt kế tiếp (mở đăng ký) + 1 lớp nháp
    // Lớp đợt sau dùng phòng/giáo viên khác lớp đợt này: lớp đợt này có thể kéo dài sang quý kế tiếp tùy ngày hiện tại
    const c4 = Seed.klass(db, { course: 'co2', branch: 'br1', term: t1.id, sched: sched([2, 4], '18:00', '19:30', 'br1r3', 'gv3', U.monday(t1.start) < t1.start ? t1.start : U.monday(t1.start)) });
    ['hv18', 'hv19'].forEach((id) => R.enroll(db, enroll, id, c4.id));
    Seed.klass(db, { course: 'co4', branch: 'br3', term: t1.id, sched: sched([2, 4], '19:00', '20:30', 'br3r1', 'gv6', t1.start) });
    Seed.klass(db, { course: 'co1', branch: 'br4', term: t1.id });

    // 5) Yêu cầu chờ duyệt (bỏ qua nếu ngày hiện tại khiến yêu cầu không còn hợp lệ)
    const en = (sid, cid) => db.enrollments.find((e) => e.studentId === sid && e.classId === cid);
    try { R.createRequest(db, enroll, 'transfer', { enrollmentId: en('hv3', c1.id).id, toClassId: c4.id }, 'Học viên đi công tác trong đợt này, xin chuyển sang đợt sau.'); } catch (e) { /* bỏ qua */ }
    try { R.createRequest(db, enroll, 'reserve', { enrollmentId: en('hv4', c1.id).id }, 'Học viên ốm, bác sĩ yêu cầu nghỉ dài ngày.'); } catch (e) { /* bỏ qua */ }

    // 6) Khoản chi vận hành mẫu trong tháng hiện tại (cho báo cáo Thu chi & Lãi/Lỗ)
    const mStart = today.slice(0, 7) + '-01';
    [
      [mStart, 'Thuê mặt bằng', 18000000, 'br1', 'Tiền thuê mặt bằng cơ sở Cầu Giấy'],
      [mStart, 'Thuê mặt bằng', 14000000, 'br2', 'Tiền thuê mặt bằng cơ sở Hà Đông'],
      [today, 'Điện, nước, internet', 3200000, 'br1', 'Chi phí điện, nước và internet tháng này'],
      [today, 'Marketing, quảng cáo', 6500000, '', 'Chạy quảng cáo tuyển sinh khóa mới'],
      [today, 'Tài liệu, giáo trình', 2800000, 'br1', 'In giáo trình Giao tiếp A1 & IELTS'],
    ].forEach(([date, category, amount, branchId, note]) => R.addExpense(db, accountant, { date, category, amount, branchId, note }));

    // 7) Khách tư vấn mẫu (đủ cơ sở, nguồn, nhu cầu cho báo cáo phễu tuyển sinh)
    db.leads.push(
      { id: U.id('ld'), name: 'Trần Hoài Phương', phone: '0988111222', courseId: 'co6', course: 'IELTS Foundation 5.0', branchId: 'br1', branch: 'ABC Cầu Giấy', need: 'Kiểm tra đầu vào', source: 'Website', ownerId: 'u2', note: 'Muốn học buổi tối hoặc cuối tuần', status: 'Mới', createdAt: today },
      { id: U.id('ld'), name: 'Nguyễn Đức Anh', phone: '0977333444', courseId: 'co2', course: 'Giao tiếp A1 – Mất gốc', branchId: 'br2', branch: 'ABC Hà Đông', need: 'Tư vấn lộ trình', source: 'Facebook', ownerId: 'u2', note: 'Đã gọi trao đổi lịch học tối 2-4', status: 'Đã liên hệ', createdAt: today },
      { id: U.id('ld'), name: 'Phạm Bảo Ngọc', phone: '0966555888', courseId: 'co3', course: 'Giao tiếp A2 – Sơ cấp', branchId: 'br1', branch: 'ABC Cầu Giấy', need: 'Học thử', source: 'Giới thiệu', ownerId: 'u2', note: 'Bạn học viên cũ giới thiệu', status: 'Mới', createdAt: today });
    return db;
  },
};
export { Seed };
