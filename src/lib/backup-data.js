import { isOwner, isLegacyManager } from './access.js';
import { R, U } from './rules.js';

const tables = ['users', 'branches', 'rooms', 'courses', 'terms', 'teachers', 'students', 'classes', 'sessions', 'enrollments', 'payments', 'attendance', 'requests', 'reservations', 'leads'];
const optionalTables = ['ledger', 'audit', 'expenses', 'remindLog', 'assistants', 'placements'];
const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && !!v.trim();
const rows = (v) => Array.isArray(v) && v.every(object);
const day = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && U.iso(U.parse(v)) === v;
const time = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const optionalDay = (v) => v === undefined || v === null || v === '' || day(v);
const money = (v) => Number.isSafeInteger(v) && v >= 0;

// Kiểm tra cấu trúc khi đọc dữ liệu đã lưu để vẫn mở được bản cũ cần chỉnh sửa.
export const hasDbTables = (db) => object(db) && object(db.meta) && tables.every((key) => rows(db[key]));

export function validateBackup(db) {
  const invalid = (reason) => { throw new Error(`Bản sao lưu không hợp lệ. ${reason}`); };
  if (!hasDbTables(db) || optionalTables.some((key) => db[key] !== undefined && !rows(db[key]))) invalid('Thiếu bảng dữ liệu hoặc có bảng sai định dạng.');
  if (!money(db.meta.receiptSeq) || (db.meta.rev !== undefined && !money(db.meta.rev))) invalid('Thông tin phiên bản hoặc số thứ tự phiếu thu bị lỗi.');
  const index = {};
  for (const key of [...tables, ...optionalTables]) {
    const field = key === 'remindLog' ? 'key' : 'id';
    index[key] = new Map();
    for (const row of db[key] || []) {
      if (!text(row[field]) || index[key].has(row[field])) invalid(`Thiếu mã hoặc trùng mã trong bảng ${key}.`);
      index[key].set(row[field], row);
    }
  }
  const find = (key, id, from) => index[key].get(id) || invalid(`${from} tham chiếu đến dữ liệu không tồn tại trong bảng ${key}.`);
  const optional = (key, id, from) => id ? find(key, id, from) : undefined;
  const check = (ok, from) => { if (!ok) invalid(`Thông tin ${from} bị lỗi.`); };
  const usernames = new Set();
  for (const u of db.users) {
    check(text(u.username) && text(u.name) && ['manager', 'enroll', 'accountant', 'teacher', 'owner'].includes(u.role)
      && (u.pendingSetup === true || text(u.password)), 'tài khoản');
    const username = u.username.trim().toLowerCase();
    check(!usernames.has(username), 'tên đăng nhập bị trùng');
    usernames.add(username);
    optional('branches', u.branchId, 'Tài khoản');
    optional('teachers', u.teacherId, 'Tài khoản');
  }
  check(db.users.some((u) => (isOwner(u) || isLegacyManager(u)) && !u.pendingSetup), 'tài khoản Chủ trung tâm');
  for (const room of db.rooms) {
    find('branches', room.branchId, 'Phòng học');
    check(Number.isInteger(room.capacity) && room.capacity > 0, 'sức chứa phòng');
  }
  for (const co of db.courses) {
    check(text(co.name) && money(co.fee) && co.fee > 0 && Number.isInteger(co.sessions) && co.sessions >= 1, 'khóa học');
  }
  for (const t of db.terms) {
    check(text(t.name) && day(t.start) && day(t.end) && t.start < t.end, 'đợt đào tạo');
  }
  for (const a of db.assistants || []) {
    check(text(a.name), 'trợ giảng');
  }
  for (const c of db.classes) {
    find('branches', c.branchId, 'Lớp học');
    find('courses', c.courseId, 'Lớp học');
    find('terms', c.termId, 'Lớp học');
    const room = optional('rooms', c.roomId, 'Lớp học');
    optional('teachers', c.teacherId, 'Lớp học');
    optional('assistants', c.assistantId, 'Lớp học');
    check(!room || room.branchId === c.branchId, 'cơ sở của phòng học');
    check(['Nháp', 'Mở đăng ký', 'Đang học', 'Kết thúc', 'Đã hủy'].includes(c.status), 'trạng thái lớp học');
    check([c.startDate, c.endDate, c.finishedAt].every(optionalDay) && (!c.startDate || !c.endDate || c.startDate <= c.endDate), 'ngày của lớp học');
  }
  for (const s of db.sessions) {
    const c = find('classes', s.classId, 'Buổi học');
    const room = find('rooms', s.roomId, 'Buổi học');
    find('teachers', s.teacherId, 'Buổi học');
    optional('assistants', s.assistantId, 'Buổi học');
    check(room.branchId === c.branchId && day(s.date) && time(s.start) && time(s.end) && s.start < s.end, 'lịch buổi học');
  }
  for (const st of db.students) {
    optional('branches', st.branchId, 'Học viên');
    check(text(st.name) && (st.balance == null || money(st.balance)), 'hồ sơ học viên');
  }
  for (const e of db.enrollments) {
    find('classes', e.classId, 'Đăng ký học');
    find('students', e.studentId, 'Đăng ký học');
    check(money(e.fee) && (e.plan == null || rows(e.plan)), 'học phí đăng ký');
    check([...R.LIVE, 'Bảo lưu', 'Đã chuyển lớp', 'Đã hủy'].includes(e.status), 'trạng thái đăng ký học');
    check([e.createdAt, e.confirmedAt].every(optionalDay), 'ngày đăng ký hoặc ngày xác nhận');
    if (e.plan?.length) {
      const validPlan = e.plan.every((part, i) => day(part.due) && money(part.amount) && part.amount > 0
        && (!i || e.plan[i - 1].due <= part.due));
      check(validPlan && e.plan.reduce((sum, row) => sum + row.amount, 0) === e.fee, 'kế hoạch chia đợt học phí');
    }
    if (e.settledFee !== undefined) check(R.hasExitSettlement(e) && e.settledFee <= e.fee, 'học phí đã chốt');
  }
  const receiptNumbers = new Set();
  for (const p of db.payments) {
    const e = find('enrollments', p.enrollmentId, 'Phiếu thu');
    check(e.studentId === p.studentId && money(p.amount) && day(p.date) && text(p.no), 'phiếu thu');
    const number = p.no.trim().toUpperCase();
    check(!receiptNumbers.has(number), 'số phiếu thu bị trùng');
    receiptNumbers.add(number);
    if (p.afterExit === true) check(R.hasExitSettlement(e), 'phiếu thu công nợ lớp cũ');
  }
  for (const item of db.placements || []) {
    // Nguyện vọng cũ chỉ là lịch sử, học viên và danh mục liên quan có thể đã bị xóa hợp lệ.
    check([item.studentId, item.branchId, item.courseId, item.termId].every(text) && day(item.createdAt)
      && Array.isArray(item.days) && item.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6), 'nguyện vọng xếp lớp cũ');
  }
  for (const r of db.requests) {
    check(object(r.data) && ['reserve', 'transfer', 'cancel', 'makeup'].includes(r.type), 'yêu cầu học vụ');
    check(['Chờ duyệt', 'Đã duyệt', 'Từ chối', 'Đã hủy'].includes(r.status) && [r.createdAt, r.decidedAt].every(optionalDay), 'trạng thái hoặc ngày của yêu cầu học vụ');
    const e = find('enrollments', r.data.enrollmentId, 'Yêu cầu học vụ');
    check(e.studentId === r.studentId, 'học viên trong yêu cầu');
    if (r.type === 'transfer' && r.status === 'Chờ duyệt') find('classes', r.data.toClassId, 'Yêu cầu chuyển lớp');
    if (r.type === 'makeup' && ['Chờ duyệt', 'Đã duyệt'].includes(r.status)) {
      const missed = find('sessions', r.data.missedSessionId, 'Buổi vắng');
      find('sessions', r.data.targetSessionId, 'Buổi học bù');
      check(missed.classId === e.classId, 'lớp của buổi vắng');
    }
  }
  for (const a of db.attendance) {
    const e = find('enrollments', a.enrollmentId, 'Điểm danh'), s = find('sessions', a.sessionId, 'Điểm danh');
    const r = optional('requests', a.makeupReq, 'Điểm danh học bù');
    const matchesClass = r ? r.type === 'makeup' && r.data.enrollmentId === e.id && r.data.targetSessionId === s.id : e.classId === s.classId;
    check(e.studentId === a.studentId && matchesClass, 'liên kết điểm danh');
    check(R.ATTENDANCE.includes(a.status), 'trạng thái điểm danh');
  }
  for (const v of db.reservations) {
    const e = find('enrollments', v.enrollmentId, 'Phiếu bảo lưu');
    check(e.studentId === v.studentId && money(v.credit) && day(v.expires) && optionalDay(v.createdAt)
      && ['Đang bảo lưu', 'Đã học lại', 'Hết hạn'].includes(v.status), 'phiếu bảo lưu');
  }
  for (const l of db.leads) {
    optional('students', l.studentId, 'Hồ sơ tư vấn');
    optional('branches', l.branchId, 'Hồ sơ tư vấn');
    optional('courses', l.courseId, 'Hồ sơ tư vấn');
    check((l.appointments == null || rows(l.appointments)) && (l.contacts == null || rows(l.contacts)), 'lịch hẹn hoặc lịch sử tư vấn');
  }
  for (const row of db.ledger || []) {
    find('students', row.studentId, 'Sổ số dư');
    optional('branches', row.branchId, 'Sổ số dư');
    check(Number.isSafeInteger(row.amount) && day(row.date), 'giao dịch số dư');
    const balancePaymentTypes = ['Trừ số dư học phí', 'Hoàn lại do hủy phiếu thu'];
    if (row.paymentId) {
      const p = find('payments', row.paymentId, 'Giao dịch số dư');
      check(balancePaymentTypes.includes(row.type) && p.type === 'Trừ số dư' && p.studentId === row.studentId
        && p.enrollmentId === row.ref && p.amount === Math.abs(row.amount), 'liên kết phiếu trừ số dư');
    }
    if (row.allocations !== undefined) {
      check((row.type === 'Hoàn tiền' || balancePaymentTypes.includes(row.type)) && rows(row.allocations) && row.allocations.every((a) => money(a.amount))
        && row.allocations.reduce((sum, a) => sum + a.amount, 0) === Math.abs(row.amount), 'phân bổ số dư');
      for (const a of row.allocations) {
        optional('terms', a.termId, 'Phân bổ số dư');
        optional('branches', a.branchId, 'Phân bổ số dư');
      }
    }
  }
  for (const x of db.expenses || []) {
    check(day(x.date) && money(x.amount) && x.amount > 0 && R.EXPENSE_CATS.includes(x.category), 'khoản chi');
    if (!x.voided) optional('branches', x.branchId, 'Khoản chi');
  }
  db.meta.receiptSeq = R.receiptSequence(db);
  return db;
}
