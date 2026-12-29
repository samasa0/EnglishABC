import { R, U, CFG, RuleError } from './rules.js';
import { Seed } from './seed.js';
import { auditCriteria, matchesAudit, normalizeAudit, recordAudit, recoverLegacyAudit, retentionCutoff, restrictAuditDetails } from './audit.js';
import { vnWords } from './util.js';
import { parseLeadRows } from './leads-import.js';
import { publicData } from './site-data.js';
import { placementPublicClasses, placementQuestions, scorePlacementTest } from './placement-test.js';
import { makeLockout, MAX_USER, MAX_ALL, LOCK_MS, WINDOW_MS } from './lockout.js';
import { canPage, branchOfManager, branchOfUser, isOwner } from './access.js';
import { branchView, mergeBranchView } from './branch-db.js';
import { validateBackup } from './backup-data.js';
import { enrollmentClassOptions, enrollmentSeats, listRequests, matchesStudent, newestClasses, pendingCancellationIds, planEnrollmentImport } from './enrollment-tools.js';
/* tests.js – ca kiểm thử bám theo luật nghiệp vụ (chạy trong trang "Kiểm thử" hoặc bằng node run-tests.js).
 * Mỗi ca chạy trên một CSDL mới, không ảnh hưởng dữ liệu thật. */
const Tests = (() => {
  const S = { id: 'm', name: 'QL', role: 'manager', branchId: 'br1' };
  const S2 = { id: 'm2', name: 'QL2', role: 'manager', branchId: 'br2' };
  const mgrFor = (branchId) => ({ ...S, branchId });
  const OWNER = { id: 'owner', name: 'Owner', role: 'owner' };
  const ENR = { id: 'e', name: 'GhiDanh', role: 'enroll' };
  const TCH = { id: 't', name: 'GV', role: 'teacher', teacherId: 'gv1' };
  const ACC = { id: 'a', name: 'KT', role: 'accountant' };
  const teacherFor = (db, sessionId) => ({ ...TCH, teacherId: R.by(db, 'sessions', sessionId).teacherId });
  const deciderFor = (db, id) => {
    const request = R.by(db, 'requests', id), enrollment = R.by(db, 'enrollments', request.data.enrollmentId);
    const branchId = R.by(db, 'classes', enrollment.classId).branchId;
    return R.canDecideRequest(db, OWNER, request) ? OWNER : { ...S, branchId };
  };
  const approve = (db, id, note) => R.approve(db, deciderFor(db, id), id, note);
  const reject = (db, id, note) => R.reject(db, deciderFor(db, id), id, note);

  const fresh = () => Seed.minimal();
  const staffAt = (db, role, branchId) => {
    R.saveUser(db, OWNER, null, { name: `${role} ${branchId}`, username: `${role}_${branchId}`, role, branchId, password: 'demo-test' });
    return db.users.at(-1);
  };
  const sched = (db, o = {}) => ({ weekdays: [2, 4], start: '18:00', end: '19:30', roomId: 'br1r1', teacherId: 'gv1', startDate: db.terms[1].start, ...o });
  const mkClass = (db, { course = 'co2', branch = 'br1', term = db.terms[1], maxStudents, open = true, s = {} } = {}) => {
    const mgr = { ...S, branchId: branch };
    const c = R.createClass(db, mgr, { courseId: course, branchId: branch, termId: term.id, maxStudents });
    R.setSchedule(db, mgr, c.id, sched(db, { startDate: term.start, ...s })); if (open) R.openRegistration(db, mgr, c.id); return c;
  };
  const fill = (db, c, n, paid = true, from = 0) => {
    for (let i = from; i < from + n; i++) {
      const st = { id: 'x' + c.id + i, code: 'X', name: 'HV ' + i, dob: '2000-01-01', phone: '', email: '', level: 'A1', balance: 0, status: 'Hoạt động' };
      db.students.push(st);
      const e = R._enroll(db, st.id, c.id); if (paid) R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
    }
  };
  const active = () => { const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id); return { db, c }; }; // lớp đang học có 10 học viên đã đóng đủ
  const throws = (fn, re, ErrorType = RuleError) => { try { fn(); } catch (e) { if (!(e instanceof ErrorType)) throw e; if (re && !re.test(e.message)) throw new Error('Sai thông báo lỗi: ' + e.message); return; } throw new Error('Đáng lẽ phải bị từ chối nhưng đã thành công.'); };
  const dateEnrollments = (db, days) => db.enrollments.forEach((e) => {
    e.createdAt = U.addDays(U.today(), -days);
    if (e.confirmedAt) e.confirmedAt = e.createdAt;
    delete e.confirmedTime;
  });
  const past = (db, c, n) => { dateEnrollments(db, 90); const l = R.sessions(db, c.id).slice(0, n); l.forEach((x, i) => { x.date = U.addDays(U.today(), -(n - i) - 1); }); return l; }; // đưa n buổi đầu về quá khứ
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || 'Giá trị'}: mong đợi ${b}, thực tế ${a}`); };

  // Chạy fn với "hôm nay" giả lập (để kiểm tra các lỗi phụ thuộc ngày)
  const RealDate = Date;
  const withDate = (iso, fn, time = '12:00') => {
    const [y, m, d] = iso.split('-').map(Number), [hour, minute] = time.split(':').map(Number);
    const fixed = new RealDate(y, m - 1, d, hour, minute).getTime();
    const prevDate = globalThis.Date;
    globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } };
    try { return fn(); } finally { globalThis.Date = prevDate; }
  };

  const cases = [
    ['CLASS-ORDER', 'Lớp vừa tạo và lớp vừa mở đăng ký lên đầu danh sách, có hỗ trợ lớp cũ', () => {
      const db = fresh();
      const draft = withDate('2026-10-01', () => mkClass(db, { open: false }));
      const newer = withDate('2026-10-02', () => R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id }));
      const legacy = { id: 'legacy', status: 'Mở đăng ký' };
      eq(newestClasses([legacy, ...db.classes])[0].id, newer.id);
      withDate('2026-10-03', () => R.openRegistration(db, S, draft.id));
      eq(newestClasses([...db.classes, legacy])[0].id, draft.id);
      eq(newestClasses(db.classes)[0].registrationOpenedAt > newer.createdAt, true);
      fill(db, draft, CFG.minStudents);
      withDate('2026-10-05', () => R.confirmOpen(db, S, draft.id));
      eq(newestClasses([{ id: 'between', status: 'Mở đăng ký', registrationOpenedAt: '2026-10-04T12:00:00.000Z' }, ...db.classes])[0].id, draft.id);
      eq(db.classes[0].id, draft.id, 'Không đổi thứ tự dữ liệu gốc');
    }],
    ['ENROLL-BULK', 'Ghi danh theo nhóm, chặn vượt sĩ số và bảo toàn dữ liệu khi một hồ sơ lỗi', () => {
      const db = fresh(), c = mkClass(db, { maxStudents: 2 });
      const ids = ['hv1', 'hv2', 'hv3'];
      throws(() => R.enrollMany(db, ACC, c.id, ids), /không có quyền/);
      throws(() => R.enrollMany(db, ENR, c.id, ['hv1', 'hv1']), /bị lặp/);
      throws(() => R.enrollMany(db, ENR, c.id, ids), /hết chỗ/);
      eq(db.enrollments.length, 0);
      eq(enrollmentSeats(db, c), 2);
      const enrolled = R.enrollMany(db, ENR, c.id, ids.slice(0, 2));
      eq(enrolled.length, 2);
      eq(enrolled[0].status, 'Chờ đóng phí');
      eq(db.payments.length, 0);
      eq(enrollmentSeats(db, c), 0);
      throws(() => R.enrollMany(db, ENR, c.id, ids.slice(0, 2)), /đã đăng ký lớp này/);
      eq(db.enrollments.length, 2);
    }],
    ['ENROLL-IMPORT', 'Tìm học viên không dấu và kiểm tra danh sách nhập theo mã, trạng thái và trùng khóa trong đợt', () => {
      const db = fresh(), c = mkClass(db);
      const other = mkClass(db, { s: { weekdays: [1, 3], start: '09:00', end: '10:30' } });
      R.enroll(db, ENR, 'hv2', other.id);
      const st = R.by(db, 'students', 'hv1'), st2 = R.by(db, 'students', 'hv2'), st3 = R.by(db, 'students', 'hv3');
      st3.status = 'Ngừng';
      eq(matchesStudent(st, 'nguyen van an'), true);
      eq(matchesStudent(st, st.code.toLowerCase()), true);
      eq(matchesStudent({ phone: '0901 234 567' }, '+84 901 234 567'), true);
      const plan = planEnrollmentImport(db, c.id, [[], ['Họ tên', 'Mã học viên'], [st.name, st.code.toLowerCase()],
        ['', st.code], ['', 'HV9999'], [st2.name, st2.code], [st3.name, st3.code], ['Có tên']]);
      eq(plan.length, 6);
      eq(plan[0].line, 3);
      eq(plan[0].student.id, st.id);
      eq(plan[0].issue, '');
      eq(plan[1].issue.includes('lặp'), true);
      eq(plan[2].issue.includes('Không tìm thấy'), true);
      eq(plan[3].issue.includes('trong đợt này'), true);
      eq(plan[4].issue.includes('ngừng hoạt động'), true);
      eq(plan[5].issue.includes('Thiếu mã'), true);
      eq(db.enrollments.length, 1, 'Xem trước không ghi danh');
      throws(() => planEnrollmentImport(db, c.id, [['Họ tên'], [st.name]]), /cột Mã học viên/, Error);
    }],
    ['PLACEMENT-CLASSES', 'Gợi ý lớp đúng khóa, cùng trình độ và loại lớp hết chỗ hoặc trùng lịch', () => {
      const db = fresh(), date = U.addDays(U.today(), 7);
      const addClass = (id, courseId, overrides = {}) => {
        const cls = { id, code: id, courseId, branchId: 'br1', termId: db.terms[1].id, startDate: date,
          status: 'Mở đăng ký', ...overrides };
        db.classes.push(cls);
        return cls;
      };
      const fallback = addClass('same-level', 'co5');
      const otherBranch = addClass('other-branch', 'co6', { branchId: 'br2' });
      const exact = addClass('exact', 'co6', { startDate: U.addDays(date, 1) });
      const full = addClass('full', 'co6', { maxStudents: 1 });
      addClass('draft', 'co6', { status: 'Nháp' });
      const unrelated = addClass('other-level', 'co2');
      for (const cls of [exact, unrelated]) {
        db.sessions.push({ id: cls.id + '-1', classId: cls.id, no: 1, date: exact.startDate, start: '18:00', end: '19:30' });
      }
      R.enroll(db, ENR, 'hv2', full.id);
      const options = { placement: { courseId: 'co6', level: 'B2' }, branchId: 'br1', suggestionsOnly: true };
      const offered = (settings) => enrollmentClassOptions(db, settings).map(({ cls }) => cls.id).join(',');
      eq(offered(options), [exact.id, otherBranch.id, fallback.id].join(','), 'Xem trước khi có hồ sơ');
      R.enroll(db, ENR, 'hv1', unrelated.id);
      eq(offered({ ...options, studentId: 'hv1' }), [otherBranch.id, fallback.id].join(','), 'Bỏ lớp trùng lịch sau khi liên kết hồ sơ');
      eq(offered({ ...options, placement: { level: 'C1' } }), '', 'Không đề xuất lớp khác trình độ khi hết lựa chọn');
      eq(offered({ ...options, suggestionsOnly: false }).includes(unrelated.id), true, 'Danh sách đăng ký vẫn có các lớp đủ điều kiện khác');
      eq(db.enrollments.length, 2, 'Gợi ý không tự ghi danh');
    }],
    ['PLACEMENT-WEB', 'Chấm bài đầu vào và chỉ gợi ý lớp công khai còn chỗ đúng trình độ', () => {
      const correct = placementQuestions.map((q) => q.answer);
      const wrong = placementQuestions.map((q) => (q.answer + 1) % q.options.length);
      eq(scorePlacementTest(correct.slice(0, -1)), null, 'Chưa hoàn tất bài');
      eq(scorePlacementTest(wrong).level, 'A1', 'Điểm thấp gợi ý lớp nền tảng');
      eq(scorePlacementTest(correct).level, 'B2', 'Đạt các nhóm câu hỏi theo thứ tự trình độ');
      eq(scorePlacementTest(correct).mistakes.length, 0, 'Bài đúng hết không có câu cần xem lại');
      const result = scorePlacementTest([...correct.slice(0, 6), ...wrong.slice(6, 9), ...correct.slice(9)]);
      eq(result.correct, 9);
      eq(result.level, 'A2', 'Điểm nhóm cao chưa bù cho phần nền tảng chưa đạt');
      for (const topic of ['grammar', 'vocabulary', 'reading']) {
        eq(result.byTopic[topic].correct, 3, 'Chấm đúng theo nhóm nội dung');
        eq(result.byTopic[topic].total, 4, 'Mỗi nhóm có bốn câu');
      }
      eq(result.mistakes.map(({ index }) => index).join(','), '6,7,8', 'Chỉ giải thích các câu làm sai');
      eq(result.mistakes[0].selected, wrong[6], 'Giữ đúng đáp án đã chọn để đối chiếu');
      eq(placementQuestions.every((q) => !!q.explanation), true, 'Mọi câu hỏi có giải thích');

      const data = { branches: [{ id: 'br1' }, { id: 'br2' }], courses: [
        { id: 'a2', level: 2 }, { id: 'a2-focus', level: 2 }, { id: 'b1', level: 3 },
      ], classes: [
        { id: 'other-branch', courseId: 'a2', branchId: 'br2', seats: 4, startDate: '2026-12-10' },
        { id: 'preferred-course', courseId: 'a2-focus', branchId: 'br1', seats: 2, startDate: '2026-12-20' },
        { id: 'same-branch', courseId: 'a2', branchId: 'br1', seats: 6, startDate: '2026-12-10' },
        { id: 'expired', courseId: 'a2', branchId: 'br1', seats: 6, startDate: '2026-12-02' },
        { id: 'full', courseId: 'a2', branchId: 'br1', seats: 0, startDate: '2026-12-12' },
        { id: 'other-level', courseId: 'b1', branchId: 'br1', seats: 5, startDate: '2026-12-10' },
      ] };
      const matches = placementPublicClasses(data, { courseLevel: result.courseLevel, branchId: 'br1', courseId: 'a2-focus', today: '2026-12-05' });
      eq(matches.map(({ cls }) => cls.id).join(','), 'preferred-course,same-branch,other-branch');
      eq(data.classes[0].id, 'other-branch', 'Không đổi thứ tự lịch công khai');
    }],
    ['REQUEST-QUEUE', 'Ưu tiên đơn chờ duyệt và tìm theo học viên, hai lớp hoặc hai đợt của đơn chuyển lớp', () => {
      const db = fresh(), source = mkClass(db, { term: db.terms[0] });
      const target = mkClass(db, { term: db.terms[1], s: { roomId: 'br1r2', teacherId: 'gv3' } });
      const transfer = withDate('2026-11-01', () => {
        const e = R.enroll(db, ENR, 'hv1', source.id);
        return R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: target.id }, 'Đổi đợt');
      });
      const rejected = withDate('2026-11-02', () => {
        const e = R.enroll(db, ENR, 'hv2', source.id);
        const r = R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'Đổi kế hoạch');
        return reject(db, r.id, 'Học viên tiếp tục học');
      });
      const cancel = withDate('2026-11-03', () => {
        const e = R.enroll(db, ENR, 'hv3', source.id);
        return R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'Không theo học');
      });
      eq(listRequests(db).map(({ request }) => request.id).join(','), [cancel.id, transfer.id, rejected.id].join(','));
      eq(listRequests(db, { termId: target.termId }).length, 1);
      const [result] = listRequests(db, { status: 'Chờ duyệt', type: 'transfer', termId: source.termId, query: `nguyen van ${target.code}` });
      eq(result.request.id, transfer.id);
      eq(result.terms.join(','), [source.termId, target.termId].join(','));
      eq(listRequests(db, { status: 'Từ chối', query: 'hv0002' })[0].request.id, rejected.id);
      eq(listRequests(db, { type: 'cancel', termId: target.termId }).length, 0);
    }],
    ['CANCEL-PENDING', 'Đơn hủy chờ duyệt, thu phí, từ chối và duyệt lại cập nhật đúng trạng thái và số dư', () => {
      const db = fresh(), c = mkClass(db);
      const e = R.enroll(db, ENR, 'hv1', c.id);
      const request = () => R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'Đổi kế hoạch');
      const first = request();
      eq(pendingCancellationIds(db).has(e.id), true);
      throws(request, /đang chờ duyệt/);
      throws(() => R.approve(db, ENR, first.id), /không có quyền/);
      eq(R.live(db, c.id).length, 1);
      R.addPayment(db, ACC, e.id, { amount: 100000, method: 'Tiền mặt' });
      reject(db, first.id, 'Chờ học viên xác nhận lại');
      eq(pendingCancellationIds(db).has(e.id), false);
      const second = request();
      approve(db, second.id);
      eq(R.by(db, 'enrollments', e.id).status, 'Đã hủy');
      eq(pendingCancellationIds(db).has(e.id), false);
      eq(R.live(db, c.id).length, 0);
      eq(R.by(db, 'students', e.studentId).balance, 100000);
      throws(() => approve(db, second.id), /đã được xử lý/);
      eq(R.by(db, 'students', e.studentId).balance, 100000);
    }],
    ['HOLD-DEADLINE', 'Hạn giữ chỗ dùng chung cho bảng việc và tự hủy, kể cả khi có đơn hủy đang chờ', () => {
      const db = fresh(), c = mkClass(db);
      const e = withDate('2026-12-01', () => R.enroll(db, ENR, 'hv1', c.id));
      const lastDay = '2026-12-08';
      const r = withDate(lastDay, () => {
        eq(R.holdDeadline(db, e), lastDay);
        eq(R.todo(db, S).find((row) => row.key === 'hold').items[0].text.includes('08/12/2026'), true);
        eq(R.holdDeadline(db, { ...e, createdAt: undefined }), '');
        eq(R.holdDeadline(db, { ...e, createdAt: '2026-12-35' }), '');
        eq(R.holdDeadline(db, { ...e, fee: 0 }), '');
        eq(R.holdDeadline(db, { ...e, status: 'Đã xác nhận' }), '');
        const past = { ...db, classes: [{ ...c, status: 'Đang học' }] };
        eq(R.holdDeadline(past, e), '');
        eq(R.expireHolds(db), 0);
        R.addPayment(db, ACC, e.id, { amount: 100000, method: 'Tiền mặt' });
        return R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'Đổi kế hoạch');
      });
      withDate('2026-12-09', () => {
        eq(R.syncAuto(db).holds, 1);
        eq(R.syncAuto(db).holds, 0);
        eq(R.holdDeadline(db, R.by(db, 'enrollments', e.id)), '');
        eq(R.by(db, 'requests', r.id).status, 'Đã hủy');
        eq(pendingCancellationIds(db).has(e.id), false);
        eq(R.todo(db, S).some((row) => row.key === 'hold'), false);
        eq(R.by(db, 'students', e.studentId).balance, 100000);
      });
    }],
    ['BR-01', 'Lớp thiếu 1 học viên so với mức tối thiểu: không được mở', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents - 1);
      throws(() => R.confirmOpen(db, S, c.id), /Chưa đủ sĩ số/); eq(c.status, 'Mở đăng ký');
    }],
    ['BR-01', 'Lớp vừa đủ mức tối thiểu: được mở', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents);
      R.confirmOpen(db, S, c.id); eq(c.status, 'Đang học');
    }],
    ['BR-01', 'Học viên chưa đóng tối thiểu 50% không được tính vào sĩ số mở lớp', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents - 1); fill(db, c, 1, false, 99);
      throws(() => R.confirmOpen(db, S, c.id), /Chưa đủ sĩ số/);
    }],
    ['BR-02', 'Đăng ký vượt sĩ số tối đa: bị từ chối', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.maxStudents, false);
      db.students.push({ id: 'z', code: 'Z', name: 'Z', level: 'A1', balance: 0, status: 'Hoạt động' });
      throws(() => R.enroll(db, ENR, 'z', c.id), /tối đa/);
    }],
    ['BR-03', 'Trùng phòng học: không được lưu lịch', () => {
      const db = fresh(); mkClass(db);
      const c2 = R.createClass(db, S, { courseId: 'co3', branchId: 'br1', termId: db.terms[1].id });
      throws(() => R.setSchedule(db, S, c2.id, sched(db, { teacherId: 'gv3', start: '19:00', end: '20:30' })), /phòng/);
      eq(R.sessions(db, c2.id).length, 0, 'Số buổi đã lưu');
    }],
    ['BR-03', 'Trùng giáo viên (khác phòng): không được lưu lịch', () => {
      const db = fresh(); mkClass(db);
      const c2 = R.createClass(db, S2, { courseId: 'co3', branchId: 'br2', termId: db.terms[1].id });
      throws(() => R.setSchedule(db, S2, c2.id, sched(db, { roomId: 'br2r1' })), /giáo viên/);
    }],
    ['BR-03', 'Cùng phòng nhưng khác giờ: lưu được', () => {
      const db = fresh(); mkClass(db);
      const c2 = R.createClass(db, S, { courseId: 'co3', branchId: 'br1', termId: db.terms[1].id });
      R.setSchedule(db, S, c2.id, sched(db, { teacherId: 'gv3', start: '19:30', end: '21:00' }));
      eq(R.sessions(db, c2.id).length, 24, 'Số buổi');
    }],
    ['BR-04', 'Học viên trùng lịch giữa hai lớp: không được đăng ký', () => {
      const db = fresh(), a = mkClass(db);
      const b = mkClass(db, { course: 'co3', branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3', start: '18:30', end: '20:00' } });
      db.students.push({ id: 'h', code: 'H', name: 'H', level: 'A1', balance: 0, status: 'Hoạt động' });
      R.enroll(db, ENR, 'h', a.id); throws(() => R.enroll(db, ENR, 'h', b.id), /trùng lịch/);
    }],
    ['BR-05', 'Bảo lưu khi đã học quá 50% số buổi: không hợp lệ, trạng thái giữ nguyên', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      R.sessions(db, c.id).slice(0, 14).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0];
      throws(() => R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'bận'), /vượt/); eq(e.status, 'Đã xác nhận');
    }],
    ['BR-05', 'Bảo lưu hợp lệ: duyệt xong giữ lại học phí của các buổi chưa học', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      R.sessions(db, c.id).slice(0, 6).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0], r = R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'ốm');
      approve(db, r.id); eq(e.status, 'Bảo lưu'); eq(db.reservations[0].credit, Math.round(e.fee * 18 / 24), 'Học phí bảo lưu');
    }],
    ['BR-06', 'Học lại sau bảo lưu: học phí bảo lưu được trừ vào lớp mới', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      R.sessions(db, c.id).slice(0, 6).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0]; approve(db, R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'ốm').id);
      const c2 = mkClass(db, { s: { start: '08:00', end: '09:30' } });
      const n = R.resume(db, ENR, db.reservations[0].id, c2.id); eq(R.paid(db, n.id), db.reservations[0].credit, 'Đã chuyển vào'); eq(db.reservations[0].status, 'Đã học lại');
    }],
    ['BR-07', 'Chuyển lớp sang lớp khác trình độ: bị từ chối', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { course: 'co4', s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, a, 1, false); const e = db.enrollments[0];
      throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'x'), /khác trình độ/);
    }],
    ['BR-07', 'Lớp đích hết chỗ: không được chuyển, đăng ký và học phí cũ giữ nguyên', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      fill(db, a, 1, true); const e = db.enrollments[0], paidBefore = R.paid(db, e.id);
      const r = R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'đổi chi nhánh');
      fill(db, b, CFG.maxStudents, false, 50);
      const snap = JSON.stringify(db);
      throws(() => approve(db, r.id), /hết chỗ/);
      eq(JSON.stringify(db), snap, 'CSDL sau khi chuyển lớp thất bại'); eq(e.status, 'Đã xác nhận'); eq(R.paid(db, e.id), paidBefore, 'Học phí');
    }],
    ['BR-08', 'Chuyển sang lớp rẻ hơn: phần chênh lệch cộng vào số dư học viên', () => {
      const db = fresh(), a = mkClass(db, { course: 'co6' }), b = mkClass(db, { course: 'co5', s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, a, 1, true); const e = db.enrollments[0];
      approve(db, R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'đổi khóa').id);
      const st = R.by(db, 'students', e.studentId); eq(e.status, 'Đã chuyển lớp'); eq(st.balance, 6200000 - 4900000, 'Số dư');
      const n = db.enrollments.find((x) => x.transferredFrom === e.id); eq(n.status, 'Đã xác nhận'); eq(R.due(db, n), 0, 'Còn nợ');
    }],
    ['BR-08', 'Chuyển sang lớp đắt hơn: học viên còn phải đóng thêm phần chênh lệch', () => {
      const db = fresh(), a = mkClass(db, { course: 'co5' }), b = mkClass(db, { course: 'co6', s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, a, 1, true); const e = db.enrollments[0];
      approve(db, R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'nâng cấp').id);
      const n = db.enrollments.find((x) => x.transferredFrom === e.id); eq(R.due(db, n), 6200000 - 4900000, 'Còn phải đóng');
    }],
    ['BR-09', 'Học bù: chỉ khi vắng, cùng khóa, lớp khác; tối đa số buổi quy định', () => {
      const db = fresh(), a = mkClass(db); fill(db, a, CFG.minStudents); R.confirmOpen(db, S, a.id);
      const b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }); fill(db, b, CFG.minStudents, true, 100); R.confirmOpen(db, S, b.id);
      const e = R.confirmed(db, a.id)[0], [s1, s2, s3] = R.sessions(db, a.id), tg = R.sessions(db, b.id);
      throws(() => R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: s1.id, targetSessionId: tg[5].id }, 'x'), /không ở trạng thái vắng|tương lai/);
      const [m1, m2, m3] = R.sessions(db, a.id).slice(0, 3), tg2 = R.sessions(db, b.id); // lấy lại sau khi CSDL được khôi phục
      [m1, m2, m3].forEach((s) => { s.held = true; db.attendance.push({ id: 'a' + s.id, sessionId: s.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' }); });
      tg2.forEach((s) => { s.date = U.addDays(U.today(), s.no); }); // đưa buổi học bù về tương lai
      approve(db, R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: m1.id, targetSessionId: tg2[0].id }, 'x').id);
      approve(db, R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: m2.id, targetSessionId: tg2[1].id }, 'x').id);
      throws(() => R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: m3.id, targetSessionId: tg2[2].id }, 'x'), /tối đa/);
    }],
    ['NFR-01', 'Giáo viên không có quyền duyệt yêu cầu', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, true);
      const r = R.createRequest(db, ENR, 'transfer', { enrollmentId: db.enrollments[0].id, toClassId: mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }).id }, 'x');
      throws(() => R.approve(db, TCH, r.id), /không có quyền/); throws(() => R.approve(db, ENR, r.id), /không có quyền/); eq(r.status, 'Chờ duyệt');
    }],
    ['NFR-01', 'Kế toán không được tạo lớp / giáo viên không được ghi danh', () => {
      const db = fresh();
      throws(() => R.createClass(db, ACC, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id }), /không có quyền/);
      throws(() => R.enroll(db, TCH, 'hv1', 'x'), /không có quyền/);
    }],
    ['FR-10', 'Thu học phí: không vượt quá số còn nợ; đủ 50% thì xác nhận chỗ', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const e = db.enrollments[0];
      throws(() => R.addPayment(db, ACC, e.id, { amount: e.fee + 1, method: 'Tiền mặt' }), /vượt quá/);
      const cur = () => R.by(db, 'enrollments', e.id);
      R.addPayment(db, ACC, e.id, { amount: e.fee * 0.4, method: 'Tiền mặt' }); eq(cur().status, 'Chờ đóng phí');
      R.addPayment(db, ACC, e.id, { amount: e.fee * 0.1, method: 'Tiền mặt' }); eq(cur().status, 'Đã xác nhận');
    }],
    ['FR-11', 'Điểm danh: giáo viên chỉ điểm danh buổi của mình, và không điểm danh buổi tương lai', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      dateEnrollments(db, 60); // xác nhận từ trước buổi học
      const s = R.sessions(db, c.id)[0], ent = R.attendees(db, s.id).map((a) => ({ enrollmentId: a.e.id, status: 'Có mặt' }));
      throws(() => R.markAttendance(db, TCH, s.id, ent), /chưa đến ngày/i);
      const cur = () => R.by(db, 'sessions', s.id);
      cur().date = U.addDays(U.today(), -1); cur().teacherId = 'gv2'; throws(() => R.markAttendance(db, TCH, s.id, ent), /phụ trách/);
      cur().teacherId = 'gv1'; R.markAttendance(db, TCH, s.id, ent); eq(cur().held, true);
    }],
    ['FR-12', 'Sửa thông tin lớp Nháp: đổi khóa học thì lịch cũ bị xóa; lớp đã mở thì không sửa được', () => {
      const db = fresh(), c = mkClass(db, { open: false });
      R.updateClass(db, S, c.id, { courseId: 'co3', branchId: 'br1', termId: db.terms[1].id });
      const cur = () => R.by(db, 'classes', c.id);
      eq(cur().courseId, 'co3'); eq(R.sessions(db, c.id).length, 0, 'Số buổi sau khi đổi khóa'); eq(cur().code.startsWith('A2-'), true, 'Mã lớp');
      R.setSchedule(db, S, c.id, sched(db)); R.openRegistration(db, S, c.id);
      throws(() => R.updateClass(db, S, c.id, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id }), /Nháp/);
    }],
    ['FR-12', 'Xóa lớp: lớp Nháp xóa được; lớp đã có đăng ký hoặc đang mở thì bị từ chối', () => {
      const db = fresh(), a = mkClass(db, { open: false });
      R.deleteClass(db, S, a.id); eq(db.classes.length, 0, 'Số lớp'); eq(db.sessions.length, 0, 'Số buổi');
      const b = mkClass(db); throws(() => R.deleteClass(db, S, b.id), /Nháp hoặc Đã hủy/);
      fill(db, b, 1, false); R.cancelClass(db, S, b.id); throws(() => R.deleteClass(db, S, b.id), /dữ liệu đăng ký/);
      throws(() => R.deleteClass(db, ENR, 'x'), /không có quyền/);
    }],
    ['FR-13', 'Tài khoản nhân viên: thêm, trùng tên đăng nhập, bảo vệ tài khoản chủ trung tâm', () => {
      const db = fresh(), me = db.users.find(isOwner);
      R.saveUser(db, me, null, { name: 'Nhân viên mới', username: 'nv.moi', role: 'enroll', password: 'abcdef' });
      throws(() => R.saveUser(db, me, null, { name: 'Trùng', username: 'nv.moi', role: 'enroll', password: 'abcdef' }), /đã tồn tại/);
      throws(() => R.saveUser(db, me, null, { name: 'Yếu', username: 'matkhau', role: 'enroll', password: '123' }), /Mật khẩu/);
      throws(() => R.deleteUser(db, me, me.id), /đang đăng nhập/);
      const other = db.users.find((x) => x.username === 'nv.moi'); throws(() => R.deleteUser(db, other, me.id), /không có quyền/);
      throws(() => R.saveUser(db, me, me.id, { name: me.name, username: me.username, role: 'enroll' }), /tự hạ quyền/);
      R.deleteUser(db, me, other.id); eq(db.users.some((x) => x.username === 'nv.moi'), false, 'Còn tài khoản');
    }],
    ['B01', 'Seed khởi tạo được vào mọi ngày trong năm 2026 (không phụ thuộc ngày chạy)', () => {
      const bad = [];
      for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        try { withDate(iso, () => Seed.build()); } catch (e) { bad.push(iso + ': ' + e.message.slice(0, 80)); }
      }
      if (bad.length) throw new Error(`${bad.length} ngày lỗi, ví dụ ${bad[0]}`);
    }],
    ['B02', 'Đổi lịch lớp đã ghi danh làm học viên trùng lịch: bị từ chối, lịch cũ giữ nguyên', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { course: 'co3', branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3', start: '20:00', end: '21:30' } });
      db.students.push({ id: 'h', code: 'H', name: 'H', level: 'A1', balance: 0, status: 'Hoạt động' });
      R.enroll(db, ENR, 'h', a.id); R.enroll(db, ENR, 'h', b.id);
      throws(() => R.setSchedule(db, S2, b.id, sched(db, { roomId: 'br2r1', teacherId: 'gv3', start: '18:30', end: '20:00' })), /trùng lịch/);
      eq(R.by(db, 'classes', b.id).start, '20:00', 'Giờ lớp B vẫn là lịch cũ');
    }],
    ['B03', 'Kết thúc lớp vẫn thu được học phí còn nợ của đăng ký đã hoàn thành', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents - 1); fill(db, c, 1, false, 99);
      const e = db.enrollments[db.enrollments.length - 1]; R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' });
      R.confirmOpen(db, S, c.id); db.sessions.filter((s) => s.classId === c.id).forEach((s) => { s.held = true; }); R.finishClass(db, S, c.id);
      const cur = R.by(db, 'enrollments', e.id); eq(cur.status, 'Hoàn thành'); R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' }); eq(R.due(db, cur), 0, 'Còn nợ');
    }],
    ['B04', 'Kết thúc lớp: không được khi chưa học buổi nào; kết thúc sớm cần lý do', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      throws(() => R.finishClass(db, S, c.id), /chưa tổ chức buổi học nào/);
      R.sessions(db, c.id).slice(0, 3).forEach((s) => { s.held = true; });
      throws(() => R.finishClass(db, S, c.id), /lý do/); R.finishClass(db, S, c.id, 'Giáo viên nghỉ việc'); eq(R.by(db, 'classes', c.id).status, 'Kết thúc');
    }],
    ['B05', 'Lớp chưa xác nhận mở: không điểm danh được', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 2);
      const s = R.sessions(db, c.id)[0]; s.date = U.addDays(U.today(), -1); dateEnrollments(db, 30);
      throws(() => R.markAttendance(db, teacherFor(db, s.id), s.id, R.attendees(db, s.id).map((a) => ({ enrollmentId: a.e.id, status: 'Có mặt' }))), /chưa được xác nhận mở/);
    }],
    ['B06', 'Chuyển lớp áp dụng đủ luật ghi danh: không để học viên có 2 đăng ký cùng khóa trong cùng đợt', () => {
      const db = fresh(), t0 = db.terms[0];
      const old = R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: t0.id });
      R.setSchedule(db, S, old.id, sched(db, { startDate: t0.start, roomId: 'br1r2', teacherId: 'gv3' })); R.openRegistration(db, S, old.id);
      const b = mkClass(db), c = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv4', weekdays: [1, 3], start: '08:00', end: '09:30' } });
      db.students.push({ id: 'h', code: 'H', name: 'H', level: 'A1', balance: 0, status: 'Hoạt động' });
      const e = R.enroll(db, ENR, 'h', old.id); R.enroll(db, ENR, 'h', b.id); // đã có A1 ở đợt sau (lớp b)
      throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: c.id }, 'x'), /khóa học này trong đợt này/);
    }],
    ['B06', 'Chuyển lớp: học viên đã ngừng hoạt động bị từ chối', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      fill(db, a, 1, false); const e = db.enrollments[0]; R.by(db, 'students', e.studentId).status = 'Ngừng';
      throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'x'), /ngừng hoạt động/);
    }],
    ['B07', 'Hai buổi học bù trùng giờ của cùng học viên: yêu cầu thứ hai bị từ chối', () => {
      const db = fresh(), a = mkClass(db); fill(db, a, CFG.minStudents); R.confirmOpen(db, S, a.id);
      const b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }), c = mkClass(db, { branch: 'br3', s: { roomId: 'br3r1', teacherId: 'gv4' } });
      [b, c].forEach((x, i) => { fill(db, x, CFG.minStudents, true, 100 + i * 50); R.confirmOpen(db, S, x.id); });
      const e = R.confirmed(db, a.id)[0], [m1, m2] = R.sessions(db, a.id);
      [m1, m2].forEach((s) => { s.held = true; db.attendance.push({ id: 'a' + s.id, sessionId: s.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' }); });
      const day = U.addDays(U.today(), 3); [R.sessions(db, b.id)[0], R.sessions(db, c.id)[0]].forEach((s) => { s.date = day; });
      approve(db, R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: m1.id, targetSessionId: R.sessions(db, b.id)[0].id }, 'x').id);
      throws(() => R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: m2.id, targetSessionId: R.sessions(db, c.id)[0].id }, 'x'), /trùng lịch/);
    }],
    ['B08', 'Buổi vắng của học viên B vẫn chọn được dù học viên A đã xin bù cùng buổi', () => {
      const db = fresh(), a = mkClass(db); fill(db, a, CFG.minStudents); R.confirmOpen(db, S, a.id);
      const b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }); fill(db, b, CFG.minStudents, true, 100); R.confirmOpen(db, S, b.id);
      const [ea, eb] = R.confirmed(db, a.id), s1 = R.sessions(db, a.id)[0]; s1.held = true;
      [ea, eb].forEach((e) => db.attendance.push({ id: 'a' + e.id, sessionId: s1.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' }));
      const tg = R.sessions(db, b.id)[0]; tg.date = U.addDays(U.today(), 2);
      R.createRequest(db, ENR, 'makeup', { enrollmentId: ea.id, missedSessionId: s1.id, targetSessionId: tg.id }, 'x');
      eq(R.makeupMissed(db, eb.id).length, 1, 'Số buổi vắng của B'); eq(R.makeupMissed(db, ea.id).length, 0, 'Số buổi vắng của A');
    }],
    ['B09', 'Điểm danh: giữ lịch sử khi chuyển lớp; học viên vào sau không xuất hiện ở buổi trước ngày ghi danh', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      dateEnrollments(db, 60);
      const [s1] = R.sessions(db, c.id); s1.date = U.addDays(U.today(), -5);
      const e = R.confirmed(db, c.id)[0]; R.markAttendance(db, teacherFor(db, s1.id), s1.id, R.attendees(db, s1.id).map((a) => ({ enrollmentId: a.e.id, status: 'Có mặt' })));
      R.by(db, 'enrollments', e.id).status = 'Đã chuyển lớp';
      eq(R.attendees(db, s1.id).some((a) => a.e.id === e.id), true, 'Học viên đã chuyển lớp vẫn có trong buổi cũ');
      fill(db, c, 1, true, 500); // học viên mới ghi danh hôm nay
      eq(R.attendees(db, s1.id).length, CFG.minStudents, 'Học viên mới không có mặt ở buổi trước ngày ghi danh');
    }],
    ['B10', 'Mã lớp luôn duy nhất sau khi xóa hoặc sửa lớp', () => {
      const db = fresh(), mk = () => R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id });
      const a = mk(), b = mk(); R.deleteClass(db, S, a.id); const c = mk();
      const codes = db.classes.map((x) => x.code); eq(new Set(codes).size, codes.length, 'Mã lớp trùng: ' + codes.join(', '));
      const before = R.by(db, 'classes', b.id).code; R.updateClass(db, S, b.id, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id });
      eq(R.by(db, 'classes', b.id).code, before, 'Sửa không đổi nhóm phải giữ mã');
    }],
    ['B11', 'Phiếu bảo lưu hết hạn: học lại bị chặn và trạng thái Hết hạn được ghi nhận bởi syncExpiry', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents); R.confirmOpen(db, S, c.id);
      R.sessions(db, c.id).slice(0, 2).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0]; approve(db, R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'ốm').id);
      db.reservations[0].expires = U.addDays(U.today(), -1); const c2 = mkClass(db, { s: { start: '08:00', end: '09:30' } });
      throws(() => R.resume(db, ENR, db.reservations[0].id, c2.id), /hết hạn/);
      eq(R.syncExpiry(db), 1, 'Số phiếu được cập nhật'); eq(db.reservations[0].status, 'Hết hạn');
    }],
    ['B12', 'Kiểm tra dữ liệu đầu vào: hình thức thu, giờ học, số tiền, ngày', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const e = db.enrollments[0];
      throws(() => R.addPayment(db, ACC, e.id, { amount: 1000, method: 'abc-invalid' }), /Hình thức/);
      throws(() => R.addPayment(db, ACC, e.id, { amount: NaN, method: 'Tiền mặt' }), /số lớn hơn 0/);
      throws(() => R.setSchedule(db, S, c.id, sched(db, { start: '25:00', end: '26:00' })), /HH:mm/);
      throws(() => R.setSchedule(db, S, c.id, sched(db, { startDate: '2027-02-31' })), /không hợp lệ/);
      throws(() => R.setSchedule(db, S, c.id, sched(db, { weekdays: [9] })), /không hợp lệ/);
    }],
    ['B18', 'Sửa danh mục đang dùng: không đổi chi nhánh của phòng có lịch, không đổi số buổi khóa đã có lớp', () => {
      const db = fresh(); mkClass(db);
      throws(() => R.saveMaster(db, OWNER, 'rooms', 'br1r1', { branchId: 'br2', name: 'P101', capacity: 24 }), /có lịch học/);
      throws(() => R.saveMaster(db, OWNER, 'courses', 'co2', { code: 'A1', name: 'A1', level: 1, fee: 3600000, sessions: 12 }), /đã có lớp/);
      R.saveMaster(db, OWNER, 'courses', 'co2', { code: 'A1', name: 'Giao tiếp A1 mới', level: 1, fee: 3700000, sessions: 24 });
      eq(R.by(db, 'courses', 'co2').fee, 3700000, 'Học phí');
    }],
    ['B19', 'Danh mục: tên toàn dấu cách, ngày/điện thoại/số sai bị từ chối; hợp lệ thì lưu', () => {
      const db = fresh(), ok = { name: 'Nguyễn A', dob: '2000-01-01', phone: '0912345678', email: '', level: 'A1', status: 'Hoạt động' };
      throws(() => R.saveMaster(db, ENR, 'students', null, { ...ok, name: '   ' }), /họ và tên/i);
      throws(() => R.saveMaster(db, ENR, 'students', null, { ...ok, phone: 'abc' }), /Điện thoại/);
      throws(() => R.saveMaster(db, ENR, 'students', null, { ...ok, dob: '2000-13-40' }), /Ngày sinh/);
      throws(() => R.saveMaster(db, OWNER, 'courses', null, { code: 'X', name: 'X', level: 1, fee: -5, sessions: 24 }), /Học phí/);
      const n = db.students.length; R.saveMaster(db, ENR, 'students', null, ok); eq(db.students.length, n + 1, 'Số học viên');
      throws(() => R.saveMaster(db, ENR, 'courses', null, { code: 'X', name: 'X', level: 1, fee: 1000, sessions: 24 }), /không có quyền/);
    }],
    ['POL-01', 'Hủy đăng ký giữa chừng: hoàn tiền = đã đóng − giá trị buổi đã học, ghi sổ số dư', () => {
      const { db, c } = active(); R.sessions(db, c.id).slice(0, 6).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0];
      approve(db, R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'chuyển nhà').id);
      eq(R.by(db, 'enrollments', e.id).status, 'Đã hủy'); eq(R.by(db, 'students', e.studentId).balance, Math.round(e.fee * 18 / 24), 'Số dư');
      eq(db.ledger.length, 1, 'Số dòng sổ số dư'); eq(db.ledger[0].amount, Math.round(e.fee * 18 / 24), 'Số tiền ghi sổ');
    }],
    ['POL-02', 'Hủy đăng ký ở lớp chưa khai giảng: hoàn đủ học phí đã đóng', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, true); const e = db.enrollments[0];
      approve(db, R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'đổi ý').id);
      eq(R.by(db, 'students', e.studentId).balance, e.fee, 'Số dư');
    }],
    ['POL-03', 'Chuyển lớp sau khi đã học dở: chỉ chuyển phần tiền chưa dùng cho buổi đã học', () => {
      const { db, c } = active(), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      R.sessions(db, c.id).slice(0, 12).forEach((s) => { s.held = true; });
      const e = R.confirmed(db, c.id)[0];
      approve(db, R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'đổi chi nhánh').id);
      const n = db.enrollments.find((x) => x.transferredFrom === e.id);
      eq(R.paid(db, n.id), e.fee / 2, 'Tiền chuyển sang'); eq(R.due(db, n), e.fee / 2, 'Còn phải đóng ở lớp mới');
    }],
    ['POL-04', 'Bảo lưu khi mới đóng một phần: tiền giữ lại = đã đóng − giá trị buổi đã học (không âm)', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, CFG.minStudents - 1); fill(db, c, 1, false, 200);
      const e = db.enrollments[db.enrollments.length - 1]; R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' });
      R.confirmOpen(db, S, c.id); R.sessions(db, c.id).slice(0, 12).forEach((s) => { s.held = true; });
      approve(db, R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'bận').id); eq(db.reservations[0].credit, 0, 'Tiền giữ lại');
    }],
    ['POL-05', 'Hủy đăng ký / bảo lưu / chuyển lớp: các buổi học bù đã xin tự hủy', () => {
      const { db, c: a } = active(), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }); fill(db, b, CFG.minStudents, true, 100); R.confirmOpen(db, S, b.id);
      const e = R.confirmed(db, a.id)[0], s1 = R.sessions(db, a.id)[0]; s1.held = true;
      db.attendance.push({ id: 'a1', sessionId: s1.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' });
      const tg = R.sessions(db, b.id)[0]; tg.date = U.addDays(U.today(), 2);
      const mk = R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: s1.id, targetSessionId: tg.id }, 'x'); approve(db, mk.id);
      approve(db, R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'x').id);
      eq(R.by(db, 'requests', mk.id).status, 'Đã hủy', 'Yêu cầu học bù');
    }],
    ['POL-06', 'Học bù giữ chỗ ngay khi gửi yêu cầu (yêu cầu đang chờ cũng chiếm chỗ)', () => {
      const { db, c: a } = active(), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      fill(db, b, CFG.minStudents, true, 100); R.confirmOpen(db, S, b.id);
      const tg = R.sessions(db, b.id)[0]; tg.date = U.addDays(U.today(), 2); R.by(db, 'rooms', 'br2r1').capacity = CFG.minStudents + 1; // còn đúng 1 chỗ
      const [e1, e2] = R.confirmed(db, a.id), s1 = R.sessions(db, a.id)[0]; s1.held = true;
      [e1, e2].forEach((e) => db.attendance.push({ id: 'a' + e.id, sessionId: s1.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' }));
      R.createRequest(db, ENR, 'makeup', { enrollmentId: e1.id, missedSessionId: s1.id, targetSessionId: tg.id }, 'x'); // đang chờ duyệt
      throws(() => R.createRequest(db, ENR, 'makeup', { enrollmentId: e2.id, missedSessionId: s1.id, targetSessionId: tg.id }, 'x'), /hết chỗ/);
    }],
    ['LEDGER', 'Hoàn tiền từ số dư: không vượt số dư, ghi sổ, chỉ kế toán/quản lý', () => {
      const db = fresh(); R._balance(db, 'hv1', 2000000, 'Thử', '', 'x');
      throws(() => R.refundBalance(db, ACC, 'hv1', { amount: 3000000, method: 'Tiền mặt' }), /vượt quá/);
      throws(() => R.refundBalance(db, ACC, 'hv1', { amount: 1000, method: 'Bitcoin' }), /Hình thức/);
      throws(() => R.refundBalance(db, ENR, 'hv1', { amount: 1000, method: 'Tiền mặt' }), /không có quyền/);
      R.refundBalance(db, ACC, 'hv1', { amount: 500000, method: 'Chuyển khoản', note: 'hoàn' });
      eq(R.by(db, 'students', 'hv1').balance, 1500000, 'Số dư'); eq(db.ledger.length, 2, 'Số dòng sổ'); eq(db.ledger[1].balanceAfter, 1500000, 'Số dư sau');
    }],
    ['VOID', 'Hủy phiếu thu: giữ lịch sử, trả lại số dư, đăng ký quay về Chờ đóng phí nếu dưới 50%', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const e = db.enrollments[0], cur = () => R.by(db, 'enrollments', e.id);
      const p = R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' }); eq(cur().status, 'Đã xác nhận');
      throws(() => R.voidPayment(db, ACC, p.id, ''), /lý do/); R.voidPayment(db, ACC, p.id, 'Nhập nhầm');
      eq(cur().status, 'Chờ đóng phí'); eq(R.paid(db, e.id), 0, 'Đã đóng'); eq(db.payments.length, 1, 'Phiếu vẫn được giữ');
      throws(() => R.voidPayment(db, ACC, p.id, 'x'), /đã bị hủy/);
      R._balance(db, e.studentId, 1000000, 'Thử', '', 'x'); const q = R.addPayment(db, ACC, e.id, { amount: 1000000, method: 'Số dư' }); eq(R.by(db, 'students', e.studentId).balance, 0);
      R.voidPayment(db, ACC, q.id, 'Nhầm'); eq(R.by(db, 'students', e.studentId).balance, 1000000, 'Số dư được trả lại');
    }],
    ['RESCHED', 'Đổi một buổi học: lưu lịch sử; từ chối khi trùng giáo viên/học viên, buổi đã học, ngày quá khứ', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { course: 'co3', branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3', start: '20:00', end: '21:30' } });
      db.students.push({ id: 'h', code: 'H', name: 'H', level: 'A1', balance: 0, status: 'Hoạt động' }); R.enroll(db, ENR, 'h', a.id); R.enroll(db, ENR, 'h', b.id);
      const s = R.sessions(db, a.id)[3], d = U.addDays(s.date, 1), ok = { date: d, start: '18:00', end: '19:30', roomId: 'br1r1', teacherId: 'gv1', reason: 'GV bận' };
      throws(() => R.rescheduleSession(db, S, s.id, { ...ok, reason: '' }), /lý do/);
      throws(() => R.rescheduleSession(db, S, s.id, { ...ok, date: '2020-01-01' }), /đã qua/);
      const day = R.sessions(db, b.id)[0].date;
      throws(() => R.rescheduleSession(db, S, s.id, { ...ok, date: day, start: '20:00', end: '21:30', roomId: 'br1r2', teacherId: 'gv3' }), /giáo viên/);
      throws(() => R.rescheduleSession(db, S, s.id, { ...ok, date: day, start: '20:30', end: '21:30', roomId: 'br1r2', teacherId: 'gv2' }), /trùng lịch/);
      R.rescheduleSession(db, S, s.id, ok); const cur = R.by(db, 'sessions', s.id); eq(cur.date, d, 'Ngày mới'); eq(cur.history.length, 1, 'Lịch sử đổi');
      cur.held = true; throws(() => R.rescheduleSession(db, S, s.id, ok), /đã diễn ra/);
    }],
    ['HOLD', 'Giữ chỗ hết hạn: đăng ký chưa đóng đủ ở lớp chưa khai giảng quá 7 ngày tự hủy; lớp đang học thì không', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 2, false);
      db.enrollments[0].createdAt = U.addDays(U.today(), -(CFG.holdDays + 1)); eq(R.expireHolds(db), 1, 'Số đăng ký hết hạn');
      eq(db.enrollments[0].status, 'Đã hủy'); eq(db.enrollments[1].status, 'Chờ đóng phí');
      const { db: d2, c: c2 } = active(); fill(d2, c2, 1, false, 300); d2.enrollments[d2.enrollments.length - 1].createdAt = U.addDays(U.today(), -30);
      eq(R.expireHolds(d2), 0, 'Lớp đang học không bị hủy giữ chỗ');
    }],
    ['ATT-EDIT', 'Sửa điểm danh cũ: giáo viên chỉ trong 7 ngày; quản lý sau đó phải ghi lý do; lưu lịch sử thay đổi', () => {
      const { db, c } = active(); dateEnrollments(db, 90);
      const sid = R.sessions(db, c.id)[0].id; R.by(db, 'sessions', sid).date = U.addDays(U.today(), -1);
      const all = (st) => R.attendees(db, sid).map((a) => ({ enrollmentId: a.e.id, status: st }));
      R.markAttendance(db, TCH, sid, all('Có mặt')); R.by(db, 'sessions', sid).date = U.addDays(U.today(), -(CFG.attendanceEditDays + 3));
      throws(() => R.markAttendance(db, TCH, sid, all('Vắng')), /quá \d+ ngày/);
      throws(() => R.markAttendance(db, S, sid, all('Vắng')), /lý do/);
      R.markAttendance(db, S, sid, all('Vắng'), 'Nhập nhầm ban đầu');
      const rec = db.attendance.find((x) => x.sessionId === sid); eq(rec.status, 'Vắng'); eq(rec.history.length, 1, 'Lịch sử sửa'); eq(rec.history[0].reason, 'Nhập nhầm ban đầu');
    }],
    ['TERM', 'Đợt đào tạo linh hoạt thời lượng (3, 6, 9, 12 tháng hoặc tùy chọn) nhưng ngày kết thúc phải sau ngày bắt đầu', () => {
      const db = fresh(), base = { code: 'Q9-30', name: 'Đợt thử', start: '2030-01-01' };
      throws(() => R.saveMaster(db, OWNER, 'terms', null, { ...base, end: '2030-01-01' }), /sau ngày bắt đầu/);
      throws(() => R.saveMaster(db, OWNER, 'terms', null, { ...base, end: '2029-12-31' }), /sau ngày bắt đầu/);
      R.saveMaster(db, OWNER, 'terms', null, { ...base, end: '2030-06-30' });
      R.saveMaster(db, OWNER, 'terms', null, { code: 'Y-31', name: 'Đợt cả năm', start: '2031-01-01', end: '2031-12-31' });
      eq(db.terms.length, 4, 'Số đợt');
    }],
    ['AUDIT', 'Nhật ký thao tác ghi ai đã đổi gì (giá trị trước/sau)', () => {
      const db = fresh(), snap = () => JSON.parse(JSON.stringify(db));
      let b = snap(); R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id });
      const e1 = recordAudit(db, b, S, 'Tạo lớp'); eq(e1.summary.some((x) => x.includes('Lớp: +1')), true, 'Tóm tắt thêm lớp'); eq(e1.by, S.name);
      b = snap(); R.by(db, 'students', 'hv1').name = 'Tên mới';
      const e2 = recordAudit(db, b, S, 'Sửa học viên'); eq(e2.details[0].fields.name[1], 'Tên mới', 'Giá trị sau'); eq(e2.details[0].fields.name[0] !== 'Tên mới', true, 'Giá trị trước');
      eq(recordAudit(db, snap(), S, 'Không đổi gì'), null, 'Không ghi khi không có thay đổi'); eq(db.audit.length, 2, 'Số mục nhật ký');
    }],
    ['AUDIT-BATCH', 'Ghi danh 100 học viên tạo một nhật ký tìm được theo từng mã, có trạng thái trước và sau', () => {
      const db = fresh();
      db.rooms.find((r) => r.id === 'br1r1').capacity = 120;
      const c = mkClass(db, { maxStudents: 100 });
      const students = Array.from({ length: 100 }, (_, i) => ({ id: 'batch' + i, code: 'HVBATCH' + i, name: 'Học viên ' + i, status: 'Hoạt động' }));
      db.students.push(...students);
      const before = structuredClone(db);
      const enrolled = R.enrollMany(db, ENR, c.id, students.map((s) => s.id));
      const entry = recordAudit(db, before, ENR, `Đã đăng ký ${enrolled.length} học viên vào lớp ${c.code}`);
      eq(db.audit.length, 1);
      eq(entry.detailCount, 100);
      eq(entry.details[99].fields.status.join(' → '), ' → Chờ đóng phí');
      eq(entry.branchId, c.branchId);
      const branch = { ...S, branchId: c.branchId };
      eq(matchesAudit(entry, auditCriteria(branch, { query: `HVBATCH99 ${c.code}`, type: 'enroll' })), true);
      eq(matchesAudit(entry, auditCriteria(branch, { actor: 'ghidanh', type: 'payment' })), false);
      eq(matchesAudit(entry, auditCriteria({ ...branch, branchId: 'br2' }, {})), false);
      eq(auditCriteria(ENR, {}), null);
    }],
    ['AUDIT-HISTORY', 'Không cắt sau 500 mục; giữ chi tiết sẵn có và bổ sung mã của nhật ký cũ khi hồ sơ còn tồn tại', () => {
      const db = fresh(), c = mkClass(db), student = db.students[0];
      const enrollment = R.enroll(db, ENR, student.id, c.id);
      const legacy = { id: 'old', at: '2026-12-10T12:00:00.000Z', branchId: c.branchId, action: 'Đã đăng ký',
        summary: ['Đăng ký: +1'], details: [{ col: 'enrollments', label: enrollment.id, op: 'thêm' }] };
      const [upgraded] = recoverLegacyAudit([legacy], db).map(normalizeAudit);
      eq(upgraded.legacy, true);
      eq(upgraded.refs.includes(student.code), true);
      eq(upgraded.refs.includes(c.code), true);
      const [otherBranch] = recoverLegacyAudit([{ ...legacy, branchId: 'br2' }], db);
      eq(otherBranch.refs.includes(student.code), false);
      const small = { audit: [], students: [{ id: 'st', name: 'Tên' }] };
      for (let i = 0; i < 1050; i++) {
        const before = { students: [{ ...small.students[0] }] };
        small.students[0].name = 'Tên ' + i;
        recordAudit(small, before, S, 'Sửa hồ sơ');
      }
      eq(small.audit.length, 1050);
      eq(new Set(small.audit.map((entry) => entry.id)).size, 1050);
      const cutoff = retentionCutoff(90, new Date(2026, 11, 22, 12));
      eq(new Date(cutoff).getHours(), 0);
      eq(matchesAudit(upgraded, auditCriteria(OWNER, { from: '2026-12-11', to: '2026-12-11' }, '')), false);
    }],
    ['AUDIT-FILTERS', 'Duyệt hủy, hoàn tiền, số phiếu, mã đơn và quyền có thể được tra cứu theo nghiệp vụ', () => {
      const db = fresh(), c = mkClass(db);
      const e = R.enroll(db, ENR, 'hv1', c.id);
      let before = structuredClone(db);
      const receipt = R.addPayment(db, ACC, e.id, { amount: 100000, method: 'Tiền mặt' });
      const payment = recordAudit(db, before, ACC, 'Đã lập phiếu thu');
      eq(matchesAudit(payment, auditCriteria(OWNER, { type: 'payment', query: receipt.no })), true);
      before = structuredClone(db);
      const request = R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'Không tham gia');
      const submitted = recordAudit(db, before, ENR, 'Gửi yêu cầu');
      eq(matchesAudit(submitted, auditCriteria(OWNER, { type: 'cancel', query: request.id })), true);
      before = structuredClone(db);
      approve(db, request.id);
      const cancelled = recordAudit(db, before, S, 'Duyệt yêu cầu');
      eq(matchesAudit(cancelled, auditCriteria(OWNER, { type: 'refund', query: request.id })), true);
      eq(cancelled.details.find((detail) => detail.id === e.id).fields.status.join(' → '), 'Chờ đóng phí → Đã hủy');
      before = structuredClone(db);
      const staff = db.users.find((user) => user.role === 'enroll');
      R.saveUser(db, OWNER, staff.id, { ...staff, role: 'accountant', password: 'sensitive-new-password' });
      const access = recordAudit(db, before, S, 'Sửa tài khoản');
      eq(matchesAudit(access, auditCriteria(OWNER, { type: 'access' })), true);
      eq(JSON.stringify(access).includes('sensitive-new-password'), false);
    }],
    ['PWD', 'Tự đổi mật khẩu: phải đúng mật khẩu cũ, mới ≥ 6 ký tự và khác mật khẩu cũ', () => {
      const db = fresh(), u = db.users.find((x) => x.role === 'teacher');
      throws(() => R.changePassword(db, u, { current: 'sai', next: 'abcdef' }), /hiện tại không đúng/);
      throws(() => R.changePassword(db, u, { current: u.password, next: '123' }), /tối thiểu 6/);
      throws(() => R.changePassword(db, u, { current: u.password, next: u.password }), /khác/);
      R.changePassword(db, u, { current: u.password, next: 'matkhau-moi' }); eq(R.by(db, 'users', u.id).password, 'matkhau-moi', 'Mật khẩu mới');
    }],
    ['PWD', 'Nhật ký không để lộ mật khẩu khi đổi mật khẩu', () => {
      const db = fresh(), u = db.users[0], b = JSON.parse(JSON.stringify(db));
      R.changePassword(db, u, { current: u.password, next: 'BiMat-12345' });
      const e = recordAudit(db, b, u, 'Đổi mật khẩu'); eq(JSON.stringify(e).includes('BiMat-12345'), false, 'Lộ mật khẩu mới'); eq(JSON.stringify(e).includes(b.users[0].password), false, 'Lộ mật khẩu cũ');
    }],
    ['VN', 'Đọc số tiền thành chữ', () => {
      eq(vnWords(3600000), 'Ba triệu sáu trăm nghìn đồng'); eq(vnWords(119600000), 'Một trăm mười chín triệu sáu trăm nghìn đồng');
      eq(vnWords(1050000), 'Một triệu không trăm năm mươi nghìn đồng'); eq(vnWords(1005000), 'Một triệu không trăm lẻ năm nghìn đồng');
      eq(vnWords(25000), 'Hai mươi lăm nghìn đồng'); eq(vnWords(21000), 'Hai mươi mốt nghìn đồng'); eq(vnWords(15), 'Mười lăm đồng'); eq(vnWords(0), 'Không đồng');
      eq(vnWords(2500000000), 'Hai tỷ năm trăm triệu đồng');
    }],
    ['HW', 'Giáo viên nhập điểm BTVN 0–10; sai thang điểm bị từ chối; để trống = xóa điểm', () => {
      const { db, c } = active(), ss = past(db, c, 1)[0], ens = R.attendees(db, ss.id);
      const mark = (hw, who = TCH) => R.markAttendance(db, who, ss.id, ens.map(({ e }, i) => ({ enrollmentId: e.id, status: 'Có mặt', hw: i === 0 ? hw : undefined })));
      throws(() => mark('11'), /từ 0 đến 10/); throws(() => mark('-1'), /từ 0 đến 10/); throws(() => mark('abc'), /từ 0 đến 10/);
      mark('8,5'); const rec = () => db.attendance.find((x) => x.sessionId === ss.id && x.enrollmentId === ens[0].e.id);
      eq(rec().hw, 8.5, 'Điểm nhập'); mark(undefined); eq(rec().hw, 8.5, 'Không đụng tới điểm khi không gửi'); mark(''); eq(rec().hw, null, 'Xóa điểm');
    }],
    ['HW', 'Giáo viên chỉ nhập điểm cho buổi mình dạy', () => {
      const { db, c } = active(), ss = past(db, c, 1)[0], ens = R.attendees(db, ss.id);
      throws(() => R.markAttendance(db, { ...TCH, teacherId: 'gv2' }, ss.id, ens.map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt', hw: 9 }))), /phụ trách/);
    }],
    ['HW', 'Thống kê ca dạy: chỉ tính buổi đã điểm danh; buổi đã qua chưa điểm danh báo là chưa nhập', () => {
      const { db, c } = active(), list = past(db, c, 3);
      const before = R.teacherStats(db, 'gv1'); eq(before.taught, 0, 'Chưa dạy ca nào'); eq(before.pending, list.length, 'Buổi đã qua chưa điểm danh');
      const s0 = list[0]; R.markAttendance(db, TCH, s0.id, R.attendees(db, s0.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      const st = R.teacherStats(db, 'gv1'); eq(st.taught, 1, 'Đã dạy 1 ca'); eq(st.pending, list.length - 1, 'Còn chưa điểm danh'); eq(st.byClass[0].taught, 1, 'Theo lớp');
      eq(R.teacherStats(db, 'gv2').taught, 0, 'Giáo viên khác không bị tính');
    }],
    ['HW', 'Bảng điểm: trung bình BTVN, chuyên cần; giáo viên chỉ xem lớp mình', () => {
      const { db, c } = active(), ss = past(db, c, 2);
      ss.forEach((s, i) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }, j) => ({ enrollmentId: e.id, status: j === 0 && i === 1 ? 'Vắng' : 'Có mặt', hw: j === 0 ? [6, 9][i] : undefined }))));
      const sh = R.scoreSheet(db, TCH, c.id), r0 = sh.rows.find((r) => r.graded === 2);
      eq(r0.avg, 7.5, 'Điểm TB'); eq(sh.heldCount, 2, 'Số buổi đã dạy'); eq(r0.present + r0.absent, 2, 'Có mặt + vắng'); eq(typeof sh.classRate, 'number', 'Chuyên cần lớp');
      throws(() => R.scoreSheet(db, { ...TCH, teacherId: 'gv2' }, c.id), /không có quyền/); throws(() => R.scoreSheet(db, ACC, c.id), /quyền/);
    }],
    ['CC', 'Chấm công giáo viên: chỉ Quản lý xác nhận; phải đã điểm danh; từ chối cần lý do', () => {
      const { db, c } = active(), l = past(db, c, 2), mark = (s) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      throws(() => R.confirmSessions(db, S, [l[0].id], 'Đã xác nhận'), /chưa được điểm danh/);
      mark(l[0]); mark(l[1]);
      throws(() => R.confirmSessions(db, TCH, [l[0].id], 'Đã xác nhận'), /quyền/); throws(() => R.confirmSessions(db, ACC, [l[0].id], 'Đã xác nhận'), /quyền/);
      throws(() => R.confirmSessions(db, S, [l[0].id], 'Từ chối', ' '), /lý do/); throws(() => R.confirmSessions(db, S, [], 'Đã xác nhận'), /Chưa chọn/);
      R.confirmSessions(db, S, [l[0].id], 'Đã xác nhận'); R.confirmSessions(db, S, [l[1].id], 'Từ chối', 'Không có mặt tại trung tâm');
      const st = R.teacherStats(db, 'gv1'); eq(st.taught, 2, 'Đã dạy'); eq(st.confirmed, 1, 'Đã xác nhận'); eq(st.rejected, 1, 'Bị từ chối'); eq(st.awaiting, 0, 'Chờ');
      eq(R.by(db, 'sessions', l[0].id).confirm.by, S.name, 'Người xác nhận');
    }],
    ['CC', 'Giáo viên sửa điểm danh sau khi đã xác nhận thì ca quay về trạng thái chờ xác nhận; sửa điểm BTVN thì không', () => {
      const { db, c } = active(), l = past(db, c, 1)[0], ents = (st, hw) => R.attendees(db, l.id).map(({ e }) => ({ enrollmentId: e.id, status: st, hw }));
      R.markAttendance(db, TCH, l.id, ents('Có mặt')); R.confirmSessions(db, S, [l.id], 'Đã xác nhận');
      R.markAttendance(db, TCH, l.id, ents('Có mặt', 9)); eq(R.by(db, 'sessions', l.id).confirm.status, 'Đã xác nhận', 'Sửa điểm BTVN không hủy xác nhận');
      R.markAttendance(db, TCH, l.id, ents('Vắng')); eq(R.by(db, 'sessions', l.id).confirm, undefined, 'Sửa điểm danh hủy xác nhận'); eq(R.teacherStats(db, 'gv1').awaiting, 1, 'Quay về chờ');
    }],
    ['CC', 'Bảng chấm công theo tháng thống kê đúng từng giáo viên', () => {
      const { db, c } = active(), l = past(db, c, 3), m = U.addDays(U.today(), -1).slice(0, 7); l.forEach((x) => { x.date = U.addDays(U.today(), -1); });
      R.markAttendance(db, TCH, l[0].id, R.attendees(db, l[0].id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' }))); R.confirmSessions(db, S, [l[0].id], 'Đã xác nhận');
      const r = R.timekeeping(db, { month: m }).rows.find((x) => x.teacher.id === 'gv1');
      eq(r.taught, 1, 'Đã dạy'); eq(r.confirmed, 1, 'Đã xác nhận'); eq(r.missing, 2, 'Chưa điểm danh'); eq(R.timekeeping(db, { month: m }).rows.some((x) => x.teacher.id === 'gv2'), false, 'GV không có ca bị ẩn');
    }],
    ['IMP', 'Nhập học viên hàng loạt: nhận cột không dấu, đổi ngày, thêm số 0 đầu, báo lỗi từng dòng, bỏ qua dòng lỗi', () => {
      const db = fresh(), n0 = db.students.length;
      const rows = [['ho ten', 'ngay sinh', 'sdt', 'email', 'trinh do'],
        ['Nguyễn Mới Một', '17/05/2010', '912345670', 'a@b.vn', 'a2'], ['Lê Mới Hai', 40315, '0912345671', '', ''], ['', '', '0912345672'], ['Trần Mới Ba', '2011-02-30', '0912345673'], ['Phạm Mới Bốn', '', '12'], [], ['Vũ Mới Năm', '', '0912345674', 'khong-hop-le']];
      const plan = R.studentImportPlan(db, rows); eq(plan.map((p) => p.state).join(), 'ok,ok,error,error,error,error', 'Trạng thái từng dòng');
      eq(plan[0].raw.dob, '2010-05-17', 'Đổi dd/mm/yyyy'); eq(plan[0].raw.phone, '0912345670', 'Thêm số 0 đầu'); eq(plan[0].raw.level, 'A2', 'Trình độ in hoa'); eq(plan[1].raw.dob, '2010-05-17', 'Ngày kiểu số của Excel'); eq(plan[1].raw.level, 'A1', 'Mặc định A1');
      eq(plan[2].line, 4, 'Số dòng đúng với Excel'); eq(db.students.length, n0, 'Xem trước không ghi dữ liệu');
      eq(R.importStudents(db, ENR, rows), 'Đã nhập 2 học viên, bỏ qua 4 dòng lỗi'); eq(db.students.length, n0 + 2, 'Đã thêm 2'); eq(new Set(db.students.map((x) => x.code)).size, db.students.length, 'Mã không trùng');
    }],
    ['IMP', 'Nhập học viên: trùng số điện thoại chỉ cảnh báo; thiếu cột/không đúng quyền/rỗng bị từ chối', () => {
      const db = fresh(), ph = db.students[0].phone;
      const plan = R.studentImportPlan(db, [['Họ tên', 'Ngày sinh', 'Điện thoại'], ['Em Của An', '2012-01-01', ph], ['Em Hai', '2013-01-01', ph]]); eq(plan[0].state, 'warn', 'Trùng điện thoại'); eq(plan[1].state, 'warn', 'Trùng trong tệp');
      throws(() => R.studentImportPlan(db, [['Tên lạ', 'SDT'], ['x', '1']]), /Họ tên/); throws(() => R.studentImportPlan(db, [['Họ tên']]), /không có dòng/);
      throws(() => R.importStudents(db, TCH, [['Họ tên', 'Điện thoại'], ['A B', '0912345679']]), /quyền/); throws(() => R.importStudents(db, ENR, [['Họ tên', 'Điện thoại'], ['', '']]), /không có dòng/);
      throws(() => R.importStudents(db, ENR, [['Họ tên', 'Điện thoại'], ['', '0912345679']]), /Không có dòng nào hợp lệ/);
    }],
    ['TODO', 'Việc cần làm: buổi chưa điểm danh, ca chờ xác nhận – giáo viên chỉ thấy việc của mình; quản lý thấy ca chờ xác nhận', () => {
      const { db, c } = active(), l = past(db, c, 3), get = (u, k) => R.todo(db, u).find((x) => x.key === k);
      eq(get(TCH, 'att').count, 3, 'GV: 3 buổi chưa điểm danh'); eq(get({ ...TCH, teacherId: 'gv2' }, 'att'), undefined, 'GV khác không có việc này'); eq(get(S, 'att'), undefined, 'Quản lý xác nhận ca đã điểm danh'); eq(get(ACC, 'att'), undefined, 'Kế toán không có');
      eq(get(TCH, 'att').tone, 'rose', 'Buổi đã qua là mức đỏ');
      R.markAttendance(db, TCH, l[0].id, R.attendees(db, l[0].id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      eq(get(TCH, 'att').count, 2, 'Giảm sau khi điểm danh'); eq(get(S, 'conf').count, 1, 'QL: 1 ca chờ xác nhận'); eq(get(TCH, 'conf'), undefined, 'GV không thấy mục xác nhận');
      R.confirmSessions(db, S, [l[0].id], 'Đã xác nhận'); eq(get(S, 'conf'), undefined, 'Hết sau khi xác nhận');
    }],
    ['TODO', 'Việc cần làm: học viên vắng liên tiếp từ 3 buổi; có mặt xen kẽ thì không tính', () => {
      const { db, c } = active(), l = past(db, c, 4), ens = R.attendees(db, l[0].id), target = ens[0].e.id;
      const mark = (s, st) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === target ? st : 'Có mặt' })));
      ['Vắng', 'Vắng'].forEach((st, i) => mark(l[i], st)); eq(R.absentStreak(db, ens[0].e), 2, 'Mới vắng 2'); eq(R.todo(db, S).find((x) => x.key === 'abs'), undefined, 'Chưa đủ ngưỡng');
      mark(l[2], 'Vắng'); eq(R.absentStreak(db, ens[0].e), 3, 'Vắng 3'); const it = R.todo(db, S).find((x) => x.key === 'abs'); eq(it.count, 1, 'Cảnh báo 1 học viên'); eq(it.items[0].text.includes('vắng 3 buổi'), true, 'Nội dung');
      eq(R.todo(db, TCH).some((x) => x.key === 'abs'), true, 'GV của lớp thấy'); eq(R.todo(db, { ...TCH, teacherId: 'gv2' }).some((x) => x.key === 'abs'), false, 'GV lớp khác không thấy');
      mark(l[3], 'Có mặt'); eq(R.absentStreak(db, ens[0].e), 0, 'Có mặt thì hết chuỗi'); eq(R.todo(db, S).find((x) => x.key === 'abs'), undefined, 'Hết cảnh báo');
    }],
    ['TODO', 'Việc cần làm: nợ học phí cho kế toán; lớp thiếu sĩ số sắp khai giảng; khách mới chưa liên hệ cho ghi danh; đã xử lý thì mất', () => {
      const db = Seed.build(); const open = db.classes.find((c) => c.status === 'Mở đăng ký');
      const lowCls = db.classes.filter((c) => c.status === 'Mở đăng ký'); lowCls.forEach((c) => { c.startDate = U.addDays(U.today(), 5); });
      const low = R.todo(db, ENR).find((x) => x.key === 'low'); eq(!!open, true, 'Có lớp mở đăng ký trong dữ liệu mẫu'); eq(!!low && low.count > 0, true, 'Có lớp thiếu sĩ số');
      eq(low.tone, 'rose', 'Khai giảng ≤ 7 ngày là mức đỏ'); eq(R.todo(db, ACC).find((x) => x.key === 'low'), undefined, 'Kế toán không có mục lớp');
      eq(R.todo(db, ENR).find((x) => x.key === 'lead').count, db.leads.filter((l) => l.status === 'Mới').length, 'Khách mới'); eq(R.todo(db, ACC).find((x) => x.key === 'lead'), undefined, 'Kế toán không thấy khách');
      const dueE = db.enrollments.find((e) => e.status === 'Đã xác nhận' && R.due(db, e) > 0 && ['Đang học', 'Kết thúc'].includes(R.by(db, 'classes', e.classId).status));
      if (dueE) { const d = R.todo(db, ACC).find((x) => x.key === 'debt'); eq(d.count > 0, true, 'Kế toán thấy nợ'); R.addPayment(db, ACC, dueE.id, { amount: R.due(db, dueE), method: 'Tiền mặt', note: '' }); const d2 = R.todo(db, ACC).find((x) => x.key === 'debt'); eq((d2 ? d2.count : 0) < d.count, true, 'Giảm sau khi thu đủ'); }
      eq(R.todo(db, null).length, 0, 'Chưa đăng nhập thì rỗng');
    }],
    ['REM', 'Nhận xét: giáo viên chỉ nhận xét học viên lớp mình; tối đa 600 ký tự; để trống = xóa', () => {
      const { db, c } = active(), e = R.confirmed(db, c.id)[0], gv2 = { ...TCH, teacherId: 'gv2' };
      eq(typeof R.saveRemark(db, TCH, e.id, '  Chăm chỉ, cần luyện nghe thêm  '), 'string', 'Lưu được'); eq(e.remark.text, 'Chăm chỉ, cần luyện nghe thêm', 'Cắt khoảng trắng'); eq(e.remark.by, TCH.name, 'Ghi người nhận xét');
      throws(() => R.saveRemark(db, gv2, e.id, 'x'), /lớp mình phụ trách/); throws(() => R.saveRemark(db, ACC, e.id, 'x'), /quyền/); throws(() => R.saveRemark(db, ENR, e.id, 'x'), /quyền/);
      throws(() => R.saveRemark(db, TCH, e.id, 'a'.repeat(601)), /tối đa 600/); eq(R.by(db, 'enrollments', e.id).remark.text, 'Chăm chỉ, cần luyện nghe thêm', 'Lỗi thì giữ nguyên');
      R.saveRemark(db, TCH, e.id, ''); eq(R.by(db, 'enrollments', e.id).remark, undefined, 'Xóa nhận xét');
      R.by(db, 'enrollments', e.id).status = 'Đã hủy'; throws(() => R.saveRemark(db, TCH, e.id, 'x'), /đang theo học/);
    }],
    ['REM', 'Phiếu kết quả: đúng số liệu chuyên cần/BTVN/nhận xét; giáo viên lớp khác không in được', () => {
      const { db, c } = active(), l = past(db, c, 2), e = R.attendees(db, l[0].id)[0].e;
      l.forEach((s, i) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e: x }) => ({ enrollmentId: x.id, status: x.id === e.id && i === 1 ? 'Vắng' : 'Có mặt', hw: x.id === e.id ? [7, 9][i] : undefined }))));
      R.saveRemark(db, TCH, e.id, 'Tiến bộ tốt'); const d = R.resultSlip(db, TCH, e.id);
      eq(d.row.present, 1, 'Có mặt'); eq(d.row.absent, 1, 'Vắng'); eq(d.row.rate, 50, 'Chuyên cần'); eq(d.row.avg, 8, 'Điểm TB'); eq(d.remark.text, 'Tiến bộ tốt', 'Nhận xét'); eq(d.cert.ok, false, 'Lớp đang học chưa có chứng nhận');
      throws(() => R.resultSlip(db, { ...TCH, teacherId: 'gv2' }, e.id), /không có quyền/); throws(() => R.resultSlip(db, ACC, e.id), /quyền/);
    }],
    ['REM', 'Giấy chứng nhận: chỉ quản lý; lớp phải kết thúc, học viên Hoàn thành, chuyên cần ≥ 80%', () => {
      const { db, c } = active(), l = past(db, c, 5), ens = R.attendees(db, l[0].id).map((x) => x.e), good = ens[0], bad = ens[1];
      l.forEach((s, i) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === bad.id && i < 3 ? 'Vắng' : 'Có mặt' }))));
      throws(() => R.certificate(db, S, good.id), /Lớp chưa kết thúc/); throws(() => R.certificate(db, TCH, good.id), /quyền/);
      R.finishClass(db, S, c.id, 'Kết thúc sớm để kiểm thử');
      const cert = R.certificate(db, S, good.id); eq(cert.no, `CN-${c.code}-${R.by(db, 'students', good.studentId).code}`, 'Số chứng nhận'); eq(cert.row.rate, 100, 'Chuyên cần 100%');
      throws(() => R.certificate(db, S, bad.id), /Chuyên cần 40%/); throws(() => R.certificate(db, ACC, good.id), /quyền/);
    }],
    ['DISC', 'Giảm học phí: theo % hoặc số tiền, chỉ Quản lý, cần lý do, không vượt giá, không thấp hơn số đã đóng', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const id = db.enrollments[0].id, E = () => R.by(db, 'enrollments', id), list = E().fee;
      throws(() => R.setDiscount(db, ACC, id, { kind: 'pct', value: 10, reason: 'x y z' }), /quyền/); throws(() => R.setDiscount(db, ENR, id, { kind: 'pct', value: 10, reason: 'x y z' }), /quyền/);
      throws(() => R.setDiscount(db, S, id, { kind: 'pct', value: 10, reason: '' }), /lý do/); throws(() => R.setDiscount(db, S, id, { kind: 'pct', value: 101, reason: 'học bổng' }), /tối đa 100/);
      throws(() => R.setDiscount(db, S, id, { kind: 'pct', value: 12.5, reason: 'học bổng' }), /số nguyên/); throws(() => R.setDiscount(db, S, id, { kind: 'amt', value: list + 1, reason: 'học bổng' }), /vượt học phí niêm yết/);
      throws(() => R.setDiscount(db, S, id, { kind: 'amt', value: -5, reason: 'học bổng' }), /không âm/); throws(() => R.setDiscount(db, S, id, { kind: 'xx', value: 5, reason: 'học bổng' }), /hình thức/);
      R.setDiscount(db, S, id, { kind: 'pct', value: 20, reason: 'Học bổng đầu vào' }); eq(E().fee, list * 0.8, 'Học phí sau giảm 20%'); eq(E().listFee, list, 'Giữ giá niêm yết'); eq(E().discount.by, S.name, 'Ghi người duyệt');
      R.setDiscount(db, S, id, { kind: 'amt', value: 500000, reason: 'Anh em ruột' }); eq(E().fee, list - 500000, 'Đổi sang giảm theo số tiền tính từ giá niêm yết');
      R.addPayment(db, ACC, id, { amount: E().fee, method: 'Tiền mặt' }); eq(R.due(db, E()), 0, 'Đóng đủ theo giá đã giảm'); eq(E().status, 'Đã xác nhận', 'Được xác nhận chỗ');
      throws(() => R.setDiscount(db, S, id, { kind: 'pct', value: 90, reason: 'thử' }), /đã đóng .* nhiều hơn học phí sau giảm/);
      R.setDiscount(db, S, id, { kind: 'amt', value: 0 }); eq(E().fee, list, 'Bỏ giảm giá về giá niêm yết'); eq(E().discount, undefined, 'Xóa thông tin giảm'); throws(() => R.setDiscount(db, S, id, { kind: 'amt', value: 0 }), /chưa có giảm/);
    }],
    ['DISC', 'Giảm học phí giúp đủ 50% để được xác nhận chỗ; bỏ giảm thì quay lại Chờ đóng phí nếu lớp chưa mở', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const id = db.enrollments[0].id, E = () => R.by(db, 'enrollments', id), list = E().fee;
      R.addPayment(db, ACC, id, { amount: Math.round(list * 0.4), method: 'Tiền mặt' }); eq(E().status, 'Chờ đóng phí', 'Mới đóng 40%');
      R.setDiscount(db, S, id, { kind: 'pct', value: 20, reason: 'Khuyến mãi' }); eq(E().status, 'Đã xác nhận', '40% giá gốc = 50% giá đã giảm');
      R.setDiscount(db, S, id, { kind: 'amt', value: 0 }); eq(E().status, 'Chờ đóng phí', 'Bỏ giảm: lại dưới 50%');
    }],
    ['DISC', 'Chuyển lớp giữ nguyên tỷ lệ giảm; xóa kế hoạch chia đợt khi đổi học phí', () => {
      const db = fresh(), a = mkClass(db, { course: 'co5' }), b = mkClass(db, { course: 'co6', s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, a, 1, false); const e = db.enrollments[0]; R.setDiscount(db, S, e.id, { kind: 'pct', value: 10, reason: 'Học bổng' });
      R.setPlan(db, ACC, e.id, [{ due: U.addDays(U.today(), 5), amount: R.by(db, 'enrollments', e.id).fee }]); eq(R.by(db, 'enrollments', e.id).plan.length, 1, 'Có kế hoạch');
      R.setDiscount(db, S, e.id, { kind: 'pct', value: 20, reason: 'Đổi mức' }); eq(R.by(db, 'enrollments', e.id).plan, undefined, 'Đổi học phí thì xóa kế hoạch cũ');
      R.addPayment(db, ACC, e.id, { amount: R.by(db, 'enrollments', e.id).fee, method: 'Tiền mặt' });
      approve(db, R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'nâng cấp').id);
      const n = db.enrollments.find((x) => x.transferredFrom === e.id); eq(n.fee, Math.round(6200000 * 0.8), 'Học phí lớp mới vẫn giảm 20%'); eq(n.listFee, 6200000, 'Giá niêm yết lớp mới'); eq(n.discount.amount, 6200000 - n.fee, 'Số tiền giảm tính lại');
      eq(R.due(db, n), n.fee - Math.round(4900000 * 0.8), 'Còn phải đóng = chênh lệch sau giảm');
    }],
    ['INST', 'Chia đợt: tổng phải đúng bằng học phí, hạn tăng dần, tối đa 12 đợt; chỉ Kế toán/Quản lý', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const e = db.enrollments[0], d = (n) => U.addDays(U.today(), n), fee = e.fee;
      throws(() => R.setPlan(db, ENR, e.id, [{ due: d(5), amount: fee }]), /quyền/); throws(() => R.setPlan(db, TCH, e.id, [{ due: d(5), amount: fee }]), /quyền/);
      throws(() => R.setPlan(db, ACC, e.id, [{ due: d(5), amount: fee - 1 }]), /thiếu 1 đ/); throws(() => R.setPlan(db, ACC, e.id, [{ due: d(5), amount: fee + 100 }]), /thừa/);
      throws(() => R.setPlan(db, ACC, e.id, [{ due: '2026-02-30', amount: fee }]), /ngày hạn/); throws(() => R.setPlan(db, ACC, e.id, [{ due: d(5), amount: 0 }, { due: d(9), amount: fee }]), /lớn hơn 0/);
      throws(() => R.setPlan(db, ACC, e.id, [{ due: d(9), amount: fee / 2 }, { due: d(5), amount: fee / 2 }]), /sau hoặc cùng ngày/);
      throws(() => R.setPlan(db, ACC, e.id, Array.from({ length: 13 }, (_, i) => ({ due: d(i), amount: 1 }))), /Tối đa 12/); throws(() => R.setPlan(db, ACC, e.id, []), /chưa có kế hoạch/);
      R.setPlan(db, ACC, e.id, [{ due: d(5), amount: fee / 2 }, { due: d(30), amount: fee / 2 }]); eq(R.planStatus(db, R.by(db, 'enrollments', e.id)).length, 2, 'Lập được 2 đợt');
      R.setPlan(db, ACC, e.id, []); eq(R.by(db, 'enrollments', e.id).plan, undefined, 'Xóa kế hoạch');
    }],
    ['INST', 'Chia đợt: trạng thái từng đợt theo tổng tiền đã đóng; quá hạn/sắp đến hạn vào việc cần làm và biến mất khi đóng đủ', () => {
      const db = fresh(), c = mkClass(db); fill(db, c, 1, false); const e = db.enrollments[0], d = (n) => U.addDays(U.today(), n), fee = e.fee, third = Math.round(fee / 3);
      R.setPlan(db, ACC, e.id, [{ due: d(-10), amount: third }, { due: d(2), amount: third }, { due: d(40), amount: fee - 2 * third }]);
      let ps = R.planStatus(db, e).map((x) => x.state).join(); eq(ps, 'Quá hạn,Sắp đến hạn,Chưa đến hạn', 'Trạng thái ban đầu');
      const todo = (k) => R.todo(db, ACC).find((x) => x.key === k); eq(todo('inst').count, 2, 'Nhắc 2 đợt'); eq(todo('inst').tone, 'rose', 'Có đợt quá hạn là mức đỏ'); eq(R.todo(db, TCH).find((x) => x.key === 'inst'), undefined, 'GV không thấy');
      R.addPayment(db, ACC, e.id, { amount: third, method: 'Tiền mặt' }); ps = R.planStatus(db, e).map((x) => x.state).join(); eq(ps, 'Đã đóng,Sắp đến hạn,Chưa đến hạn', 'Đóng xong đợt 1'); eq(todo('inst').count, 1, 'Còn 1 đợt cần nhắc'); eq(todo('inst').tone, 'amber', 'Hết quá hạn');
      R.addPayment(db, ACC, e.id, { amount: third, method: 'Chuyển khoản' }); eq(todo('inst'), undefined, 'Đợt 2 đã đóng đủ thì hết nhắc');
      eq(R.planStatus(db, e)[2].short, fee - 2 * third, 'Đợt 3 còn thiếu đúng số tiền');
    }],
    ['SHIFT', 'Dời lịch hàng loạt: các buổi trong kỳ nghỉ chuyển sang cuối khóa, đúng thứ, số buổi giữ nguyên, đánh số lại, ghi lịch sử', () => {
      const db = fresh(), c = mkClass(db), before = R.sessions(db, c.id).length, last0 = R.sessions(db, c.id).map((x) => x.date).sort().pop(), from = '2027-02-01', to = '2027-02-14';
      const inR = R.sessions(db, c.id).filter((x) => x.date >= from && x.date <= to).length; eq(inR > 0, true, 'Có buổi trong kỳ nghỉ');
      const prev = R.bulkShiftPlan(db, S, { from, to, reason: 'Nghỉ Tết' }); eq(prev.plan.length, inR, 'Xem trước đúng số buổi'); eq(prev.classes, 1, 'Xem trước 1 lớp');
      const snap = JSON.stringify(db); R.bulkShiftPlan(db, S, { from, to, reason: 'Nghỉ Tết' }); eq(JSON.stringify(db), snap, 'Xem trước không đổi dữ liệu');
      throws(() => R.bulkShift(db, ENR, { from, to, reason: 'x' }), /quyền/); throws(() => R.bulkShift(db, TCH, { from, to, reason: 'x' }), /quyền/);
      const msg = R.bulkShift(db, S, { from, to, reason: 'Nghỉ Tết' }); eq(msg.startsWith(`Đã dời ${inR} buổi của 1 lớp`), true, 'Thông báo: ' + msg);
      const ss = R.sessions(db, c.id); eq(ss.length, before, 'Số buổi giữ nguyên'); eq(ss.some((x) => x.date >= from && x.date <= to), false, 'Không còn buổi trong kỳ nghỉ');
      eq(ss.every((x) => [2, 4].includes(U.dow(x.date))), true, 'Vẫn đúng thứ 3, thứ 5'); eq(ss.map((x) => x.date).slice().sort().join() === ss.map((x) => x.date).join(), true, 'Đánh số lại theo thứ tự ngày'); eq(ss.map((x) => x.no).join(), ss.map((_, i) => i + 1).join(), 'Số buổi liên tục');
      eq(R.by(db, 'classes', c.id).endDate > last0, true, 'Lớp kết thúc muộn hơn'); eq(ss.filter((x) => x.history && x.history.length).length, inR, 'Ghi lịch sử'); eq(ss.find((x) => x.history).history[0].reason.includes('Nghỉ Tết'), true, 'Lý do trong lịch sử');
      throws(() => R.bulkShift(db, S, { from, to, reason: 'Nghỉ Tết' }), /Không có buổi học nào/);
    }],
    ['SHIFT', 'Dời lịch hàng loạt: kiểm tra đầu vào; lọc theo chi nhánh/lớp; tránh trùng phòng–giáo viên với lớp khác', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } }), from = '2027-02-01', to = '2027-02-14';
      throws(() => R.bulkShift(db, S, { from: 'abc', to, reason: 'x' }), /không hợp lệ/); throws(() => R.bulkShift(db, S, { from: to, to: from, reason: 'x' }), /sau hoặc cùng ngày/);
      throws(() => R.bulkShift(db, S, { from: U.addDays(U.today(), -1), to, reason: 'x' }), /quá khứ/); throws(() => R.bulkShift(db, S, { from, to: '2027-06-01', reason: 'x' }), /tối đa 60/); throws(() => R.bulkShift(db, S, { from, to, reason: '  ' }), /lý do/);
      throws(() => R.bulkShift(db, S, { from, to, reason: 'x', branchId: 'zzz' }), /chi nhánh/);
      const bBefore = JSON.stringify(R.sessions(db, b.id).map((x) => x.date)); R.bulkShift(db, S, { from, to, reason: 'Nghỉ lễ', branchId: 'br1' });
      eq(JSON.stringify(R.sessions(db, b.id).map((x) => x.date)), bBefore, 'Lớp chi nhánh khác không bị dời'); eq(R.sessions(db, a.id).some((x) => x.date >= from && x.date <= to), false, 'Lớp chi nhánh 1 đã dời');
      // lớp thứ ba cùng phòng + giáo viên, bắt đầu ngay sau khi lớp a kết thúc: các buổi dời của a phải né lịch của lớp này
      const db2 = fresh(), a2 = mkClass(db2, { open: false }); const L = R.sessions(db2, a2.id).map((x) => x.date).sort().pop();
      const startB = U.addDays(L, 1); if (startB <= db2.terms[1].end) {
        const b2 = R.createClass(db2, S, { courseId: 'co2', branchId: 'br1', termId: db2.terms[1].id }); R.setSchedule(db2, S, b2.id, sched(db2, { startDate: startB })); R.openRegistration(db2, S, b2.id); R.openRegistration(db2, S, a2.id);
        R.bulkShift(db2, S, { from, to, reason: 'Nghỉ Tết', classId: a2.id });
        const moved = R.sessions(db2, a2.id); eq(moved.every((x) => R.resourceConflicts(db2, [x], x.roomId, x.teacherId, null, x.id).length === 0), true, 'Không trùng phòng/giáo viên với lớp khác');
      }
    }],
    ['LOCK', 'Khóa đăng nhập: sai 5 lần thì khóa 5 phút, hết giờ tự mở, đăng nhập đúng xóa bộ đếm', () => {
      const mem = {}, st = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } }, L = makeLockout(st), t0 = 1_000_000;
      eq(L.status('quanly', t0).locked, false, 'Ban đầu không khóa');
      for (let i = 1; i < MAX_USER; i++) { const r = L.fail('QuanLy ', t0 + i); eq(r.locked, false, `Lần ${i} chưa khóa`); eq(r.left, MAX_USER - i, 'Số lần còn lại'); }
      const r = L.fail('quanly', t0 + 10); eq(r.locked, true, 'Lần 5 bị khóa'); eq(r.secs, LOCK_MS / 1000, 'Khóa 5 phút'); eq(L.status('  QUANLY', t0 + 20).locked, true, 'Không phân biệt hoa thường/khoảng trắng');
      eq(L.status('ghidanh', t0 + 20).locked, false, 'Tài khoản khác không bị ảnh hưởng'); eq(L.status('quanly', t0 + 10 + LOCK_MS - 1000).locked, true, 'Gần hết giờ vẫn khóa'); eq(L.status('quanly', t0 + 10 + LOCK_MS + 1).locked, false, 'Hết giờ tự mở');
      const r2 = L.fail('quanly', t0 + 10 + LOCK_MS + 5); eq(r2.locked, false, 'Sau khi mở, đếm lại từ đầu'); eq(r2.left, MAX_USER - 1, 'Còn 4 lần');
      L.ok('quanly'); eq(L.fail('quanly', t0 + 20 + LOCK_MS).left, MAX_USER - 1, 'Đăng nhập đúng xóa bộ đếm');
    }],
    ['LOCK', 'Khóa đăng nhập: đổi tên liên tục để né vẫn bị khóa toàn trình duyệt; dữ liệu hỏng không làm lỗi', () => {
      const mem = {}, st = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } }, L = makeLockout(st), t0 = 5_000_000;
      let last; for (let i = 0; i < MAX_ALL; i++) last = L.fail('user' + i, t0 + i * 1000); eq(last.locked, true, 'Sai 15 lần với tên khác nhau là bị khóa'); eq(L.status('chua-tung-sai', t0 + 20_000).locked, true, 'Khóa áp dụng cho mọi tên');
      eq(L.status('abc', t0 + WINDOW_MS + LOCK_MS + 1).locked, false, 'Hết hạn thì mở');
      mem.abc_center_login_fail_react = '{hỏng'; eq(L.status('abc', t0).locked, false, 'Dữ liệu hỏng thì coi như chưa khóa'); eq(typeof L.fail('abc', t0).left, 'number', 'Vẫn ghi nhận được lần sai');
      eq(makeLockout(null).status('abc').locked, false, 'Không có bộ nhớ thì không khóa nhưng không lỗi'); eq(makeLockout(null).fail('abc').locked, false, 'Không có bộ nhớ: fail không ném lỗi');
    }],
    ['OPS', 'Thu chi & lãi lỗ: chỉ tính phiếu "Thu" chưa hủy, trừ hoàn tiền và khoản chi; kiểm tra dữ liệu chi', () => {
      const { db } = active(); R.migrate(db);
      const revenue = db.payments.filter((p) => p.type === 'Thu' && !p.voided).reduce((t, p) => t + p.amount, 0);
      R.addExpense(db, ACC, { date: U.today(), category: 'Thuê mặt bằng', amount: 20000000, branchId: 'br1', note: 'Tiền nhà' });
      R.addExpense(db, ACC, { date: U.today(), category: 'Marketing, quảng cáo', amount: 5000000 });
      throws(() => R.addExpense(db, ENR, { date: U.today(), category: 'Khác', amount: 1, note: 'x' }), /quyền/);
      throws(() => R.addExpense(db, ACC, { date: U.addDays(U.today(), 1), category: 'Khác', amount: 1, note: 'x' }), /tương lai/);
      throws(() => R.addExpense(db, ACC, { date: U.today(), category: 'Khác', amount: 100 }), /nội dung/);
      throws(() => R.addExpense(db, ACC, { date: U.today(), category: 'Thuê mặt bằng', amount: -5 }), /lớn hơn 0/);
      let r = R.pnl(db, {}); eq(r.revenue, revenue, 'Doanh thu'); eq(r.spent, 25000000, 'Tổng chi'); eq(r.profit, revenue - 25000000, 'Lãi');
      eq(R.pnl(db, { branchId: 'br1' }).spent, 20000000, 'Lọc chi nhánh không gồm chi chung');
      eq(R.pnl(db, { branchId: 'br2' }).revenue, 0, 'Chi nhánh khác không có thu');
      throws(() => R.deleteExpense(db, ACC, db.expenses[0].id, ''), /lý do/);
      R.deleteExpense(db, ACC, db.expenses[0].id, 'Ghi trùng'); eq(R.pnl(db, {}).spent, 5000000, 'Khoản chi đã hủy không tính');
    }],
    ['OPS', 'Chủ trung tâm quản trị và xem báo cáo, các vai trò phụ trách thao tác nghiệp vụ', () => {
      const db = fresh(), owner = db.users.find(isOwner);
      ['klass', 'approve', 'student', 'enroll', 'request', 'lead', 'discount', 'pay', 'attend', 'grade', 'finance', 'remind'].forEach((a) => eq(R.can(owner, a), false, a));
      eq(R.canView(owner, 'finance'), true, 'Xem được thu chi');
      eq(canPage(owner, 'reports'), true);
      eq(canPage(owner, 'attendance'), false);
      throws(() => R.addExpense(db, owner, { date: U.today(), category: 'Thuê mặt bằng', amount: 1 }), /quyền/);
      R.saveMaster(db, owner, 'branches', null, { code: 'XX', name: 'X', address: 'X', phone: '0912345678' });
      R.saveUser(db, owner, null, { name: 'Chủ TT', username: 'chutt', role: 'owner', password: '123456' });
      eq(db.users.filter(isOwner).length, 2);
    }],
    ['OPS', 'Điểm thi đầu vào / cuối kỳ: kiểm tra giá trị, quyền theo lớp, tính tiến bộ', () => {
      const { db, c } = active(), id = R.live(db, c.id)[0].id, E = () => R.by(db, 'enrollments', id), e = { id }; // lỗi → CSDL được khôi phục thành đối tượng mới, nên luôn đọc lại
      R.saveExamScores(db, TCH, e.id, { entry: '5,5', final: '6.5' }); eq(E().entryScore, 5.5, 'Dấu phẩy thập phân'); eq(R.examGain(E()), 1, 'Tiến bộ');
      throws(() => R.saveExamScores(db, TCH, e.id, { entry: 'abc', final: '' }), /không hợp lệ/); eq(E().entryScore, 5.5, 'Lỗi thì giữ nguyên');
      throws(() => R.saveExamScores(db, TCH, e.id, { entry: '101', final: '' }), /không hợp lệ/);
      R.saveExamScores(db, TCH, e.id, { entry: '', final: '7' }); eq(E().entryScore, null, 'Xóa được điểm'); eq(R.examGain(E()), null, 'Thiếu điểm thì chưa tính tiến bộ');
      throws(() => R.saveExamScores(db, { ...TCH, teacherId: 'gv5' }, e.id, { entry: '5', final: '' }), /quyền/);
      throws(() => R.saveExamScores(db, ACC, e.id, { entry: '5', final: '' }), /quyền/);
    }],
    ['OPS', 'Nhắc phụ huynh: nợ học phí, vắng liên tiếp; ưu tiên số phụ huynh; đánh dấu đã nhắc', () => {
      const { db, c } = active(), list0 = R.reminders(db); eq(list0.length, 0, 'Lớp đóng đủ, chưa vắng thì không có gì để nhắc');
      const e = R.live(db, c.id)[0], st = R.by(db, 'students', e.studentId); st.parentName = 'Lan'; st.parentPhone = '0988000111';
      db.payments.filter((p) => p.enrollmentId === e.id).forEach((p) => { p.amount = Math.round(e.fee / 2); });
      const fee = R.reminders(db, { center: 'ABC', hotline: '0900' }).find((x) => x.type === 'fee' && x.e.id === e.id);
      eq(!!fee, true, 'Có nhắc học phí'); eq(fee.phone, '0988000111', 'Gửi số phụ huynh'); eq(/anh\/chị Lan/.test(fee.text) && /0900/.test(fee.text), true, 'Tin có tên phụ huynh và hotline');
      past(db, c, CFG.absentAlert); R.sessions(db, c.id).slice(0, CFG.absentAlert).forEach((x) => { x.held = true; db.attendance.push({ id: U.id('at'), sessionId: x.id, enrollmentId: e.id, studentId: e.studentId, status: 'Vắng' }); });
      eq(R.reminders(db).some((x) => x.type === 'absent' && x.e.id === e.id), true, 'Có nhắc vắng liên tiếp');
      throws(() => R.markReminded(db, TCH, fee.key, 'Zalo'), /quyền/);
      throws(() => R.markReminded(db, ENR, fee.key, 'Zalo'), /quyền/);
      R.markReminded(db, ACC, fee.key, 'Zalo'); const again = R.reminders(db).find((x) => x.key === fee.key);
      eq(again.done.channel, 'Zalo', 'Đã đánh dấu'); eq(R.reminders(db).at(-1).key === fee.key || R.reminders(db).filter((x) => !x.done).every((x) => x.key !== fee.key), true, 'Tin đã nhắc xếp sau');
    }],
    ['WEB', 'Dữ liệu website chỉ có thông tin công khai; ẩn số 0; nhập khách từ Google Sheets không trùng', () => {
      const db = Seed.build(), d = publicData(db), txt = JSON.stringify(d);
      eq(d.classes.every((c) => c.seats >= 0 && c.seats <= CFG.maxStudents), true, 'Số chỗ trống hợp lệ');
      eq(/password|123456|enrollmentId|studentId/.test(txt) || db.students.some((x) => txt.includes(x.name) || txt.includes(x.phone)), false, 'Không lộ mật khẩu, học viên');
      eq(d.teachers.some((t) => 'phone' in t || 'email' in t), false, 'Không lộ điện thoại/email giáo viên');
      const rows = [['Thời gian', 'Họ tên', 'Điện thoại', 'Nhu cầu', 'Khóa học', 'Cơ sở', 'Lớp quan tâm', 'Ghi chú'],
        ['11/12/2026 09:00:00', 'Nguyễn A', '+84 912 345 678', 'Học thử miễn phí', 'IELTS Foundation 5.0', 'ABC Cầu Giấy', '', 'gọi sau 18h'],
        ['2026-12-11', 'Trần B', '0987654321', '', '', '', 'A1-CG', ''], ['', 'Sai', '123', '', '', '', '', ''], ['', '', '', '', '', '', '', '']];
      const r1 = parseLeadRows(rows, db); eq(r1.add.length, 2, 'Nhập 2 khách'); eq(r1.errors.length, 1, '1 dòng lỗi'); eq(r1.add[0].phone, '0912345678', 'Chuẩn hóa +84'); eq(r1.add[0].createdAt, '2026-12-11', 'Đọc ngày dd/mm/yyyy');
      eq(/A1-CG/.test(r1.add[1].note), true, 'Ghi lớp quan tâm'); db.leads.push(...r1.add);
      const r2 = parseLeadRows(rows, db); eq(r2.add.length, 0, 'Nhập lại không trùng'); eq(r2.dup, 2, 'Báo số dòng đã có');
      let bad = false; try { parseLeadRows([['A', 'B']], db); } catch { bad = true; } eq(bad, true, 'Thiếu cột điện thoại thì báo lỗi');
    }],
    ['FIX', 'Kết thúc lớp tự hủy đăng ký Chờ đóng phí, hoàn số dư và chặn chuyển từ lớp đã kết thúc', () => {
      const { db, c } = active(), l = past(db, c, 1);
      const lateSt = { id: 'st_late', code: 'HV999', name: 'HV Chờ', dob: '2000-01-01', phone: '0911111111', email: '', level: 'A1', balance: 0, status: 'Hoạt động' };
      db.students.push(lateSt);
      const pend = R.enroll(db, ENR, lateSt.id, c.id);
      R.addPayment(db, ACC, pend.id, { amount: 500000, method: 'Tiền mặt' }); eq(pend.status, 'Chờ đóng phí', 'Chưa đủ 50%');
      R.markAttendance(db, TCH, l[0].id, R.attendees(db, l[0].id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      R.finishClass(db, S, c.id, 'Kết thúc sớm');
      eq(R.by(db, 'enrollments', pend.id).status, 'Đã hủy', 'Chờ đóng phí bị hủy khi lớp kết thúc');
      eq(R.by(db, 'students', lateSt.id).balance, 500000, 'Hoàn tiền đã đóng vào số dư');
      const other = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: pend.id, toClassId: other.id }, 'chuyển'), /không thể chuyển|cho phép/);
    }],
    ['FIX', 'Học viên ghi danh muộn không bị trừ tiền buổi học trước ngày ghi danh; học bù xong tính vào chuyên cần và chứng nhận', () => {
      const { db, c } = active(), b = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, b, CFG.minStudents, true, 50); R.confirmOpen(db, S, b.id);
      const l = past(db, c, 5);
      // Học viên muộn vào sau 2 buổi đầu
      const lateSt = { id: 'st_m', code: 'HVM1', name: 'HV Muộn', dob: '2000-01-01', phone: '0922222222', email: '', level: 'A1', balance: 0, status: 'Hoạt động' };
      db.students.push(lateSt);
      l.slice(0, 2).forEach((s) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' }))));
      const eLate = R.enroll(db, ENR, lateSt.id, c.id); eLate.createdAt = U.today();
      R.addPayment(db, ACC, eLate.id, { amount: eLate.fee, method: 'Tiền mặt' });
      eq(R.studied(db, eLate), 0, 'Chưa học buổi nào sau ngày ghi danh nên không bị trừ tiền');
      // Học viên thường vắng 2/5 buổi (60%) rồi học bù 1 buổi -> 80% đủ cấp chứng nhận
      const e0 = R.confirmed(db, c.id)[0];
      l.slice(2).forEach((s, idx) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e0.id && idx < 2 ? 'Vắng' : 'Có mặt' }))));
      eq(R.scoreSheet(db, S, c.id).rows.find((r) => r.e.id === e0.id).rate, 60, 'Trước học bù: 3/5 = 60%');
      const target = R.sessions(db, b.id).find((s) => s.date >= U.today());
      const rq = R.createRequest(db, ENR, 'makeup', { enrollmentId: e0.id, missedSessionId: l[2].id, targetSessionId: target.id }, 'bận');
      approve(db, rq.id);
      target.date = U.today();
      R.markAttendance(db, { ...TCH, teacherId: 'gv3' }, target.id, R.attendees(db, target.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      eq(R.scoreSheet(db, S, c.id).rows.find((r) => r.e.id === e0.id).rate, 80, 'Sau học bù: 4/5 = 80%');
      // Không được xin học bù cho buổi học bù bị vắng
      const target2 = R.sessions(db, b.id).find((s) => s.id !== target.id && s.date >= U.today());
      const rq2 = R.createRequest(db, ENR, 'makeup', { enrollmentId: e0.id, missedSessionId: l[3].id, targetSessionId: target2.id }, 'bận 2');
      approve(db, rq2.id);
      target2.date = U.today();
      R.markAttendance(db, { ...TCH, teacherId: 'gv3' }, target2.id, R.attendees(db, target2.id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e0.id ? 'Vắng' : 'Có mặt' })));
      eq(R.makeupMissed(db, e0.id).some((s) => s.id === target2.id), false, 'Buổi học bù bị vắng không hiện trong danh sách xin bù');
      const target3 = R.sessions(db, b.id).find((s) => s.id !== target.id && s.id !== target2.id && s.date >= U.today());
      throws(() => R.createRequest(db, ENR, 'makeup', { enrollmentId: e0.id, missedSessionId: target2.id, targetSessionId: target3.id }, 'bù của bù'), /thuộc lớp học của đăng ký này/);
      R.finishClass(db, S, c.id, 'Kết thúc');
      eq(R.certificate(db, S, e0.id).row.rate, 80, 'Đủ điều kiện cấp chứng nhận nhờ học bù');
    }],
    ['FIX', 'Chặn tạo nhiều đơn bảo lưu/chuyển lớp/hủy cùng lúc; giữ giảm giá khi học lại; sinh mã tự động không trùng sau khi xóa', () => {
      const { db, c } = active(), b = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } }), e = R.confirmed(db, c.id)[0];
      R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'bận');
      throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'đổi'), /đang chờ duyệt/);
      throws(() => R.createRequest(db, ENR, 'cancel', { enrollmentId: e.id }, 'hủy'), /đang chờ duyệt/);
      // Giữ tỷ lệ giảm khi học lại sau bảo lưu
      const e2 = R.confirmed(db, c.id)[1];
      const pay2 = db.payments.find((p) => p.enrollmentId === e2.id);
      R.voidPayment(db, ACC, pay2.id, 'tính lại');
      R.setDiscount(db, S, e2.id, { kind: 'pct', value: 20, reason: 'Học bổng' });
      R.addPayment(db, ACC, e2.id, { amount: e2.fee, method: 'Tiền mặt' });
      const rvReq = R.createRequest(db, ENR, 'reserve', { enrollmentId: e2.id }, 'bảo lưu');
      approve(db, rvReq.id);
      const rv = db.reservations.find((x) => x.enrollmentId === e2.id);
      const resumed = R.resume(db, ENR, rv.id, b.id);
      eq(resumed.fee, e2.fee, 'Học lại giữ nguyên tỷ lệ giảm giá'); eq(R.due(db, resumed), 0, 'Không phải đóng thêm');
      // Sinh mã tự động không trùng sau khi xóa
      const db2 = fresh();
      R.saveMaster(db2, ENR, 'students', null, { name: 'Một', dob: '2005-01-01', phone: '0900000001', level: 'A1', status: 'Hoạt động' });
      R.saveMaster(db2, ENR, 'students', null, { name: 'Hai', dob: '2005-01-01', phone: '0900000002', level: 'A1', status: 'Hoạt động' });
      R.deleteMaster(db2, ENR, 'students', db2.students[0].id);
      R.saveMaster(db2, ENR, 'students', null, { name: 'Ba', dob: '2005-01-01', phone: '0900000003', level: 'A1', status: 'Hoạt động' });
      eq(new Set(db2.students.map((x) => x.code)).size, db2.students.length, 'Mã tự sinh không bị trùng sau khi xóa');
      // Đổi 1 buổi học cập nhật cả startDate & đánh lại thứ tự buổi
      const db3 = fresh(), c3 = mkClass(db3, { s: { startDate: db3.terms[1].start } });
      const ss3 = R.sessions(db3, c3.id);
      eq(c3.startDate, ss3[0].date, 'startDate khớp ngày buổi 1 thực tế');
      R.rescheduleSession(db3, S, ss3[0].id, { date: U.addDays(ss3[ss3.length - 1].date, 7), start: ss3[0].start, end: ss3[0].end, roomId: ss3[0].roomId, teacherId: ss3[0].teacherId, reason: 'dời buổi 1' });
      const after3 = R.sessions(db3, c3.id);
      eq(c3.startDate, after3[0].date, 'Cập nhật lại startDate sau khi dời buổi 1');
      eq(after3.map((x) => x.no).join(), after3.map((_, i) => i + 1).join(), 'Đánh số lại liên tục');
      // ROLE_TITLE có owner & Lead actions kiểm tra quyền
      eq(!!R.ROLE_TITLE.owner, true, 'ROLE_TITLE có owner');
      const O = { id: 'o', name: 'Chủ', role: 'owner' };
      db3.leads.push({ id: 'ld_t', name: 'Khách', phone: '0933333333', status: 'Mới', createdAt: U.today() });
      throws(() => R.updateLeadStatus(db3, O, 'ld_t', 'Đã liên hệ'), /quyền/);
      R.updateLeadStatus(db3, ENR, 'ld_t', 'Đã liên hệ'); eq(R.leadStatus(db3, db3.leads[0]), 'Đã liên hệ', 'Đổi trạng thái tư vấn');
    }],
    ['FLOW', 'Tiếp nhận khách, đặt lịch học thử và kiểm tra, liên kết hồ sơ rồi ghi danh và xác nhận học phí', () => {
      const db = fresh(), cls = mkClass(db), today = U.today(), staff = db.users.find((x) => x.role === 'enroll');
      R.by(db, 'courses', cls.courseId).examMax = 10;
      R.saveLead(db, staff, null, { name: 'Học viên mới', phone: '+84 912 123 456', source: 'Giới thiệu', courseId: cls.courseId, ownerId: staff.id });
      const id = db.leads.at(-1).id, lead = () => R.by(db, 'leads', id);
      const appointment = { date: today, start: '09:00', end: '09:30', type: 'Học thử', ownerId: staff.id };
      R.recordLeadContact(db, staff, id, { channel: 'Điện thoại', note: 'Đồng ý học thử' });
      withDate(today, () => {
        R.saveLeadAppointment(db, staff, id, null, appointment);
        throws(() => R.saveLeadAppointment(db, staff, id, null, { ...appointment, start: '09:15' }), /trùng/);
      }, '08:00');
      eq(R.todo(db, staff).find((x) => x.key === 'appointment')?.count, 1, 'Có lịch hẹn đến hạn');
      withDate(today, () => R.resolveLeadAppointment(db, staff, id, lead().appointments[0].id, 'Hoàn thành'));
      withDate(today, () => R.saveLeadAppointment(db, staff, id, null, { ...appointment, type: 'Kiểm tra đầu vào', start: '09:30', end: '10:00' }), '08:00');
      const testId = lead().appointments.at(-1).id;
      withDate(today, () => throws(() => R.resolveLeadAppointment(db, staff, id, testId, 'Hoàn thành'), /kết quả kiểm tra/));
      R.savePlacement(db, staff, 'leads', id, { day: today, max: 10, level: 'A1', score: '5,5', skills: { listening: '6' }, courseId: cls.courseId });
      withDate(today, () => R.resolveLeadAppointment(db, staff, id, testId, 'Hoàn thành'));
      eq(db.enrollments.length, 0, 'Kiểm tra và học thử chưa giữ chỗ');
      R.convertLead(db, staff, id, { name: lead().name, phone: lead().phone, dob: '2000-01-01', parentName: 'Lan', parentPhone: '0988000111' });
      const eid = R.enroll(db, staff, lead().studentId, cls.id, { leadId: id }).id;
      const e = R.by(db, 'enrollments', eid);
      eq(e.entryScore, 5.5, 'Chuyển điểm đầu vào cùng thang');
      eq(e.entrySkills.listening, 6, 'Chuyển điểm kỹ năng');
      eq(R.leadStatus(db, lead()), 'Chờ đóng phí');
      eq(R.admissionReport(db, { from: today, to: today }).sources[0].enrolled, 0, 'Giữ chỗ chưa phải ghi danh xác nhận');
      const payment = R.addPayment(db, ACC, eid, { amount: Math.ceil(e.fee * CFG.minPaidPct), method: 'Tiền mặt' });
      eq(R.leadStatus(db, lead()), 'Đã ghi danh');
      const row = R.admissionReport(db, { from: today, to: today }).sources[0];
      eq(row.trials, 1, 'Học thử hoàn thành được tính'); eq(row.enrolled, 1, 'Chỗ đã xác nhận được tính');
      R.voidPayment(db, ACC, payment.id, 'Phiếu ghi nhầm');
      eq(R.admissionReport(db, { from: today, to: today }).sources[0].enrolled, 0, 'Hủy phiếu xác nhận sai loại khỏi báo cáo tỷ lệ ghi danh');
    }],
    ['FLOW', 'Đi muộn tính chuyên cần, nghỉ có phép cần lý do và được học bù, vắng chưa phép tạo tin nhắc', () => {
      const { db, c } = active(), [good, excused, missed] = R.live(db, c.id), [s] = past(db, c, 1);
      const entries = [{ enrollmentId: good.id, status: 'Đi muộn' }, { enrollmentId: excused.id, status: 'Nghỉ có phép' }, { enrollmentId: missed.id, status: 'Vắng' }];
      throws(() => R.markAttendance(db, TCH, s.id, entries), /lý do nghỉ/);
      eq(db.attendance.length, 0, 'Thiếu lý do thì không lưu dở');
      entries[1].absenceReason = 'Có việc gia đình';
      R.markAttendance(db, TCH, s.id, entries);
      eq(R.scoreSheet(db, S, c.id).rows.find((r) => r.e.id === good.id).rate, 100, 'Đi muộn có tham dự');
      eq(R.makeupMissed(db, excused.id)[0].id, s.id, 'Nghỉ có phép được xếp bù');
      eq(R.report(db).attRate, 1 / 3, 'Báo cáo dùng cách tính chuyên cần thống nhất');
      eq(R.reminders(db).some((x) => x.type === 'missed' && x.e.id === excused.id), false, 'Không nhắc vắng sai đối với nghỉ có phép');
      eq(R.reminders(db).some((x) => x.type === 'missed' && x.e.id === missed.id), true, 'Nhắc vắng theo buổi');
    }],
    ['FLOW', 'Điểm kỹ năng theo thang của khóa và tính tiến bộ riêng, giữ điểm tổng cũ', () => {
      const { db, c } = active(), id = R.live(db, c.id)[0].id;
      R.by(db, 'courses', c.courseId).examMax = 9;
      R.saveExamScores(db, TCH, id, { entry: '5.5', final: '6.5', entrySkills: { writing: 5 }, finalSkills: { writing: 6.5 } });
      throws(() => R.saveExamScores(db, TCH, id, { finalSkills: { writing: 9.5 } }), /đến 9/);
      const e = R.by(db, 'enrollments', id);
      eq(R.examGain(e), 1); eq(R.examGain(e, 'writing'), 1.5); eq(R.examGain(e, 'listening'), null);
      R.saveExamScores(db, TCH, id, { finalSkills: { writing: '' } });
      eq(R.examGain(R.by(db, 'enrollments', id)), 1, 'Sửa điểm kỹ năng giữ điểm tổng');
    }],
    ['FLOW', 'Chặn trùng trợ giảng và giờ rảnh, xác nhận trợ giảng, tính thù lao theo ca và giờ', () => {
      const db = fresh();
      R.saveMaster(db, OWNER, 'assistants', null, { name: 'Trợ giảng Một', phone: '0901234567', status: 'Đang dạy' });
      const id = db.assistants[0].id;
      R.saveStaffTerms(db, OWNER, 'assistants', id, { availability: [2, 4].map((day) => ({ day, start: '17:30', end: '20:00' })), unit: 'hour', rate: 80000 });
      R.saveStaffTerms(db, OWNER, 'teachers', 'gv1', { availability: [], unit: 'session', rate: 300000 });
      const a = mkClass(db, { s: { assistantId: id } });
      const b = R.createClass(db, S2, { courseId: 'co3', branchId: 'br2', termId: db.terms[1].id });
      throws(() => R.setSchedule(db, S2, b.id, sched(db, { assistantId: id, roomId: 'br2r1', teacherId: 'gv3' })), /trợ giảng.*đã phụ trách/);
      throws(() => R.setSchedule(db, S2, b.id, sched(db, { assistantId: id, weekdays: [1], roomId: 'br2r1', teacherId: 'gv3' })), /không rảnh/);
      fill(db, a, CFG.minStudents); R.confirmOpen(db, S, a.id);
      const [s] = past(db, a, 1), month = s.date.slice(0, 7);
      R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      throws(() => R.confirmSessions(db, S, [s.id], 'Đã xác nhận'), /trợ giảng/);
      eq(R.payroll(db, ACC, month).rows.length, 0, 'Ca chờ duyệt chưa có thù lao');
      R.setAssistantAttendance(db, S, s.id, true); R.confirmSessions(db, S, [s.id], 'Đã xác nhận');
      eq(R.payroll(db, ACC, month).rows.find((r) => r.id === id).amount, 120000, '90 phút nhân đơn giá giờ');
      R.saveStaffTerms(db, OWNER, 'teachers', 'gv1', { availability: [], unit: 'session', rate: 400000 });
      R.confirmSessions(db, S, [s.id], 'Đã xác nhận');
      eq(R.payroll(db, ACC, month).rows.find((r) => r.id === 'gv1').amount, 300000, 'Giữ đơn giá đã chốt');
      R.setAssistantAttendance(db, S, s.id, false); R.confirmSessions(db, S, [s.id], 'Đã xác nhận');
      eq(R.payroll(db, ACC, month).rows.some((r) => r.id === id), false, 'Trợ giảng vắng không được tính');
      throws(() => R.payroll(db, TCH, month), /quyền/);
    }],
    ['FLOW', 'Tái đăng ký chỉ tính khi khóa cũ hoàn thành và chỗ khóa tiếp theo đã xác nhận', () => {
      const { db, c } = active(), [s] = past(db, c, 1), old = R.live(db, c.id)[0];
      R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      R.finishClass(db, S, c.id, 'Dừng sớm');
      const next = mkClass(db, { course: 'co3', s: { teacherId: 'gv3', roomId: 'br1r2' } });
      const opts = { from: U.today(), to: U.today(), termId: c.termId };
      const e = R.enroll(db, ENR, old.studentId, next.id, { renewFrom: old.id });
      eq(R.admissionReport(db, opts).renewed, 0, 'Đăng ký đang chờ thu phí chưa tính');
      R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      const report = R.admissionReport(db, opts);
      eq(report.completed, CFG.minStudents, 'Tính theo học viên hoàn thành trong kỳ');
      eq(report.renewed, 1, 'Đã xác nhận học tiếp ngay trong ngày kết thúc');
    }],
    ['BRANCH', 'Bốn cơ sở có thể có bốn quản lý riêng do chủ trung tâm quản trị', () => {
      const db = fresh(), central = db.users[0];
      for (const b of db.branches) R.saveUser(db, central, null, { name: 'Quản lý ' + b.code, username: 'ql.' + b.code.toLowerCase(), password: 'demo-test', role: 'manager', branchId: b.id });
      eq(db.users.filter((u) => branchOfManager(u)).length, 4);
      const user = db.users.find((u) => u.branchId === 'br1');
      eq(canPage(user, 'classes'), true); eq(canPage(user, 'staff'), false); eq(canPage(user, 'master'), false);
      eq(isOwner(central), true); eq(canPage(central, 'staff'), true);
      throws(() => R.saveUser(db, central, null, { name: 'Quản lý trùng', username: 'ql.trung', password: 'demo-test', role: 'manager', branchId: 'br1' }), /đã có/);
      throws(() => R.saveUser(db, user, null, { name: 'Không được', username: 'ql.khac', password: 'demo-test', role: 'manager' }), /quyền/);
      throws(() => R.saveUser(db, central, central.id, { ...central, role: 'enroll' }), /hạ quyền/);
      throws(() => R.saveUser(db, central, null, { name: 'Quản lý', username: 'quanly', password: 'demo-test', role: 'manager' }), /Chọn cơ sở/);
    }],
    ['BRANCH', 'Thiết lập bốn tên quản lý giữ tài khoản hiện có và chạy lại không tạo trùng', () => {
      const db = fresh(), central = db.users[0];
      R.saveUser(db, central, null, { name: 'Quản lý cũ', username: 'ql.cu', password: 'mat-khau-cu', role: 'manager', branchId: 'br1' });
      const oldId = db.users.at(-1).id;
      const old = JSON.stringify(db.users);
      throws(() => R.setupDefaultBranchManagers(db, central, { quanlycoso2: 'mat-khau-2' }), /mật khẩu/);
      eq(JSON.stringify(db.users), old, 'Thiếu mật khẩu thì hoàn tác các thay đổi');
      const passwords = Object.fromEntries([2, 3, 4].map((i) => ['quanlycoso' + i, 'mat-khau-' + i]));
      const first = R.setupDefaultBranchManagers(db, central, passwords);
      eq(first.created.length, 3); eq(first.renamed.length, 1);
      for (const i of [1, 2, 3, 4]) {
        const manager = db.users.find((x) => x.username === 'quanlycoso' + i);
        eq(manager.branchId, 'br' + i);
        eq(branchView(db, manager).branches[0].id, manager.branchId);
      }
      eq(R.by(db, 'users', oldId).password, 'mat-khau-cu', 'Giữ nguyên mật khẩu');
      const second = R.setupDefaultBranchManagers(db, central, {});
      eq(second.created.length, 0); eq(second.renamed.length, 0);
    }],
    ['BRANCH', 'Tên quản lý có sẵn khi nâng cấp dữ liệu và tài khoản mới chờ đặt mật khẩu', () => {
      const db = fresh(), central = db.users[0], oldCount = db.users.length;
      eq(R.prepareDefaultBranchManagers(db), true);
      eq(db.users.length, oldCount + 4);
      for (const { current, action, username, id } of R.defaultBranchManagerPlan(db)) {
        eq(action, 'activate'); eq(current.username, username); eq(current.branchId, id);
        eq(current.pendingSetup, true); eq(current.password, undefined);
        eq(R.leadStaff(db, id).some((u) => u.id === current.id), false);
      }
      const passwords = Object.fromEntries(R.defaultBranchManagerPlan(db).map(({ username }) => [username, 'test-' + username]));
      const result = R.setupDefaultBranchManagers(db, central, passwords);
      eq(result.created.length, 4);
      const active = db.users.find((u) => u.username === 'quanlycoso1');
      eq(active.pendingSetup, undefined); eq(active.password, passwords.quanlycoso1);
      R.deleteUser(db, central, active.id);
      eq(R.prepareDefaultBranchManagers(db), false);
      eq(db.users.some((u) => u.username === 'quanlycoso1'), false, 'Không tạo lại tài khoản đã xóa');
    }],
    ['ROLE-DUTIES', 'Quản lý duyệt, ghi danh đăng ký, kế toán thu phí và giáo viên nhập điểm theo phạm vi', () => {
      const { db, c } = active();
      const other = mkClass(db, { branch: 'br2', course: 'co3', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      const manager = staffAt(db, 'manager', 'br1');
      const enroll = staffAt(db, 'enroll', 'br1'), cashier = staffAt(db, 'accountant', 'br1');
      eq(branchOfUser(enroll), 'br1');
      eq(branchOfManager(cashier), '');
      for (const page of ['leads', 'payments', 'finance', 'remind']) eq(canPage(manager, page), false, `Menu quản lý cơ sở: ${page}`);
      for (const capability of ['lead', 'student', 'enroll', 'request', 'pay', 'finance', 'grade']) eq(R.can(manager, capability), false, `Quyền quản lý cơ sở: ${capability}`);
      eq(R.can(manager, 'approve'), true);
      eq(R.can(manager, 'discount'), true);
      eq(R.can(OWNER, 'pay'), false, 'Chủ trung tâm không trực tiếp thu học phí');

      throws(() => R.enroll(db, enroll, 'hv1', other.id), /ngoài phạm vi/);
      const outOfScope = R.enroll(db, ENR, 'hv2', other.id);
      throws(() => R.addPayment(db, cashier, outOfScope.id, { amount: 100000, method: 'Tiền mặt' }), /ngoài phạm vi/);
      eq(branchView(db, cashier).enrollments.some((row) => row.id === outOfScope.id), false);
      const local = R.enroll(db, enroll, 'hv1', c.id);
      throws(() => R.addPayment(db, enroll, local.id, { amount: 100000, method: 'Tiền mặt' }), /quyền/);
      R.addPayment(db, cashier, local.id, { amount: local.fee, method: 'Tiền mặt' });
      eq(R.paid(db, local.id), local.fee);
      eq(R.canRemind(cashier, 'absent'), false);
      eq(R.canRemind(enroll, 'start'), true);

      const [session] = past(db, c, 1), student = R.confirmed(db, c.id)[0];
      const mark = { enrollmentId: student.id, status: 'Có mặt', hw: 8 };
      throws(() => R.markAttendance(db, manager, session.id, [mark]), /sửa điểm danh đã lưu/);
      R.markAttendance(db, TCH, session.id, [mark]);
      throws(() => R.markAttendance(db, manager, session.id, [{ ...mark, hw: 10 }]), /quyền nhập điểm/);
      throws(() => R.saveExamScores(db, manager, student.id, { final: 9 }), /quyền/);
      const unmarked = R.confirmed(db, c.id)[1];
      throws(() => R.markAttendance(db, manager, session.id, [{ enrollmentId: unmarked.id, status: 'Có mặt' }]), /chưa được giáo viên điểm danh/);
      R.markAttendance(db, manager, session.id, [{ enrollmentId: student.id, status: 'Vắng' }]);
      eq(db.attendance.find((row) => row.enrollmentId === student.id).hw, 8, 'Điều chỉnh điểm danh giữ điểm giáo viên đã nhập');
      R.confirmSessions(db, manager, [session.id], 'Đã xác nhận');
      eq(R.by(db, 'sessions', session.id).confirm.status, 'Đã xác nhận');
    }],
    ['OWNER-MIGRATION', 'Tài khoản quản lý toàn hệ thống cũ chuyển vai trò và giữ thông tin đăng nhập', () => {
      const db = fresh();
      const old = { id: 'u1', username: 'quanlydaotao', name: 'Tên quản lý cũ', role: 'manager', password: 'mat-khau-cu' };
      db.users = db.users.filter((u) => !isOwner(u)).concat(old);
      const branch = { ...S, id: 'ub', username: 'quanlycoso1', password: 'mat-khau-co-so' };
      db.users.push(branch);
      eq(validateBackup(db), db, 'Bản sao cũ được nhận ngay cả khi chưa có chủ trung tâm');
      eq(R.migrateAccountRoles(db), true);
      eq(R.migrateAccountRoles(db), false);
      eq(old.username, 'quanlydaotao'); eq(old.password, 'mat-khau-cu'); eq(old.id, 'u1');
      eq(old.role, 'owner'); eq(old.title, 'Chủ trung tâm'); eq(R.can(old, 'master'), true);
      eq(branch.role, 'manager'); eq(branch.branchId, 'br1'); eq(R.can(branch, 'master'), false);
      eq(R.isActiveAccount(db, old), true);
    }],
    ['REQUEST-SCOPE', 'Quản lý cơ sở duyệt đơn nội bộ, chủ trung tâm xử lý đơn liên cơ sở', () => {
      const db = fresh(), c = mkClass(db);
      const other = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      const local = R.enroll(db, ENR, 'hv1', c.id), moving = R.enroll(db, ENR, 'hv2', c.id);
      const cancel = R.createRequest(db, ENR, 'cancel', { enrollmentId: local.id }, 'Hủy đăng ký');
      const transfer = R.createRequest(db, ENR, 'transfer', { enrollmentId: moving.id, toClassId: other.id }, 'Chuyển cơ sở');
      throws(() => R.approve(db, OWNER, cancel.id), /quyền duyệt/);
      throws(() => R.approve(db, S, transfer.id), /quyền duyệt/);
      eq(R.approve(db, S, cancel.id).status, 'Đã duyệt');
      eq(R.approve(db, OWNER, transfer.id).status, 'Đã duyệt');
    }],
    ['BRANCH', 'Quản lý chỉ thấy lớp, học viên, học phí, chi phí và nhật ký ở cơ sở mình', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      fill(db, a, 1); fill(db, b, 1);
      const user = { ...S, id: 'q1', branchId: 'br1', password: 'demo-test' };
      db.users.push(user);
      const cashier = staffAt(db, 'accountant', 'br1'), enroll = staffAt(db, 'enroll', 'br1');
      R.addExpense(db, ACC, { date: U.today(), branchId: 'br1', category: 'Lương giáo viên', amount: 100000 });
      R.addExpense(db, ACC, { date: U.today(), branchId: 'br2', category: 'Lương giáo viên', amount: 200000 });
      R.addExpense(db, ACC, { date: U.today(), branchId: '', category: 'Lương giáo viên', amount: 300000 });
      db.leads.push({ id: 'l1', branch: db.branches[0].name }, { id: 'l2', branchId: 'br2' });
      db.audit = [{ id: 'a1', branchId: 'br1' }, { id: 'a2', branchId: 'br2' }];
      const view = branchView(db, user), otherClass = R.by(db, 'classes', b.id);
      eq(view.classes.map((x) => x.id).join(), a.id); eq(R.by(view, 'classes', b.id), undefined);
      eq(view.users.length, 1); eq(view.students.length, 1); eq(view.payments.length, 1);
      eq(R.pnl(view).spent, 100000); eq(view.leads.map((x) => x.id).join(), 'l1'); eq(view.audit.map((x) => x.id).join(), 'a1');
      const before = JSON.stringify(db);
      const financialView = branchView(db, cashier);
      R.addExpense(financialView, cashier, { date: U.today(), category: 'Lương giáo viên', amount: 55000 });
      const withExpense = mergeBranchView(db, financialView, cashier);
      const enrollView = branchView(withExpense, enroll);
      R.saveMaster(enrollView, enroll, 'students', null, { name: 'Học viên mới', dob: '2005-01-01', phone: '0900000012', level: 'A1', status: 'Hoạt động' });
      const saved = mergeBranchView(withExpense, enrollView, enroll);
      eq(JSON.stringify(db), before, 'Chưa chạm dữ liệu gốc khi kiểm tra lưu');
      eq(JSON.stringify(R.by(saved, 'classes', b.id)), JSON.stringify(otherClass));
      eq(saved.students.at(-1).branchId, 'br1'); eq(saved.expenses.at(-1).branchId, 'br1');
      eq(branchView(saved, user).students.length, 2, 'Hồ sơ mới thấy được trước ghi danh');
    }],
    ['BRANCH', 'Lưu lớp kiểm tra trùng giáo viên liên cơ sở và chặn thay đổi ngoài phạm vi', () => {
      const db = fresh(), other = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1' } });
      const user = { ...S, id: 'q1', branchId: 'br1', password: 'demo-test' };
      db.users.push(user);
      const view = branchView(db, user);
      const own = R.createClass(view, user, { courseId: 'co3', branchId: 'br1', termId: view.terms[1].id });
      R.setSchedule(view, user, own.id, sched(view));
      throws(() => mergeBranchView(db, view, user), /lịch dùng chung/);
      eq(db.classes.length, 1); eq(db.classes[0].id, other.id);
      R.setSchedule(view, user, own.id, sched(view, { teacherId: 'gv3' }));
      const saved = mergeBranchView(db, view, user);
      eq(saved.classes.length, 2);
      const invalid = branchView(saved, user);
      invalid.classes[0].branchId = 'br2';
      throws(() => mergeBranchView(saved, invalid, user), /ngoài phạm vi/);
    }],
    ['BRANCH', 'Học viên học ở nhiều cơ sở chỉ hiện lịch sử tại cơ sở và số dư do kế toán toàn trung tâm xử lý', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { branch: 'br2', course: 'co3', s: { roomId: 'br2r1', teacherId: 'gv3', start: '08:00', end: '09:30' } });
      fill(db, a, 1);
      const student = db.students.at(-1), user = { ...S, id: 'q1', branchId: 'br1', password: 'demo-test' };
      db.users.push(user);
      student.balance = 100000;
      const e = R.enroll(db, ENR, student.id, b.id);
      R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      const view = branchView(db, user), local = R.by(view, 'students', student.id);
      eq(view.enrollments.filter((x) => x.studentId === student.id).length, 1);
      eq(local.sharedAcrossBranches, true); eq(local.balance, 0);
      local.name = 'Sửa chéo';
      throws(() => mergeBranchView(db, view, user), /nhiều cơ sở/);
      eq(R.by(db, 'students', student.id).balance, 100000);
    }],
    ['AUDIT-FIX', 'Tư vấn có người phụ trách, quản lý thấy nhật ký cơ sở và hủy được lớp có học viên nhiều cơ sở', () => {
      const db = fresh(), enroll = staffAt(db, 'enroll', 'br1');
      const bm = { ...S, id: 'q1', name: 'QL CS1', branchId: 'br1', password: 'demo-test' };
      db.users.push(bm);
      // 1. Nhân viên ghi danh có thể cập nhật lịch hẹn và giữ người phụ trách.
      R.saveLead(db, enroll, null, { name: 'Khách CS1', phone: '0912345670', source: 'Facebook', branchId: 'br1', ownerId: enroll.id });
      const leadId = db.leads.at(-1).id;
      const view1 = branchView(db, bm);
      eq(view1.users.length, 1, 'Không lộ mật khẩu/tài khoản khác');
      eq(R.leadStaff(view1, 'br1').some((u) => u.id === enroll.id), true, 'Thấy nhân viên ghi danh');
      const enrollmentView = branchView(db, enroll);
      R.saveLead(enrollmentView, enroll, leadId, { name: 'Khách CS1 sửa', phone: '0912345670', source: 'Facebook', branchId: 'br1', ownerId: enroll.id });
      R.saveLeadAppointment(enrollmentView, enroll, leadId, null, { date: U.addDays(U.today(), 1), start: '10:00', end: '10:30', type: 'Tư vấn', ownerId: enroll.id });
      const db1 = mergeBranchView(db, enrollmentView, enroll);
      eq(R.by(db1, 'leads', leadId).ownerId, enroll.id, 'Giữ nguyên người phụ trách là nhân viên ghi danh');
      // 2. Nhật ký thao tác của kế toán/ghi danh thuộc cơ sở br1 tự gắn branchId để QL cơ sở thấy
      const cls = mkClass(db1), cls2 = mkClass(db1, { branch: 'br2', course: 'co3', s: { roomId: 'br2r1', teacherId: 'gv3', start: '08:00', end: '09:30' } });
      fill(db1, cls, 1, false);
      const st = db1.students.at(-1), e1 = db1.enrollments.at(-1);
      const snap = JSON.stringify(db1);
      R.addPayment(db1, ACC, e1.id, { amount: e1.fee, method: 'Tiền mặt' });
      const au = recordAudit(db1, JSON.parse(snap), ACC, 'Thu học phí');
      eq(au.branchId, 'br1', 'Nhật ký kế toán tự gắn cơ sở br1');
      eq(branchView(db1, bm).audit.some((x) => x.id === au.id), true, 'QL cơ sở thấy nhật ký thu phí của kế toán');
      // 3. Học viên học ở 2 cơ sở: QL cơ sở vẫn hủy được lớp của mình và hoàn số dư đúng (cộng dồn trên số dư thật)
      st.balance = 100000;
      const e2 = R.enroll(db1, ENR, st.id, cls2.id);
      R.addPayment(db1, ACC, e2.id, { amount: e2.fee, method: 'Tiền mặt' });
      const view2 = branchView(db1, bm);
      R.cancelClass(view2, bm, cls.id);
      const db2 = mergeBranchView(db1, view2, bm);
      eq(R.by(db2, 'classes', cls.id).status, 'Đã hủy', 'QL cơ sở hủy được lớp');
      eq(R.by(db2, 'students', st.id).balance, 100000 + e1.fee, 'Cộng dồn hoàn tiền trên số dư thật của học viên nhiều cơ sở');
      eq(db2.ledger.at(-1).branchId, 'br1', 'Sổ số dư gắn đúng chi nhánh hoàn');
      eq(db2.ledger.at(-1).balanceAfter, 100000 + e1.fee, 'balanceAfter khớp số dư thật');
    }],
    ['AUDIT-FIX', 'Hoàn tiền theo cơ sở đồng nhất trong Lãi/Lỗ; Chủ trung tâm xem thù lao; từ chối ca mở khóa đơn giá; chặn kế toán hủy phiếu đã Hoàn thành', () => {
      const { db, c } = active();
      const bm = { ...S, id: 'q1', name: 'QL CS1', branchId: 'br1', password: 'demo-test' };
      const O = { id: 'o', name: 'Chủ', role: 'owner' };
      db.users.push(bm, O);
      // 1. Hoàn tiền gắn chi nhánh nhất quán giữa lọc br1 và branchView
      const st = R.by(db, 'students', R.live(db, c.id)[0].studentId);
      R._balance(db, st.id, 500000, 'Thử', '', S.name, '', 'br1');
      const cashier = staffAt(db, 'accountant', 'br1');
      R.refundBalance(db, cashier, st.id, { amount: 200000, method: 'Tiền mặt' });
      eq(R.pnl(db, { branchId: 'br1' }).refunded, 200000, 'Lọc chi nhánh br1 vẫn tính hoàn tiền của br1');
      eq(R.pnl(branchView(db, bm)).refunded, 200000, 'branchView khớp kết quả với lọc br1');
      eq(R.pnl(db, { branchId: 'br2' }).refunded, 0, 'Chi nhánh khác không bị tính nhầm');
      // 2. Chủ trung tâm xem được Bảng thù lao + từ chối ca mở khóa đơn giá
      R.saveStaffTerms(db, OWNER, 'teachers', 'gv1', { availability: [], unit: 'session', rate: 300000 });
      const [s1] = past(db, c, 1), m = s1.date.slice(0, 7);
      R.markAttendance(db, TCH, s1.id, R.attendees(db, s1.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      R.confirmSessions(db, S, [s1.id], 'Đã xác nhận');
      eq(R.payroll(db, O, m).rows.find((r) => r.id === 'gv1').amount, 300000, 'Chủ trung tâm xem được bảng thù lao');
      R.saveStaffTerms(db, OWNER, 'teachers', 'gv1', { availability: [], unit: 'session', rate: 450000 });
      R.confirmSessions(db, S, [s1.id], 'Từ chối', 'Chốt nhầm đơn giá cũ');
      R.confirmSessions(db, S, [s1.id], 'Đã xác nhận');
      eq(R.payroll(db, O, m).rows.find((r) => r.id === 'gv1').amount, 450000, 'Từ chối rồi xác nhận lại dùng đơn giá mới');
      // 3. Chủ trung tâm xử lý hủy phiếu thu đã hoàn thành theo ngoại lệ.
      const doneE = R.live(db, c.id)[0];
      const pay = db.payments.find((p) => p.enrollmentId === doneE.id);
      R.finishClass(db, S, c.id, 'Kết thúc sớm');
      throws(() => R.voidPayment(db, ACC, pay.id, 'Nhầm'), /Chủ trung tâm/);
      R.voidPayment(db, OWNER, pay.id, 'Duyệt hủy ngoại lệ');
      eq(R.by(db, 'payments', pay.id).voided, true);
    }],
    ['AUDIT-FIX', 'Bảo lưu theo buổi học viên tham gia; ẩn buổi Nháp/Kết thúc; chuỗi vắng gồm nghỉ có phép & trừ học bù; convertLead kế thừa cơ sở & importLeads kiểm tra đầu vào', () => {
      const { db, c } = active(), b = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, b, CFG.minStudents, true, 50); R.confirmOpen(db, S, b.id);
      const ss = past(db, c, 13);
      // 1. Học viên ghi danh muộn sau 2 buổi đầu: khi lớp đã dạy 13/24 buổi (>50%) nhưng HV chỉ học 11/24 (<=50%) vẫn được bảo lưu
      const lateSt = { id: 'st_late_rv', code: 'HVLR', name: 'HV Muộn Bảo Lưu', dob: '2000-01-01', phone: '0955555555', email: '', level: 'A1', balance: 0, status: 'Hoạt động' };
      db.students.push(lateSt);
      ss.slice(0, 2).forEach((s) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' }))));
      const eLate = R.enroll(db, ENR, lateSt.id, c.id); eLate.createdAt = ss[2].date;
      withDate(ss[2].date, () => R.addPayment(db, ACC, eLate.id, { amount: eLate.fee, method: 'Tiền mặt' }));
      ss.slice(2, 13).forEach((s) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' }))));
      const rqRv = R.createRequest(db, ENR, 'reserve', { enrollmentId: eLate.id }, 'bận công tác');
      approve(db, rqRv.id);
      eq(R.by(db, 'enrollments', eLate.id).status, 'Bảo lưu', 'HV vào muộn học 11/24 buổi vẫn bảo lưu được');
      // 2. absentStreak tính cả Nghỉ có phép và ngắt chuỗi khi buổi vắng đã học bù xong
      const e0 = R.confirmed(db, c.id)[0];
      const more = R.sessions(db, c.id).slice(13, 16);
      more.forEach((x, i) => { x.date = U.addDays(U.today(), -(3 - i)); });
      R.markAttendance(db, TCH, more[0].id, R.attendees(db, more[0].id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e0.id ? 'Vắng' : 'Có mặt' })));
      R.markAttendance(db, TCH, more[1].id, R.attendees(db, more[1].id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e0.id ? 'Nghỉ có phép' : 'Có mặt', absenceReason: e.id === e0.id ? 'Ốm' : '' })));
      R.markAttendance(db, TCH, more[2].id, R.attendees(db, more[2].id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e0.id ? 'Vắng' : 'Có mặt' })));
      eq(R.absentStreak(db, e0), 3, 'Vắng + Nghỉ có phép + Vắng vẫn tính chuỗi 3 buổi');
      const tg = R.sessions(db, b.id).find((s) => s.date >= U.today());
      const mk = R.createRequest(db, ENR, 'makeup', { enrollmentId: e0.id, missedSessionId: more[2].id, targetSessionId: tg.id }, 'học bù');
      approve(db, mk.id);
      tg.date = U.today();
      R.markAttendance(db, { ...TCH, teacherId: 'gv3' }, tg.id, R.attendees(db, tg.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      eq(R.absentStreak(db, e0), 0, 'Buổi vắng gần nhất đã học bù xong thì ngắt chuỗi vắng');
      // 3. R.isActiveSession ẩn lớp Nháp và buổi chưa dạy của lớp Kết thúc sớm
      const draft = mkClass(db, { open: false, branch: 'br3', s: { roomId: 'br3r1', teacherId: 'gv4' } });
      eq(R.isActiveSession(db, R.sessions(db, draft.id)[0]), false, 'Ẩn buổi lớp Nháp');
      R.finishClass(db, S, c.id, 'Dừng sớm');
      eq(R.isActiveSession(db, R.sessions(db, c.id).find((s) => !s.held)), false, 'Ẩn buổi chưa dạy của lớp đã Kết thúc');
      eq(R.isActiveSession(db, R.sessions(db, c.id).find((s) => s.held)), true, 'Giữ buổi đã dạy của lớp đã Kết thúc');
      // 4. convertLead kế thừa branchId, importLeads kiểm tra dữ liệu và phạm vi cơ sở, todo điều hướng đúng cho ghi danh
      R.saveLead(db, ENR, null, { name: 'Khách CS2', phone: '0966666666', source: 'Zalo', branchId: 'br2' });
      const ld2 = db.leads.at(-1);
      R.convertLead(db, ENR, ld2.id, { name: ld2.name, phone: ld2.phone, dob: '2001-01-01', level: 'A1' });
      eq(R.by(db, 'students', ld2.studentId).branchId, 'br2', 'Chuyển đổi khách tư vấn kế thừa chi nhánh');
      throws(() => R.importLeads(db, ENR, [{ name: '', phone: '123' }]), /họ tên|điện thoại/);
      const scopedEnroll = staffAt(db, 'enroll', 'br1');
      throws(() => R.importLeads(db, scopedEnroll, [{ name: 'A', phone: '0911223344', branchId: 'br2' }]), /cơ sở của bạn/);
      R.importLeads(db, scopedEnroll, [{ name: 'A', phone: '0911223344' }]);
      eq(db.leads.at(-1).branchId, 'br1', 'Nhân viên ghi danh nhập khách tự gắn cơ sở mình');
      const eDebt = R.live(db, b.id)[0];
      db.payments.filter((p) => p.enrollmentId === eDebt.id).forEach((p) => { p.amount = Math.round(eDebt.fee / 2); });
      eq(R.todo(db, ENR).find((x) => x.key === 'debt')?.href, '#/app/enrollments?view=training', 'Ghi danh mở đúng nhóm công nợ trong Đăng ký học');
    }],
    ['CLASS-CAP', 'Sĩ số tối đa chỉnh riêng theo từng lớp và luôn không vượt quá sức chứa phòng học liên kết', () => {
      const db = fresh();
      // Tạo phòng nhỏ 12 chỗ và lớp lớn 25 chỗ -> chặn xếp lịch vào phòng nhỏ hoặc phòng 24 chỗ
      R.saveMaster(db, OWNER, 'rooms', null, { branchId: 'br1', name: 'P-VIP', capacity: 12 });
      const vipRoom = db.rooms.at(-1);
      const big = R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: db.terms[1].id, maxStudents: 25 });
      throws(() => R.setSchedule(db, S, big.id, sched(db, { roomId: 'br1r1' })), /vượt quá sức chứa phòng/);
      // Giảm sĩ số tối đa xuống 24 thì xếp được vào phòng 24 chỗ
      R.setClassMax(db, S, big.id, 24);
      R.setSchedule(db, S, big.id, sched(db, { roomId: 'br1r1' }));
      R.openRegistration(db, S, big.id);
      // Không được tăng vượt sức chứa phòng 24 chỗ và không được đổi 1 buổi sang phòng VIP 12 chỗ
      throws(() => R.setClassMax(db, S, big.id, 25), /vượt quá sức chứa phòng/);
      const s0 = R.sessions(db, big.id)[0];
      throws(() => R.rescheduleSession(db, S, s0.id, { date: U.addDays(s0.date, 1), start: s0.start, end: s0.end, roomId: vipRoom.id, teacherId: s0.teacherId, reason: 'Đổi phòng' }), /không đủ chỗ/);
      // Không được hạ sức chứa phòng xuống nhỏ hơn sĩ số tối đa của lớp đang dùng
      throws(() => R.saveMaster(db, OWNER, 'rooms', 'br1r1', { branchId: 'br1', name: 'P101', capacity: 20 }), /đang gắn với lớp/);
      // Lớp nhỏ 6 HV gắn phòng VIP 12 chỗ: ghi danh đến HV thứ 6 đủ, HV thứ 7 bị chặn, và đủ 6 HV đã xác nhận thì mở được lớp
      const small = R.createClass(db, S, { courseId: 'co6', branchId: 'br1', termId: db.terms[1].id, maxStudents: 6 });
      R.setSchedule(db, S, small.id, sched(db, { roomId: vipRoom.id, teacherId: 'gv2' }));
      R.openRegistration(db, S, small.id);
      fill(db, small, 6, true, 10);
      throws(() => R.setClassMax(db, S, small.id, 5), /nhỏ hơn số học viên đang ghi danh/);
      db.students.push({ id: 'extra7', code: 'HV7', name: 'HV 7', dob: '2000-01-01', phone: '0911111117', level: 'B2', balance: 0, status: 'Hoạt động' });
      throws(() => R.enroll(db, ENR, 'extra7', small.id), /tối đa 6/);
      R.confirmOpen(db, S, small.id);
      eq(R.by(db, 'classes', small.id).status, 'Đang học', 'Lớp nhỏ 6 HV mở được khi đủ 6 HV xác nhận');
      // Nới sĩ số lớp nhỏ lên 12 (bằng sức chứa phòng VIP) thì nhận thêm được HV thứ 7
      R.setClassMax(db, S, small.id, 12);
      R.enroll(db, ENR, 'extra7', small.id);
      eq(R.live(db, small.id).length, 7, 'Nhận thêm học viên sau khi nới sĩ số tối đa');
    }],
    ['EDGE-FIX', 'Hủy lớp, kết thúc lớp sớm và hết hạn giữ chỗ tự dọn đơn treo/học bù; sức chứa phòng tính cả học bù; QL cơ sở lưu kiểm tra đầu vào cho khách liên cơ sở', () => {
      // 1. Hủy lớp tự hủy đơn chờ duyệt của lớp đó và đơn chuyển lớp nhắm vào lớp đó
      const { db, c: a } = active(), b = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, b, 1, false, 60);
      const ea = R.confirmed(db, a.id)[0], eb = R.live(db, b.id)[0];
      const rqToB = R.createRequest(db, ENR, 'transfer', { enrollmentId: ea.id, toClassId: b.id }, 'chuyển sang B');
      const rqInB = R.createRequest(db, ENR, 'cancel', { enrollmentId: eb.id }, 'hủy ở B');
      R.cancelClass(db, S, b.id);
      eq(R.by(db, 'requests', rqToB.id).status, 'Đã hủy', 'Đơn chuyển sang lớp bị hủy được tự hủy');
      eq(R.by(db, 'requests', rqInB.id).status, 'Đã hủy', 'Đơn chờ duyệt trong lớp bị hủy được tự hủy');
      // 2. Kết thúc lớp sớm tự hủy đơn chờ duyệt và lịch học bù của lớp khác hẹn vào buổi chưa dạy; sức chứa phòng tính cả học bù
      const c2 = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3', weekdays: [1, 3] } });
      R.setClassMax(db, S, c2.id, 10);
      fill(db, c2, 10, true, 100); R.confirmOpen(db, S, c2.id);
      const [sA] = past(db, a, 1), [sC2] = past(db, c2, 1);
      R.markAttendance(db, TCH, sA.id, R.attendees(db, sA.id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === ea.id ? 'Vắng' : 'Có mặt' })));
      R.markAttendance(db, { ...TCH, teacherId: 'gv3' }, sC2.id, R.attendees(db, sC2.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      const tg = R.sessions(db, c2.id).find((s) => !s.held && s.date >= U.today());
      const mk = R.createRequest(db, ENR, 'makeup', { enrollmentId: ea.id, missedSessionId: sA.id, targetSessionId: tg.id }, 'học bù');
      approve(db, mk.id);
      // C2 có 10 HV + 1 HV học bù = 11 chỗ -> chặn đổi sang phòng 10 chỗ và chặn hạ phòng xuống 10 chỗ
      R.saveMaster(db, OWNER, 'rooms', null, { branchId: 'br1', name: 'P10', capacity: 10 });
      const r10 = db.rooms.at(-1);
      throws(() => R.rescheduleSession(db, S, tg.id, { date: U.addDays(tg.date, 1), start: tg.start, end: tg.end, roomId: r10.id, teacherId: tg.teacherId, reason: 'Đổi phòng nhỏ' }), /không đủ chỗ/);
      throws(() => R.saveMaster(db, OWNER, 'rooms', 'br1r2', { branchId: 'br1', name: 'P102', capacity: 10 }), /gồm học bù/);
      // Kết thúc sớm lớp C2 -> tự hủy lịch học bù vào buổi chưa dạy và đơn chờ duyệt của C2
      const rqC2 = R.createRequest(db, ENR, 'reserve', { enrollmentId: R.confirmed(db, c2.id)[0].id }, 'bận');
      R.finishClass(db, S, c2.id, 'Dừng sớm');
      eq(R.by(db, 'requests', mk.id).status, 'Đã hủy', 'Học bù hẹn vào buổi chưa dạy của lớp kết thúc sớm tự hủy');
      eq(R.by(db, 'requests', rqC2.id).status, 'Đã hủy', 'Đơn chờ duyệt của lớp kết thúc tự hủy');
      // 3. Tự hủy giữ chỗ hết hạn tự hủy đơn chờ duyệt gắn với đăng ký đó
      const c3 = mkClass(db, { s: { roomId: 'br1r3', teacherId: 'gv5' } });
      fill(db, c3, 1, false, 150);
      const eHold = R.live(db, c3.id)[0];
      const rqHold = R.createRequest(db, ENR, 'cancel', { enrollmentId: eHold.id }, 'hủy');
      eHold.createdAt = U.addDays(U.today(), -(CFG.holdDays + 2));
      eq(R.expireHolds(db), 1, 'Hết hạn 1 giữ chỗ');
      eq(R.by(db, 'requests', rqHold.id).status, 'Đã hủy', 'Đơn chờ duyệt của giữ chỗ hết hạn tự hủy');
      // 4. Nhân viên ghi danh lưu kiểm tra đầu vào và liên kết khách cho học viên nhiều cơ sở.
      const enroll = staffAt(db, 'enroll', 'br1');
      const br2Cls = mkClass(db, { branch: 'br2', course: 'co3', s: { roomId: 'br2r1', teacherId: 'gv4', start: '08:00', end: '09:30' } });
      const sharedSt = R.by(db, 'students', ea.studentId);
      R.enroll(db, ENR, sharedSt.id, br2Cls.id);
      const view = branchView(db, enroll);
      R.saveLead(view, enroll, null, { name: sharedSt.name, phone: sharedSt.phone || '0912345678', source: 'Tại quầy', branchId: 'br1' });
      const lid = view.leads.at(-1).id;
      R.savePlacement(view, enroll, 'leads', lid, { day: U.today(), max: 10, level: 'B1', score: '7', skills: {} });
      R.convertLead(view, enroll, lid, { studentId: sharedSt.id });
      const saved = mergeBranchView(db, view, enroll);
      eq(R.by(saved, 'leads', lid).studentId, sharedSt.id, 'Nhân viên ghi danh liên kết khách với học viên liên cơ sở');
      eq(R.by(saved, 'leads', lid).placement.score, 7, 'Lưu được điểm đầu vào trên hồ sơ tư vấn');
    }],
    ['BACKUP', 'Bản sao lưu cũ hợp lệ; tệp trùng mã hoặc đứt liên kết bị từ chối', () => {
      const old = Seed.build();
      delete old.ledger; delete old.audit; delete old.assistants;
      old.classes.forEach((c) => { delete c.assistantId; });
      old.sessions.forEach((s) => { delete s.assistantId; });
      eq(validateBackup(old), old, 'Bản sao lưu cũ được nhận');
      const bad = structuredClone(old);
      bad.classes = [];
      throws(() => validateBackup(bad), /buổi học.*classes/i, Error);
      bad.classes = old.classes;
      bad.enrollments.push(bad.enrollments[0]);
      throws(() => validateBackup(bad), /trùng mã.*enrollments/, Error);
      bad.enrollments.pop();
      bad.payments[0].studentId = 'hv-khac';
      throws(() => validateBackup(bad), /phiếu thu/, Error);
      bad.payments = old.payments;
      bad.users = bad.users.filter((u) => !isOwner(u));
      throws(() => validateBackup(bad), /Chủ trung tâm/, Error);
    }],
    ['SEATS', 'Giữ chỗ học bù trước khi ghi danh hoặc đổi phòng, kể cả lịch học bù liên cơ sở', () => {
      const { db, c } = active();
      const other = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3', weekdays: [1, 3] } });
      R.setClassMax(db, S2, other.id, 11);
      R.saveMaster(db, OWNER, 'rooms', 'br2r1', { branchId: 'br2', name: 'P101', capacity: 11 });
      fill(db, other, 10, true, 40); R.confirmOpen(db, S2, other.id);
      const [missed] = past(db, c, 1), target = R.sessions(db, other.id)[0], e = R.confirmed(db, c.id)[0].id;
      R.markAttendance(db, TCH, missed.id, [{ enrollmentId: e, status: 'Vắng' }]);
      const r = R.createRequest(db, ENR, 'makeup', { enrollmentId: e, missedSessionId: missed.id, targetSessionId: target.id }, 'Bù buổi vắng');
      throws(() => R.enroll(db, ENR, 'hv1', other.id), /hết chỗ.*học bù/);
      const branchUser = { ...S, id: 'branch-user', branchId: 'br2', password: 'demo-test' };
      db.users.push(branchUser);
      const enroll = staffAt(db, 'enroll', 'br2');
      const finishing = structuredClone(db), held = R.sessions(finishing, other.id)[1];
      held.date = U.today();
      R.markAttendance(finishing, teacherFor(finishing, held.id), held.id, R.attendees(finishing, held.id).map(({ e: row }) => ({ enrollmentId: row.id, status: 'Có mặt' })));
      const closingView = branchView(finishing, branchUser);
      R.finishClass(closingView, branchUser, other.id, 'Kết thúc sớm');
      const closed = mergeBranchView(finishing, closingView, branchUser);
      eq(R.by(closed, 'requests', r.id).status, 'Đã hủy', 'Kết thúc lớp học bù tại cơ sở đích đóng luôn lịch liên cơ sở');
      const view = branchView(db, enroll);
      eq(view.requests.some((row) => row.id === r.id), false, 'Chỉ hiện số chỗ học bù liên cơ sở');
      eq(enrollmentSeats(view, R.by(view, 'classes', other.id)), 0, 'Cơ sở đích hiển thị đúng số chỗ');
      R.saveMaster(view, enroll, 'students', null, { name: 'Học viên mới', dob: '2005-01-01', phone: '0900000099', level: 'A1', status: 'Hoạt động' });
      throws(() => R.enroll(view, enroll, view.students.at(-1).id, other.id), /hết chỗ.*học bù/);
      const whenFree = structuredClone(db);
      reject(whenFree, r.id, 'Khách xin hủy lịch bù');
      const freshView = branchView(whenFree, enroll);
      eq(enrollmentSeats(freshView, R.by(freshView, 'classes', other.id)), 1);
      R.saveMaster(freshView, enroll, 'students', null, { name: 'Học viên mới', dob: '2005-01-01', phone: '0900000099', level: 'A1', status: 'Hoạt động' });
      R.enroll(freshView, enroll, freshView.students.at(-1).id, other.id);
      eq(R.live(mergeBranchView(whenFree, freshView, enroll), other.id).length, 11, 'Cho ghi danh khi ghế học bù đã được trả');
      reject(db, r.id, 'Khách xin hủy lịch bù');
      const booking = R.createRequest(db, ENR, 'makeup', { enrollmentId: e, missedSessionId: missed.id, targetSessionId: target.id }, 'Sắp lại lịch bù');
      approve(db, booking.id);
      R.by(db, 'sessions', target.id).date = U.today();
      R.markAttendance(db, teacherFor(db, target.id), target.id, [{ enrollmentId: e, status: 'Có mặt' }]);
      const originUser = { ...S, id: 'origin-user', branchId: 'br1', password: 'demo-test' };
      db.users.push(originUser);
      const originView = branchView(db, originUser);
      eq(R.report(originView).attRate, 1, 'Cơ sở gốc tính chuyên cần học bù đã hoàn thành');
      eq(R.makeupMissed(originView, e).length, 0, 'Buổi đã học bù không được đặt lại');
      originView.requests.find((row) => row.id === booking.id).status = 'Đã hủy';
      throws(() => mergeBranchView(db, originView, originUser), /học bù đã được điểm danh ở cơ sở khác/);
    }],
    ['TRANSFER', 'Học bổng toàn phần được xác nhận khi chuyển lớp và học lại; không sinh phiếu thu 0 đồng', () => {
      const db = fresh(), a = mkClass(db), b = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, a, 1, false);
      const e = R.live(db, a.id)[0], count = db.payments.length;
      R.setDiscount(db, S, e.id, { kind: 'pct', value: 100, reason: 'Học bổng toàn phần' });
      const request = R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: b.id }, 'Đổi giáo viên');
      approve(db, request.id);
      eq(R.live(db, b.id)[0].status, 'Đã xác nhận');
      eq(db.payments.length, count);
      const { db: next, c } = active();
      const resumedClass = mkClass(next, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      const old = R.confirmed(next, c.id)[0];
      R.voidPayment(next, ACC, next.payments.find((p) => p.enrollmentId === old.id).id, 'Cấp học bổng');
      R.setDiscount(next, S, old.id, { kind: 'pct', value: 100, reason: 'Học bổng toàn phần' });
      const reserve = R.createRequest(next, ENR, 'reserve', { enrollmentId: old.id }, 'Tạm dừng');
      approve(next, reserve.id);
      const paymentCount = next.payments.length;
      const resumed = R.resume(next, ENR, next.reservations[0].id, resumedClass.id);
      eq(resumed.fee, 0); eq(resumed.status, 'Đã xác nhận'); eq(next.payments.length, paymentCount);
      resumed.status = 'Chờ đóng phí'; resumed.createdAt = U.addDays(U.today(), -10);
      eq(R.syncAuto(next).repaired, 1, 'Sửa đăng ký học bổng còn kẹt từ trước');
      eq(resumed.status, 'Đã xác nhận');
    }],
    ['MAKEUP', 'Bảo lưu giữ điểm danh đã học bù, trả chỗ tương lai và khôi phục lịch sử có điểm danh từ bản cũ', () => {
      const { db, c } = active();
      const other = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3', weekdays: [1, 3] } });
      fill(db, other, 10, true, 40); R.confirmOpen(db, S, other.id);
      const missed = past(db, c, 2), targets = R.sessions(db, other.id).slice(0, 2), e = R.confirmed(db, c.id)[0];
      missed.forEach((s) => R.markAttendance(db, TCH, s.id, [{ enrollmentId: e.id, status: 'Vắng' }]));
      const bookings = missed.map((s, i) => R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: s.id, targetSessionId: targets[i].id }, 'Bù buổi vắng'));
      bookings.forEach((r) => approve(db, r.id));
      targets[0].date = U.today();
      R.markAttendance(db, teacherFor(db, targets[0].id), targets[0].id, [{ enrollmentId: e.id, status: 'Có mặt' }]);
      const reserve = R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'Bảo lưu');
      approve(db, reserve.id);
      eq(bookings[0].status, 'Đã duyệt'); eq(bookings[1].status, 'Đã hủy');
      eq(R.attendees(db, targets[0].id).find((row) => row.e.id === e.id).makeup.id, bookings[0].id);
      eq(R.report(db).attRate, 0.5);
      bookings[0].status = 'Đã hủy';
      eq(R.syncAuto(db).repaired, 1);
      eq(bookings[0].status, 'Đã duyệt');
      eq(R.report(db).attRate, 0.5);
      eq(R.syncAuto(db).repaired, 0, 'Chỉ sửa một lần');
    }],
    ['APPOINTMENT', 'Nhân viên tư vấn dùng chung không thể đặt lịch trùng ở hai cơ sở', () => {
      const db = fresh(), staff = db.users.find((u) => u.role === 'enroll');
      const enroll = staffAt(db, 'enroll', 'br2');
      const slot = { date: U.addDays(U.today(), 1), start: '10:00', end: '10:30', type: 'Tư vấn', ownerId: staff.id };
      R.saveLead(db, staff, null, { name: 'Khách CS1', phone: '0912345670', source: 'Zalo', branchId: 'br1' });
      R.saveLeadAppointment(db, staff, db.leads.at(-1).id, null, slot);
      R.saveLead(db, staff, null, { name: 'Khách CS2', phone: '0912345671', source: 'Zalo', branchId: 'br2' });
      const leadId = db.leads.at(-1).id, view = branchView(db, enroll);
      R.saveLeadAppointment(view, enroll, leadId, null, slot);
      throws(() => mergeBranchView(db, view, enroll), /Lịch hẹn trùng/);
      const a = view.leads[0].appointments[0];
      R.saveLeadAppointment(view, enroll, leadId, a.id, { ...slot, start: '10:30', end: '11:00' });
      eq(mergeBranchView(db, view, enroll).leads.at(-1).appointments[0].start, '10:30');
    }],
    ['REPORT', 'Hoàn tiền phân bổ theo nguồn số dư, ngày chi và đợt; sĩ số đang học loại lớp đã đóng và đăng ký chờ phí', () => {
      const { db, c } = active(), learner = R.confirmed(db, c.id)[0];
      const ended = R.createClass(db, S, { courseId: 'co3', branchId: 'br1', termId: db.terms[0].id });
      R.setSchedule(db, S, ended.id, sched(db, { startDate: db.terms[0].start, roomId: 'br1r2', teacherId: 'gv3' }));
      R.openRegistration(db, S, ended.id);
      fill(db, ended, 10, true, 40); R.confirmOpen(db, S, ended.id);
      const older = R.enroll(db, ENR, learner.studentId, ended.id);
      R.addPayment(db, ACC, older.id, { amount: 1000, method: 'Tiền mặt' });
      const [s] = past(db, ended, 1);
      R.markAttendance(db, teacherFor(db, s.id), s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      R.finishClass(db, S, ended.id, 'Kết thúc sớm');
      R._balance(db, learner.studentId, 2000, 'Số dư đợt tiếp theo', '', S.name, learner.id);
      R.addPayment(db, ACC, R.enroll(db, ENR, 'hv1', c.id).id, { amount: 1000, method: 'Tiền mặt' });
      R.refundBalance(db, ACC, learner.studentId, { amount: 1500, method: 'Chuyển khoản' });
      db.ledger.push({ id: 'legacy', studentId: learner.studentId, type: 'Hoàn tiền', amount: -100, date: U.today() });
      eq(R.report(db, { termId: ended.termId }).refunded, 1000);
      eq(R.report(db, { termId: c.termId }).refunded, 500);
      eq(R.report(db, { to: U.addDays(U.today(), -1) }).refunded, 0);
      eq(R.report(db).refunded, 1600);
      eq(R.report(db).unallocatedRefunds, 100);
      eq(R.pnl(db).refunded, 1600, 'Thu chi giữ nguyên tổng tiền thực hoàn');
      eq(R.report(db).uniqueStudents, 10);
      eq(R.report(db, { termId: ended.termId }).uniqueStudents, 0);
      eq(R.report(db).byCourse.find((x) => x.co.id === ended.courseId).activeStudents, 0);
    }],
    ['HOLD', 'Ngày cuối giữ chỗ vẫn được thu; sau hạn chặn cả thu phí, giảm giá và chuyển lớp', () => {
      const db = fresh(), c = mkClass(db), target = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, c, 1, false);
      const e = R.live(db, c.id)[0], created = e.createdAt;
      withDate(U.addDays(created, CFG.holdDays), () => R.addPayment(db, ACC, e.id, { amount: 1000, method: 'Tiền mặt' }));
      withDate(U.addDays(created, CFG.holdDays + 1), () => {
        const before = JSON.stringify(db);
        throws(() => R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' }), /quá hạn giữ chỗ/);
        throws(() => R.setDiscount(db, S, e.id, { kind: 'pct', value: 100, reason: 'Cấp học bổng' }), /quá hạn giữ chỗ/);
        throws(() => R.createRequest(db, ENR, 'transfer', { enrollmentId: e.id, toClassId: target.id }, 'Đổi lớp'), /quá hạn giữ chỗ/);
        eq(JSON.stringify(db), before);
        eq(R.syncAuto(db).holds, 1);
        eq(R.syncAuto(db).holds, 0);
        eq(R.by(db, 'students', e.studentId).balance, 1000);
        const registered = R.enroll(db, ENR, e.studentId, c.id);
        R.addPayment(db, ACC, registered.id, { amount: 1000, method: 'Số dư' });
        eq(R.paid(db, registered.id), 1000);
      });
    }],
    ['TERM', 'Ngày học đầu tiên phải thuộc đợt; các buổi còn lại có thể sang đợt sau', () => {
      const db = fresh(), term = db.terms[1], firstWeekday = U.dow(term.end);
      const c = R.createClass(db, S, { courseId: 'co2', branchId: 'br1', termId: term.id });
      throws(() => R.setSchedule(db, S, c.id, sched(db, { startDate: term.end, weekdays: [(firstWeekday + 1) % 7] })), /Ngày khai giảng phải nằm/);
      eq(R.sessions(db, c.id).length, 0);
      const saved = R.setSchedule(db, S, c.id, sched(db, { startDate: term.end, weekdays: [firstWeekday] }));
      eq(saved.startDate, term.end); eq(saved.endDate > term.end, true);
      R.openRegistration(db, S, c.id);
      const first = R.sessions(db, c.id)[0];
      throws(() => R.rescheduleSession(db, S, first.id, { ...first, date: U.addDays(term.end, 1), reason: 'Đổi lịch' }), /Ngày khai giảng phải nằm/);
      throws(() => R.bulkShiftPlan(db, S, { from: term.end, to: term.end, reason: 'Nghỉ lễ', classId: c.id }), /Ngày khai giảng phải nằm/);
    }],
    ['DEEP-AUDIT', 'Ghi danh chặn hồ sơ trùng và điều chỉnh điểm danh giữ lịch sử học bù liên cơ sở', () => {
      const db = Seed.build(); R.migrate(db); R.prepareDefaultBranchManagers(db);
      R.setupDefaultBranchManagers(db, OWNER, { quanlycoso1: 'pass1234', quanlycoso2: 'pass1234', quanlycoso3: 'pass1234', quanlycoso4: 'pass1234' });
      const bm1 = db.users.find((u) => u.username === 'quanlycoso1');
      const enroll = staffAt(db, 'enroll', 'br1');
      R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Riêng CS2', dob: '2010-01-01', phone: '0911000222', email: '', level: 'A1', status: 'Hoạt động', branchId: 'br2' });
      const stBr2 = db.students.at(-1);
      // 1) Mã học viên tự cấp của ghi danh phải duy nhất trên cả hệ thống.
      const v1 = branchView(db, enroll);
      R.saveMaster(v1, enroll, 'students', null, { code: '', name: 'HV Mới CS1', dob: '2010-02-02', phone: '0911000111', email: '', level: 'A1', status: 'Hoạt động' });
      R.importStudents(v1, enroll, [['Họ tên', 'Ngày sinh', 'Điện thoại'], ['HV Import CS1', '2010-03-03', '0911000333']]);
      const merged = mergeBranchView(db, v1, enroll);
      const codes = merged.students.map((s) => s.code);
      eq(new Set(codes).size, codes.length, 'Mã học viên duy nhất toàn hệ thống sau khi ghi danh thêm/nhập');
      // 2) Manual duplicate code or duplicate (name + phone) across branches must be rejected
      const vDupCode = branchView(merged, enroll);
      R.saveMaster(vDupCode, enroll, 'students', null, { code: stBr2.code, name: 'HV Khác Tên', dob: '2010-04-04', phone: '0911000444', email: '', level: 'A1', status: 'Hoạt động' });
      throws(() => mergeBranchView(merged, vDupCode, enroll), /Mã học viên này đã tồn tại ở một cơ sở khác/);
      const vDupPerson = branchView(merged, enroll);
      R.saveMaster(vDupPerson, enroll, 'students', null, { code: '', name: 'HV Riêng CS2', dob: '2010-01-01', phone: '0911000222', email: '', level: 'A1', status: 'Hoạt động' });
      throws(() => mergeBranchView(merged, vDupPerson, enroll), /đã có hồ sơ ở cơ sở khác/);
      // 3) Branch manager cannot edit missed session attendance when cross-branch makeup exists
      const c1 = merged.classes.find((c) => c.branchId === 'br1' && c.status === 'Đang học');
      const c2 = R.createClass(merged, S2, { courseId: c1.courseId, branchId: 'br2', termId: c1.termId });
      const rm2 = merged.rooms.find((r) => r.branchId === 'br2'), t2 = merged.teachers.find((t) => t.id !== c1.teacherId && t.status === 'Đang dạy');
      R.setSchedule(merged, S2, c2.id, { weekdays: [0], start: '14:00', end: '15:30', roomId: rm2.id, teacherId: t2.id, startDate: R.by(merged, 'terms', c1.termId).start });
      c2.status = 'Đang học';
      const e1 = merged.enrollments.find((e) => e.classId === c1.id && e.status === 'Đã xác nhận');
      const sMissed = R.sessions(merged, c1.id).find((s) => s.date <= U.today());
      R.markAttendance(merged, bm1, sMissed.id, [{ enrollmentId: e1.id, status: 'Vắng' }], 'Đánh vắng');
      const sTarget = R.sessions(merged, c2.id).find((s) => !s.held && s.date > U.today());
      const mk = R.createRequest(merged, ENR, 'makeup', { enrollmentId: e1.id, missedSessionId: sMissed.id, targetSessionId: sTarget.id }, 'Bù liên CS');
      approve(merged, mk.id, 'OK');
      const vAtt = branchView(merged, bm1);
      R.markAttendance(vAtt, bm1, sMissed.id, [{ enrollmentId: e1.id, status: 'Có mặt' }], 'Sửa nhầm');
      throws(() => mergeBranchView(merged, vAtt, bm1), /giữa các cơ sở/);
    }],
    ['DEEP-AUDIT', 'U.addMonths không tràn tháng; điểm danh chặn rỗng/trùng & hết deadlock học bù; chuyển lớp không tự xung đột buổi bù cũ; xóa lớp giữ lịch sử đơn', () => {
      eq(U.addMonths('2026-11-30', 3), '2027-02-28', 'Cuối tháng 11 + 3 tháng = 28/02');
      eq(U.addMonths('2026-08-31', 6), '2027-02-28', '31/08 + 6 tháng = 28/02');
      eq(U.addMonths('2027-11-30', 3), '2028-02-29', 'Năm nhuận 2028 giữ 29/02');
      const { db, c } = active(), l = past(db, c, 2), e1 = R.confirmed(db, c.id)[0];
      throws(() => R.markAttendance(db, TCH, l[0].id, []), /Chưa có dữ liệu điểm danh/);
      throws(() => R.markAttendance(db, TCH, l[0].id, [{ enrollmentId: e1.id, status: 'Có mặt' }, { enrollmentId: e1.id, status: 'Vắng' }]), /bị trùng/);
      // Makeup + transfer into same target class + no deadlock when makeup absent
      R.markAttendance(db, TCH, l[0].id, R.attendees(db, l[0].id).map(({ e }) => ({ enrollmentId: e.id, status: e.id === e1.id ? 'Vắng' : 'Có mặt' })));
      const term = R.by(db, 'terms', c.termId);
      const c2 = R.createClass(db, S2, { courseId: c.courseId, branchId: 'br2', termId: c.termId });
      const rm2 = db.rooms.find((r) => r.branchId === 'br2');
      R.setSchedule(db, S2, c2.id, { weekdays: [0], start: '14:00', end: '15:30', roomId: rm2.id, teacherId: 'gv3', startDate: term.start });
      c2.status = 'Đang học';
      const tg = R.sessions(db, c2.id)[0]; tg.date = U.addDays(U.today(), 2);
      const mk = R.createRequest(db, ENR, 'makeup', { enrollmentId: e1.id, missedSessionId: l[0].id, targetSessionId: tg.id }, 'Bù');
      approve(db, mk.id, 'OK');
      // Student CAN request transfer to c2 without self-conflict with own makeup request
      const tr = R.createRequest(db, ENR, 'transfer', { enrollmentId: e1.id, toClassId: c2.id }, 'Chuyển sang lớp mới');
      eq(tr.status, 'Chờ duyệt');
      reject(db, tr.id, 'Hoãn chuyển');
      // Mark makeup session held with student ABSENT (done=false) -> can still fix original session to Có mặt!
      tg.date = U.today();
      R.markAttendance(db, teacherFor(db, tg.id), tg.id, [{ enrollmentId: e1.id, status: 'Vắng' }], 'Không tới buổi bù');
      eq(mk.data.done, false);
      R.markAttendance(db, teacherFor(db, l[0].id), l[0].id, [{ enrollmentId: e1.id, status: 'Có mặt' }], 'Sửa nhầm điểm danh');
      eq(db.attendance.find((a) => a.sessionId === l[0].id && a.enrollmentId === e1.id).status, 'Có mặt');
      // R.deleteClass blocks deleting cancelled class referenced by transfer request
      const c3 = R.createClass(db, S2, { courseId: c.courseId, branchId: 'br2', termId: c.termId });
      R.setSchedule(db, S2, c3.id, { weekdays: [6], start: '14:00', end: '15:30', roomId: rm2.id, teacherId: 'gv3', startDate: term.start });
      R.openRegistration(db, S2, c3.id);
      R.createRequest(db, ENR, 'transfer', { enrollmentId: e1.id, toClassId: c3.id }, 'Thử chuyển');
      R.cancelClass(db, S2, c3.id);
      throws(() => R.deleteClass(db, S2, c3.id), /lịch sử yêu cầu chuyển lớp/);
    }],
    ['DEEP-AUDIT', 'leadStatus khi bảo lưu; ghi danh sau buổi học cùng ngày; confirmSessions khử trùng; kiểm tra đầu vào & reminders chuẩn xác', () => {
      const { db, c } = active();
      // 1) leadStatus stays Đã ghi danh after reserve
      const term = R.by(db, 'terms', c.termId);
      const cOpen = R.createClass(db, S2, { courseId: c.courseId, branchId: 'br2', termId: c.termId });
      const rm2 = db.rooms.find((r) => r.branchId === 'br2');
      R.setSchedule(db, S2, cOpen.id, { weekdays: [0], start: '10:00', end: '11:30', roomId: rm2.id, teacherId: 'gv3', startDate: term.start });
      R.openRegistration(db, S2, cOpen.id);
      R.saveLead(db, ENR, null, { name: 'Khách Bảo Lưu', phone: '0909111222', source: 'Website', branchId: 'br2' });
      const ld = db.leads.at(-1);
      R.convertLead(db, ENR, ld.id, { name: 'Khách Bảo Lưu', phone: '0909111222', dob: '2000-01-01', level: 'A1' });
      const en = R.enroll(db, ENR, ld.studentId, cOpen.id, { leadId: ld.id });
      R.addPayment(db, ACC, en.id, { amount: en.fee, method: 'Tiền mặt' });
      cOpen.status = 'Đang học';
      const rvReq = R.createRequest(db, ENR, 'reserve', { enrollmentId: en.id }, 'Bận');
      approve(db, rvReq.id, 'Duyệt');
      eq(R.leadStatus(db, ld), 'Đã ghi danh', 'Bảo lưu vẫn giữ trạng thái Đã ghi danh');
      // 2) Same-day enrollment after held session & Chờ đóng phí not penalized in heldFor
      const sToday = R.sessions(db, cOpen.id)[0]; sToday.date = U.today(); sToday.held = true;
      R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Sau Buổi Học', dob: '2010-01-01', phone: '0912888777', email: '', level: 'A1', status: 'Hoạt động' });
      const lateSt = db.students.at(-1);
      const lateEn = R.enroll(db, ENR, lateSt.id, cOpen.id);
      eq(R.heldFor(db, lateEn), 0, 'Ghi danh sau buổi đã điểm danh cùng ngày: heldFor = 0');
      eq(R.studied(db, lateEn), 0, 'Không bị trừ tiền buổi chưa học');
      // 3) confirmSessions deduplicates ids; saveExamScores blocks non-LIVE; saveMaster blocks future dob & bad parentPhone
      const confirmMsg = R.confirmSessions(db, { ...S, branchId: cOpen.branchId }, [sToday.id, sToday.id], 'Đã xác nhận');
      eq(confirmMsg, 'Đã xác nhận 1 ca dạy');
      throws(() => R.saveExamScores(db, teacherFor(db, sToday.id), en.id, { final: '85' }), /đang theo học hoặc đã hoàn thành/);
      throws(() => R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Tương Lai', dob: '2099-01-01', phone: '0912345678', email: '', level: 'A1', status: 'Hoạt động' }), /không được ở tương lai/);
      throws(() => R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Sai PH', dob: '2010-01-01', phone: '0912345678', email: '', level: 'A1', status: 'Hoạt động', parentPhone: 'abc' }), /Điện thoại phụ huynh không hợp lệ/);
      // 4) parseLeadRows accepts 8-digit phone matching saveLead
      const parsed = parseLeadRows([['Họ tên', 'Điện thoại'], ['Khách 8 Số', '38123456']], db);
      eq(parsed.add.length, 1); eq(parsed.errors.length, 0);
      // 5) reminders does not resurrect old Vắng after student already returned and later had excused Nghỉ có phép
      const stR = db.students.find((s) => s.status === 'Hoạt động' && s.id !== lateSt.id && s.id !== ld.studentId);
      const eR = { id: U.id('en'), studentId: stR.id, classId: cOpen.id, fee: 3000000, status: 'Đã xác nhận', createdAt: U.addDays(U.today(), -20) };
      db.enrollments.push(eR);
      const ss3 = R.sessions(db, cOpen.id).slice(0, 3);
      ss3[0].date = U.addDays(U.today(), -5); ss3[0].held = true;
      ss3[1].date = U.addDays(U.today(), -3); ss3[1].held = true;
      ss3[2].date = U.today(); ss3[2].held = true;
      db.attendance.push(
        { id: U.id('at'), sessionId: ss3[0].id, enrollmentId: eR.id, studentId: stR.id, status: 'Vắng' },
        { id: U.id('at'), sessionId: ss3[1].id, enrollmentId: eR.id, studentId: stR.id, status: 'Có mặt' },
        { id: U.id('at'), sessionId: ss3[2].id, enrollmentId: eR.id, studentId: stR.id, status: 'Nghỉ có phép', absenceReason: 'Ốm' },
      );
      eq(R.reminders(db).some((x) => x.type === 'missed' && x.e.id === eR.id), false, 'Không nhắc lại buổi vắng cũ trước khi học viên đi học lại');
    }],
    ['DEEP-AUDIT-2', 'Hủy đăng ký không tính ghi danh/tái đăng ký; đồng bộ discount.value khi chuyển/học lại; chặn học lại cùng lớp, mở lớp với GV nghỉ, chia đợt quá hạn và trùng tên phòng', () => {
      const db = Seed.build(); R.migrate(db);
      const cOpen = db.classes.find((c) => c.status === 'Mở đăng ký');
      const cRun = db.classes.find((c) => c.status === 'Đang học');
      R.finishClass(db, S, cRun.id, 'Hoàn thành test');
      const finEn = db.enrollments.find((e) => e.classId === cRun.id && e.status === 'Hoàn thành');
      // 1) Cancelled enrollment does not count in admissionReport (enrolled or renewed)
      R.saveLead(db, ENR, null, { name: 'Khách Hủy', phone: '0901222333', source: 'TikTokAudit', branchId: cOpen.branchId });
      const ld = db.leads.at(-1);
      R.convertLead(db, ENR, ld.id, { name: 'Khách Hủy', phone: '0901222333', dob: '2000-01-01', level: 'A1' });
      const e1 = R.enroll(db, ENR, ld.studentId, cOpen.id, { leadId: ld.id });
      R.addPayment(db, ACC, e1.id, { amount: e1.fee, method: 'Tiền mặt' });
      const rqCancel1 = R.createRequest(db, ENR, 'cancel', { enrollmentId: e1.id }, 'Đổi ý');
      approve(db, rqCancel1.id, 'OK');
      eq(R.admissionReport(db).sources.find((x) => x.source === 'TikTokAudit').enrolled, 0, 'Hủy đăng ký không tính đã ghi danh');
      const beforeRenew = R.admissionReport(db).renewed;
      const e2 = R.enroll(db, ENR, finEn.studentId, cOpen.id, { renewFrom: finEn.id });
      R.addPayment(db, ACC, e2.id, { amount: e2.fee, method: 'Tiền mặt' });
      const rqCancel2 = R.createRequest(db, ENR, 'cancel', { enrollmentId: e2.id }, 'Hủy học tiếp');
      approve(db, rqCancel2.id, 'OK');
      eq(R.admissionReport(db).renewed, beforeRenew, 'Hủy đăng ký học tiếp không tính tái đăng ký');
      // 1b) Direct renewal (without renewFrom) followed by transfer still counts as renewed
      const e3 = R.enroll(db, ENR, finEn.studentId, cOpen.id);
      e3.createdAt = U.addDays(U.today(), 1);
      R.addPayment(db, ACC, e3.id, { amount: e3.fee, method: 'Tiền mặt' });
      const fc0 = R.by(db, 'courses', cOpen.courseId);
      const cAlt = R.createClass(db, S2, { courseId: fc0.id, branchId: 'br2', termId: cOpen.termId });
      const rmAlt = db.rooms.find((r) => r.branchId === 'br2');
      const tAlt = db.teachers.find((t) => t.id !== cOpen.teacherId && t.status === 'Đang dạy');
      R.setSchedule(db, S2, cAlt.id, { weekdays: [6], start: '09:00', end: '10:30', roomId: rmAlt.id, teacherId: tAlt.id, startDate: R.by(db, 'terms', cOpen.termId).start });
      R.openRegistration(db, S2, cAlt.id);
      const rqTrRen = R.createRequest(db, ENR, 'transfer', { enrollmentId: e3.id, toClassId: cAlt.id }, 'Đổi cơ sở');
      approve(db, rqTrRen.id, 'OK');
      eq(R.admissionReport(db).renewed, beforeRenew + 1, 'Tái đăng ký rồi chuyển lớp vẫn tính tái đăng ký');
      // 2) Transfer fixed-amount discount updates discount.value to match new amount
      const fc = R.by(db, 'courses', cOpen.courseId);
      R.saveMaster(db, OWNER, 'courses', null, { code: 'A1PLUS', name: 'A1 Plus', level: fc.level, fee: fc.fee + 2000000, sessions: fc.sessions, examMax: 100 });
      const tc = db.courses.at(-1);
      const cVip = R.createClass(db, mgrFor(cOpen.branchId), { courseId: tc.id, branchId: cOpen.branchId, termId: cOpen.termId });
      const rm = db.rooms.find((r) => r.branchId === cOpen.branchId);
      const tch = db.teachers.find((t) => t.status === 'Đang dạy');
      R.setSchedule(db, mgrFor(cOpen.branchId), cVip.id, { weekdays: [0], start: '09:00', end: '10:30', roomId: rm.id, teacherId: tch.id, startDate: R.by(db, 'terms', cOpen.termId).start });
      R.openRegistration(db, mgrFor(cOpen.branchId), cVip.id);
      R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Giảm Tiền', dob: '2010-01-01', phone: '0903444555', email: '', level: 'A1', status: 'Hoạt động' });
      const stDisc = db.students.at(-1);
      const eDisc = R.enroll(db, ENR, stDisc.id, cOpen.id);
      R.setDiscount(db, { ...S, branchId: cOpen.branchId }, eDisc.id, { kind: 'amt', value: 500000, reason: 'Ưu đãi' });
      const rqTr = R.createRequest(db, ENR, 'transfer', { enrollmentId: eDisc.id, toClassId: cVip.id }, 'Đổi lớp');
      approve(db, rqTr.id, 'OK');
      const nDisc = db.enrollments.find((x) => x.transferredFrom === eDisc.id);
      eq(nDisc.discount.value, nDisc.discount.amount, 'discount.value khớp discount.amount sau chuyển lớp');
      // 3) R.setPlan blocks expired hold; R.saveMaster blocks duplicate room name in same branch
      R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Quá Hạn', dob: '2010-01-01', phone: '0906111222', email: '', level: 'A1', status: 'Hoạt động' });
      const eExp = R.enroll(db, ENR, db.students.at(-1).id, cOpen.id);
      eExp.createdAt = U.addDays(U.today(), -(CFG.holdDays + 2));
      throws(() => R.setPlan(db, ACC, eExp.id, [{ due: U.addDays(U.today(), 7), amount: eExp.fee }]), /quá hạn giữ chỗ/);
      throws(() => R.saveMaster(db, OWNER, 'rooms', null, { branchId: rm.branchId, name: rm.name, capacity: 20 }), /đã tồn tại trong chi nhánh/);
      // 4) R.confirmOpen blocks retired teacher; R.resume blocks same class
      const tchOpen = R.by(db, 'teachers', cOpen.teacherId);
      while (R.confirmed(db, cOpen.id).length < R.classMin(cOpen)) {
        R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Mở ' + db.students.length, dob: '2010-01-01', phone: '0905' + String(100000 + db.students.length), email: '', level: 'A1', status: 'Hoạt động' });
        const ex = R.enroll(db, ENR, db.students.at(-1).id, cOpen.id);
        R.addPayment(db, ACC, ex.id, { amount: ex.fee, method: 'Tiền mặt' });
      }
      R.by(db, 'teachers', cOpen.teacherId).status = 'Nghỉ';
      throws(() => R.confirmOpen(db, S, cOpen.id), /không còn hoạt động/);
      R.by(db, 'teachers', cOpen.teacherId).status = 'Đang dạy';
      R.confirmOpen(db, S, cOpen.id);
      const eRes = R.confirmed(db, cOpen.id)[0];
      const rqRes = R.createRequest(db, ENR, 'reserve', { enrollmentId: eRes.id }, 'Nghỉ tạm');
      approve(db, rqRes.id, 'OK');
      const rv = db.reservations.find((r) => r.enrollmentId === eRes.id);
      throws(() => R.resume(db, ENR, rv.id, cOpen.id), /chọn một lớp khác lớp đã bảo lưu/);
    }],
    ['CONFIRM-DAY', 'Tính điểm danh, chuyên cần và tiền giữ lại từ lúc xác nhận chỗ', () => withDate('2026-11-30', () => {
      const db = fresh(), c = mkClass(db, { term: db.terms[0], maxStudents: 1,
        s: { startDate: '2026-12-01', weekdays: [2], start: '08:00', end: '09:30' } });
      const initial = R.enroll(db, ENR, 'hv1', c.id);
      R.addPayment(db, ACC, initial.id, { amount: initial.fee, method: 'Tiền mặt' });
      R.confirmOpen(db, S, c.id); R.setClassMax(db, S, c.id, 4);
      const heldLate = R.enroll(db, ENR, 'hv2', c.id), paidLater = R.enroll(db, ENR, 'hv3', c.id), afterRecorded = R.enroll(db, ENR, 'hv4', c.id);
      const [am, pm, moved] = R.sessions(db, c.id);
      R.rescheduleSession(db, S, pm.id, { ...pm, date: am.date, start: '18:00', end: '19:30', reason: 'Đổi lịch' });
      R.rescheduleSession(db, S, moved.id, { ...moved, date: am.date, start: '10:00', end: '11:00', reason: 'Đổi lịch' });
      const pay = (e) => R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      const present = (s) => R.markAttendance(db, TCH, s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      withDate(am.date, () => {
        pay(heldLate);
        eq(R.attendees(db, am.id).some(({ e }) => e.id === heldLate.id), false, 'Buổi sáng đã qua giờ dù chưa nhập điểm danh');
        eq(R.attendees(db, pm.id).some(({ e }) => e.id === heldLate.id), true, 'Được học buổi tối cùng ngày');
        eq(R.attendees(db, moved.id).some(({ e }) => e.id === heldLate.id), false);
        R.rescheduleSession(db, S, moved.id, { ...moved, date: '2026-12-02', reason: 'Dời buổi sáng chưa tổ chức' });
        eq(R.attendees(db, moved.id).some(({ e }) => e.id === heldLate.id), true, 'Ngày dạy mới nằm sau lúc xác nhận');
        present(am); present(pm); pay(afterRecorded);
        eq(R.heldFor(db, afterRecorded), 0, 'Buổi đã ghi điểm danh trước xác nhận cùng ngày');
      });
      withDate('2026-12-02', () => {
        pay(paidLater);
        eq(R.attendees(db, pm.id).some(({ e }) => e.id === paidLater.id), false);
        const score = R.scoreSheet(db, S, c.id).rows.find((row) => row.e.id === paidLater.id);
        eq(score.myHeld, 0); eq(score.rate, null);
        eq(R.studied(db, heldLate), Math.round(heldLate.fee / R.sessions(db, c.id).length));
        const cancel = R.createRequest(db, ENR, 'cancel', { enrollmentId: paidLater.id }, 'Đổi kế hoạch');
        approve(db, cancel.id);
        eq(R.by(db, 'students', paidLater.studentId).balance, paidLater.fee, 'Hoàn đủ tiền vì chưa thuộc buổi đã tổ chức');
      });
    })],
    ['LATE-CONFLICT', 'Bỏ trùng buổi đã dạy, giữ kiểm tra các buổi sắp tới kể cả khi lưu liên cơ sở', () => withDate('2026-12-01', () => {
      const db = fresh(), opt = { term: db.terms[0], maxStudents: 1 };
      const a = mkClass(db, { ...opt, s: { startDate: U.today(), weekdays: [2] } });
      const b = mkClass(db, { ...opt, course: 'co3', branch: 'br2', s: { startDate: U.today(), weekdays: [3], roomId: 'br2r1', teacherId: 'gv3' } });
      const [aFirst] = R.sessions(db, a.id), [bFirst, bFuture] = R.sessions(db, b.id);
      R.rescheduleSession(db, S, bFirst.id, { ...bFirst, date: U.today(), reason: 'Đổi khai giảng' });
      const open = (c, id) => {
        const e = R.enroll(db, ENR, id, c.id);
        R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
        const m = mgrFor(c.branchId);
        R.confirmOpen(db, m, c.id); R.setClassMax(db, m, c.id, 2);
      };
      open(a, 'hv1'); open(b, 'hv2');
      for (const s of [aFirst, bFirst]) {
        R.markAttendance(db, teacherFor(db, s.id), s.id, R.attendees(db, s.id).map(({ e }) => ({ enrollmentId: e.id, status: 'Có mặt' })));
      }
      R.by(db, 'students', 'hv1').branchId = 'br2';
      const enroll = staffAt(db, 'enroll', 'br2');
      withDate('2026-12-02', () => {
        const view = branchView(db, enroll);
        const e = R.enroll(view, enroll, 'hv1', b.id);
        eq(R.by(mergeBranchView(db, view, enroll), 'enrollments', e.id).classId, b.id, 'Cho ghi danh khi chỉ trùng buổi đã dạy');
        const future = R.sessions(db, a.id)[1];
        R.rescheduleSession(db, S, future.id, { ...future, date: bFuture.date, reason: 'Đổi buổi sắp tới' });
        throws(() => mergeBranchView(db, view, enroll), /trùng lịch/, RuleError);
        throws(() => R.enroll(db, ENR, 'hv1', b.id), /trùng lịch/);
      });
    })],
    ['REVERSAL', 'Trả đúng nguồn khi hủy phiếu trừ số dư và phân bổ hoàn tiền về nhiều cơ sở', () => withDate('2026-12-01', () => {
      const db = fresh(), p1 = mkClass(db, { term: db.terms[0], s: { startDate: U.today() } });
      const p2 = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      const next = mkClass(db, { branch: 'br2', s: { roomId: 'br2r2', teacherId: 'gv4' } });
      const oldStudent = R.by(db, 'students', 'hv2');
      delete oldStudent.balance;
      const oldEnrollment = R.enroll(db, ENR, oldStudent.id, next.id);
      throws(() => R.addPayment(db, ACC, oldEnrollment.id, { amount: 50, method: 'Số dư' }), /Số dư của học viên không đủ/);
      for (const [c, amount] of [[p1, 800000], [p2, 700000]]) {
        const e = R.enroll(db, ENR, 'hv1', c.id);
        R.addPayment(db, ACC, e.id, { amount, method: 'Tiền mặt' });
        R.cancelClass(db, mgrFor(c.branchId), c.id);
      }
      const e = R.enroll(db, ENR, 'hv1', next.id);
      const p = R.addPayment(db, ACC, e.id, { amount: 1000000, method: 'Số dư' });
      const split = (row) => row.allocations.map((a) => `${a.branchId}/${a.termId}/${a.amount}`).join(',');
      eq(split(db.ledger.at(-1)), 'br1/tm0/800000,br2/tm1/200000');
      const cashier = staffAt(db, 'accountant', 'br2');
      const view = branchView(db, cashier);
      R.voidPayment(view, cashier, p.id, 'Đổi phương thức thanh toán');
      const restored = mergeBranchView(db, view, cashier);
      eq(split(restored.ledger.at(-1)), 'br1/tm0/800000,br2/tm1/200000');
      throws(() => R.voidPayment(restored, ACC, p.id, 'Thử lại'), /đã bị hủy/);
      R.refundBalance(restored, ACC, 'hv1', { amount: 1500000, method: 'Chuyển khoản' });
      eq(R.by(restored, 'students', 'hv1').balance, 0);
      eq(R.pnl(restored).refunded, 1500000);
      eq(R.pnl(restored, { branchId: 'br1' }).byMonth[0].refunded, 800000);
      eq(R.pnl(restored, { branchId: 'br2' }).refunded, 700000);
      eq(R.report(restored, { termId: p1.termId }).refunded, 800000);
      eq(R.report(restored, { termId: p2.termId }).refunded, 700000);
      eq(R.report(branchView(restored, cashier)).refunded, 700000);
      eq(branchView(restored, cashier).ledger.at(-1).allocations.every((a) => a.branchId === 'br2'), true);
      eq(validateBackup(JSON.parse(JSON.stringify(restored))).ledger.length, restored.ledger.length);
      const old = structuredClone(restored);
      for (const row of old.ledger) {
        delete row.paymentId; delete row.allocations;
        if (row.type === 'Hoàn tiền') row.allocations = [{ termId: p2.termId, amount: -row.amount }];
      }
      const before = JSON.stringify(old);
      eq(R.report(old, { termId: p1.termId }).refunded, 800000, 'Đọc lại đúng nguồn phiếu hoàn cũ');
      eq(R.pnl(old, { branchId: 'br2' }).refunded, 700000);
      eq(R.report(branchView(old, cashier)).refunded, 700000);
      eq(JSON.stringify(old), before, 'Đối chiếu báo cáo giữ nguyên sổ gốc');
    })],
    ['INTAKE-TERM', 'Báo cáo nguồn khách và tỷ lệ ghi danh áp dụng đợt cùng bộ lọc ngày', () => withDate('2026-12-01', () => {
      const db = fresh(), current = mkClass(db, { term: db.terms[0], s: { startDate: U.today() } });
      const following = mkClass(db, { s: { roomId: 'br1r2', teacherId: 'gv3' } });
      for (const [c, studentId, phone, source] of [[current, 'hv1', '0911111101', 'Website'], [following, 'hv2', '0911111102', 'Zalo']]) {
        R.saveLead(db, ENR, null, { name: `Khách ${source}`, phone, source, branchId: 'br1' });
        const l = db.leads.at(-1);
        R.convertLead(db, ENR, l.id, { studentId });
        const e = R.enroll(db, ENR, studentId, c.id, { leadId: l.id });
        R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      }
      const currentSources = R.admissionReport(db, { termId: current.termId }).sources;
      eq(currentSources.find((r) => r.source === 'Website').enrolled, 1);
      eq(currentSources.find((r) => r.source === 'Zalo').enrolled, 0, 'Khách tiếp nhận trong đợt nhưng ghi danh đợt sau');
      const laterSources = R.admissionReport(db, { termId: following.termId }).sources;
      eq(laterSources.map((r) => r.source).join(), 'Zalo');
      eq(laterSources[0].enrolled, 1, 'Ghi danh trước ngày đợt bắt đầu');
      eq(R.admissionReport(db, { termId: following.termId, from: U.addDays(U.today(), 1) }).sources.length, 0);
      eq(R.admissionReport(db).sources.reduce((sum, r) => sum + r.enrolled, 0), 2);
    })],
    ['INTAKE-BRANCH', 'Ghi danh từ danh sách học viên được gắn đúng nguồn ở cơ sở của lớp', () => withDate('2026-12-01', () => {
      const db = fresh();
      const classB = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1' } });
      for (const [branchId, source, phone] of [['br1', 'Google', '0911111101'], ['br2', 'Zalo', '0911111102']]) {
        R.saveLead(db, ENR, null, { name: 'Khách cùng hồ sơ', source, phone, branchId });
        R.convertLead(db, ENR, db.leads.at(-1).id, { studentId: 'hv1' });
      }
      const e = R.enroll(db, ENR, 'hv1', classB.id);
      R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      const all = R.admissionReport(db).sources;
      eq(all.find((r) => r.source === 'Google').enrolled, 0);
      eq(all.find((r) => r.source === 'Zalo').enrolled, 1);
      const manager = { ...S, branchId: 'br2' };
      eq(R.admissionReport(branchView(db, manager)).sources[0].enrolled, 1);
    })],
    ['RECEIPT-SEQ', 'Khôi phục sửa bộ đếm thấp và từ chối số phiếu đã bị trùng', () => {
      const db = fresh(), c = mkClass(db);
      const e = R.enroll(db, ENR, 'hv1', c.id);
      const first = R.addPayment(db, ACC, e.id, { amount: 1000, method: 'Tiền mặt' });
      db.meta.receiptSeq = 0;
      eq(validateBackup(db).meta.receiptSeq, 1);
      db.meta.receiptSeq = 0; // dữ liệu cũ có bộ đếm lệch nhưng đang được mở trực tiếp
      const second = R.addPayment(db, ACC, e.id, { amount: 1000, method: 'Tiền mặt' });
      eq(second.no, 'PT00002');
      second.no = first.no;
      throws(() => validateBackup(db), /số phiếu thu bị trùng/, Error);
    }],
    ['MAKEUP-EXPIRY', 'Đơn học bù quá ngày được thay, buổi đã điểm danh vẫn giữ lịch sử', () => withDate('2026-12-01', () => {
      const db = fresh(), opts = { term: db.terms[0], maxStudents: 1 };
      const a = mkClass(db, { ...opts, s: { startDate: U.today(), weekdays: [2] } });
      const b = mkClass(db, { ...opts, branch: 'br2', s: { startDate: U.today(), weekdays: [3], roomId: 'br2r1', teacherId: 'gv3' } });
      const open = (cls, id) => {
        const e = R.enroll(db, ENR, id, cls.id);
        R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
        R.confirmOpen(db, S, cls.id); return e;
      };
      const e = open(a, 'hv1'), to = open(b, 'hv2');
      const [missed] = R.sessions(db, a.id), [first, second, third] = R.sessions(db, b.id);
      R.markAttendance(db, teacherFor(db, missed.id), missed.id, [{ enrollmentId: e.id, status: 'Vắng' }]);
      const request = (s) => R.createRequest(db, ENR, 'makeup', { enrollmentId: e.id, missedSessionId: missed.id, targetSessionId: s.id }, 'Xin học bù');
      const old = request(first); approve(db, old.id);
      const oldCopy = structuredClone(db);
      withDate('2026-12-03', () => {
        eq(R.syncAuto(oldCopy).repaired, 1);
        eq(R.by(oldCopy, 'requests', old.id).status, 'Đã hủy');
        eq(R.makeupMissed(db, e.id).length, 1, 'Có thể đặt lại trước khi bộ hẹn giờ đồng bộ');
        const next = request(second);
        eq(old.status, 'Đã hủy');
        approve(db, next.id);
      });
      withDate(second.date, () => {
        R.markAttendance(db, teacherFor(db, second.id), second.id, [{ enrollmentId: e.id, status: 'Có mặt' }, { enrollmentId: to.id, status: 'Có mặt' }]);
      });
      withDate(U.addDays(second.date, 1), () => {
        eq(R.makeupMissed(db, e.id).length, 0);
        throws(() => request(third), /đã có yêu cầu/);
      });
    })],
    ['SCHEDULE-NOTICE', 'Đổi buổi đầu cập nhật nội dung nhắc khai giảng và cho gửi lại', () => withDate('2026-12-01', () => {
      const db = fresh(), c = mkClass(db, { term: db.terms[0], s: { startDate: '2026-12-02', weekdays: [3] } });
      const e = R.enroll(db, ENR, 'hv1', c.id);
      const notice = () => R.reminders(db).find((r) => r.type === 'start' && r.e.id === e.id);
      const old = notice();
      R.markReminded(db, ENR, old.key, 'Zalo');
      const first = R.sessions(db, c.id)[0];
      R.rescheduleSession(db, S, first.id, { ...first, start: '16:00', end: '17:30', roomId: 'br1r2', reason: 'Đổi giờ và phòng' });
      const next = notice();
      eq(next.text.includes('16:00–17:30, phòng P102'), true);
      eq(next.key === old.key, false); eq(next.done, null);
    })],
    ['MAKEUP-SCHEDULE', 'Đổi lịch giữ nội dung lịch học bù đã duyệt đúng với buổi đích', () => withDate('2026-12-01', () => {
      const db = fresh(), opts = { term: db.terms[0], maxStudents: 1 };
      const c = mkClass(db, { ...opts, s: { startDate: U.today(), weekdays: [2] } });
      const b = mkClass(db, { ...opts, s: { startDate: U.today(), weekdays: [3], roomId: 'br1r2', teacherId: 'gv3' } });
      fill(db, c, 1); fill(db, b, 1); R.confirmOpen(db, S, c.id); R.confirmOpen(db, S, b.id);
      const [missed] = R.sessions(db, c.id), [target] = R.sessions(db, b.id), learner = R.confirmed(db, c.id)[0];
      R.markAttendance(db, teacherFor(db, missed.id), missed.id, [{ enrollmentId: learner.id, status: 'Vắng' }]);
      const r = R.createRequest(db, ENR, 'makeup', { enrollmentId: learner.id, missedSessionId: missed.id, targetSessionId: target.id }, 'Bù');
      approve(db, r.id);
      const nextDate = U.addDays(target.date, 1);
      R.rescheduleSession(db, S, target.id, { ...target, date: nextDate, start: '16:00', end: '17:30', reason: 'Dời lịch' });
      eq(r.result.includes(U.dmy(nextDate)), true);
      eq(R.makeupResult(db, r).includes('16:00–17:30'), true);
      r.result = 'Kết quả cũ';
      eq(R.syncAuto(db).repaired, 1);
      eq(r.result, R.makeupResult(db, r));
    })],
    ['LEAD-IMPORT', 'Giữ hồ sơ cùng số điện thoại khác tên và báo dòng có ngày không hợp lệ', () => {
      const db = fresh();
      const rows = [['Họ tên', 'Điện thoại', 'Ngày gửi', 'Chi nhánh'],
        ['Nguyễn Văn A', '0900123456', '01/12/2026', 'ABC Cầu Giấy'],
        ['Nguyễn Văn B', '0900123456', '01/12/2026', 'ABC Hà Đông'],
        ['  NGUYỄN   VĂN A', '+84 900 123 456', '01/12/2026', 'ABC Cầu Giấy'],
        ['Nguyễn Văn C', '0900123456', '31/02/2026', 'ABC Hà Đông']];
      const preview = parseLeadRows(rows, db);
      eq(preview.add.length, 2); eq(preview.dup, 1);
      eq(preview.errors[0], 'Dòng 5: ngày gửi không hợp lệ.');
      R.importLeads(db, ENR, preview.add);
      eq(db.leads.length, 2); eq(parseLeadRows(rows, db).dup, 3);
      throws(() => R.importLeads(db, ENR, [{ name: 'Khách lỗi', phone: '0900123456', createdAt: '2026-02-31' }]), /ngày gửi không hợp lệ/);
    }],
    ['LEAD-TIME', 'Lịch hẹn cùng ngày chỉ ghi hoàn thành hoặc vắng khi đã qua giờ kết thúc', () => withDate('2026-12-01', () => {
      const db = fresh(), staff = db.users.find((x) => x.role === 'enroll'), day = U.today();
      R.saveLead(db, staff, null, { name: 'Khách thử', phone: '0900123456', source: 'Website', branchId: 'br1' });
      const id = db.leads[0].id;
      const booking = { date: day, start: '19:00', end: '20:00', type: 'Học thử', ownerId: staff.id };
      R.saveLeadAppointment(db, staff, id, null, booking);
      const ap = db.leads[0].appointments[0].id;
      for (const status of ['Hoàn thành', 'Không đến']) throws(() => R.resolveLeadAppointment(db, staff, id, ap, status), /giờ kết thúc/);
      eq(R.admissionReport(db).sources[0].trials, 0);
      withDate(day, () => R.resolveLeadAppointment(db, staff, id, ap, 'Hoàn thành'), '20:00');
      eq(R.admissionReport(db).sources[0].trials, 1);
      R.saveLeadAppointment(db, staff, id, null, booking);
      R.resolveLeadAppointment(db, staff, id, db.leads[0].appointments.at(-1).id, 'Đã hủy', 'Khách báo hủy trước');
    })],
    ['EXIT-DEBT', 'Hủy và chuyển lớp giữ đúng công nợ buổi đã học, thu và đảo phiếu đúng đăng ký cũ', () => withDate('2026-12-01', () => {
      const db = fresh(); R.by(db, 'courses', 'co2').sessions = 4;
      const c = mkClass(db, { term: db.terms[0], maxStudents: 2, s: { startDate: U.today(), weekdays: [2] } });
      const b = mkClass(db, { branch: 'br2', s: { roomId: 'br2r1', teacherId: 'gv3' } });
      const es = ['hv1', 'hv2'].map((id) => {
        const e = R.enroll(db, ENR, id, c.id);
        R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' });
        return e;
      });
      R.confirmOpen(db, S, c.id);
      withDate('2026-12-15', () => {
        R.sessions(db, c.id).slice(0, 3).forEach((s) => R.markAttendance(db, teacherFor(db, s.id), s.id, es.map((e) => ({ enrollmentId: e.id, status: 'Có mặt' }))));
        const [cancel, transfer] = es.map((e, i) => R.createRequest(db, ENR, i ? 'transfer' : 'cancel',
          { enrollmentId: e.id, ...(i ? { toClassId: b.id } : {}) }, 'Đổi kế hoạch'));
        [cancel, transfer].forEach((r) => approve(db, r.id));
        const [oldCancel, oldTransfer] = es.map((e) => R.by(db, 'enrollments', e.id));
        eq(R.due(db, oldCancel), 900000);
        eq(R.due(db, oldTransfer), 900000);
        eq(R.due(db, db.enrollments.at(-1)), 3600000, 'Lớp đích chỉ tính học phí lớp mới');
        eq(R.report(db, { termId: c.termId }).byBranch.find((x) => x.b.id === 'br1').receivable, 1800000);
        eq(R.reminders(db).filter((r) => r.type === 'fee' && r.text.includes('các buổi đã học')).length, 2);
        const initial = db.payments.find((p) => p.enrollmentId === oldTransfer.id);
        throws(() => R.voidPayment(db, ACC, initial.id, 'Thử hủy phiếu trước khi chốt'), /không thể hủy/);
        const p = R.addPayment(db, ACC, oldTransfer.id, { amount: 900000, method: 'Tiền mặt' });
        eq(p.afterExit, true); eq(R.due(db, oldTransfer), 0);
        eq(R.canVoidPayment(ACC, p, oldTransfer), true);
        R.voidPayment(db, ACC, p.id, 'Nhập nhầm phiếu thu công nợ');
        eq(R.due(db, oldTransfer), 900000);
        eq(validateBackup(structuredClone(db)).enrollments.length, 3);
      }, '21:00');
    })],
    ['EDGE-AUDIT', 'Bảo lưu khi đã đóng ít hơn phí buổi đã học vẫn giữ công nợ và R.seatsNeeded bỏ qua học bù quá hạn trước khi syncAuto', () => withDate('2026-12-01', () => {
      const db = fresh(); R.by(db, 'courses', 'co2').sessions = 4;
      const c = mkClass(db, { term: db.terms[0], maxStudents: 2, s: { startDate: U.today(), weekdays: [2] } });
      const e = R.enroll(db, ENR, 'hv1', c.id);
      const p1 = R.addPayment(db, ACC, e.id, { amount: e.fee / 2, method: 'Tiền mặt' });
      const e2 = R.enroll(db, ENR, 'hv2', c.id);
      R.addPayment(db, ACC, e2.id, { amount: e2.fee, method: 'Tiền mặt' });
      R.confirmOpen(db, S, c.id);
      withDate('2026-12-10', () => {
        R.sessions(db, c.id).slice(0, 2).forEach((s) => R.markAttendance(db, teacherFor(db, s.id), s.id, [{ enrollmentId: e.id, status: 'Có mặt' }, { enrollmentId: e2.id, status: 'Có mặt' }]));
        R.voidPayment(db, ACC, p1.id, 'Chuyển khoản không thành công');
        const studied = R.studied(db, e);
        const rvReq = R.createRequest(db, ENR, 'reserve', { enrollmentId: e.id }, 'Tạm nghỉ');
        approve(db, rvReq.id, 'Duyệt');
        eq(e.status, 'Bảo lưu'); eq(e.settledFee, studied); eq(R.canCollect(e), true); eq(R.due(db, e), studied);
        eq(db.reservations[0].credit, 0);
        const pAfter = R.addPayment(db, ACC, e.id, { amount: studied, method: 'Tiền mặt' });
        eq(pAfter.afterExit, true); eq(R.due(db, e), 0);
        R.voidPayment(db, ACC, pAfter.id, 'Thu nhầm');
        eq(R.due(db, e), studied);
        validateBackup(structuredClone(db));
      });
      // Expired makeup on past unheld session does NOT block R.seatsNeeded / R.enrollCheck before syncAuto
      const b = mkClass(db, { term: db.terms[0], branch: 'br2', maxStudents: 2, s: { startDate: U.today(), weekdays: [3], roomId: 'br2r1', teacherId: 'gv3' } });
      R.by(db, 'rooms', 'br2r1').capacity = 2;
      const eb = R.enroll(db, ENR, 'hv3', b.id);
      R.addPayment(db, ACC, eb.id, { amount: eb.fee, method: 'Tiền mặt' });
      b.status = 'Đang học';
      const missed = R.sessions(db, c.id)[2];
      missed.date = '2026-12-10';
      withDate('2026-12-10', () => {
        R.markAttendance(db, teacherFor(db, missed.id), missed.id, [{ enrollmentId: e2.id, status: 'Vắng' }]);
        const target = R.sessions(db, b.id).find((s) => s.date >= '2026-12-10');
        const mk = R.createRequest(db, ENR, 'makeup', { enrollmentId: e2.id, missedSessionId: missed.id, targetSessionId: target.id }, 'Bù');
        approve(db, mk.id, 'OK');
        withDate(U.addDays(target.date, 1), () => {
          eq(R.seatsNeeded(db, target, 1), 1, 'Không tính chỗ học bù đã quá ngày');
          const stNew = R.saveMaster(db, ENR, 'students', null, { code: '', name: 'HV Mới Vào B', dob: '2005-01-01', phone: '0911777888', email: '', level: 'A1', status: 'Hoạt động' });
          const joined = R.enroll(db, ENR, db.students.at(-1).id, b.id);
          eq(joined.classId, b.id, 'Ghi danh không bị chặn oan bởi đơn học bù quá hạn');
        });
      });
    })],
    ['AUDIT-FIX-2', 'Hủy lớp Đang học trống HV chưa dạy buổi nào; sửa link Todo; chặn đổi thang điểm thi & bảo lưu 0 đồng khi chưa học', () => withDate('2026-12-01', () => {
      const db = fresh(), c = mkClass(db, { term: db.terms[0], maxStudents: 2, s: { startDate: '2026-12-05', weekdays: [6] } });
      const low = R.todo(db, S).find((x) => x.key === 'low');
      eq(low.href, '#/app/classes?view=shortage', 'Link việc cần làm mở đúng danh sách lớp thiếu sĩ số');
      eq(low.items.some((item) => item.href === `#/app/class/${c.id}`), true, 'Từng việc trỏ đúng lớp');
      eq(low.items[0].href, `#/app/class/${c.id}`);
      const e1 = R.enroll(db, ENR, 'hv1', c.id), e2 = R.enroll(db, ENR, 'hv2', c.id);
      const p1 = R.addPayment(db, ACC, e1.id, { amount: e1.fee, method: 'Tiền mặt' });
      R.addPayment(db, ACC, e2.id, { amount: e2.fee, method: 'Tiền mặt' });
      const ready = R.todo(db, S).find((x) => x.key === 'ready');
      eq(ready.href, `#/app/class/${c.id}`);
      R.confirmOpen(db, S, c.id);
      throws(() => R.cancelClass(db, S, c.id), /chưa khai giảng/);
      // Hủy hết phiếu thu khi chưa học buổi nào -> chặn bảo lưu 0 đồng
      R.voidPayment(db, ACC, p1.id, 'Thu nhầm');
      throws(() => R.createRequest(db, ENR, 'reserve', { enrollmentId: e1.id }, 'Tạm nghỉ'), /chưa đóng học phí/);
      // Hủy e1 và bảo lưu e2 -> lớp Đang học còn 0 HV và 0 buổi đã dạy -> hủy lớp giải phóng lịch thành công
      approve(db, R.createRequest(db, ENR, 'cancel', { enrollmentId: e1.id }, 'Hủy').id);
      approve(db, R.createRequest(db, ENR, 'reserve', { enrollmentId: e2.id }, 'Bảo lưu').id);
      R.cancelClass(db, S, c.id);
      eq(R.by(db, 'classes', c.id).status, 'Đã hủy'); eq(R.sessions(db, c.id).length, 0, 'Đã giải phóng toàn bộ lịch phòng & GV');
      // Khóa học mặc định thang 100 đã có điểm 8, 9 -> không cho đổi thang điểm xuống 9/10
      const c2 = mkClass(db, { term: db.terms[0], maxStudents: 1, s: { startDate: '2026-12-02', weekdays: [3], roomId: 'br1r2', teacherId: 'gv2' } });
      const e3 = R.enroll(db, ENR, 'hv3', c2.id);
      R.addPayment(db, ACC, e3.id, { amount: e3.fee, method: 'Tiền mặt' });
      R.confirmOpen(db, S, c2.id);
      R.saveExamScores(db, { ...TCH, teacherId: c2.teacherId }, e3.id, { entry: '8', final: '9' });
      const co = R.by(db, 'courses', c2.courseId);
      throws(() => R.saveMaster(db, OWNER, 'courses', co.id, { ...co, examMax: 9 }), /không thể đổi thang điểm/);
    })],
    ['AUDIT-FIX-3', 'Đổi GV hàng loạt cho lớp đang học, chặn GV nghỉ khi còn buổi quá hạn chưa ĐD, chặn trùng HV & giờ đã qua, xóa cơ sở bỏ qua chi đã hủy & vnWords nghìn tỷ', () => withDate('2026-12-10', () => {
      const db = fresh(), c = mkClass(db, { term: db.terms[0], maxStudents: 1, s: { startDate: '2026-12-01', weekdays: [2, 4] } });
      const e = R.enroll(db, ENR, 'hv1', c.id);
      R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      e.createdAt = '2026-12-01'; e.confirmedAt = '2026-12-01'; e.confirmedTime = '07:00';
      R.confirmOpen(db, S, c.id);
      const ss = R.sessions(db, c.id);
      // Còn buổi quá ngày chưa điểm danh -> chặn GV chuyển sang Nghỉ
      const gv1 = R.by(db, 'teachers', 'gv1');
      throws(() => R.saveMaster(db, OWNER, 'teachers', 'gv1', { ...gv1, status: 'Nghỉ' }), /chưa hoàn tất/);
      // Điểm danh buổi 1 -> không cho đổi buổi 2 lên trước buổi 1 đã tổ chức; không cho đổi về giờ đã qua cùng ngày
      R.markAttendance(db, teacherFor(db, ss[0].id), ss[0].id, [{ enrollmentId: e.id, status: 'Có mặt' }]);
      const todaySess = ss.find((x) => !x.held && x.date >= '2026-12-10');
      throws(() => R.rescheduleSession(db, S, todaySess.id, { ...todaySess, date: '2026-12-10', start: '08:00', end: '09:00', reason: 'Sớm' }), /đã qua/);
      // Đổi GV hàng loạt cho tất cả buổi chưa học sang gv2 -> cập nhật cả c.teacherId & cho phép gv1 nghỉ
      R.reassignTeacher(db, S, c.id, { teacherId: 'gv2', reason: 'GV cũ nghỉ việc' });
      eq(R.by(db, 'classes', c.id).teacherId, 'gv2', 'Cập nhật giáo viên chính của lớp');
      eq(R.sessions(db, c.id).filter((x) => !x.held).every((x) => x.teacherId === 'gv2'), true);
      eq(R.sessions(db, c.id)[0].teacherId, 'gv1', 'Giữ nguyên GV cũ ở buổi đã dạy');
      R.saveMaster(db, OWNER, 'teachers', 'gv1', { ...gv1, status: 'Nghỉ' });
      eq(R.by(db, 'teachers', 'gv1').status, 'Nghỉ');
      // Chặn đặt lịch hẹn vào giờ đã qua trong cùng ngày (12:00)
      R.saveLead(db, ENR, null, { name: 'Khách Hẹn', phone: '0912345678', source: 'FB', branchId: 'br1' });
      const lid = db.leads.at(-1).id;
      throws(() => R.saveLeadAppointment(db, ENR, lid, null, { type: 'Tư vấn', date: '2026-12-10', start: '09:00', end: '09:30', ownerId: ENR.id }), /khung giờ đã qua/);
      // Chặn tạo trùng học viên (cùng tên + SĐT), nhưng cho phép anh/chị em khác tên cùng SĐT
      const st1 = db.students[0];
      throws(() => R.saveMaster(db, ENR, 'students', null, { name: st1.name, dob: '2005-01-01', phone: st1.phone, email: '', level: 'A1', status: 'Hoạt động' }), /đã tồn tại/);
      R.saveMaster(db, ENR, 'students', null, { name: 'Em Trai Cùng Nhà', dob: '2008-01-01', phone: st1.phone, email: '', level: 'A1', status: 'Hoạt động' });
      // Xóa chi nhánh: báo rõ đang vướng mục nào, và bỏ qua khoản chi đã hủy
      R.saveMaster(db, OWNER, 'branches', null, { code: 'DD', name: 'ABC Đống Đa', address: 'HN', phone: '02433330005' });
      const dd = db.branches.find((b) => b.code === 'DD');
      R.addExpense(db, ACC, { date: '2026-12-10', category: 'Khác', amount: 100000, branchId: dd.id, note: 'nhầm' });
      throws(() => R.deleteMaster(db, OWNER, 'branches', dd.id), /Khoản chi/);
      R.deleteExpense(db, ACC, db.expenses.at(-1).id, 'Ghi nhầm cơ sở');
      R.deleteMaster(db, OWNER, 'branches', dd.id);
      eq(db.branches.some((b) => b.code === 'DD'), false, 'Xóa được cơ sở khi khoản chi liên quan đã hủy');
      // Đọc tiền từ 1 nghìn tỷ trở lên
      eq(vnWords(1000000000000), 'Một nghìn tỷ đồng');
      eq(vnWords(2500000000000), 'Hai nghìn năm trăm tỷ đồng');
      // Chặn trùng tên chi nhánh, chặn xóa học viên còn số dư (kể cả không có ledger), chặn tạo TK cho GV đã nghỉ
      throws(() => R.saveMaster(db, OWNER, 'branches', null, { code: 'CG2', name: 'ABC Cầu Giấy', address: 'HN', phone: '02433339999' }), /đã tồn tại/);
      const stBal = db.students.find((x) => x.id === 'hv19');
      stBal.balance = 500000;
      throws(() => R.deleteMaster(db, ENR, 'students', stBal.id), /số dư học phí/);
      throws(() => R.saveUser(db, OWNER, null, { name: 'GV1 mới', username: 'gv1new', password: 'password123', role: 'teacher', teacherId: 'gv1' }), /giáo viên đang dạy/);
    }, '12:00')],
    ['AUDIT-FIX-4', 'Chặn trùng HV liên cơ sở khi sửa/thừa dấu cách, chặn đổi GV rỗng, giờ học bù/đổi buổi đã bắt đầu, validateBackup khoản chi & +84 khi nhập Excel', () => withDate('2026-12-10', () => {
      const db = fresh();
      // 1. R.refresh dùng U.today() nhất quán
      const c = mkClass(db, { term: db.terms[0], s: { startDate: '2026-12-10', weekdays: [4] } });
      const e = R.enroll(db, ENR, 'hv1', c.id);
      R.addPayment(db, ACC, e.id, { amount: e.fee, method: 'Tiền mặt' });
      eq(e.confirmedAt, '2026-12-10', 'R.refresh ghi confirmedAt theo U.today()');
      // 2. Chặn đổi GV hàng loạt khi không thay đổi gì và chặn đổi buổi sang khung giờ đã bắt đầu hôm nay (15:00)
      fill(db, c, 9, true, 1);
      R.confirmOpen(db, S, c.id);
      throws(() => R.reassignTeacher(db, S, c.id, { teacherId: c.teacherId, assistantId: c.assistantId || '', reason: 'Không đổi gì' }), /không thay đổi/);
      const s1 = R.sessions(db, c.id)[1];
      throws(() => R.rescheduleSession(db, S, s1.id, { date: '2026-12-10', start: '14:00', end: '16:00', roomId: s1.roomId, teacherId: s1.teacherId, reason: 'Đổi vào giờ đã qua' }), /khung giờ đã qua/);
      // 3. Chặn xin học bù vào buổi cùng ngày đã bắt đầu (15:00 > 08:00)
      const c2 = mkClass(db, { branch: 'br2', term: db.terms[0], s: { startDate: '2026-12-10', weekdays: [4], start: '08:00', end: '10:00', roomId: 'br2r1', teacherId: 'gv3' } });
      fill(db, c2, 10, true, 10);
      R.confirmOpen(db, S, c2.id);
      const s0 = R.sessions(db, c.id)[0];
      R.markAttendance(db, teacherFor(db, s0.id), s0.id, [{ enrollmentId: e.id, status: 'Vắng' }]);
      const targetTodayPast = R.sessions(db, c2.id)[0];
      throws(() => R.V.makeup(db, { enrollmentId: e.id, missedSessionId: s0.id, targetSessionId: targetTodayPast.id }), /tương lai/);
      // 4. Chặn ghi danh tạo/sửa trùng học viên liên cơ sở (kể cả gõ thừa dấu cách)
      R.saveMaster(db, ENR, 'students', null, { name: 'Trần Văn Trùng', dob: '2001-02-03', phone: '0911222333', level: 'A1', status: 'Hoạt động', branchId: 'br2' });
      const enroll = staffAt(db, 'enroll', 'br1');
      const vSpace = branchView(db, enroll);
      R.saveMaster(vSpace, enroll, 'students', null, { name: 'Trần  Văn Trùng', dob: '2001-02-03', phone: '0911222333', level: 'A1', status: 'Hoạt động' });
      throws(() => mergeBranchView(db, vSpace, enroll), /cơ sở khác/);
      const vCreate = branchView(db, enroll);
      R.saveMaster(vCreate, enroll, 'students', null, { name: 'Tạm Thời', dob: '2001-02-03', phone: '0911222444', level: 'A1', status: 'Hoạt động' });
      const dbWithTmp = mergeBranchView(db, vCreate, enroll);
      const tmpId = dbWithTmp.students.at(-1).id;
      const vEdit = branchView(dbWithTmp, enroll);
      R.saveMaster(vEdit, enroll, 'students', tmpId, { name: 'Trần Văn Trùng', dob: '2001-02-03', phone: '0911222333', level: 'A1', status: 'Hoạt động' });
      throws(() => mergeBranchView(dbWithTmp, vEdit, enroll), /cơ sở khác/);
      // 5. Cảnh báo trùng SĐT khi nhập Excel dùng đầu +84
      const plan = R.studentImportPlan(db, [['Họ tên', 'Ngày sinh', 'Điện thoại'], ['Em Học Viên', '2006-01-01', '+84' + db.students[0].phone.slice(1)]]);
      eq(plan[0].state, 'warn', 'Nhận diện trùng SĐT dạng +84 khi nhập Excel');
      // 6. validateBackup chặn khoản chi sai số tiền/ngày/chi nhánh
      const badExp = structuredClone(db);
      badExp.expenses = [{ id: 'ex_bad', date: '2026-12-10', category: 'Khác', amount: -50000, branchId: 'br1', note: 'x' }];
      throws(() => validateBackup(badExp), /khoản chi/, Error);
      const badBrExp = structuredClone(db);
      badBrExp.expenses = [{ id: 'ex_bad2', date: '2026-12-10', category: 'Khác', amount: 50000, branchId: 'br_khong_co', note: 'x' }];
      throws(() => validateBackup(badBrExp), /Khoản chi.*branches/, Error);
    }, '15:00')],
    ['OPS-DEBT', 'Đối chiếu công nợ, phân nhóm mở tuyển và ngừng đánh dấu nhắc khi chờ duyệt hủy', () => {
      const db = Seed.build(), cls = db.classes.find((c) => c.status === 'Đang học');
      const debt = R.receivables(db).find((row) => row.cls.id === cls.id && row.e.status === 'Đã xác nhận');
      eq(R.receivables(db).reduce((sum, row) => sum + row.due, 0), R.report(db).byBranch.reduce((sum, row) => sum + row.receivable, 0));
      eq(R.todo(db, ACC).find((item) => item.key === 'debt').count, R.receivables(db).filter((row) => !row.recruiting).length);
      const order = R.createRequest(db, ENR, 'cancel', { enrollmentId: debt.e.id }, 'Xin hủy');
      eq(listRequests(db, { query: order.id })[0].request.id, order.id);
      throws(() => R.markReminded(db, ACC, 'debt:' + debt.e.id, 'Zalo'), /chờ duyệt hủy/);
      reject(db, order.id, 'Tiếp tục học');
      eq(R.markReminded(db, ACC, 'debt:' + debt.e.id, 'Zalo'), 'Đã đánh dấu đã nhắc');
      eq(matchesStudent(db.students[0], db.students[0].parentPhone), true);
    }],
    ['OPS-PLACEMENT-ARCHIVE', 'Nguyện vọng cũ giữ trong sao lưu, không cấp quyền xem hồ sơ hoặc chặn xóa danh mục', () => {
      const db = Seed.build(), u = db.users[0];
      const student = { id: 'hv-old-placement', branchId: 'br1', code: 'HVTEST', name: 'Học viên thử', status: 'Hoạt động', balance: 0 };
      db.students.push(student);
      db.placements = [{ id: 'xp-old', studentId: student.id, branchId: 'br2', courseId: db.courses[0].id,
        termId: db.terms[0].id, ownerId: u.id, days: [], createdAt: U.today() }];
      const scoped = { ...S, branchId: 'br2' };
      eq(branchView(db, scoped).students.some((s) => s.id === student.id), false);
      eq(R.usedBy(db, 'students', student.id).length, 0);
      R.deleteMaster(db, ENR, 'students', student.id);
      eq(validateBackup(db).placements[0].studentId, student.id);
    }],
    ['OPS-BACKUP-VALIDATION', 'Từ chối ngày không có thật, giờ lỗi và trạng thái lớp hoặc đăng ký không hợp lệ', () => {
      const db = Seed.build();
      const badDate = structuredClone(db);
      badDate.sessions[0].date = '2026-02-30';
      throws(() => validateBackup(badDate), /lịch buổi học/, Error);
      const badTime = structuredClone(db);
      badTime.sessions[0].end = '24:01';
      throws(() => validateBackup(badTime), /lịch buổi học/, Error);
      const badClass = structuredClone(db);
      badClass.classes[0].status = 'Đang chờ';
      throws(() => validateBackup(badClass), /trạng thái lớp học/, Error);
      const badEnrollment = structuredClone(db);
      badEnrollment.enrollments[0].status = 'Chưa rõ';
      throws(() => validateBackup(badEnrollment), /trạng thái đăng ký học/, Error);
      eq(validateBackup(db), db);
    }],
    ['OPS-AUDIT-PRIVACY', 'Nhật ký cơ sở ẩn số dư và phân bổ, thu phí không thuộc nhóm ghi danh', () => {
      const db = Seed.build(), e = db.enrollments.find((row) => row.status === 'Chờ đóng phí');
      const before = structuredClone(db);
      const p = R.addPayment(db, ACC, e.id, { amount: Math.ceil(e.fee * CFG.minPaidPct), method: 'Chuyển khoản' });
      eq(e.status, 'Đã xác nhận');
      const entry = normalizeAudit(recordAudit(db, before, ACC, 'Thu phí ' + p.no));
      eq(entry.types.includes('payment'), true);
      eq(entry.types.includes('enroll'), false);
      const old = normalizeAudit({ ...entry, categoryVersion: undefined, types: ['enroll', 'payment'] });
      eq(old.types.includes('enroll'), false);
      const details = [{ col:'students', fields:{ balance:['500000', '3200000'], status:['Hoạt động', 'Ngừng'] } },
        { col:'ledger', fields:{ balanceAfter:[null,'3200000'], allocations:[null,'[]'], amount:[null,'2700000'] } }];
      const visible = restrictAuditDetails(details, S);
      eq(visible[0].fields.balance, undefined);
      eq(visible[1].fields.balanceAfter, undefined);
      eq(visible[1].fields.allocations, undefined);
      eq(visible[1].fields.amount[1], '2700000');
      eq(restrictAuditDetails(details, OWNER), details);
    }],
    ['AUDIT-FIX-5', 'Chặn tài khoản GV đã nghỉ đăng nhập/sửa điểm, sửa link Todo vắng cho GV và bảo lưu sắp hết hạn', () => withDate('2026-12-15', () => {
      const db = Seed.build();
      const c1 = db.classes.find((c) => c.status === 'Đang học' && c.teacherId === 'gv1');
      const held = R.sessions(db, c1.id).filter((s) => s.held);
      const e0 = R.confirmed(db, c1.id)[0];
      // Đánh vắng 3 buổi liên tiếp gần nhất để kích hoạt mục Todo 'abs'
      for (const s of held.slice(-3)) {
        const a = db.attendance.find((x) => x.sessionId === s.id && x.enrollmentId === e0.id && !x.makeupReq);
        if (a) a.status = 'Vắng';
      }
      const tchUser = db.users.find((u) => u.username === 'gv1');
      const absTch = R.todo(db, tchUser).find((t) => t.key === 'abs');
      const absMgr = R.todo(db, S).find((t) => t.key === 'abs');
      eq(absTch?.href, '#/app/scores', 'Todo vắng nhiều của GV dẫn sang Bảng điểm');
      eq(absMgr?.href, '#/app/students', 'Todo vắng nhiều của QL dẫn sang Học viên');
      // Bảo lưu sắp hết hạn trỏ về #/app/requests (nơi có nút Học lại)
      db.reservations.push({ id: 'rv_soon', studentId: e0.studentId, enrollmentId: e0.id, credit: 1000000, createdAt: U.today(), expires: U.addDays(U.today(), 5), status: 'Đang bảo lưu' });
      eq(R.todo(db, S).find((t) => t.key === 'rv')?.href, '#/app/requests');
      // Chuyển GV1 sang Nghỉ -> vô hiệu hóa tài khoản, chặn xem/sửa điểm & nhận xét
      eq(R.isActiveAccount(db, tchUser), true);
      R.reassignTeacher(db, S, c1.id, { teacherId: 'gv5', reason: 'GV1 nghỉ' });
      const gv1 = R.by(db, 'teachers', 'gv1');
      R.saveMaster(db, OWNER, 'teachers', 'gv1', { ...gv1, status: 'Nghỉ' });
      eq(R.isActiveAccount(db, tchUser), false, 'Tài khoản GV đã nghỉ bị khóa');
      eq(R.scoreClasses(db, tchUser).length, 0, 'GV đã nghỉ không còn quyền xem bảng điểm');
      throws(() => R.saveRemark(db, tchUser, e0.id, 'test'), /ngừng hoạt động/);
      throws(() => R.saveExamScores(db, tchUser, e0.id, { final: 80 }), /ngừng hoạt động/);
      throws(() => R.markAttendance(db, tchUser, held[0].id, [{ enrollmentId: e0.id, status: 'Có mặt' }]), /ngừng hoạt động/);
    })],
    ['QR-SEPAY', 'R.addBankTransfer xử lý chuyển khoản QR đúng, thiếu, thừa vào số dư, quá hạn giữ chỗ và chống trùng bankTxnId', () => {
      const db = Seed.build();
      const e0 = db.enrollments.find((e) => e.status === 'Chờ đóng phí' && R.due(db, e) > 0);
      const eid = e0.id, sid = e0.studentId;
      const due0 = R.due(db, e0);
      const bal0 = R.by(db, 'students', sid).balance || 0;
      // 1) Chuyển thiếu (< 50%): ghi nhận đúng phần thực nhận, giữ Chờ đóng phí
      const partial = Math.round(due0 * 0.25);
      const r1 = R.addBankTransfer(db, ACC, eid, { amount: partial, orderCode: 'ABC111111', bankTxnId: 'TXN_001', referenceCode: 'FT001' });
      eq(r1.applied, partial, 'Ghi nhận đúng số tiền chuyển thiếu');
      eq(r1.excess, 0);
      eq(R.by(db, 'enrollments', eid).status, 'Chờ đóng phí', 'Chưa đạt 50% vẫn Chờ đóng phí');
      // 2) Chống ghi trùng bankTxnId
      throws(() => R.addBankTransfer(db, ACC, eid, { amount: partial, orderCode: 'ABC111111', bankTxnId: 'TXN_001' }), /đã được ghi nhận/);
      // 3) Chuyển thừa (+200.000đ so với công nợ còn lại): chốt đủ học phí, xác nhận chỗ và cộng phần dư vào Số dư
      const rem = R.due(db, R.by(db, 'enrollments', eid));
      const r2 = R.addBankTransfer(db, ACC, eid, { amount: rem + 200000, orderCode: 'ABC222222', bankTxnId: 'TXN_002', referenceCode: 'FT002' });
      eq(r2.applied, rem, 'Áp dụng tối đa bằng công nợ còn lại');
      eq(r2.excess, 200000, 'Phần dư 200.000đ');
      eq(R.by(db, 'enrollments', eid).status, 'Đã xác nhận', 'Đóng đủ chuyển sang Đã xác nhận');
      eq(R.due(db, R.by(db, 'enrollments', eid)), 0, 'Hết công nợ');
      eq(R.by(db, 'students', sid).balance, bal0 + 200000, 'Phần dư cộng đúng vào số dư học viên');
      // 4) Chuyển khoản khi đăng ký đã hết công nợ -> không làm mất tiền khách, cộng toàn bộ vào Số dư và chống trùng bankTxnId
      const r3 = R.addBankTransfer(db, ACC, eid, { amount: 50000, orderCode: 'ABC333333', bankTxnId: 'TXN_003' });
      eq(r3.toBalanceOnly, true);
      eq(R.by(db, 'students', sid).balance, bal0 + 250000, 'Cộng an toàn vào số dư khi hết công nợ');
      throws(() => R.addBankTransfer(db, ACC, eid, { amount: 50000, orderCode: 'ABC333333', bankTxnId: 'TXN_003' }), /đã được ghi nhận/);
    }],
    ['BRANCH-ENROLL', 'Ghi danh từng cơ sở (ghidanhcoso1..4) cô lập hoàn toàn học viên, lớp, khách tư vấn và không lẫn nhau', () => {
      const db = Seed.build();
      eq(R.prepareDefaultBranchEnroll(db), true, 'Tạo đủ 4 tài khoản ghi danh cơ sở và gỡ ghidanh toàn hệ thống');
      eq(R.prepareDefaultBranchEnroll(db), false, 'Không tạo lặp ở lần gọi sau');
      eq(db.users.some((u) => u.username === 'ghidanh'), false, 'Đã xóa tài khoản ghidanh toàn hệ thống');
      const e1 = db.users.find((u) => u.username === 'ghidanhcoso1');
      const e2 = db.users.find((u) => u.username === 'ghidanhcoso2');
      const e3 = db.users.find((u) => u.username === 'ghidanhcoso3');
      const e4 = db.users.find((u) => u.username === 'ghidanhcoso4');
      eq(Boolean(e1 && e2 && e3 && e4), true, 'Đủ 4 tài khoản ghidanhcoso1..4');
      eq(e1.branchId, 'br1'); eq(e2.branchId, 'br2'); eq(e3.branchId, 'br3'); eq(e4.branchId, 'br4');
      eq(db.leads.find((l) => l.branchId === 'br1')?.ownerId, e1.id, 'Lead Cầu Giấy tự chuyển về ghidanhcoso1');
      eq(db.leads.find((l) => l.branchId === 'br2')?.ownerId, e2.id, 'Lead Hà Đông tự chuyển về ghidanhcoso2');

      // 1) Cô lập view: cơ sở 1 chỉ thấy lớp & khách tư vấn của br1; cơ sở 2 chỉ thấy của br2
      const v1 = branchView(db, e1), v2 = branchView(db, e2);
      eq(v1.classes.length > 0 && v1.classes.every((c) => c.branchId === 'br1'), true, 'Ghi danh CS1 chỉ thấy lớp Cầu Giấy');
      eq(v2.classes.length > 0 && v2.classes.every((c) => c.branchId === 'br2'), true, 'Ghi danh CS2 chỉ thấy lớp Hà Đông');
      eq(v1.students.some((s) => !s.sharedAcrossBranches), true, 'Cầu Giấy có học viên riêng không lẫn cơ sở khác');
      eq(v2.students.some((s) => !s.sharedAcrossBranches), true, 'Hà Đông có học viên riêng không lẫn cơ sở khác');
      eq(v1.leads.every((l) => l.branchId === 'br1'), true, 'Ghi danh CS1 chỉ thấy khách tư vấn Cầu Giấy');
      eq(v2.leads.every((l) => l.branchId === 'br2'), true, 'Ghi danh CS2 chỉ thấy khách tư vấn Hà Đông');
      eq(R.leadStaff(v1, 'br1').some((u) => u.id === e2.id), false, 'Dropdown nhân viên CS1 không lẫn ghi danh CS2');

      // 2) Ghi danh CS1 tạo học viên mới + khách tư vấn mới -> tự gắn br1 và CS2 không nhìn thấy
      R.saveMaster(v1, e1, 'students', null, { name: 'Học viên riêng CS1', dob: '2003-05-10', phone: '0988777661', level: 'A1', status: 'Hoạt động' });
      R.saveLead(v1, e1, null, { name: 'Khách riêng CS1', phone: '0988777662', source: 'Tại quầy', branchId: 'br1', ownerId: e1.id });
      const dbAfter = mergeBranchView(db, v1, e1);
      const stNew = dbAfter.students.find((s) => s.phone === '0988777661');
      eq(stNew.branchId, 'br1', 'Học viên mới tự động gắn cơ sở br1');
      const v2After = branchView(dbAfter, e2);
      eq(v2After.students.some((s) => s.id === stNew.id), false, 'Ghi danh CS2 không thấy học viên của CS1');
      eq(v2After.leads.some((l) => l.phone === '0988777662'), false, 'Ghi danh CS2 không thấy khách tư vấn của CS1');

      // 3) Chặn ghi danh CS1 tạo/đẩy khách tư vấn hoặc tạo yêu cầu học vụ chéo cơ sở
      throws(() => R.saveLead(branchView(dbAfter, e1), e1, null, { name: 'Lẫn CS', phone: '0988777663', source: 'Facebook', branchId: 'br2' }), /cơ sở|chi nhánh/i);
      const enBr1 = dbAfter.enrollments.find((e) => dbAfter.classes.find((c) => c.id === e.classId)?.branchId === 'br1');
      throws(() => R.createRequest(dbAfter, e2, 'cancel', { enrollmentId: enBr1.id }, 'chéo cơ sở'), /ngoài phạm vi cơ sở/);
    }],
  ];

  function run() {
    return cases.map(([ref, name, fn]) => {
      try { fn(); return { ref, name, ok: true }; } catch (e) { return { ref, name, ok: false, err: e.message }; }
    });
  }
  return { run, cases };
})();
export { Tests };
