import { excelDate } from './xlsx.js';
import { BRANCH_ROLES, branchOfManager, branchOfUser, isOwner, isLegacyManager, leadBranch } from './access.js';
import { balanceHistory, refundLedger } from './balance.js';
/* =====================================================================
 * rules.js – Lớp nghiệp vụ (service layer) của Trung tâm Anh ngữ ABC.
 * Mọi luật quan trọng được kiểm tra ở đây; giao diện chỉ gọi hàm.
 * Không phụ thuộc DOM nên có thể chạy kiểm thử độc lập (xem tests.js).
 *
 * CÁC CON SỐ TRONG CFG LÀ GIẢ ĐỊNH, cần giảng viên (chủ đầu tư) xác nhận.
 * ===================================================================== */
class RuleError extends Error {}
const fail = (m) => { throw new RuleError(m); };

const U = {
  id: (p) => p + '_' + Math.random().toString(36).slice(2, 9),
  iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); },
  today() { return U.iso(new Date()); },
  clock(d = new Date()) { return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); },
  addDays(s, n) { const d = U.parse(s); d.setDate(d.getDate() + n); return U.iso(d); },
  addMonths(s, n) {
    const [y, m, d] = s.split('-').map(Number);
    const target = new Date(y, m - 1 + n, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d, lastDay));
    return U.iso(target);
  },
  dow(s) { return U.parse(s).getDay(); },
  monday(s) { const d = U.dow(s); return U.addDays(s, d === 0 ? -6 : 1 - d); },
  dmy(s) { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; },
  vnd(n) { return new Intl.NumberFormat('vi-VN').format(Math.round(n || 0)) + ' đ'; },
  DOW: ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'],
};

const CFG = {
  minStudents: 10,     // sĩ số tối thiểu để mở lớp (đã xác nhận)
  maxStudents: 20,     // sĩ số tối đa
  minPaidPct: 0.5,     // đóng tối thiểu 50% học phí để được xác nhận chỗ
  maxReservePct: 0.5,  // chỉ được bảo lưu khi đã học không quá 50% số buổi
  reserveMonths: 3,    // thời hạn bảo lưu (1 chu kỳ)
  maxMakeup: 2,        // số buổi học bù tối đa / đăng ký học
  lateJoin: 2,         // lớp đã học quá số buổi này thì không nhận thêm
  holdDays: 7,         // giữ chỗ tối đa 7 ngày cho đăng ký chưa đủ mức xác nhận ở lớp chưa khai giảng; quá hạn tự hủy và hoàn tiền vào số dư
  certMinAttendance: 80, // chuyên cần tối thiểu (%) để được cấp giấy chứng nhận hoàn thành
  absentAlert: 3,      // vắng liên tiếp từng này buổi thì đưa vào danh sách cần liên hệ
  maxScore: 10,       // thang điểm bài tập về nhà (BTVN): 0 – 10
  attendanceEditDays: 7, // quá hạn, quản lý cơ sở sửa điểm danh và ghi lý do
  termMonths: 3,       // đợt đào tạo kéo dài đúng 3 tháng (lớp mở trong đợt được phép kết thúc ở đợt sau)
};
/* Chính sách tiền khi bảo lưu / chuyển lớp / hủy đăng ký giữa chừng (giả định):
 *   tiền được giữ lại = tiền đã đóng − giá trị các buổi đã học (học phí × số buổi đã học / tổng số buổi), tối thiểu 0.
 * Học bù: giữ chỗ ngay khi gửi yêu cầu. Học viên bảo lưu/chuyển/hủy thì các buổi học bù đã xin tự hủy. */
const LIVE = ['Chờ đóng phí', 'Đã xác nhận', 'Hoàn thành']; // trạng thái chiếm chỗ trong lớp
const PERMS = {
  master: ['owner'], klass: ['manager'], approve: ['manager'],
  student: ['enroll'], enroll: ['enroll'], request: ['enroll'], lead: ['enroll'],
  discount: ['manager'], pay: ['accountant'], report: ['owner', 'manager', 'accountant'], attend: ['manager', 'teacher'],
  finance: ['accountant'], remind: ['enroll', 'accountant'], grade: ['teacher'],
};

const R = { CFG, LIVE, PERMS };
R.COLLECTIBLE = ['Chờ đóng phí', 'Đã xác nhận', 'Hoàn thành']; // đăng ký còn được thu học phí (kể cả đã hoàn thành mà còn nợ)
R.METHODS = ['Tiền mặt', 'Chuyển khoản', 'Số dư'];
R.ATTENDANCE = ['Có mặt', 'Đi muộn', 'Nghỉ có phép', 'Vắng'];
R.isPresent = (status) => status === 'Có mặt' || status === 'Đi muộn';
R.isAbsent = (status) => status === 'Vắng' || status === 'Nghỉ có phép';
R.attendanceMark = (status, madeUp) => madeUp ? 'B' : ({ 'Có mặt': '✓', 'Đi muộn': 'M', 'Nghỉ có phép': 'P', 'Vắng': 'X' })[status] || '·';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const validIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && U.iso(U.parse(s)) === s;

/* ---------- tiện ích truy cập dữ liệu ---------- */
R.can = (u, a) => !!u && !isLegacyManager(u) && (PERMS[a] || []).includes(u.role);
R.canView = (u, a) => R.can(u, a) || (isOwner(u) && ['lead', 'pay', 'finance'].includes(a));
const activeTeacher = (db, u) => u?.role !== 'teacher' || R.by(db, 'teachers', u.teacherId)?.status === 'Đang dạy';
R.isActiveAccount = (db, u) => !!u && !u.pendingSetup && activeTeacher(db, u)
  && (u.role !== 'manager' || !!R.by(db, 'branches', branchOfManager(u)));
R.need = (u, a) => { if (!R.can(u, a)) fail('Bạn không có quyền thực hiện thao tác này.'); };
R.by = (db, col, id) => db[col]?.find((x) => x.id === id);
R.must = (db, col, id, label) => R.by(db, col, id) || fail(`Không tìm thấy ${label || col}.`);
const checkBranchAccess = (u, branchId) => {
  const ownBranch = branchOfUser(u);
  if (ownBranch && ownBranch !== branchId) fail('Dữ liệu nằm ngoài phạm vi cơ sở.');
};
const checkEnrollmentBranch = (db, u, e) => checkBranchAccess(u, R.by(db, 'classes', e.classId)?.branchId);
R.atomic = (db, fn) => { // lỗi giữa chừng => khôi phục nguyên trạng
  const snap = JSON.stringify(db);
  try { return fn(); } catch (e) {
    const o = JSON.parse(snap); Object.keys(db).forEach((k) => delete db[k]); Object.assign(db, o); throw e;
  }
};
R.paid = (db, eid) => db.payments.filter((p) => p.enrollmentId === eid && !p.voided).reduce((s, p) => s + p.amount, 0);
R.migrate = (db) => { ['ledger', 'audit', 'expenses', 'remindLog', 'assistants', 'placements'].forEach((k) => { if (!Array.isArray(db[k])) db[k] = []; }); return db; }; // bảng thêm về sau
/* Mọi thay đổi số dư học viên đều ghi vào sổ số dư (ledger) để có lịch sử */
R._balance = (db, studentId, delta, type, note, by, ref, branchId) => {
  const st = R.must(db, 'students', studentId, 'học viên'); R.migrate(db);
  st.balance = (st.balance || 0) + delta;
  let resolvedBranch = branchId || '';
  if (!resolvedBranch && ref) {
    const e = R.by(db, 'enrollments', ref), c = e && R.by(db, 'classes', e.classId);
    if (c?.branchId) resolvedBranch = c.branchId;
  }
  if (!resolvedBranch) {
    const bset = new Set(st.branchId ? [st.branchId] : []);
    for (const e of db.enrollments) if (e.studentId === studentId) {
      const b = R.by(db, 'classes', e.classId)?.branchId;
      if (b) bset.add(b);
    }
    if (bset.size === 1) resolvedBranch = [...bset][0];
  }
  const row = { id: U.id('lg'), studentId, date: U.today(), amount: delta, type, note: note || '', by: by || '', ref: ref || '', balanceAfter: st.balance };
  if (resolvedBranch) row.branchId = resolvedBranch;
  db.ledger.push(row);
  return row;
};
const eligibleForSession = (e, s) => s.date >= (e.createdAt || '') && s.date >= (e.confirmedAt || '')
  && !e.joinedAfterHeld?.includes(s.id)
  && !(s.date === e.confirmedAt && e.confirmedTime && s.end <= e.confirmedTime);
/* Các buổi thuộc thời gian học viên đã xác nhận chỗ và các buổi đã có điểm danh. */
R.heldFor = (db, e) => R.sessions(db, e.classId).filter((s) => {
  if (!s.held) return false;
  if (db.attendance.some((a) => a.sessionId === s.id && a.enrollmentId === e.id && !a.makeupReq)) return true;
  return e.status !== 'Chờ đóng phí' && eligibleForSession(e, s);
}).length;
/* Giá trị các buổi đã học của một đăng ký, và số tiền còn được giữ lại khi rời lớp giữa chừng */
R.studied = (db, e) => { const total = R.sessions(db, e.classId).length; return total ? Math.round(e.fee * R.heldFor(db, e) / total) : 0; };
R.refundable = (db, e) => Math.max(0, R.paid(db, e.id) - R.studied(db, e));
/* Giải phóng chỗ học bù khi rời lớp, giữ lại kết quả các buổi đã điểm danh. */
R._dropMakeups = (db, eid, why) => {
  for (const r of db.requests) {
    if (r.type !== 'makeup' || !['Chờ duyệt', 'Đã duyệt'].includes(r.status) || r.data.enrollmentId !== eid) continue;
    if (r.status === 'Đã duyệt' && (r.data.done || db.attendance.some((a) => a.makeupReq === r.id))) continue;
    r.status = 'Đã hủy'; r.note = why;
  }
};
R._dropPendingRequests = (db, eid, why) => { for (const r of db.requests) if (r.status === 'Chờ duyệt' && r.data?.enrollmentId === eid) { r.status = 'Đã hủy'; r.note = why; } };
R._dropClassRequests = (db, classId, why, { unheldOnly = false } = {}) => {
  const eids = new Set(db.enrollments.filter((e) => e.classId === classId).map((e) => e.id));
  const sessions = new Map(R.sessions(db, classId).map((s) => [s.id, s]));
  for (const r of db.requests) {
    const target = sessions.get(r.data?.targetSessionId);
    if (r.status === 'Chờ duyệt' && (eids.has(r.data?.enrollmentId) || r.data?.toClassId === classId || target)) {
      r.status = 'Đã hủy'; r.note = why; continue;
    }
    if (r.type === 'makeup' && r.status === 'Đã duyệt' && !r.data.done && target && (!unheldOnly || !target.held)) {
      r.status = 'Đã hủy'; r.note = why;
    }
  }
};
const expiredMakeup = (db, r, today, target = R.by(db, 'sessions', r.data?.targetSessionId)) => r.type === 'makeup'
  && !!target && target.date < today && !r.data.done && !db.attendance.some((a) => a.makeupReq === r.id);
R.reservesMakeupSeat = (db, request, session, today = U.today()) =>
  request.type === 'makeup' && request.data?.targetSessionId === session.id && !request.data.done
  && ['Chờ duyệt', 'Đã duyệt'].includes(request.status) && !expiredMakeup(db, request, today, session);

R.seatsNeeded = (db, session, regular, excludeRequest, excludeEnrollmentId) => {
  const today = U.today();
  const visible = db.requests.filter((r) => r.id !== excludeRequest
    && (!excludeEnrollmentId || r.data?.enrollmentId !== excludeEnrollmentId)
    && R.reservesMakeupSeat(db, r, session, today)).length;
  return regular + visible + (db.externalMakeupSeats?.[session.id] || 0);
};
R.hasExitSettlement = (e) => ['Đã hủy', 'Đã chuyển lớp', 'Bảo lưu'].includes(e?.status) && Number.isSafeInteger(e.settledFee) && e.settledFee >= 0;
R.canCollect = (e) => R.COLLECTIBLE.includes(e?.status) || R.hasExitSettlement(e);
R.feeToCollect = (e) => R.hasExitSettlement(e) ? e.settledFee : e.fee;
R.due = (db, e) => Math.max(0, R.feeToCollect(e) - R.paid(db, e.id));
R.live = (db, cid) => db.enrollments.filter((e) => e.classId === cid && LIVE.includes(e.status));
R.confirmed = (db, cid) => db.enrollments.filter((e) => e.classId === cid && (e.status === 'Đã xác nhận' || e.status === 'Hoàn thành'));
R.classMax = (c) => (Number.isInteger(c?.maxStudents) && c.maxStudents > 0 ? c.maxStudents : CFG.maxStudents);
R.classMin = (c) => Math.min(CFG.minStudents, R.classMax(c));
R.sessions = (db, cid) => db.sessions.filter((s) => s.classId === cid).sort((a, b) => a.no - b.no);
R.isActiveSession = (db, s) => {
  const state = R.by(db, 'classes', s.classId)?.status;
  return ['Mở đăng ký', 'Đang học'].includes(state) || (state === 'Kết thúc' && !!s.held);
};
R.held = (db, cid) => R.sessions(db, cid).filter((s) => s.held).length;
R.classLabel = (db, c) => c ? c.code : '';
R.scheduleText = (c) => c && c.weekdays && c.weekdays.length ? `${c.weekdays.map((d) => U.DOW[d]).join(', ')} · ${c.start}-${c.end}` : 'Chưa xếp lịch';

/* ---------- kiểm tra trùng lịch ---------- */
const overlap = (a, b) => a.date === b.date && a.start < b.end && b.start < a.end;

R.resourceConflicts = (db, sessions, roomId, teacherId, excludeClassId, excludeSessionId) => {
  const out = [], room = R.by(db, 'rooms', roomId), tch = R.by(db, 'teachers', teacherId);
  for (const t of sessions) {
    const assistant = t.assistantId ? R.by(db, 'assistants', t.assistantId) : null;
    if (!tch || tch.status !== 'Đang dạy') out.push(`giáo viên ${tch ? tch.name : 'đã chọn'} không còn hoạt động`);
    else if (!R.staffAvailable(tch, t)) out.push(`giáo viên ${tch.name} không rảnh ngày ${U.dmy(t.date)} (${t.start}-${t.end})`);
    if (t.assistantId && (!assistant || assistant.status !== 'Đang dạy')) out.push('trợ giảng đã chọn không còn hoạt động');
    else if (assistant && !R.staffAvailable(assistant, t)) out.push(`trợ giảng ${assistant.name} không rảnh ngày ${U.dmy(t.date)} (${t.start}-${t.end})`);
    for (const s of db.sessions) {
      if (s.classId === excludeClassId || s.id === excludeSessionId || !overlap(s, t)) continue;
      const c = R.by(db, 'classes', s.classId);
      if (c?.status === 'Đã hủy' || (c?.status === 'Kết thúc' && !s.held)) continue;
      if (s.roomId === roomId) out.push(`phòng ${room.name} đã có lớp ${c ? c.code : '?'} ngày ${U.dmy(t.date)} (${s.start}-${s.end})`);
      if (s.teacherId === teacherId) out.push(`giáo viên ${tch.name} đã dạy lớp ${c ? c.code : '?'} ngày ${U.dmy(t.date)} (${s.start}-${s.end})`);
      if (assistant && s.assistantId === assistant.id) out.push(`trợ giảng ${assistant.name} đã phụ trách lớp ${c ? c.code : '?'} ngày ${U.dmy(t.date)}`);
    }
  }
  return [...new Set(out)];
};

/* Các khoảng thời gian học viên đã bận: buổi của các lớp đang học + buổi học bù đã/đang xin */
const upcoming = (s, today) => !s.held && s.date >= today;
R.studentBusy = (db, studentId, { excludeEid, excludeClass, excludeReq } = {}, today = U.today()) => {
  const out = [];
  for (const e of db.enrollments) {
    if (e.studentId !== studentId || !['Chờ đóng phí', 'Đã xác nhận'].includes(e.status) || e.id === excludeEid || e.classId === excludeClass) continue;
    const c = R.by(db, 'classes', e.classId);
    if (!c || !['Mở đăng ký', 'Đang học'].includes(c.status)) continue;
    for (const s of R.sessions(db, e.classId)) if (upcoming(s, today)) out.push({ ...s, label: `lớp ${c.code}` });
  }
  for (const r of db.requests) {
    if (r.type !== 'makeup' || r.studentId !== studentId || r.id === excludeReq || (excludeEid && r.data.enrollmentId === excludeEid) || !['Chờ duyệt', 'Đã duyệt'].includes(r.status)) continue;
    const s = R.by(db, 'sessions', r.data.targetSessionId);
    const c = s && R.by(db, 'classes', s.classId);
    if (!c || !upcoming(s, today) || c.status !== 'Đang học') continue;
    out.push({ ...s, label: `buổi học bù lớp ${c.code}` });
  }
  return out;
};
R.studentConflictWith = (db, studentId, sessions, opts) => {
  const today = U.today(), busy = R.studentBusy(db, studentId, opts, today);
  for (const t of sessions) {
    if (!upcoming(t, today)) continue;
    const s = busy.find((x) => overlap(x, t));
    if (s) return `Học viên trùng lịch với ${s.label} ngày ${U.dmy(t.date)} (${s.start}-${s.end}).`;
  }
  return null;
};
R.studentConflict = (db, studentId, classId, excludeEid) => R.studentConflictWith(db, studentId, R.sessions(db, classId), { excludeEid, excludeClass: classId });

/* ---------- lớp học & lịch ---------- */
/* Mã lớp = <khóa>-<chi nhánh>-<đợt>-<số thứ tự>; số thứ tự = lớn nhất đã dùng + 1 nên không bao giờ trùng dù có xóa/sửa */
const classCode = (db, course, br, term, selfId) => {
  const prefix = `${course.code}-${br.code}-${term.code}-`;
  const max = db.classes.filter((c) => c.id !== selfId && c.code.startsWith(prefix)).reduce((m, c) => Math.max(m, parseInt(c.code.slice(prefix.length), 10) || 0), 0);
  return prefix + String(max + 1).padStart(2, '0');
};
const parseClassMax = (v, fallback = CFG.maxStudents) => {
  if (v === undefined || v === null || String(v).trim() === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) fail('Sĩ số tối đa của lớp phải là số nguyên dương (từ 1 trở lên).');
  return n;
};
const checkTermStart = (term, date) => {
  if (date < term.start || date > term.end) fail(`Ngày khai giảng phải nằm trong ${term.name} (${U.dmy(term.start)} – ${U.dmy(term.end)}).`);
};
const checkClassRoomCapacity = (db, classId, max, roomId) => {
  const roomIds = new Set([roomId, ...R.sessions(db, classId).filter((s) => !s.held).map((s) => s.roomId)].filter(Boolean));
  for (const rid of roomIds) {
    const room = R.by(db, 'rooms', rid);
    if (room && max > room.capacity) fail(`Sĩ số tối đa của lớp (${max}) vượt quá sức chứa phòng ${room.name} (${room.capacity} chỗ).`);
  }
};
R.createClass = (db, u, p) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const course = R.must(db, 'courses', p.courseId, 'khóa học'), br = R.must(db, 'branches', p.branchId, 'chi nhánh'), term = R.must(db, 'terms', p.termId, 'đợt đào tạo');
  checkBranchAccess(u, br.id);
  const maxStudents = parseClassMax(p.maxStudents, CFG.maxStudents);
  const c = { id: U.id('cl'), createdAt: new Date().toISOString(), code: classCode(db, course, br, term, null), courseId: course.id, branchId: br.id, termId: term.id, maxStudents, status: 'Nháp', weekdays: [], start: '', end: '', roomId: '', teacherId: '', startDate: '' };
  db.classes.push(c); return c;
}); };

R.setClassMax = (db, u, classId, value) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp');
  checkBranchAccess(u, c.branchId);
  if (!['Nháp', 'Mở đăng ký', 'Đang học'].includes(c.status)) fail('Chỉ chỉnh sĩ số tối đa khi lớp còn Nháp, Mở đăng ký hoặc Đang học.');
  const max = parseClassMax(value, null);
  if (!max) fail('Nhập sĩ số tối đa hợp lệ.');
  const live = R.live(db, classId).length;
  if (max < live) fail(`Sĩ số tối đa (${max}) không được nhỏ hơn số học viên đang ghi danh (${live}).`);
  checkClassRoomCapacity(db, classId, max, c.roomId);
  c.maxStudents = max;
  return `Đã cập nhật sĩ số tối đa lớp ${c.code} thành ${max} học viên`;
}); };

R.setSchedule = (db, u, classId, p) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp'), course = R.by(db, 'courses', c.courseId), term = R.by(db, 'terms', c.termId);
  checkBranchAccess(u, c.branchId);
  if (!['Nháp', 'Mở đăng ký'].includes(c.status)) fail('Chỉ sửa được lịch khi lớp ở trạng thái Nháp hoặc Mở đăng ký.');
  const wd = [...new Set((p.weekdays || []).map(Number))];
  if (!wd.length) fail('Chọn ít nhất một ngày học trong tuần.');
  if (wd.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail('Ngày học trong tuần không hợp lệ.');
  if (!TIME_RE.test(p.start || '') || !TIME_RE.test(p.end || '')) fail('Giờ học phải theo định dạng HH:mm (00:00–23:59).');
  if (p.start >= p.end) fail('Giờ học không hợp lệ (giờ kết thúc phải sau giờ bắt đầu).');
  if (!Number.isInteger(course.sessions) || course.sessions < 1 || course.sessions > 200) fail('Số buổi của khóa học không hợp lệ.');
  if (!validIso(p.startDate)) fail('Ngày khai giảng không hợp lệ.');
  const room = R.must(db, 'rooms', p.roomId, 'phòng học'), tch = R.must(db, 'teachers', p.teacherId, 'giáo viên');
  if (room.branchId !== c.branchId) fail('Phòng học không thuộc chi nhánh của lớp.');
  if (R.classMax(c) > room.capacity) fail(`Sĩ số tối đa của lớp (${R.classMax(c)}) vượt quá sức chứa phòng ${room.name} (${room.capacity} chỗ). Hãy chọn phòng lớn hơn hoặc giảm sĩ số tối đa của lớp.`);
  if (tch.status !== 'Đang dạy') fail('Giáo viên này hiện không nhận lớp.');
  checkTermStart(term, p.startDate);
  const list = []; let d = p.startDate;
  while (list.length < course.sessions) { if (wd.includes(U.dow(d))) list.push(d); d = U.addDays(d, 1); }
  checkTermStart(term, list[0]);
  const assistantId = p.assistantId ?? c.assistantId ?? '';
  const ss = list.map((date, i) => ({ id: U.id('ss'), classId, no: i + 1, date, start: p.start, end: p.end, roomId: room.id, teacherId: tch.id, assistantId, held: false }));
  const cf = R.resourceConflicts(db, ss, room.id, tch.id, classId);
  if (cf.length) fail('Không thể lưu lịch vì trùng: ' + cf.slice(0, 3).join('; ') + (cf.length > 3 ? ` … (và ${cf.length - 3} xung đột khác)` : '') + '.');
  for (const e of R.live(db, classId)) { // đổi lịch không được làm học viên đã ghi danh bị trùng lịch
    const msg = R.studentConflictWith(db, e.studentId, ss, { excludeClass: classId });
    if (msg) fail(`Không thể đổi lịch vì học viên ${R.by(db, 'students', e.studentId).name} sẽ bị trùng lịch. ${msg}`);
  }
  db.sessions = db.sessions.filter((s) => s.classId !== classId).concat(ss);
  Object.assign(c, { weekdays: wd, start: p.start, end: p.end, roomId: room.id, teacherId: tch.id, assistantId, startDate: list[0], endDate: list[list.length - 1] });
  return c;
}); };

R.openRegistration = (db, u, classId) => { R.need(u, 'klass');
  const c = R.must(db, 'classes', classId, 'lớp');
  checkBranchAccess(u, c.branchId);
  if (c.status !== 'Nháp') fail('Lớp không ở trạng thái Nháp.');
  const first = R.sessions(db, classId)[0];
  if (!first) fail('Phải xếp lịch học trước khi mở đăng ký.');
  checkTermStart(R.by(db, 'terms', c.termId), first.date);
  c.status = 'Mở đăng ký';
  c.registrationOpenedAt = new Date().toISOString();
  return c;
};

R.confirmOpen = (db, u, classId) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp');
  if (c.status !== 'Mở đăng ký') fail('Chỉ xác nhận mở lớp khi lớp đang Mở đăng ký.');
  const sessions = R.sessions(db, classId);
  if (!sessions.length) fail('Lớp chưa có lịch học.');
  checkTermStart(R.by(db, 'terms', c.termId), sessions[0].date);
  R.expireHolds(db, classId);
  const n = R.confirmed(db, classId).length, minNeed = R.classMin(c);
  if (n < minNeed) fail(`Chưa đủ sĩ số tối thiểu: ${n}/${minNeed} học viên đã xác nhận (đóng ≥ ${CFG.minPaidPct * 100}% học phí).`);
  const cf = sessions.flatMap((s) => R.resourceConflicts(db, [s], s.roomId, s.teacherId, classId));
  if (cf.length) fail('Không thể mở lớp: ' + cf[0] + '.');
  c.status = 'Đang học';
  c.openedAt = new Date().toISOString();
  return c;
}); };

R.finishClass = (db, u, classId, reason) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp');
  if (c.status !== 'Đang học') fail('Chỉ kết thúc lớp đang học.');
  const total = R.sessions(db, classId).length, done = R.held(db, classId);
  if (!done) fail('Lớp chưa tổ chức buổi học nào nên chưa thể kết thúc.');
  if (done < total) {
    if (!String(reason || '').trim()) fail(`Lớp mới học ${done}/${total} buổi. Hãy nhập lý do nếu muốn kết thúc sớm.`);
    c.finishNote = String(reason).trim();
  }
  c.status = 'Kết thúc'; c.finishedAt = U.today();
  for (const e of db.enrollments.filter((x) => x.classId === classId && x.status === 'Chờ đóng phí')) {
    const back = R.paid(db, e.id);
    if (back > 0) R._balance(db, e.studentId, back, 'Hoàn do lớp kết thúc (chưa xác nhận chỗ)', `Lớp ${c.code}`, u.name, e.id);
    e.status = 'Đã hủy'; e.cancelNote = 'Lớp đã kết thúc nhưng chưa đóng đủ học phí xác nhận chỗ'; R._dropMakeups(db, e.id, 'Lớp đã kết thúc');
  }
  db.enrollments.filter((e) => e.classId === classId && e.status === 'Đã xác nhận').forEach((e) => { e.status = 'Hoàn thành'; });
  R._dropClassRequests(db, classId, 'Lớp đã kết thúc', { unheldOnly: true });
  return c;
}); };

/* Sửa thông tin lớp (chỉ khi còn Nháp). Đổi khóa/chi nhánh/đợt thì lịch cũ không còn đúng nên bị xóa. */
R.updateClass = (db, u, id, p) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', id, 'lớp');
  if (c.status !== 'Nháp') fail('Chỉ sửa thông tin lớp khi lớp ở trạng thái Nháp.');
  if (db.enrollments.some((e) => e.classId === id)) fail('Lớp đã có dữ liệu đăng ký nên không thể sửa.');
  const course = R.must(db, 'courses', p.courseId, 'khóa học'), br = R.must(db, 'branches', p.branchId, 'chi nhánh'), term = R.must(db, 'terms', p.termId, 'đợt đào tạo');
  const maxStudents = parseClassMax(p.maxStudents, R.classMax(c));
  const changed = c.courseId !== course.id || c.branchId !== br.id || c.termId !== term.id;
  if (!changed) checkClassRoomCapacity(db, id, maxStudents, c.roomId);
  if (changed) {
    db.sessions = db.sessions.filter((s) => s.classId !== id);
    Object.assign(c, { weekdays: [], start: '', end: '', roomId: '', teacherId: '', assistantId: '', startDate: '', endDate: '' });
  }
  Object.assign(c, { courseId: course.id, branchId: br.id, termId: term.id, maxStudents });
  if (changed) c.code = classCode(db, course, br, term, id); // không đổi nhóm thì giữ nguyên mã
  return changed ? 'Đã lưu. Lịch học cũ bị xóa, hãy xếp lại lịch.' : 'Đã lưu';
}); };
/* Xóa lớp: chỉ lớp Nháp hoặc đã hủy và chưa có dữ liệu đăng ký */
R.deleteClass = (db, u, id) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', id, 'lớp');
  checkBranchAccess(u, c.branchId);
  if (!['Nháp', 'Đã hủy'].includes(c.status)) fail('Chỉ xóa được lớp ở trạng thái Nháp hoặc Đã hủy. Lớp đang hoạt động hãy hủy hoặc kết thúc trước.');
  if (db.enrollments.some((e) => e.classId === id)) fail('Lớp đã có dữ liệu đăng ký học nên không thể xóa (cần giữ lịch sử).');
  if (db.requests.some((r) => r.data?.toClassId === id)) fail('Lớp đã có lịch sử yêu cầu chuyển lớp nên không thể xóa (cần giữ lịch sử).');
  db.sessions = db.sessions.filter((s) => s.classId !== id);
  db.classes = db.classes.filter((x) => x.id !== id);
  return 'Đã xóa lớp ' + c.code;
}); };

/* ---------- tài khoản nhân viên ---------- */
R.ROLES = ['manager', 'enroll', 'accountant', 'teacher', 'owner'];
R.ROLE_TITLE = { manager: 'Quản lý cơ sở', enroll: 'Nhân viên ghi danh', accountant: 'Kế toán', teacher: 'Giáo viên', owner: 'Chủ trung tâm' };
R.migrateAccountRoles = (db) => {
  let changed = false;
  for (const account of db.users.filter(isLegacyManager)) {
    account.role = 'owner';
    account.title = R.ROLE_TITLE.owner;
    delete account.branchId;
    changed = true;
  }
  return changed;
};
R.saveUser = (db, u, id, p) => { R.need(u, 'master'); return R.atomic(db, () => {
  const name = String(p.name || '').trim(), username = String(p.username || '').trim().toLowerCase(), pw = String(p.password || '');
  if (!name) fail('Nhập họ tên nhân viên.');
  if (!/^[a-z0-9._-]{3,}$/.test(username)) fail('Tên đăng nhập tối thiểu 3 ký tự, chỉ gồm chữ thường không dấu, số và . _ -');
  if (!R.ROLES.includes(p.role)) fail('Vai trò không hợp lệ.');
  if (db.users.some((x) => x.id !== id && x.username === username)) fail('Tên đăng nhập đã tồn tại.');
  const old = id ? R.must(db, 'users', id, 'tài khoản') : null;
  if (p.role === 'teacher') {
    const tch = R.by(db, 'teachers', p.teacherId);
    if (!tch) fail('Tài khoản giáo viên phải gắn với một giáo viên trong danh mục.');
    if ((!old || old.teacherId !== p.teacherId) && tch.status !== 'Đang dạy') fail('Chỉ gắn tài khoản với giáo viên đang dạy.');
  }
  const branchId = BRANCH_ROLES.includes(p.role) ? String(p.branchId ?? branchOfUser(old)).trim() : '';
  if (p.role === 'manager' && !branchId) fail('Chọn cơ sở phụ trách cho quản lý cơ sở.');
  if (branchId) {
    R.must(db, 'branches', branchId, 'cơ sở');
    if (p.role === 'manager' && db.users.some((x) => x.id !== id && branchOfManager(x) === branchId)) fail('Cơ sở này đã có một tài khoản quản lý.');
  }
  if (!old && pw.length < 6) fail('Mật khẩu tối thiểu 6 ký tự.');
  if (old && pw && pw.length < 6) fail('Mật khẩu mới tối thiểu 6 ký tự.');
  if (isOwner(old) && p.role !== 'owner') {
    if (old.id === u.id) fail('Không thể tự hạ quyền của chính mình.');
    if (!db.users.some((x) => x.id !== id && isOwner(x) && R.isActiveAccount(db, x))) fail('Hệ thống phải còn ít nhất một tài khoản Chủ trung tâm đang hoạt động.');
  }
  const scopeChanged = old && branchOfUser(old) !== branchId;
  const lostLeadAccess = old && R.can(old, 'lead') && !R.can({ role: p.role, branchId }, 'lead');
  if (scopeChanged || lostLeadAccess) {
    if (hasOpenAppointments(db, old.id)) fail('Nhân viên còn lịch hẹn đang chờ. Hãy chuyển lịch hẹn trước khi đổi quyền.');
    for (const l of db.leads.filter((x) => x.ownerId === old.id)) l.ownerId = '';
  }
  const data = { name, username, role: p.role, title: R.ROLE_TITLE[p.role], teacherId: p.role === 'teacher' ? p.teacherId : undefined,
    branchId: branchId || undefined };
  if (old) {
    Object.assign(old, data);
    if (pw) { old.password = pw; delete old.pendingSetup; }
    return 'Đã cập nhật tài khoản';
  }
  db.users.push({ id: U.id('u'), password: pw, ...data }); return 'Đã thêm tài khoản';
}); };
R.changePassword = (db, u, { current, next }) => R.atomic(db, () => {
  const me = u && R.by(db, 'users', u.id); if (!me) fail('Không tìm thấy tài khoản.');
  if (String(current || '') !== me.password) fail('Mật khẩu hiện tại không đúng.');
  if (String(next || '').length < 6) fail('Mật khẩu mới tối thiểu 6 ký tự.');
  if (next === current) fail('Mật khẩu mới phải khác mật khẩu hiện tại.');
  me.password = String(next); return 'Đã đổi mật khẩu';
});
R.deleteUser = (db, u, id) => { R.need(u, 'master'); return R.atomic(db, () => {
  const t = R.must(db, 'users', id, 'tài khoản');
  if (t.id === u.id) fail('Không thể xóa tài khoản đang đăng nhập.');
  if (isOwner(t) && !db.users.some((x) => x.id !== id && isOwner(x) && R.isActiveAccount(db, x))) fail('Hệ thống phải còn ít nhất một tài khoản Chủ trung tâm đang hoạt động.');
  if (hasOpenAppointments(db, id)) fail('Nhân viên còn lịch hẹn đang chờ. Hãy chuyển lịch hẹn trước khi xóa tài khoản.');
  for (const l of db.leads.filter((x) => x.ownerId === id)) l.ownerId = '';
  db.users = db.users.filter((x) => x.id !== id); return 'Đã xóa tài khoản ' + t.username;
}); };

const DEFAULT_BRANCH_MANAGERS = ['br1', 'br2', 'br3', 'br4'];
R.defaultBranchManagerPlan = (db) => DEFAULT_BRANCH_MANAGERS.map((id, index) => {
  const branch = R.by(db, 'branches', id), username = 'quanlycoso' + (index + 1);
  const current = db.users.find((u) => branchOfManager(u) === id);
  const named = db.users.find((u) => u.username === username);
  const action = !branch ? 'missing' : named && named.id !== current?.id ? 'conflict'
    : current?.username === username ? (current.pendingSetup ? 'activate' : 'ready') : current ? 'rename' : 'create';
  return { branch, id, current, username, action };
});

R.prepareDefaultBranchManagers = (db) => {
  if (db.meta.branchManagersPrepared) return false;
  const plan = R.defaultBranchManagerPlan(db);
  if (plan.every(({ action }) => action === 'missing')) return false;
  for (const { branch, id, username, action } of plan) if (action === 'create') {
    db.users.push({ id: U.id('u'), name: 'Quản lý ' + branch.name, username, role: 'manager',
      title: 'Quản lý cơ sở', branchId: id, pendingSetup: true });
  }
  db.meta.branchManagersPrepared = true;
  return true;
};

R.setupDefaultBranchManagers = (db, u, passwords) => {
  R.need(u, 'master');
  return R.atomic(db, () => {
    const created = [], renamed = [];
    for (const { branch, id, username, current, action } of R.defaultBranchManagerPlan(db)) {
      if (action === 'create' || action === 'activate') {
        const password = passwords?.[username];
        if (!password) fail('Chưa tạo được mật khẩu cho ' + username + '.');
        R.saveUser(db, u, current?.id || null, { name: current?.name || 'Quản lý ' + branch.name, username, password, role: 'manager', branchId: id });
        created.push({ branch: branch.name, username, password });
      } else if (action === 'rename') {
        R.saveUser(db, u, current.id, { name: current.name, username, role: 'manager', branchId: id });
        renamed.push({ branch: branch.name, username });
      }
    }
    return { created, renamed };
  });
};

R.defaultBranchEnrollPlan = (db) => DEFAULT_BRANCH_MANAGERS.map((id, index) => {
  const branch = R.by(db, 'branches', id), username = 'ghidanhcoso' + (index + 1);
  const current = db.users.find((u) => u.role === 'enroll' && branchOfUser(u) === id);
  const named = db.users.find((u) => u.username === username);
  const action = !branch ? 'missing' : current ? 'ready' : named ? 'conflict' : 'create';
  return { branch, id, current, username, action };
});

R.prepareDefaultBranchEnroll = (db) => {
  let changed = false;
  if (!db.meta.branchEnrollPrepared) {
    const plan = R.defaultBranchEnrollPlan(db);
    if (!plan.every(({ action }) => action === 'missing')) {
      for (const { branch, id, username, action } of plan) if (action === 'create') {
        db.users.push({
          id: U.id('u'),
          name: 'Ghi danh ' + branch.name,
          username,
          password: String(123456),
          role: 'enroll',
          title: 'Ghi danh cơ sở',
          branchId: id,
        });
      }
      db.meta.branchEnrollPrepared = true;
      changed = true;
    }
  }
  if (!db.meta.legacyGlobalEnrollRemoved) {
    const legacy = db.users.find((u) => u.id === 'u2' && u.username === 'ghidanh' && !branchOfUser(u));
    if (legacy) {
      const branchEnrollById = new Map(
        db.users.filter((u) => u.role === 'enroll' && branchOfUser(u)).map((u) => [branchOfUser(u), u.id])
      );
      for (const l of db.leads || []) {
        const b = leadBranch(db, l);
        const replacement = b ? (branchEnrollById.get(b) || '') : '';
        if (l.ownerId === legacy.id) l.ownerId = replacement;
        for (const a of l.appointments || []) {
          if (a.ownerId === legacy.id) a.ownerId = replacement || a.ownerId;
        }
      }
      db.users = db.users.filter((u) => u.id !== legacy.id);
      changed = true;
    }
    db.meta.legacyGlobalEnrollRemoved = true;
    changed = true;
  }
  return changed;
};

/* Hoàn tiền mặt/chuyển khoản từ số dư của học viên */
R.refundBalance = (db, u, studentId, { amount, method, note }) => { R.need(u, 'pay'); return R.atomic(db, () => {
  const st = R.must(db, 'students', studentId, 'học viên'); amount = Math.round(Number(amount));
  if (!['Tiền mặt', 'Chuyển khoản'].includes(method)) fail('Hình thức hoàn tiền không hợp lệ.');
  if (!Number.isFinite(amount) || amount <= 0) fail('Số tiền hoàn phải lớn hơn 0.');
  if (amount > (st.balance || 0)) fail(`Số tiền hoàn vượt quá số dư của học viên (${U.vnd(st.balance || 0)}).`);
  const allocations = balanceHistory(db).draw(st, amount);
  const row = R._balance(db, studentId, -amount, 'Hoàn tiền', `${method}${note ? ' – ' + note : ''}`, u.name, '', branchOfUser(u) || undefined);
  row.allocations = allocations;
  return `Đã hoàn ${U.vnd(amount)} cho ${st.name}`;
}); };

/* Hủy phiếu thu (không xóa, giữ lịch sử và lý do) */
R.canVoidPayment = (u, p, e) => (e?.status === 'Hoàn thành' ? isOwner(u) : R.can(u, 'pay'))
  && !p.voided && ['Thu', 'Trừ số dư'].includes(p.type)
  && (R.COLLECTIBLE.includes(e?.status) || (R.hasExitSettlement(e) && p.afterExit === true));
R.voidPayment = (db, u, pid, reason) => { if (!isOwner(u)) R.need(u, 'pay'); return R.atomic(db, () => {
  const p = R.must(db, 'payments', pid, 'phiếu thu');
  if (p.voided) fail('Phiếu thu này đã bị hủy trước đó.');
  if (!['Thu', 'Trừ số dư'].includes(p.type)) fail('Chỉ hủy được phiếu thu tiền mới hoặc phiếu trừ số dư.');
  if (!String(reason || '').trim()) fail('Nhập lý do hủy phiếu thu.');
  const e = R.must(db, 'enrollments', p.enrollmentId, 'đăng ký học');
  checkEnrollmentBranch(db, u, e);
  if (!R.COLLECTIBLE.includes(e.status) && !(R.hasExitSettlement(e) && p.afterExit === true)) fail('Đăng ký đã bảo lưu/chuyển lớp/hủy nên không thể hủy phiếu thu.');
  if (!R.canVoidPayment(u, p, e)) fail(e.status === 'Hoàn thành'
    ? 'Đăng ký đã hoàn thành khóa học. Chủ trung tâm xử lý hủy phiếu thu ngoại lệ.' : 'Kế toán phụ trách hủy phiếu thu của đăng ký này.');
  Object.assign(p, { voided: true, voidReason: String(reason).trim(), voidBy: u.name, voidAt: U.today() });
  if (p.type === 'Trừ số dư') {
    const st = R.must(db, 'students', p.studentId, 'học viên');
    const allocations = st.sharedAcrossBranches ? null : balanceHistory(db).sourceForPayment(p);
    const row = R._balance(db, p.studentId, p.amount, 'Hoàn lại do hủy phiếu thu', p.no, u.name, e.id);
    row.paymentId = p.id;
    if (allocations) row.allocations = allocations;
  }
  const c = R.by(db, 'classes', e.classId);
  if (e.status === 'Đã xác nhận' && c.status === 'Mở đăng ký' && R.paid(db, e.id) < e.fee * CFG.minPaidPct) {
    e.status = 'Chờ đóng phí'; delete e.confirmedAt; delete e.confirmedTime;
  }
  return `Đã hủy phiếu thu ${p.no}`;
}); };

/* Đổi ngày/giờ/phòng/giáo viên của MỘT buổi học (kiểm tra lại giáo viên, phòng, học viên và học bù liên quan; lưu lịch sử) */
R.rescheduleSession = (db, u, sid, p) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const s = R.must(db, 'sessions', sid, 'buổi học'), c = R.by(db, 'classes', s.classId);
  if (!['Mở đăng ký', 'Đang học'].includes(c.status)) fail('Chỉ đổi buổi học của lớp đang mở đăng ký hoặc đang học.');
  if (s.held) fail('Buổi học đã diễn ra, không thể đổi.');
  if (!String(p.reason || '').trim()) fail('Nhập lý do đổi buổi học.');
  if (!validIso(p.date)) fail('Ngày học không hợp lệ.');
  if (p.date < U.today() || (p.date === U.today() && TIME_RE.test(p.start || '') && p.start < U.clock())) fail('Không thể đổi sang ngày hoặc khung giờ đã qua.');
  if (!TIME_RE.test(p.start || '') || !TIME_RE.test(p.end || '') || p.start >= p.end) fail('Giờ học phải theo định dạng HH:mm và giờ kết thúc sau giờ bắt đầu.');
  const lastHeld = R.sessions(db, c.id).filter((x) => x.held).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).pop();
  if (lastHeld && (p.date + p.start) <= (lastHeld.date + lastHeld.start)) fail('Không thể đổi buổi chưa học lên trước buổi đã tổ chức.');
  const room = R.must(db, 'rooms', p.roomId, 'phòng học'), tch = R.must(db, 'teachers', p.teacherId, 'giáo viên');
  if (room.branchId !== c.branchId) fail('Phòng học không thuộc chi nhánh của lớp.');
  const needSeats = Math.max(R.classMax(c), R.seatsNeeded(db, s, R.live(db, c.id).length));
  if (needSeats > room.capacity) fail(`Phòng ${room.name} (${room.capacity} chỗ) không đủ chỗ (cần ít nhất ${needSeats} chỗ cho lớp và học viên học bù).`);
  if (tch.status !== 'Đang dạy') fail('Giáo viên này hiện không nhận lớp.');
  const t = { date: p.date, start: p.start, end: p.end, assistantId: p.assistantId ?? s.assistantId ?? '' };
  if (R.sessions(db, c.id).some((x) => x.id !== s.id && overlap(x, t))) fail('Trùng với một buổi khác của chính lớp này.');
  const cf = R.resourceConflicts(db, [t], room.id, tch.id, null, s.id);
  if (cf.length) fail('Không thể đổi buổi học vì trùng: ' + cf.slice(0, 3).join('; ') + '.');
  for (const e of R.live(db, c.id)) { // học viên của lớp
    const m = R.studentConflictWith(db, e.studentId, [t], { excludeClass: c.id });
    if (m) fail(`Học viên ${R.by(db, 'students', e.studentId).name} sẽ bị trùng lịch. ${m}`);
  }
  for (const r of db.requests) { // học viên học bù vào buổi này
    if (r.type !== 'makeup' || r.data.targetSessionId !== s.id || !['Chờ duyệt', 'Đã duyệt'].includes(r.status)) continue;
    const m = R.studentConflictWith(db, r.studentId, [t], { excludeReq: r.id });
    if (m) fail(`Học viên học bù ${R.by(db, 'students', r.studentId).name} sẽ bị trùng lịch. ${m}`);
  }
  s.history = (s.history || []).concat({ at: U.today(), by: u.name, reason: String(p.reason).trim(), from: { date: s.date, start: s.start, end: s.end, roomId: s.roomId, teacherId: s.teacherId, assistantId: s.assistantId } });
  Object.assign(s, t, { roomId: room.id, teacherId: tch.id });
  const sorted = R.sessions(db, c.id).slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  if (sorted[0].date !== c.startDate) checkTermStart(R.by(db, 'terms', c.termId), sorted[0].date);
  sorted.forEach((x, i) => { x.no = i + 1; });
  c.startDate = sorted[0].date; c.endDate = sorted[sorted.length - 1].date;
  const unheld = sorted.filter((x) => !x.held);
  if (unheld.length && unheld.every((x) => x.teacherId === tch.id)) c.teacherId = tch.id;
  updateMakeupResults(db, c.id);
  return `Đã đổi buổi ${s.no} của lớp ${c.code} sang ${U.dmy(p.date)} ${p.start}-${p.end}`;
}); };

/* Đổi giáo viên (và tùy chọn trợ giảng) cho toàn bộ các buổi chưa diễn ra của lớp Mở đăng ký / Đang học */
R.reassignTeacher = (db, u, classId, { teacherId, assistantId, reason }) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp');
  checkBranchAccess(u, c.branchId);
  if (!['Mở đăng ký', 'Đang học'].includes(c.status)) fail('Chỉ đổi giáo viên cho lớp đang mở đăng ký hoặc đang học.');
  if (!String(reason || '').trim()) fail('Nhập lý do đổi giáo viên.');
  const tch = R.must(db, 'teachers', teacherId, 'giáo viên');
  if (tch.status !== 'Đang dạy') fail('Giáo viên này hiện không nhận lớp.');
  const unheld = R.sessions(db, classId).filter((s) => !s.held);
  if (!unheld.length) fail('Lớp không còn buổi học nào chưa diễn ra để đổi giáo viên.');
  const updateAsst = assistantId !== undefined;
  for (const s of unheld) {
    const nextAsst = updateAsst ? assistantId : (s.assistantId || '');
    const t = { date: s.date, start: s.start, end: s.end, assistantId: nextAsst };
    const cf = R.resourceConflicts(db, [t], s.roomId, tch.id, null, s.id);
    if (cf.length) fail(`Không thể đổi giáo viên (buổi ${s.no} ngày ${U.dmy(s.date)}): ` + cf.slice(0, 2).join('; ') + '.');
  }
  const cleanReason = String(reason).trim();
  let changed = 0;
  for (const s of unheld) {
    const nextAsst = updateAsst ? assistantId : (s.assistantId || '');
    if (s.teacherId === tch.id && (s.assistantId || '') === nextAsst) continue;
    s.history = (s.history || []).concat({ at: U.today(), by: u.name, reason: cleanReason, from: { date: s.date, start: s.start, end: s.end, roomId: s.roomId, teacherId: s.teacherId, assistantId: s.assistantId } });
    s.teacherId = tch.id;
    s.assistantId = nextAsst;
    changed++;
  }
  const metaChanged = c.teacherId !== tch.id || (updateAsst && (c.assistantId || '') !== assistantId);
  if (!changed && !metaChanged) fail('Giáo viên và trợ giảng không thay đổi.');
  c.teacherId = tch.id;
  if (updateAsst) c.assistantId = assistantId;
  return changed ? `Đã chuyển ${changed} buổi còn lại của lớp ${c.code} sang giáo viên ${tch.name}` : `Đã cập nhật giáo viên phụ trách lớp ${c.code} thành ${tch.name}`;
}); };

R.cancelClass = (db, u, classId) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const c = R.must(db, 'classes', classId, 'lớp');
  checkBranchAccess(u, c.branchId);
  const emptyUnheldRunning = c.status === 'Đang học' && R.held(db, classId) === 0 && R.confirmed(db, classId).length === 0;
  if (!['Nháp', 'Mở đăng ký'].includes(c.status) && !emptyUnheldRunning) fail('Chỉ hủy được lớp chưa khai giảng (hoặc lớp chưa học buổi nào và không còn học viên đang học).');
  for (const e of db.enrollments.filter((x) => x.classId === classId && LIVE.includes(x.status))) { // tiền đã đóng -> số dư học viên
    const back = R.paid(db, e.id); if (back > 0) R._balance(db, e.studentId, back, 'Hoàn từ hủy lớp', `Lớp ${c.code}`, u.name, e.id);
    e.status = 'Đã hủy'; e.cancelNote = 'Lớp bị hủy'; R._dropMakeups(db, e.id, 'Lớp bị hủy');
  }
  R._dropClassRequests(db, classId, 'Lớp bị hủy');
  db.sessions = db.sessions.filter((s) => s.classId !== classId);
  c.status = 'Đã hủy'; return c;
}); };

/* ---------- đăng ký học & học phí ---------- */
/* Kiểm tra điều kiện đưa học viên vào lớp – dùng chung cho ghi danh, chuyển lớp, học lại (excludeEid = đăng ký cũ được bỏ qua) */
R.enrollCheck = (db, studentId, classId, excludeEid) => {
  const st = R.must(db, 'students', studentId, 'học viên'), c = R.must(db, 'classes', classId, 'lớp');
  if (st.status !== 'Hoạt động') fail('Hồ sơ học viên đang ngừng hoạt động.');
  if (!['Mở đăng ký', 'Đang học'].includes(c.status)) fail('Lớp chưa mở đăng ký hoặc đã đóng đăng ký.');
  if (c.status === 'Đang học' && R.held(db, classId) > CFG.lateJoin) fail(`Lớp đã học quá ${CFG.lateJoin} buổi, không nhận thêm học viên.`);
  const live = R.live(db, classId), cap = R.classMax(c);
  if (live.some((e) => e.studentId === studentId && e.id !== excludeEid)) fail('Học viên đã đăng ký lớp này.');
  if (live.length >= cap) fail(`Lớp đã hết chỗ (đủ sĩ số tối đa ${cap}).`);
  const room = c.roomId ? R.by(db, 'rooms', c.roomId) : null;
  if (room && live.length >= room.capacity) fail(`Phòng học ${room.name} đã hết chỗ (sức chứa ${room.capacity}).`);
  for (const s of R.sessions(db, classId).filter((s) => !s.held)) {
    const sessionRoom = R.by(db, 'rooms', s.roomId);
    if (sessionRoom && R.seatsNeeded(db, s, live.length + 1, null, excludeEid) > sessionRoom.capacity) {
      fail(`Buổi ${s.no} ngày ${U.dmy(s.date)} đã hết chỗ ở phòng ${sessionRoom.name} khi tính cả học viên học bù.`);
    }
  }
  const dup = db.enrollments.find((e) => e.id !== excludeEid && e.studentId === studentId && LIVE.includes(e.status) && (() => { const o = R.by(db, 'classes', e.classId); return o.courseId === c.courseId && o.termId === c.termId; })());
  if (dup) fail('Học viên đã đăng ký khóa học này trong đợt này ở lớp khác.');
  const cf = R.studentConflict(db, studentId, classId, excludeEid); if (cf) fail(cf);
  return { st, c };
};
R._enroll = (db, studentId, classId, { leadId, renewFrom } = {}) => {
  const { st, c } = R.enrollCheck(db, studentId, classId, null);
  const lead = leadId ? R.must(db, 'leads', leadId, 'khách tư vấn') : null;
  if (lead && lead.studentId !== studentId) fail('Khách tư vấn không khớp với hồ sơ học viên.');
  if (lead && db.enrollments.some((e) => e.leadId === lead.id && LIVE.includes(e.status))) fail('Khách này đã được ghi danh từ hồ sơ tư vấn.');
  const previous = renewFrom ? R.must(db, 'enrollments', renewFrom, 'đăng ký cũ') : null;
  if (previous && (previous.studentId !== studentId || previous.status !== 'Hoàn thành')) fail('Chỉ đăng ký tiếp từ khóa đã hoàn thành của học viên.');
  const today = U.today();
  const heldToday = R.sessions(db, classId).filter((s) => s.held && s.date === today).map((s) => s.id);
  const e = { id: U.id('en'), studentId, classId, fee: R.by(db, 'courses', c.courseId).fee, status: 'Chờ đóng phí', createdAt: today, ...(heldToday.length ? { joinedAfterHeld: heldToday } : {}) };
  if (lead) e.leadId = lead.id;
  if (previous) e.renewedFrom = previous.id;
  const placement = lead?.placement || (!db.enrollments.some((x) => x.studentId === studentId) ? st.placement : null);
  const max = R.examMax(R.by(db, 'courses', c.courseId));
  if (placement && placement.max === max) {
    e.entryScore = placement.score; e.entrySkills = { ...placement.skills };
  }
  db.enrollments.push(e); return e;
};
R.enroll = (db, u, studentId, classId, options) => {
  R.need(u, 'enroll');
  checkBranchAccess(u, R.by(db, 'classes', classId)?.branchId);
  return R.atomic(db, () => R._enroll(db, studentId, classId, options));
};
R.enrollMany = (db, u, classId, studentIds) => {
  R.need(u, 'enroll');
  checkBranchAccess(u, R.by(db, 'classes', classId)?.branchId);
  if (!Array.isArray(studentIds) || !studentIds.length) fail('Chọn ít nhất một học viên để đăng ký.');
  if (new Set(studentIds).size !== studentIds.length) fail('Danh sách đăng ký có học viên bị lặp.');
  return R.atomic(db, () => studentIds.map((id) => {
    const student = R.must(db, 'students', id, 'học viên');
    try { return R._enroll(db, id, classId); }
    catch (e) {
      if (!(e instanceof RuleError)) throw e;
      fail(`${student.name} (${student.code}) – ${e.message}`);
    }
  }));
};

R.refresh = (db, e) => {
  if (e.status === 'Chờ đóng phí' && R.paid(db, e.id) >= e.fee * CFG.minPaidPct) {
    const today = U.today(), time = U.clock();
    const earlier = R.sessions(db, e.classId).filter((s) => s.date === today && s.held).map((s) => s.id);
    if (earlier.length) e.joinedAfterHeld = [...new Set([...(e.joinedAfterHeld || []), ...earlier])];
    e.status = 'Đã xác nhận'; e.confirmedAt = today; e.confirmedTime = time;
  }
};
R.receiptSequence = (db) => db.payments.reduce((seq, p) => {
  const match = /^PT(\d+)$/i.exec(String(p.no || '').trim()), number = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(number) ? Math.max(seq, number) : seq;
}, Number.isSafeInteger(db.meta.receiptSeq) ? Math.max(0, db.meta.receiptSeq) : 0);
R._pay = (db, e, amount, method, type, note, by) => {
  const next = R.receiptSequence(db) + 1;
  if (!Number.isSafeInteger(next)) fail('Không thể tạo số phiếu thu mới.');
  db.meta.receiptSeq = next;
  const p = { id: U.id('pt'), no: 'PT' + String(db.meta.receiptSeq).padStart(5, '0'), enrollmentId: e.id, studentId: e.studentId, amount, method, type, note: note || '', date: U.today(), by: by || '' };
  if (R.hasExitSettlement(e)) p.afterExit = true;
  db.payments.push(p); R.refresh(db, e); return p;
};
R.addPayment = (db, u, eid, { amount, method, note }) => { R.need(u, 'pay'); return R.atomic(db, () => {
  const e = R.must(db, 'enrollments', eid, 'đăng ký học'); amount = Math.round(Number(amount));
  checkEnrollmentBranch(db, u, e);
  checkHold(db, e);
  if (!R.canCollect(e)) fail('Đăng ký này không còn ở trạng thái thu phí.');
  if (!R.METHODS.includes(method)) fail('Hình thức thanh toán không hợp lệ.');
  if (!Number.isFinite(amount) || !(amount > 0)) fail('Số tiền phải là số lớn hơn 0.');
  if (amount > R.due(db, e)) fail(`Số tiền vượt quá khoản còn phải đóng (${U.vnd(R.due(db, e))}).`);
  if (method === 'Số dư') {
    const st = R.by(db, 'students', e.studentId);
    const balance = st.balance || 0;
    if (amount > balance) fail(`Số dư của học viên không đủ (${U.vnd(balance)}).`);
    const allocations = balanceHistory(db).draw(st, amount);
    const payment = R._pay(db, e, amount, method, 'Trừ số dư', note, u.name);
    const row = R._balance(db, st.id, -amount, 'Trừ số dư học phí', `Lớp ${R.by(db, 'classes', e.classId).code}`, u.name, e.id);
    Object.assign(row, { paymentId: payment.id, allocations });
    return payment;
  }
  return R._pay(db, e, amount, method, 'Thu', note, u.name);
}); };
/* Ghi nhận giao dịch chuyển khoản ngân hàng qua mã QR (SePay):
 * - Chống ghi trùng theo bankTxnId trên bảng payments
 * - Nếu chuyển đúng hoặc thiếu: thu đúng số tiền thực nhận (giữ nguyên luật đóng theo đợt & xác nhận chỗ >= 50%)
 * - Nếu chuyển thừa so với công nợ còn lại: thu hết công nợ lớp và tự động cộng phần dư vào Số dư học viên (ledger) */
R.addBankTransfer = (db, u, eid, { amount, orderCode, bankTxnId, referenceCode, note }) => { R.need(u, 'pay'); return R.atomic(db, () => {
  const e = R.must(db, 'enrollments', eid, 'đăng ký học');
  checkEnrollmentBranch(db, u, e);
  amount = Math.round(Number(amount));
  if (!Number.isFinite(amount) || !(amount > 0)) fail('Số tiền chuyển khoản phải lớn hơn 0.');
  const txnKey = String(bankTxnId || '').trim();
  if (txnKey && (
    db.payments.some((p) => !p.voided && p.bankTxnId === txnKey)
    || (db.ledger || []).some((l) => l.bankTxnId === txnKey)
  )) {
    fail(`Giao dịch ngân hàng ${txnKey} đã được ghi nhận trước đó.`);
  }
  const due = R.canCollect(e) ? R.due(db, e) : 0;
  const expiredHold = holdExpired(db, e, U.today());
  const tag = [orderCode ? `QR ${orderCode}` : 'QR SePay', referenceCode ? `Ref ${referenceCode}` : '', note || ''].filter(Boolean).join(' · ');
  // Nếu đăng ký đã hết hạn giữ chỗ hoặc không còn công nợ để thu: không làm mất tiền khách, cộng toàn bộ vào Số dư học viên
  if (expiredHold || due <= 0) {
    const cls = R.by(db, 'classes', e.classId);
    const row = R._balance(db, e.studentId, amount, 'Chuyển khoản QR cộng vào số dư', `${tag}${cls ? ` · Lớp ${cls.code}` : ''}`, u.name, e.id);
    if (txnKey) row.bankTxnId = txnKey;
    if (orderCode) row.qrOrderCode = String(orderCode);
    return { payment: null, applied: 0, excess: amount, toBalanceOnly: true };
  }
  const applied = Math.min(amount, due);
  const excess = Math.max(0, amount - applied);
  const payment = R._pay(db, e, applied, 'Chuyển khoản', 'Thu', tag, u.name);
  if (orderCode) payment.qrOrderCode = String(orderCode);
  if (txnKey) payment.bankTxnId = txnKey;
  if (referenceCode) payment.bankRef = String(referenceCode);
  if (excess > 0) {
    const cls = R.by(db, 'classes', e.classId);
    const row = R._balance(db, e.studentId, excess, 'Chuyển khoản QR dư cộng vào số dư', `${tag}${cls ? ` · Lớp ${cls.code}` : ''}`, u.name, e.id);
    if (txnKey) row.bankTxnId = txnKey;
    if (orderCode) row.qrOrderCode = String(orderCode);
  }
  return { payment, applied, excess, toBalanceOnly: false };
}); };
R._credit = (db, e, amount, note, sourceId) => { // đưa khoản tiền đã có vào đăng ký mới; phần dư vẫn gắn với lớp cũ
  const use = Math.min(amount, e.fee);
  if (use > 0) R._pay(db, e, use, 'Chuyển nội bộ', 'Chuyển nội bộ', note, 'Hệ thống');
  else R.refresh(db, e);
  if (amount > use) R._balance(db, e.studentId, amount - use, 'Phần dư cộng vào số dư', note, 'Hệ thống', sourceId);
};

/* ---------- yêu cầu đặc biệt: bảo lưu / chuyển lớp / học bù ---------- */
R.V = {
  reserve(db, d) {
    const e = R.must(db, 'enrollments', d.enrollmentId, 'đăng ký học');
    if (e.status !== 'Đã xác nhận') fail('Chỉ bảo lưu được khi học viên đang học (đã đóng tối thiểu ' + CFG.minPaidPct * 100 + '% học phí).');
    const c = R.by(db, 'classes', e.classId);
    if (c.status !== 'Đang học') fail('Chỉ bảo lưu cho lớp đang học. Lớp chưa khai giảng thì hủy đăng ký/chuyển lớp.');
    const total = R.sessions(db, c.id).length, done = R.heldFor(db, e);
    if (total && done / total > CFG.maxReservePct) fail(`Đã học ${done}/${total} buổi, vượt ${CFG.maxReservePct * 100}% nên không được bảo lưu.`);
    if (done === 0 && e.fee > 0 && R.paid(db, e.id) === 0) fail('Học viên chưa đóng học phí và chưa học buổi nào – hãy hủy đăng ký thay vì bảo lưu.');
    return { e, c, total, done };
  },
  transfer(db, d) {
    const e = R.must(db, 'enrollments', d.enrollmentId, 'đăng ký học');
    checkHold(db, e);
    if (!['Chờ đóng phí', 'Đã xác nhận'].includes(e.status)) fail('Đăng ký này không thể chuyển lớp (phải đang học hoặc chờ đóng phí).');
    const from = R.by(db, 'classes', e.classId), to = R.must(db, 'classes', d.toClassId, 'lớp đích');
    if (!['Mở đăng ký', 'Đang học'].includes(from.status)) fail('Lớp hiện tại không còn ở trạng thái cho phép chuyển lớp.');
    if (to.id === from.id) fail('Lớp đích trùng lớp hiện tại.');
    const fc = R.by(db, 'courses', from.courseId), tc = R.by(db, 'courses', to.courseId);
    if (fc.level !== tc.level) fail(`Lớp đích khác trình độ (${fc.name} → ${tc.name}). Chỉ chuyển giữa các khóa cùng trình độ.`);
    R.enrollCheck(db, e.studentId, to.id, e.id); // cùng luật với ghi danh: học viên hoạt động, lớp mở, còn chỗ, không trùng khóa/đợt, không trùng lịch
    const pct = R.discountPct(e), newFee = R.transferFee(db, e, to);
    return { e, from, to, fc, tc, pct, newFee, diff: newFee - e.fee };
  },
  cancel(db, d) {
    const e = R.must(db, 'enrollments', d.enrollmentId, 'đăng ký học');
    checkHold(db, e);
    if (!['Chờ đóng phí', 'Đã xác nhận'].includes(e.status)) fail('Chỉ hủy được đăng ký đang chờ đóng phí hoặc đang học.');
    const c = R.by(db, 'classes', e.classId);
    if (!['Mở đăng ký', 'Đang học'].includes(c.status)) fail('Lớp không còn ở trạng thái cho phép hủy đăng ký.');
    return { e, c, paid: R.paid(db, e.id), studied: R.studied(db, e), refund: R.refundable(db, e) };
  },
  makeup(db, d, r) {
    const e = R.must(db, 'enrollments', d.enrollmentId, 'đăng ký học');
    if (e.status !== 'Đã xác nhận') fail('Chỉ học viên đang học mới được đăng ký học bù.');
    const missed = R.by(db, 'sessions', d.missedSessionId), target = R.by(db, 'sessions', d.targetSessionId);
    if (!missed || !target) fail('Chưa chọn buổi vắng và buổi học bù.');
    if (missed.classId !== e.classId) fail('Buổi vắng phải thuộc lớp học của đăng ký này.');
    if (!db.attendance.find((a) => a.sessionId === missed.id && a.enrollmentId === e.id && !a.makeupReq && R.isAbsent(a.status))) fail('Buổi này học viên không ở trạng thái vắng.');
    const mc = R.by(db, 'classes', missed.classId), tc = R.by(db, 'classes', target.classId);
    if (mc.courseId !== tc.courseId) fail('Buổi học bù phải thuộc cùng khóa học.');
    if (mc.id === tc.id) fail('Học bù phải sắp xếp ở lớp khác cùng khóa học.');
    if (tc.status !== 'Đang học') fail('Lớp học bù phải đang học.');
    if (target.held || target.date < U.today() || (target.date === U.today() && target.start < U.clock())) fail('Buổi học bù phải ở tương lai.');
    const today = U.today();
    const mine = db.requests.filter((x) => x.id !== r?.id && x.data?.enrollmentId === e.id && makeupActive(db, x, today));
    if (mine.some((x) => x.data.missedSessionId === missed.id)) fail('Buổi vắng này đã có yêu cầu học bù.');
    if (mine.length >= CFG.maxMakeup) fail(`Mỗi đăng ký chỉ học bù tối đa ${CFG.maxMakeup} buổi.`);
    const room = R.by(db, 'rooms', target.roomId);
    if (R.seatsNeeded(db, target, R.live(db, tc.id).length, r?.id) >= room.capacity) fail('Buổi học bù đã hết chỗ.');
    const cf = R.studentConflictWith(db, e.studentId, [target], { excludeReq: r && r.id }); // gồm cả các buổi học bù khác đã/đang xin
    if (cf) fail(cf);
    return { e, missed, target, mc, tc };
  },
};

const makeupActive = (db, r, today) => r.type === 'makeup' && ['Chờ duyệt', 'Đã duyệt'].includes(r.status) && !expiredMakeup(db, r, today);
const closeExpiredMakeup = (r) => {
  r.status = 'Đã hủy';
  r.note = 'Buổi học bù đã qua ngày mà chưa ghi nhận điểm danh cho học viên.';
};
R.makeupResult = (db, r) => {
  const s = R.by(db, 'sessions', r.data.targetSessionId), c = s && R.by(db, 'classes', s.classId);
  return c ? `Học bù buổi ${s.no} lớp ${c.code} ngày ${U.dmy(s.date)}, ${s.start}–${s.end}.` : r.result;
};
const updateMakeupResults = (db, classId) => {
  const ids = new Set(R.sessions(db, classId).map((s) => s.id));
  for (const r of db.requests) {
    if (r.type === 'makeup' && r.status === 'Đã duyệt' && ids.has(r.data.targetSessionId)) r.result = R.makeupResult(db, r);
  }
};

/* Buổi vắng chưa có lịch học bù còn hiệu lực hoặc kết quả học bù đã ghi nhận. */
R.makeupMissed = (db, eid) => {
  const today = U.today();
  const used = db.requests.filter((r) => r.data?.enrollmentId === eid && makeupActive(db, r, today)).map((r) => r.data.missedSessionId);
  return db.attendance.filter((a) => a.enrollmentId === eid && !a.makeupReq && R.isAbsent(a.status) && !used.includes(a.sessionId)).map((a) => R.by(db, 'sessions', a.sessionId)).filter(Boolean);
};

R.X = { // thực thi sau khi duyệt
  reserve(db, ctx, r) {
    const { e, total, done } = ctx, studied = R.studied(db, e), credit = R.refundable(db, e); // tiền đã đóng trừ giá trị buổi đã học
    e.status = 'Bảo lưu'; e.settledFee = studied; R._dropMakeups(db, e.id, 'Học viên bảo lưu');
    const rv = { id: U.id('rv'), studentId: e.studentId, enrollmentId: e.id, credit, createdAt: U.today(), expires: U.addMonths(U.today(), CFG.reserveMonths), status: 'Đang bảo lưu' };
    db.reservations.push(rv); r.result = `Giữ lại ${U.vnd(credit)} (còn ${total - done}/${total} buổi), hạn đến ${U.dmy(rv.expires)}.`;
    if (R.due(db, e) > 0) r.result += ` Còn phải thu ${U.vnd(R.due(db, e))} cho các buổi đã học.`;
  },
  transfer(db, ctx, r) {
    const { e, from, to, tc, diff, pct, newFee } = ctx, paidAll = R.paid(db, e.id), studied = R.studied(db, e);
    const paid = Math.max(0, paidAll - studied);
    e.status = 'Đã chuyển lớp'; e.movedTo = to.id; e.settledFee = studied; R._dropMakeups(db, e.id, 'Học viên chuyển lớp');
    const today = U.today();
    const heldToday = R.sessions(db, to.id).filter((s) => s.held && s.date === today).map((s) => s.id);
    const n = { id: U.id('en'), studentId: e.studentId, classId: to.id, fee: newFee, status: 'Chờ đóng phí', createdAt: today, transferredFrom: e.id, ...(heldToday.length ? { joinedAfterHeld: heldToday } : {}) };
    if (e.leadId) n.leadId = e.leadId;
    if (e.renewedFrom) n.renewedFrom = e.renewedFrom;
    if (from.courseId === to.courseId) copyEntryScores(e, n);
    if (pct > 0) {
      const amount = tc.fee - newFee;
      n.listFee = tc.fee;
      n.discount = { ...e.discount, amount, ...(e.discount?.kind === 'amt' ? { value: amount } : {}), note: 'Giữ nguyên tỷ lệ giảm khi chuyển lớp' };
    }
    db.enrollments.push(n); R._credit(db, n, paid, 'Chuyển từ lớp ' + from.code, e.id);
    const after = R.due(db, n);
    r.result = `${from.code} → ${to.code}. Chênh lệch ${diff >= 0 ? '+' : '−'}${U.vnd(Math.abs(diff))}${paidAll > paid ? ` (đã trừ ${U.vnd(paidAll - paid)} giá trị buổi đã học)` : ''}; ` + (after > 0 ? `học viên còn phải đóng ${U.vnd(after)}.` : 'không phải đóng thêm' + (paid > newFee ? `, ${U.vnd(paid - newFee)} được cộng vào số dư.` : '.'));
    if (R.due(db, e) > 0) r.result += ` Lớp cũ còn phải thu ${U.vnd(R.due(db, e))} cho các buổi đã học.`;
  },
  cancel(db, ctx, r) {
    const { e, c, paid, studied, refund } = ctx;
    e.status = 'Đã hủy'; e.cancelNote = 'Hủy đăng ký theo yêu cầu'; e.settledFee = studied; R._dropMakeups(db, e.id, 'Đăng ký đã hủy');
    if (refund > 0) R._balance(db, e.studentId, refund, 'Hoàn từ hủy đăng ký', `Lớp ${c.code}`, 'Duyệt yêu cầu hủy', e.id);
    r.result = `Hủy đăng ký lớp ${c.code}. Đã đóng ${U.vnd(paid)}, trừ giá trị buổi đã học ${U.vnd(studied)}, hoàn ${U.vnd(refund)} vào số dư học viên.`;
    if (R.due(db, e) > 0) r.result += ` Còn phải thu ${U.vnd(R.due(db, e))} cho các buổi đã học.`;
  },
  makeup(db, ctx, r) { r.result = R.makeupResult(db, r); },
};

const EXIT_TYPES = ['reserve', 'transfer', 'cancel'];
function requestBranches(db, data) {
  const e = R.by(db, 'enrollments', data.enrollmentId), target = R.by(db, 'sessions', data.targetSessionId);
  return [e?.classId, data.toClassId, target?.classId].map((id) => R.by(db, 'classes', id)?.branchId).filter(Boolean);
}
R.canDecideRequest = (db, user, request) => {
  const branches = requestBranches(db, request.data);
  if (isOwner(user)) return new Set(branches).size > 1;
  return R.can(user, 'approve') && branches.length > 0 && branches.every((id) => id === branchOfManager(user));
};
R.createRequest = (db, u, type, data, reason) => { R.need(u, 'request'); return R.atomic(db, () => {
  if (!R.V[type]) fail('Loại yêu cầu không hợp lệ.');
  R.V[type](db, data, null);
  if (type === 'makeup') {
    const today = U.today();
    for (const r of db.requests) if (r.data?.enrollmentId === data.enrollmentId
      && ['Chờ duyệt', 'Đã duyệt'].includes(r.status) && expiredMakeup(db, r, today)) closeExpiredMakeup(r);
  }
  if (EXIT_TYPES.includes(type) && R.pendingExitRequests(db).has(data.enrollmentId)) fail('Đăng ký này đã có một yêu cầu bảo lưu/chuyển lớp/hủy đang chờ duyệt.');
  if (db.requests.some((x) => x.type === type && x.status === 'Chờ duyệt' && x.data.enrollmentId === data.enrollmentId && (type !== 'makeup' || x.data.missedSessionId === data.missedSessionId))) fail('Đã có yêu cầu cùng loại đang chờ duyệt.');
  if (!String(reason || '').trim()) fail('Vui lòng nhập lý do.');
  const e = R.by(db, 'enrollments', data.enrollmentId);
  if (branchOfUser(u)) {
    checkEnrollmentBranch(db, u, e);
    if (data.toClassId) checkBranchAccess(u, R.by(db, 'classes', data.toClassId)?.branchId);
    if (data.targetSessionId) checkBranchAccess(u, R.by(db, 'classes', R.by(db, 'sessions', data.targetSessionId)?.classId)?.branchId);
  }
  const r = { id: U.id('rq'), type, status: 'Chờ duyệt', studentId: e.studentId, data, reason: reason.trim(), createdBy: u.name, createdAt: U.today() };
  db.requests.push(r); return r;
}); };
R.approve = (db, u, rid, note) => R.atomic(db, () => {
  if (!isOwner(u)) R.need(u, 'approve');
  const r = R.must(db, 'requests', rid, 'yêu cầu');
  if (!R.canDecideRequest(db, u, r)) fail('Bạn không có quyền duyệt yêu cầu này.');
  if (r.status !== 'Chờ duyệt') fail('Yêu cầu đã được xử lý.');
  const ctx = R.V[r.type](db, r.data, r); R.X[r.type](db, ctx, r);
  Object.assign(r, { status: 'Đã duyệt', decidedBy: u.name, decidedAt: U.today(), note: note || '' }); return r;
});
R.reject = (db, u, rid, note) => {
  if (!isOwner(u)) R.need(u, 'approve');
  const r = R.must(db, 'requests', rid, 'yêu cầu');
  if (!R.canDecideRequest(db, u, r)) fail('Bạn không có quyền duyệt yêu cầu này.');
  if (r.status !== 'Chờ duyệt') fail('Yêu cầu đã được xử lý.');
  if (!String(note || '').trim()) fail('Nhập lý do từ chối.');
  Object.assign(r, { status: 'Từ chối', decidedBy: u.name, decidedAt: U.today(), note }); return r; };

R.resume = (db, u, rvId, classId) => { R.need(u, 'enroll'); return R.atomic(db, () => {
  const rv = R.must(db, 'reservations', rvId, 'phiếu bảo lưu');
  if (rv.status !== 'Đang bảo lưu') fail('Phiếu bảo lưu này không còn hiệu lực.');
  if (rv.expires < U.today()) fail('Phiếu bảo lưu đã hết hạn ' + U.dmy(rv.expires) + '.'); // trạng thái Hết hạn do R.syncExpiry ghi nhận, không sửa trong giao dịch bị hủy
  const old = R.by(db, 'enrollments', rv.enrollmentId), oc = R.by(db, 'classes', old.classId), nc = R.must(db, 'classes', classId, 'lớp');
  if (nc.id === oc.id) fail('Học lại sau bảo lưu cần chọn một lớp khác lớp đã bảo lưu.');
  if (nc.courseId !== oc.courseId) fail('Học lại phải chọn lớp cùng khóa học đã bảo lưu.');
  const pct = R.discountPct(old);
  const n = R._enroll(db, rv.studentId, classId); n.resumedFrom = rv.id;
  if (old.leadId) n.leadId = old.leadId;
  copyEntryScores(old, n);
  if (pct > 0) {
    const list = n.fee, newFee = Math.round(list * (1 - pct)), amount = list - newFee;
    n.listFee = list; n.fee = newFee;
    n.discount = { ...old.discount, amount, ...(old.discount?.kind === 'amt' ? { value: amount } : {}), note: 'Giữ nguyên tỷ lệ giảm khi học lại sau bảo lưu' };
  }
  R._credit(db, n, rv.credit, 'Học phí bảo lưu', old.id);
  rv.status = 'Đã học lại'; rv.resumedTo = n.id; return n;
}); };

/* Trạng thái bảo lưu hiển thị: tính từ hạn; syncExpiry ghi nhận vào dữ liệu (gọi ngoài giao dịch nghiệp vụ, vd khi mở ứng dụng) */
R.rvStatus = (rv) => (rv.status === 'Đang bảo lưu' && rv.expires < U.today() ? 'Hết hạn' : rv.status);
R.syncExpiry = (db) => { let n = 0; for (const rv of db.reservations) { const s = R.rvStatus(rv); if (s !== rv.status) { rv.status = s; n++; } } return n; };

/* Giữ chỗ hết hạn: đăng ký chưa đủ mức xác nhận ở lớp chưa khai giảng quá CFG.holdDays ngày thì tự hủy, tiền đã đóng (nếu có) vào số dư */
R.holdDeadline = (db, e) => {
  if (e?.status !== 'Chờ đóng phí' || !(e.fee > 0) || R.by(db, 'classes', e.classId)?.status !== 'Mở đăng ký') return '';
  return typeof e.createdAt === 'string' && validIso(e.createdAt) ? U.addDays(e.createdAt, CFG.holdDays) : '';
};
const holdExpired = (db, e, today) => {
  const deadline = R.holdDeadline(db, e);
  return !!deadline && deadline < today;
};
const checkHold = (db, e) => { if (holdExpired(db, e, U.today())) fail('Đăng ký đã quá hạn giữ chỗ. Vui lòng kiểm tra số dư và ghi danh lại.'); };
R.expireHolds = (db, classId) => {
  let n = 0; const today = U.today();
  for (const e of db.enrollments) {
    if ((classId && e.classId !== classId) || !holdExpired(db, e, today)) continue;
    const c = R.by(db, 'classes', e.classId);
    const paid = R.paid(db, e.id); if (paid > 0) R._balance(db, e.studentId, paid, 'Hoàn từ đăng ký quá hạn giữ chỗ', `Lớp ${c.code}`, 'Hệ thống', e.id);
    e.status = 'Đã hủy'; e.cancelNote = `Quá ${CFG.holdDays} ngày giữ chỗ nhưng chưa đóng đủ ${CFG.minPaidPct * 100}% học phí`; R._dropMakeups(db, e.id, 'Đăng ký đã hủy'); R._dropPendingRequests(db, e.id, 'Đăng ký quá hạn giữ chỗ đã bị hủy'); n++;
  }
  return n;
};
R.syncAuto = (db) => {
  R.migrate(db);
  let repaired = 0; const today = U.today();
  for (const e of db.enrollments) {
    if (e.status !== 'Chờ đóng phí' || e.fee !== 0 || !['Mở đăng ký', 'Đang học'].includes(R.by(db, 'classes', e.classId)?.status)) continue;
    R.refresh(db, e); repaired++;
  }
  const markedMakeups = new Map(db.attendance.filter((a) => a.makeupReq).map((a) => [a.makeupReq, a]));
  for (const r of db.requests) {
    let changed = false;
    const a = r.type === 'makeup' && markedMakeups.get(r.id);
    if (r.status === 'Đã hủy' && a && a.sessionId === r.data.targetSessionId && a.enrollmentId === r.data.enrollmentId) {
      r.status = 'Đã duyệt'; r.data.done = R.isPresent(a.status); changed = true;
    }
    const enrollment = R.by(db, 'enrollments', r.data?.enrollmentId);
    const makeupTarget = R.by(db, 'sessions', r.data?.targetSessionId);
    const target = R.by(db, 'classes', r.data?.toClassId || makeupTarget?.classId);
    if (['Chờ duyệt', 'Đã duyệt'].includes(r.status) && expiredMakeup(db, r, today, makeupTarget)) {
      closeExpiredMakeup(r); changed = true;
    } else if (r.status === 'Chờ duyệt' && (['Hoàn thành', 'Đã hủy', 'Bảo lưu', 'Đã chuyển lớp'].includes(enrollment?.status)
      || makeupTarget?.held || ['Kết thúc', 'Đã hủy'].includes(target?.status))) {
      r.status = 'Đã hủy'; r.note = 'Lớp hoặc đăng ký đã kết thúc hiệu lực'; changed = true;
    } else if (r.type === 'makeup' && r.status === 'Đã duyệt' && !r.data.done && makeupTarget && !makeupTarget.held
      && ['Kết thúc', 'Đã hủy'].includes(target?.status)) {
      r.status = 'Đã hủy'; r.note = 'Lớp học bù đã kết thúc'; changed = true;
    }
    if (r.type === 'makeup' && r.status === 'Đã duyệt' && makeupTarget) {
      const result = R.makeupResult(db, r);
      if (r.result !== result) { r.result = result; changed = true; }
    }
    if (changed) repaired++;
  }
  return { reservations: R.syncExpiry(db), holds: R.expireHolds(db), repaired };
};

/* ---------- điểm danh ---------- */
/* Danh sách điểm danh của một buổi: (1) người đã có bản ghi điểm danh buổi này – dù sau đó chuyển lớp/bảo lưu;
 * (2) học viên đã xác nhận chỗ trước buổi học; (3) học viên được duyệt học bù vào buổi này. */
R.attendees = (db, sessionId) => {
  const s = R.must(db, 'sessions', sessionId, 'buổi học'), rows = [], seen = new Set();
  const add = (e, makeup) => { if (e && !seen.has(e.id)) { seen.add(e.id); rows.push({ e, makeup }); } };
  db.attendance.filter((a) => a.sessionId === sessionId && !a.makeupReq).forEach((a) => add(R.by(db, 'enrollments', a.enrollmentId), null));
  R.confirmed(db, s.classId).filter((e) => eligibleForSession(e, s)).forEach((e) => add(e, null));
  db.requests.filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data.targetSessionId === sessionId)
    .forEach((r) => add(R.by(db, 'enrollments', r.data.enrollmentId), r));
  return rows;
};
R.markAttendance = (db, u, sessionId, entries, reason) => { R.need(u, 'attend'); return R.atomic(db, () => {
  if (!activeTeacher(db, u)) fail('Tài khoản giáo viên đã ngừng hoạt động.');
  const s = R.must(db, 'sessions', sessionId, 'buổi học');
  const cls = R.by(db, 'classes', s.classId);
  const canGrade = R.can(u, 'grade'), branch = branchOfManager(u);
  if (branch && cls.branchId !== branch) fail('Buổi học nằm ngoài phạm vi cơ sở.');
  if (!canGrade && !s.held) fail('Quản lý cơ sở chỉ được sửa điểm danh đã lưu. Giáo viên phụ trách điểm danh buổi học.');
  if (u.role === 'teacher' && s.teacherId !== u.teacherId) fail('Bạn chỉ điểm danh được buổi học do mình phụ trách.');
  if (cls.status === 'Kết thúc') {
    if (u.role !== 'manager') fail('Lớp đã kết thúc: chỉ Quản lý cơ sở được sửa điểm danh.');
    if (!s.held) fail('Lớp đã kết thúc. Chỉ sửa điểm danh các buổi đã tổ chức.');
  }
  else if (cls.status !== 'Đang học') fail('Lớp chưa được xác nhận mở (hoặc đã hủy) nên chưa thể điểm danh.');
  if (s.date > U.today()) fail('Chưa đến ngày học, chưa thể điểm danh.');
  if (s.held && s.date < U.addDays(U.today(), -CFG.attendanceEditDays)) { // sửa điểm danh quá hạn
    if (u.role === 'teacher') fail(`Đã quá ${CFG.attendanceEditDays} ngày kể từ buổi học, chỉ Quản lý cơ sở được sửa điểm danh.`);
    if (!String(reason || '').trim()) fail('Sửa điểm danh quá hạn cần nhập lý do.');
  }
  if (!Array.isArray(entries) || !entries.length) fail('Chưa có dữ liệu điểm danh học viên nào để lưu.');
  const allowed = R.attendees(db, sessionId), seenEntries = new Set();
  for (const en of entries) {
    if (!en || !en.enrollmentId) fail('Dữ liệu điểm danh không hợp lệ.');
    if (seenEntries.has(en.enrollmentId)) fail('Danh sách điểm danh có học viên bị trùng.');
    seenEntries.add(en.enrollmentId);
    const row = allowed.find((a) => a.e.id === en.enrollmentId); if (!row) fail('Học viên không thuộc buổi học này.');
    if (!R.ATTENDANCE.includes(en.status)) fail('Trạng thái điểm danh không hợp lệ.');
    if (!canGrade && en.hw !== undefined) fail('Bạn không có quyền nhập điểm bài tập.');
    const hw = R.parseScore(en.hw, row.e);
    let a = db.attendance.find((x) => x.sessionId === sessionId && x.enrollmentId === en.enrollmentId);
    if (!canGrade && !a) fail('Học viên này chưa được giáo viên điểm danh.');
    const absenceReason = R.isAbsent(en.status) ? String(en.absenceReason ?? a?.absenceReason ?? '').trim() : '';
    if (en.status === 'Nghỉ có phép' && !absenceReason) fail('Vui lòng nhập lý do nghỉ có phép.');
    if (absenceReason.length > 300) fail('Lý do nghỉ tối đa 300 ký tự.');
    if (a && a.status !== en.status && R.isAbsent(a.status) && !R.isAbsent(en.status) && !a.makeupReq) {
      const linked = db.requests.filter((r) => r.type === 'makeup' && ['Chờ duyệt', 'Đã duyệt'].includes(r.status)
        && r.data.enrollmentId === en.enrollmentId && r.data.missedSessionId === sessionId);
      if (linked.some((r) => r.data?.done)) fail('Buổi vắng đã được học bù hoàn tất. Hãy cập nhật điểm danh buổi học bù trước khi sửa buổi gốc.');
      linked.forEach((r) => {
        if (!R.by(db, 'sessions', r.data.targetSessionId)?.held) {
          r.status = 'Đã hủy'; r.note = 'Đã sửa điểm danh buổi gốc thành có tham dự';
        }
      });
    }
    if (!a) { a = { id: U.id('at'), sessionId, enrollmentId: en.enrollmentId, studentId: row.e.studentId }; db.attendance.push(a); }
    if (a.status && a.status !== en.status && s.confirm) { s.confirm = undefined; s.confirmReset = U.today(); } // điểm danh đổi sau khi đã xác nhận: quản lý phải duyệt lại
    if (a.status && (a.status !== en.status || (a.absenceReason || '') !== absenceReason)) {
      a.history = (a.history || []).concat({ at: U.today(), by: u.name, from: a.status, to: en.status, reason: String(reason || ''), fromReason: a.absenceReason || '', toReason: absenceReason });
    }
    if (hw !== undefined) a.hw = hw;   // undefined = không đụng tới điểm cũ; null = xóa điểm
    a.status = en.status;
    if (absenceReason) a.absenceReason = absenceReason; else delete a.absenceReason;
    if (row.makeup) { a.makeupReq = row.makeup.id; row.makeup.data.done = R.isPresent(en.status); }
  }
  s.held = true; return s;
}); };

/* ---------- điểm BTVN, thống kê ca dạy, bảng điểm ---------- */
R.parseScore = (v) => {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > CFG.maxScore) fail(`Điểm BTVN phải là số từ 0 đến ${CFG.maxScore}.`);
  return Math.round(n * 100) / 100;
};
/* "Ca" = một buổi dạy. Chỉ tính buổi đã điểm danh (held) là ca đã dạy. */
R.teacherStats = (db, teacherId, today = U.today()) => {
  const okCls = (s) => {
    const state = R.by(db, 'classes', s.classId)?.status;
    return ['Mở đăng ký', 'Đang học'].includes(state) || (state === 'Kết thúc' && s.held);
  };
  const mine = db.sessions.filter((s) => s.teacherId === teacherId && okCls(s));
  const taught = mine.filter((s) => s.held);
  const month = today.slice(0, 7);
  const pending = mine.filter((s) => !s.held && s.date <= today && R.by(db, 'classes', s.classId).status === 'Đang học');
  const upcoming = mine.filter((s) => !s.held && s.date > today || (!s.held && s.date <= today && R.by(db, 'classes', s.classId).status === 'Mở đăng ký'));
  const byMonth = {}; mine.forEach((s) => { const m = s.date.slice(0, 7), r = byMonth[m] || (byMonth[m] = { month: m, taught: 0, scheduled: 0 }); r.scheduled++; if (s.held) r.taught++; });
  const byClass = {}; mine.forEach((s) => { const r = byClass[s.classId] || (byClass[s.classId] = { cls: R.by(db, 'classes', s.classId), taught: 0, total: 0, pending: 0 }); r.total++; if (s.held) r.taught++; else if (pending.includes(s)) r.pending++; });
  const cf = (s) => (s.confirm && s.confirm.status) || '';
  const confirmed = taught.filter((s) => cf(s) === 'Đã xác nhận').length, rejected = taught.filter((s) => cf(s) === 'Từ chối').length;
  Object.values(byMonth).forEach((r) => { r.confirmed = taught.filter((s) => s.date.slice(0, 7) === r.month && cf(s) === 'Đã xác nhận').length; });
  return {
    confirmed, rejected, awaiting: taught.length - confirmed - rejected,
    taught: taught.length, thisMonth: taught.filter((s) => s.date.slice(0, 7) === month).length, total: mine.length,
    remaining: upcoming.length, pending: pending.length, pendingList: pending.slice().sort((a, b) => a.date.localeCompare(b.date)),
    taughtList: taught.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
    byMonth: Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month)), byClass: Object.values(byClass).sort((a, b) => a.cls.code.localeCompare(b.cls.code)),
  };
};
/* Lớp mà người dùng được xem bảng điểm: giáo viên – lớp mình có dạy; quản lý – mọi lớp đã khai giảng */
R.scoreClasses = (db, u) => {
  if (!activeTeacher(db, u)) return [];
  const branch = branchOfManager(u);
  return db.classes.filter((c) => ['Đang học', 'Kết thúc'].includes(c.status)
    && (!branch || c.branchId === branch)
    && (u.role !== 'teacher' || db.sessions.some((s) => s.classId === c.id && s.teacherId === u.teacherId))).sort((a, b) => a.code.localeCompare(b.code));
};
R.scoreSheet = (db, u, classId) => {
  R.need(u, 'attend');
  const c = R.must(db, 'classes', classId, 'lớp');
  if (!R.scoreClasses(db, u).some((x) => x.id === c.id)) fail('Bạn không có quyền xem bảng điểm của lớp này.');
  const ss = R.sessions(db, classId).slice().sort((a, b) => a.no - b.no), heldCount = ss.filter((s) => s.held).length;
  const rows = db.enrollments.filter((e) => e.classId === classId && R.LIVE.includes(e.status)).map((e) => {
    const st = R.by(db, 'students', e.studentId);
    const madeUp = new Set(db.requests.filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data.enrollmentId === e.id && r.data.done).map((r) => r.data.missedSessionId));
    const cells = ss.map((s) => {
      const a = db.attendance.find((x) => x.sessionId === s.id && x.enrollmentId === e.id && !x.makeupReq);
      return { s, status: a?.status || '', reason: a?.absenceReason || '', hw: a?.hw ?? null, madeUp: !!(a && R.isAbsent(a.status) && madeUp.has(s.id)) };
    });
    const present = cells.filter((x) => R.isPresent(x.status) || x.madeUp).length, absent = cells.filter((x) => R.isAbsent(x.status) && !x.madeUp).length, sc = cells.filter((x) => x.hw !== null).map((x) => x.hw);
    const myHeld = R.heldFor(db, e);
    return { e, st, cells, present, absent, graded: sc.length, myHeld, avg: sc.length ? Math.round((sc.reduce((p, q) => p + q, 0) / sc.length) * 100) / 100 : null, rate: myHeld ? Math.min(100, Math.round((present / myHeld) * 100)) : null };
  }).sort((a, b) => a.st.name.localeCompare(b.st.name, 'vi'));
  const avs = rows.filter((r) => r.avg !== null).map((r) => r.avg), rts = rows.filter((r) => r.rate !== null).map((r) => r.rate);
  return { cls: c, sessions: ss, heldCount, rows, classAvg: avs.length ? Math.round((avs.reduce((p, q) => p + q, 0) / avs.length) * 100) / 100 : null, classRate: rts.length ? Math.round(rts.reduce((p, q) => p + q, 0) / rts.length) : null };
};

/* Dời lịch hàng loạt (nghỉ lễ/Tết): các buổi CHƯA DIỄN RA nằm trong khoảng [from, to] được dời sang các ngày học kế tiếp
 * (theo đúng thứ trong tuần của lớp, sau buổi cuối cùng, tránh khoảng nghỉ, tránh trùng phòng/giáo viên/học viên). Số buổi của lớp giữ nguyên, lớp kết thúc muộn hơn. */
R.BULK_MAX_DAYS = 60;
R._bulkShift = (db, o) => {
  const { from, to } = o, branchId = o.branchId || '', classId = o.classId || '';
  if (!validIso(from) || !validIso(to)) fail('Khoảng ngày nghỉ không hợp lệ.');
  if (to < from) fail('Ngày kết thúc nghỉ phải sau hoặc cùng ngày bắt đầu.');
  if (from < U.today()) fail('Chỉ dời được các buổi từ hôm nay trở đi (ngày bắt đầu nghỉ không được ở quá khứ).');
  if (Math.round((U.parse(to) - U.parse(from)) / 864e5) + 1 > R.BULK_MAX_DAYS) fail(`Khoảng nghỉ tối đa ${R.BULK_MAX_DAYS} ngày.`);
  if (!String(o.reason || '').trim()) fail('Nhập lý do dời lịch (ví dụ: Nghỉ Tết Nguyên đán).');
  if (branchId) R.must(db, 'branches', branchId, 'chi nhánh'); if (classId) R.must(db, 'classes', classId, 'lớp');
  const out = [], classes = db.classes.filter((c) => ['Mở đăng ký', 'Đang học'].includes(c.status) && (!branchId || c.branchId === branchId) && (!classId || c.id === classId));
  for (const c of classes) {
    const all = R.sessions(db, c.id), inRange = (x) => x.date >= from && x.date <= to, moving = all.filter((x) => !x.held && inRange(x)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    if (!moving.length) continue;
    if (!c.weekdays || !c.weekdays.length) fail(`Lớp ${c.code} chưa có lịch theo thứ trong tuần nên không thể dời tự động.`);
    const stay = all.filter((x) => !moving.includes(x)); let cursor = U.addDays(stay.map((x) => x.date).sort().pop() || from, 1);
    for (const sess of moving) {
      let placed = '', tries = 0;
      for (let d = cursor; tries < 200; d = U.addDays(d, 1), tries++) {
        if (inRange({ date: d }) || !c.weekdays.includes(U.dow(d))) continue;
        const t = { date: d, start: sess.start, end: sess.end, assistantId: sess.assistantId };
        if (R.sessions(db, c.id).some((x) => x.id !== sess.id && overlap(x, t))) continue;
        if (R.resourceConflicts(db, [t], sess.roomId, sess.teacherId, null, sess.id).length) continue;
        if (R.live(db, c.id).some((e) => R.studentConflictWith(db, e.studentId, [t], { excludeClass: c.id }))) continue;
        if (db.requests.some((r) => r.type === 'makeup' && r.data.targetSessionId === sess.id && ['Chờ duyệt', 'Đã duyệt'].includes(r.status) && R.studentConflictWith(db, r.studentId, [t], { excludeReq: r.id }))) continue;
        placed = d; break;
      }
      if (!placed) fail(`Không tìm được ngày học bù phù hợp cho buổi ${sess.no} của lớp ${c.code} trong 200 ngày tới (trùng phòng/giáo viên/học viên).`);
      out.push({ sessionId: sess.id, classId: c.id, code: c.code, no: sess.no, from: sess.date, to: placed });
      sess.history = (sess.history || []).concat({ at: U.today(), by: o.by || 'Hệ thống', reason: 'Dời lịch hàng loạt: ' + String(o.reason).trim(), from: { date: sess.date, start: sess.start, end: sess.end, roomId: sess.roomId, teacherId: sess.teacherId } });
      sess.date = placed; cursor = U.addDays(placed, 1);
    }
    R.sessions(db, c.id).slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).forEach((x, i) => { x.no = i + 1; });
    const dates = R.sessions(db, c.id).map((x) => x.date).sort();
    if (dates[0] !== c.startDate) checkTermStart(R.by(db, 'terms', c.termId), dates[0]);
    c.startDate = dates[0]; c.endDate = dates[dates.length - 1];
    updateMakeupResults(db, c.id);
  }
  return out;
};
/* Xem trước (không ghi dữ liệu) */
R.bulkShiftPlan = (db, u, o) => { R.need(u, 'klass'); const work = JSON.parse(JSON.stringify(db)); const plan = R._bulkShift(work, { ...o, by: u.name }); return { plan, classes: new Set(plan.map((x) => x.classId)).size }; };
R.bulkShift = (db, u, o) => { R.need(u, 'klass'); return R.atomic(db, () => {
  const plan = R._bulkShift(db, { ...o, by: u.name }), n = new Set(plan.map((x) => x.classId)).size;
  if (!plan.length) fail('Không có buổi học nào (chưa diễn ra) trong khoảng ngày này để dời.');
  return `Đã dời ${plan.length} buổi của ${n} lớp (${U.dmy(o.from)} – ${U.dmy(o.to)}): ${String(o.reason).trim()}`;
}); };

/* ---------- giảm học phí / học bổng và chia đợt đóng tiền ---------- */
/* e.fee là số tiền học viên phải đóng (đã trừ giảm giá). e.listFee = giá niêm yết, e.discount = { kind, value, amount, reason, by, at }. */
R.discountPct = (e) => (e.discount && e.listFee ? e.discount.amount / e.listFee : 0);
R.transferFee = (db, e, toClass) => Math.round(R.by(db, 'courses', toClass.courseId).fee * (1 - R.discountPct(e)));
R.setDiscount = (db, u, eid, { kind, value, reason }) => { R.need(u, 'discount'); return R.atomic(db, () => {
  const e = R.must(db, 'enrollments', eid, 'đăng ký học');
  checkEnrollmentBranch(db, u, e);
  checkHold(db, e);
  if (!R.COLLECTIBLE.includes(e.status)) fail('Chỉ áp dụng giảm học phí cho đăng ký đang học, chờ đóng phí hoặc đã hoàn thành.');
  const list = e.listFee || e.fee, v = Number(value), paid = R.paid(db, e.id);
  if (!['pct', 'amt'].includes(kind)) fail('Chọn hình thức giảm: theo phần trăm hoặc theo số tiền.');
  if (!Number.isFinite(v) || v < 0) fail('Mức giảm phải là số không âm.');
  if (kind === 'pct' && v > 100) fail('Giảm theo phần trăm tối đa 100%.');
  if (kind === 'pct' && !Number.isInteger(v)) fail('Phần trăm giảm phải là số nguyên.');
  const amount = kind === 'pct' ? Math.round(list * v / 100) : Math.round(v);
  if (amount > list) fail(`Số tiền giảm không được vượt học phí niêm yết (${U.vnd(list)}).`);
  const c = R.by(db, 'classes', e.classId), hadPlan = !!(e.plan && e.plan.length);
  if (amount === 0) { // bỏ giảm giá, trả về giá niêm yết
    if (!e.discount) fail('Đăng ký này chưa có giảm học phí.');
    e.fee = list; delete e.listFee; delete e.discount;
    if (hadPlan) delete e.plan;
    if (e.status === 'Đã xác nhận' && c && c.status === 'Mở đăng ký' && paid < e.fee * CFG.minPaidPct) {
      e.status = 'Chờ đóng phí'; delete e.confirmedAt; delete e.confirmedTime;
    }
    return `Đã bỏ giảm học phí, học phí về ${U.vnd(list)}${hadPlan ? ' (kế hoạch chia đợt đã bị xóa, hãy lập lại)' : ''}`;
  }
  if (!String(reason || '').trim() || String(reason).trim().length < 3) fail('Nhập lý do giảm học phí (học bổng, anh em ruột, khuyến mãi…).');
  const fee = list - amount;
  if (paid > fee) fail(`Học viên đã đóng ${U.vnd(paid)}, nhiều hơn học phí sau giảm (${U.vnd(fee)}). Hãy hủy phiếu thu hoặc hoàn tiền trước.`);
  e.listFee = list; e.fee = fee; e.discount = { kind, value: v, amount, reason: String(reason).trim(), by: u.name, at: U.today() };
  if (hadPlan) delete e.plan;
  R.refresh(db, e);
  return `Đã giảm ${U.vnd(amount)} cho ${R.by(db, 'students', e.studentId).name} – học phí còn ${U.vnd(fee)}${hadPlan ? ' (kế hoạch chia đợt đã bị xóa, hãy lập lại)' : ''}`;
}); };
/* Kế hoạch chia đợt: e.plan = [{ due: 'yyyy-mm-dd', amount }]; tổng các đợt phải đúng bằng học phí. Đợt nào đã đóng đủ tính theo tổng tiền đã đóng, lần lượt từ đợt đầu. */
R.PLAN_MAX = 12;
R.setPlan = (db, u, eid, items) => { R.need(u, 'pay'); return R.atomic(db, () => {
  const e = R.must(db, 'enrollments', eid, 'đăng ký học');
  checkEnrollmentBranch(db, u, e);
  checkHold(db, e);
  if (!R.COLLECTIBLE.includes(e.status)) fail('Chỉ lập kế hoạch đóng tiền cho đăng ký đang học, chờ đóng phí hoặc đã hoàn thành.');
  if (!Array.isArray(items) || !items.length) { if (!e.plan) fail('Đăng ký này chưa có kế hoạch chia đợt.'); delete e.plan; return 'Đã xóa kế hoạch chia đợt'; }
  if (items.length > R.PLAN_MAX) fail(`Tối đa ${R.PLAN_MAX} đợt.`);
  const plan = items.map((x, i) => ({ due: String(x.due || ''), amount: Math.round(Number(x.amount)) }));
  plan.forEach((x, i) => { if (!validIso(x.due)) fail(`Đợt ${i + 1}: ngày hạn không hợp lệ.`); if (!Number.isFinite(x.amount) || x.amount <= 0) fail(`Đợt ${i + 1}: số tiền phải lớn hơn 0.`); if (i && x.due < plan[i - 1].due) fail(`Đợt ${i + 1}: hạn phải sau hoặc cùng ngày với đợt trước.`); });
  const sum = plan.reduce((t, x) => t + x.amount, 0);
  if (sum !== e.fee) fail(`Tổng các đợt (${U.vnd(sum)}) phải bằng học phí (${U.vnd(e.fee)}), đang ${sum > e.fee ? 'thừa' : 'thiếu'} ${U.vnd(Math.abs(sum - e.fee))}.`);
  e.plan = plan; return `Đã lập kế hoạch ${plan.length} đợt cho ${R.by(db, 'students', e.studentId).name}`;
}); };
R.planStatus = (db, e, today = U.today(), paid = R.paid(db, e.id)) => {
  if (R.hasExitSettlement(e) || !e.plan || !e.plan.length) return [];
  let cum = 0;
  return e.plan.map((x, i) => { cum += x.amount; const short = Math.max(0, Math.min(x.amount, cum - paid)), state = short === 0 ? 'Đã đóng' : x.due < today ? 'Quá hạn' : x.due <= U.addDays(today, 3) ? 'Sắp đến hạn' : 'Chưa đến hạn'; return { no: i + 1, ...x, cum, short, state }; });
};
R.receivables = (db, today = U.today()) => {
  const classes = new Map(db.classes.map((c) => [c.id, c]));
  const paidByEnrollment = new Map();
  for (const p of db.payments) {
    if (!p.voided) paidByEnrollment.set(p.enrollmentId, (paidByEnrollment.get(p.enrollmentId) || 0) + p.amount);
  }
  return db.enrollments.flatMap((e) => {
    if (!R.canCollect(e)) return [];
    const cls = classes.get(e.classId), paid = paidByEnrollment.get(e.id) || 0;
    const due = Math.max(0, R.feeToCollect(e) - paid);
    if (!cls || cls.status === 'Đã hủy' || !due) return [];
    return [{ e, cls, paid, due, plan: R.planStatus(db, e, today, paid), recruiting: cls.status === 'Mở đăng ký' }];
  });
};
R.savePlacementRequest = (db, user, data) => {
  R.need(user, 'enroll');
  const { studentId, branchId, courseId, termId, ownerId, from = '', to = '' } = data;
  const student = R.must(db, 'students', studentId, 'học viên');
  if (student.status !== 'Hoạt động') fail('Học viên đã ngừng hoạt động.');
  R.must(db, 'branches', branchId, 'chi nhánh');
  R.must(db, 'courses', courseId, 'khóa học');
  R.must(db, 'terms', termId, 'đợt đào tạo');
  if (branchOfUser(user) && branchOfUser(user) !== branchId) fail('Chi nhánh nằm ngoài phạm vi quản lý.');
  const owner = (db.leadStaff || db.users).find((u) => u.id === ownerId);
  if (!owner || owner.pendingSetup || !R.can(owner, 'enroll') || (branchOfUser(owner) && branchOfUser(owner) !== branchId)) fail('Nhân viên phụ trách không hợp lệ.');
  const days = [...new Set(data.days || [])];
  if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) fail('Thứ trong tuần không hợp lệ.');
  if ((from || to) && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(to) || from >= to)) fail('Khung giờ phải có giờ bắt đầu và giờ kết thúc hợp lệ.');
  const same = (row) => row.studentId === studentId && row.branchId === branchId && row.courseId === courseId && row.termId === termId;
  if ((db.placements || []).some((row) => !row.closedAt && row.id !== data.id && same(row))) fail('Đã có nguyện vọng cho học viên, khóa học, chi nhánh và đợt này.');
  const changes = { studentId, branchId, courseId, termId, ownerId, days, from, to, note: String(data.note || '').trim() };
  if (data.id) {
    const current = R.must(db, 'placements', data.id, 'nguyện vọng');
    if (current.closedAt || !same(current)) fail('Nguyện vọng đã đóng hoặc thông tin khóa, đợt, chi nhánh đã thay đổi.');
    Object.assign(current, changes);
  } else {
    (db.placements ??= []).push({ id: U.id('xp'), ...changes, createdAt: U.today() });
  }
  return 'Đã lưu nguyện vọng xếp lớp';
};
R.closePlacement = (db, user, id) => {
  R.need(user, 'enroll');
  const row = R.must(db, 'placements', id, 'nguyện vọng');
  if (row.closedAt || (branchOfUser(user) && branchOfUser(user) !== row.branchId)) fail('Không thể đóng nguyện vọng này.');
  row.closedAt = U.today();
  return 'Đã đóng nguyện vọng xếp lớp';
};
R.pendingExitRequests = (db) => new Map([
  ...(db.blockedExits || []).map((id) => [id, { external: true }]),
  ...db.requests.filter((r) => r.status === 'Chờ duyệt' && EXIT_TYPES.includes(r.type)).map((r) => [r.data.enrollmentId, r])
]);

/* Danh sách đợt cần nhắc (quá hạn hoặc đến hạn trong 3 ngày) */
R.installmentAlerts = (db, today = U.today()) => {
  const out = R.receivables(db, today).flatMap(({ e, plan }) => plan.filter((x) => ['Quá hạn', 'Sắp đến hạn'].includes(x.state)).map((x) => ({ e, ...x })));
  return out.sort((a, b) => a.due.localeCompare(b.due));
};

/* ---------- nhận xét giáo viên, phiếu kết quả, giấy chứng nhận ---------- */
R.REMARK_MAX = 600;
R.saveRemark = (db, u, eid, text) => { R.need(u, 'grade'); return R.atomic(db, () => {
  if (!activeTeacher(db, u)) fail('Tài khoản giáo viên đã ngừng hoạt động.');
  const e = R.must(db, 'enrollments', eid, 'đăng ký học');
  if (!R.LIVE.includes(e.status)) fail('Chỉ nhận xét học viên đang theo học hoặc đã hoàn thành.');
  if (!R.scoreClasses(db, u).some((c) => c.id === e.classId)) fail('Bạn chỉ nhận xét được học viên thuộc lớp mình phụ trách.');
  const t = String(text || '').trim();
  if (t.length > R.REMARK_MAX) fail(`Nhận xét tối đa ${R.REMARK_MAX} ký tự (đang ${t.length}).`);
  if (!t) { delete e.remark; return 'Đã xóa nhận xét'; }
  e.remark = { text: t, by: u.name, at: U.today() }; return `Đã lưu nhận xét cho ${R.by(db, 'students', e.studentId).name}`;
}); };
/* Điều kiện cấp giấy chứng nhận: lớp đã kết thúc, học viên Hoàn thành, chuyên cần đủ ngưỡng. */
R.certCheck = (db, e, row) => {
  const c = R.by(db, 'classes', e.classId);
  if (!c || c.status !== 'Kết thúc') return { ok: false, why: 'Lớp chưa kết thúc' };
  if (e.status !== 'Hoàn thành') return { ok: false, why: 'Học viên chưa ở trạng thái Hoàn thành' };
  if (!row || row.rate === null) return { ok: false, why: 'Chưa có dữ liệu điểm danh' };
  if (row.rate < CFG.certMinAttendance) return { ok: false, why: `Chuyên cần ${row.rate}% (cần ≥ ${CFG.certMinAttendance}%)` };
  return { ok: true, why: '' };
};
/* Dữ liệu in phiếu kết quả của một đăng ký (giáo viên lớp đó hoặc quản lý). */
R.resultSlip = (db, u, eid) => {
  R.need(u, 'attend'); const e = R.must(db, 'enrollments', eid, 'đăng ký học'), sh = R.scoreSheet(db, u, e.classId), row = sh.rows.find((r) => r.e.id === eid);
  if (!row) fail('Học viên không thuộc danh sách lớp này.');
  const c = sh.cls, co = R.by(db, 'courses', c.courseId) || {}, tch = R.by(db, 'teachers', c.teacherId) || {}, br = R.by(db, 'branches', c.branchId) || {}, tm = R.by(db, 'terms', c.termId) || {};
  return { student: row.st, cls: c, course: co, teacher: tch, branch: br, term: tm, sessions: sh.sessions, row, heldCount: sh.heldCount, classAvg: sh.classAvg, classRate: sh.classRate, remark: e.remark || null, cert: R.certCheck(db, e, row) };
};
R.certificate = (db, u, eid) => {
  R.need(u, 'klass'); const d = R.resultSlip(db, u, eid), e = R.by(db, 'enrollments', eid);
  if (!d.cert.ok) fail('Chưa đủ điều kiện cấp giấy chứng nhận: ' + d.cert.why + '.');
  return { ...d, issuedAt: U.today(), no: `CN-${d.cls.code}-${d.student.code}`, enrollment: e };
};

/* ---------- việc cần làm hôm nay (theo vai trò) ---------- */
/* Số buổi vắng liên tiếp gần nhất của một đăng ký (tính cả nghỉ có phép, bỏ qua buổi đã học bù xong). */
R.absentStreak = (db, e) => {
  const madeUp = new Set(db.requests.filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data.enrollmentId === e.id && r.data.done).map((r) => r.data.missedSessionId));
  const held = R.sessions(db, e.classId).filter((s) => s.held).reverse(); let n = 0;
  for (const s of held) {
    const a = db.attendance.find((x) => x.sessionId === s.id && x.enrollmentId === e.id && !x.makeupReq);
    if (!a || !a.status) continue;
    if (R.isAbsent(a.status) && !madeUp.has(s.id)) n++; else break;
  }
  return n;
};
R.todo = (db, u, today = U.today()) => {
  if (!u) return [];
  const out = [], add = (it) => { if (it.count > 0) out.push({ items: [], ...it }); };
  const role = u.role, mgr = role === 'manager', clsOf = (id) => R.by(db, 'classes', id) || {}, stOf = (id) => (R.by(db, 'students', id) || {}).name || '';
  const mineSession = (s) => role !== 'teacher' || s.teacherId === u.teacherId, running = (s) => clsOf(s.classId).status === 'Đang học';
  const lines = (arr, n = 5) => arr.slice(0, n);
  // --- giáo viên / quản lý: điểm danh & chấm công ---
  if (R.can(u, 'grade')) {
    const miss = db.sessions.filter((s) => !s.held && s.date <= today && running(s) && mineSession(s)).sort((a, b) => a.date.localeCompare(b.date));
    add({ key: 'att', tone: miss.some((s) => s.date < today) ? 'rose' : 'amber', icon: 'clipboard-check', count: miss.length, title: 'Buổi chưa điểm danh',
      sub: 'Chưa tính ca đã dạy', href: `#/app/attendance/${miss[0] ? miss[0].id : ''}`, items: lines(miss).map((s) => ({ text: `${U.dmy(s.date)} · ${clsOf(s.classId).code} · buổi ${s.no}`, href: `#/app/attendance/${s.id}` })) });
    if (role === 'teacher') {
      const st = R.teacherStats(db, u.teacherId, today);
      add({ key: 'rej', tone: 'rose', icon: 'circle-exclamation', count: st.rejected, title: 'Ca dạy bị từ chối', sub: 'Xem lý do và cập nhật', href: '#/app/timetable' });
    }
  }
  if (mgr) {
    const aw = db.sessions.filter((s) => s.held && !s.confirm && ['Đang học', 'Kết thúc'].includes(clsOf(s.classId).status));
    add({ key: 'conf', tone: 'amber', icon: 'calendar-check', count: aw.length, title: 'Ca chờ chấm công', sub: 'Đã điểm danh, chờ duyệt', href: '#/app/timekeeping' });
  }
  if (mgr || isOwner(u)) {
    const pending = db.requests.filter((r) => r.status === 'Chờ duyệt' && R.canDecideRequest(db, u, r));
    add({ key: 'req', tone: 'amber', icon: 'envelope-open-text', count: pending.length, title: 'Đơn chờ duyệt', sub: isOwner(u) ? 'Chuyển lớp và học bù liên cơ sở' : 'Bảo lưu, chuyển lớp, học bù, hủy đăng ký', href: '#/app/requests?status=' + encodeURIComponent('Chờ duyệt') });
  }
  // --- lớp sắp khai giảng ---
  if (mgr || role === 'enroll') {
    const opening = db.classes.filter((c) => c.status === 'Mở đăng ký' && c.startDate), low = [], ready = [];
    for (const c of opening) {
      const n = R.confirmed(db, c.id).length, minNeed = R.classMin(c), days = Math.round((U.parse(c.startDate) - U.parse(today)) / 864e5);
      if (n < minNeed && days <= 14) low.push({ c, n, minNeed, days }); else if (n >= minNeed && mgr) ready.push(c);
    }
    add({ key: 'low', tone: low.some((x) => x.days <= 7) ? 'rose' : 'amber', icon: 'users', count: low.length, title: 'Lớp sắp mở thiếu sĩ số', sub: 'Chưa đủ sĩ số tối thiểu để khai giảng', href: '#/app/classes?view=shortage',
      items: lines(low.sort((a, b) => a.days - b.days)).map((x) => ({ text: `${x.c.code}: ${x.n}/${x.minNeed} HV · ${x.days < 0 ? `quá ${-x.days} ngày` : x.days === 0 ? 'khai giảng hôm nay' : `còn ${x.days} ngày`}`, href: `#/app/class/${x.c.id}` })) });
    add({ key: 'ready', tone: 'sky', icon: 'circle-check', count: ready.length, title: 'Lớp đủ sĩ số mở', sub: 'Sẵn sàng xác nhận mở lớp', href: ready[0] ? `#/app/class/${ready[0].id}` : '#/app/classes', items: lines(ready).map((c) => ({ text: c.code, href: `#/app/class/${c.id}` })) });
    const nearHold = U.addDays(today, 2);
    const holds = db.enrollments.map((e) => ({ e, deadline: R.holdDeadline(db, e) }))
      .filter(({ deadline }) => deadline >= today && deadline <= nearHold)
      .sort((a, b) => a.deadline.localeCompare(b.deadline));
    add({ key: 'hold', tone: 'amber', icon: 'hourglass-half', count: holds.length, title: 'Giữ chỗ sắp hết hạn', sub: `Quá ${CFG.holdDays} ngày chưa đủ ${CFG.minPaidPct * 100}% tự hủy`, href: '#/app/enrollments?view=hold',
      items: lines(holds).map(({ e, deadline }) => ({ text: `${stOf(e.studentId)} · ${clsOf(e.classId).code} · hạn ${U.dmy(deadline)}`, href: '#/app/enrollments?enrollment=' + e.id })) });
    const rvs = db.reservations.filter((r) => r.status === 'Đang bảo lưu' && r.expires >= today && r.expires <= U.addDays(today, 14)).sort((a, b) => a.expires.localeCompare(b.expires));
    add({ key: 'rv', tone: 'sky', icon: 'bell', count: rvs.length, title: 'Bảo lưu sắp hết hạn', sub: 'Hạn trong 14 ngày tới', href: '#/app/requests', items: lines(rvs).map((r) => ({ text: `${stOf(r.studentId)} · hạn ${U.dmy(r.expires)}`, href: '#/app/requests' })) });
  }
  if (R.can(u, 'lead')) {
    const ld = (db.leads || []).filter((l) => l.status === 'Mới');
    add({ key: 'lead', tone: 'sky', icon: 'comments', count: ld.length, title: 'Khách tư vấn mới', sub: 'Chưa gọi liên hệ', href: '#/app/leads', items: lines(ld).map((l) => ({ text: `${l.name} · ${l.phone}`, href: '#/app/leads' })) });
    const appts = db.leads.flatMap((l) => (l.appointments || [])
      .filter((a) => a.status === 'Đã hẹn' && a.date <= today && (mgr || a.ownerId === u.id)).map((a) => ({ l, a })))
      .sort((x, y) => (x.a.date + x.a.start).localeCompare(y.a.date + y.a.start));
    add({ key: 'appointment', tone: appts.some(({ a }) => a.date < today) ? 'rose' : 'amber', icon: 'calendar-days',
      count: appts.length, title: 'Lịch hẹn đến hạn', sub: 'Tư vấn và học thử',
      href: '#/app/leads', items: lines(appts).map(({ l, a }) => ({ text: `${U.dmy(a.date)} ${a.start} · ${a.type} · ${l.name}`, href: `#/app/leads/${l.id}` })) });
  }
  // --- học phí ---
  if (R.can(u, 'pay') || role === 'enroll') {
    const feeHref = R.can(u, 'pay') ? '#/app/payments' : '#/app/enrollments';
    const debts = R.receivables(db, today).filter(({ cls }) => ['Đang học', 'Kết thúc'].includes(cls.status)).sort((a, b) => b.due - a.due);
    const ins = R.installmentAlerts(db, today), late = ins.filter((x) => x.state === 'Quá hạn');
    add({ key: 'inst', tone: late.length ? 'rose' : 'amber', icon: 'calendar-days', count: ins.length, title: 'Đợt học phí cần theo dõi', sub: `${late.length} quá hạn · ${ins.length - late.length} sắp đến hạn`, href: feeHref + '?view=alerts',
      items: lines(ins).map((x) => ({ text: `${stOf(x.e.studentId)} · ${clsOf(x.e.classId).code} · đợt ${x.no} hạn ${U.dmy(x.due)} · còn ${U.vnd(x.short)}`, href: feeHref + '?enrollment=' + x.e.id })) });
    add({ key: 'debt', tone: debts.some(({ e, cls }) => cls.status === 'Kết thúc' || e.status === 'Hoàn thành') ? 'rose' : 'amber', icon: 'sack-dollar', count: debts.length, title: `Nợ học phí (${U.vnd(debts.reduce((sum, row) => sum + row.due, 0))})`, sub: 'Công nợ lớp đang học và lớp đã kết thúc', href: feeHref + '?view=training',
      items: lines(debts).map(({ e, cls, due }) => ({ text: `${stOf(e.studentId)} · ${cls.code} · còn ${U.vnd(due)}`, href: feeHref + '?enrollment=' + e.id })) });
  }
  // --- học viên nghỉ liên tiếp ---
  if (mgr || role === 'enroll' || role === 'teacher') {
    const ab = [];
    for (const e of db.enrollments) {
      if (e.status !== 'Đã xác nhận') continue; const c = clsOf(e.classId); if (c.status !== 'Đang học') continue;
      if (role === 'teacher' && !db.sessions.some((s) => s.classId === c.id && s.teacherId === u.teacherId)) continue;
      const n = R.absentStreak(db, e); if (n >= CFG.absentAlert) ab.push({ e, n, c });
    }
    ab.sort((a, b) => b.n - a.n);
    const absHref = role === 'teacher' ? '#/app/scores' : '#/app/students';
    add({ key: 'abs', tone: 'amber', icon: 'triangle-exclamation', count: ab.length, title: `Vắng từ ${CFG.absentAlert} buổi liên tiếp`, sub: 'Cần liên hệ phụ huynh', href: absHref, items: lines(ab).map((x) => ({ text: `${stOf(x.e.studentId)} · ${x.c.code} · vắng ${x.n} buổi liên tiếp`, href: absHref })) });
  }
  const rank = { rose: 0, amber: 1, sky: 2, slate: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
};

/* ---------- nhập học viên hàng loạt từ Excel / CSV ---------- */
const stripVN = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const IMPORT_COLS = { code: ['ma', 'ma hoc vien', 'ma hv', 'code'], name: ['ho ten', 'ho va ten', 'ten', 'hoc vien', 'name', 'full name'], dob: ['ngay sinh', 'sinh nhat', 'dob', 'birthday'],
  phone: ['dien thoai', 'so dien thoai', 'sdt', 'phone', 'tel', 'so dt'], email: ['email', 'mail', 'e mail'], level: ['trinh do', 'cap do', 'level'], status: ['trang thai', 'status'] };
R.IMPORT_HEADERS = ['Mã', 'Họ tên', 'Ngày sinh', 'Điện thoại', 'Email', 'Trình độ', 'Trạng thái'];
R.IMPORT_MAX = 1000;
R._cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : String(v).trim());
R._importDob = (v) => {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v > 20000 && v < 80000 ? excelDate(v) : String(v);
  const t = String(v).trim(), m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t;
};
/* Kiểm tra từng dòng trên bản sao dữ liệu (không đụng dữ liệu thật). rows[0] là dòng tiêu đề. */
R.studentImportPlan = (db, rows) => {
  if (!Array.isArray(rows) || rows.length < 2) fail('Tệp không có dòng dữ liệu nào (cần dòng tiêu đề và ít nhất một học viên).');
  const head = (rows[0] || []).map(stripVN), col = {};
  for (const [k, names] of Object.entries(IMPORT_COLS)) { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) col[k] = i; }
  if (col.name === undefined) fail('Không tìm thấy cột "Họ tên" ở dòng đầu tiên. Hãy dùng đúng file mẫu.');
  if (col.phone === undefined) fail('Không tìm thấy cột "Điện thoại" ở dòng đầu tiên. Hãy dùng đúng file mẫu.');
  const data = rows.slice(1).map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => (r || []).some((c) => R._cellText(c) !== ''));
  if (!data.length) fail('Tệp không có dòng dữ liệu nào.');
  if (data.length > R.IMPORT_MAX) fail(`Mỗi lần chỉ nhập tối đa ${R.IMPORT_MAX} học viên (tệp có ${data.length}).`);
  const work = JSON.parse(JSON.stringify(db)), seenPhone = new Map(), nextCode = () => {
    const base = Math.max(work.students.length, work.meta?.studentSeq || 0);
    const n = work.students.reduce((m, x) => { const g = /^HV(\d+)$/i.exec(x.code || ''); return g ? Math.max(m, +g[1]) : m; }, base);
    return 'HV' + String(n + 1).padStart(4, '0');
  };
  const digits = (p) => normalizedPhone(p);
  work.students.forEach((x) => { const d = digits(x.phone); if (d && !seenPhone.has(d)) seenPhone.set(d, x); });
  return data.map(({ r, line }) => {
    const g = (k) => (col[k] === undefined ? '' : r[col[k]]);
    let phone = R._cellText(g('phone')); if (/^[1-9]\d{8}$/.test(phone)) phone = '0' + phone; // Excel làm mất số 0 đầu (số 9 chữ số)
    const raw = { code: R._cellText(g('code')), name: R._cellText(g('name')), dob: R._importDob(g('dob')), phone, email: R._cellText(g('email')),
      level: (R._cellText(g('level')) || 'A1').toUpperCase(), status: R._cellText(g('status')) || 'Hoạt động' };
    const item = { line, raw, state: 'ok', msg: '' };
    try {
      if (!raw.code) raw.code = nextCode();
      R.saveMaster(work, { role: 'enroll' }, 'students', null, raw);   // dùng đúng luật kiểm tra như khi nhập tay
      const d = digits(raw.phone), same = seenPhone.get(d);
      if (same) { item.state = 'warn'; item.msg = `Trùng điện thoại với ${same.name} (${same.code}) – có thể là anh/chị em, vẫn sẽ được nhập.`; }
      else seenPhone.set(d, work.students[work.students.length - 1]);
    } catch (e) { item.state = 'error'; item.msg = e.message; }
    return item;
  });
};
R.importStudents = (db, u, rows) => { R.need(u, 'student'); return R.atomic(db, () => {
  const plan = R.studentImportPlan(db, rows), good = plan.filter((p) => p.state !== 'error');
  if (!good.length) fail('Không có dòng nào hợp lệ để nhập. Hãy sửa các lỗi trong tệp rồi thử lại.');
  for (const p of good) R.saveMaster(db, u, 'students', null, p.raw);
  const bad = plan.length - good.length; return `Đã nhập ${good.length} học viên${bad ? `, bỏ qua ${bad} dòng lỗi` : ''}`;
}); };

/* ---------- chấm công giáo viên: quản lý cơ sở xác nhận từng ca dạy ---------- */
R.confirmSessions = (db, u, ids, status, note) => { R.need(u, 'approve'); return R.atomic(db, () => {
  if (!Array.isArray(ids) || !ids.length) fail('Chưa chọn ca nào.');
  const uniqueIds = [...new Set(ids)];
  if (!['Đã xác nhận', 'Từ chối'].includes(status)) fail('Trạng thái xác nhận không hợp lệ.');
  if (status === 'Từ chối' && !String(note || '').trim()) fail('Nhập lý do khi từ chối ca dạy.');
  for (const id of uniqueIds) {
    const s = R.must(db, 'sessions', id, 'buổi học'), c = R.by(db, 'classes', s.classId);
    checkBranchAccess(u, c?.branchId);
    if (!s.held) fail(`Buổi ${s.no} lớp ${c.code} chưa được điểm danh nên chưa thể xác nhận.`);
    if (status === 'Đã xác nhận' && s.assistantId && typeof s.assistantPresent !== 'boolean') fail(`Hãy ghi nhận trợ giảng của buổi ${s.no} lớp ${c.code} trước khi xác nhận.`);
    if (status === 'Đã xác nhận') s.paySnapshot = R.sessionPay(db, s, s.paySnapshot);
    else delete s.paySnapshot; // từ chối ca thì mở khóa đơn giá để tính lại khi xác nhận lại
    s.confirm = { status, by: u.name, at: U.today(), note: String(note || '').trim() };
  }
  return status === 'Đã xác nhận' ? `Đã xác nhận ${uniqueIds.length} ca dạy` : `Đã từ chối ${uniqueIds.length} ca dạy`;
}); };
/* Bảng chấm công theo tháng: mỗi giáo viên bao nhiêu ca đã dạy / đã xác nhận / chờ / bị từ chối / chưa điểm danh */
R.timekeeping = (db, { month, teacherId } = {}, today = U.today()) => {
  const m = month || today.slice(0, 7);
  const rows = db.teachers.filter((t) => !teacherId || t.id === teacherId).map((t) => {
    const all = db.sessions.filter((s) => {
      const state = R.by(db, 'classes', s.classId)?.status;
      return s.teacherId === t.id && s.date.slice(0, 7) === m && (state === 'Đang học' || (state === 'Kết thúc' && s.held));
    })
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const st = (s) => (s.confirm && s.confirm.status) || '';
    const taught = all.filter((s) => s.held), confirmed = taught.filter((s) => st(s) === 'Đã xác nhận'), rejected = taught.filter((s) => st(s) === 'Từ chối');
    return { teacher: t, list: all, scheduled: all.length, taught: taught.length, confirmed: confirmed.length, rejected: rejected.length,
      awaiting: taught.length - confirmed.length - rejected.length, missing: all.filter((s) => !s.held && s.date <= today).length };
  }).filter((r) => r.scheduled > 0 || teacherId);
  return { month: m, rows };
};

R.STAFF_RATE_UNITS = [['session', 'Theo ca'], ['hour', 'Theo giờ']];
R.staffAvailable = (person, session) => !person.availability?.length
  || person.availability.some((a) => a.day === U.dow(session.date) && a.start <= session.start && a.end >= session.end);
R.saveStaffTerms = (db, u, col, id, { availability, unit, rate }) => { R.need(u, 'master'); return R.atomic(db, () => {
  if (!['teachers', 'assistants'].includes(col)) fail('Loại nhân sự không hợp lệ.');
  const person = R.must(db, col, id, 'nhân sự');
  if (!Array.isArray(availability) || availability.some((a) => !Number.isInteger(a.day) || a.day < 0 || a.day > 6
    || !TIME_RE.test(a.start || '') || !TIME_RE.test(a.end || '') || a.start >= a.end)) fail('Khung giờ rảnh không hợp lệ.');
  if (new Set(availability.map((a) => a.day)).size !== availability.length) fail('Mỗi ngày chỉ có một khung giờ rảnh.');
  const rateText = String(rate ?? '').trim(), amount = rateText ? Number(rateText) : null;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || !R.STAFF_RATE_UNITS.some(([k]) => k === unit))) fail('Mức lương phải là số tiền nguyên không âm.');
  const key = col === 'teachers' ? 'teacherId' : 'assistantId';
  const conflict = db.sessions.find((s) => s[key] === id && !s.held && s.date >= U.today()
    && ['Mở đăng ký', 'Đang học', 'Nháp'].includes(R.by(db, 'classes', s.classId)?.status)
    && !R.staffAvailable({ availability }, s));
  if (conflict) fail(`Giờ rảnh không bao phủ ca đã xếp ngày ${U.dmy(conflict.date)}. Hãy đổi lịch ca đó trước.`);
  person.availability = availability.map(({ day, start, end }) => ({ day, start, end }));
  person.compensation = amount === null ? null : { unit, amount };
  return 'Đã lưu lịch rảnh và mức lương';
}); };
R.setAssistantAttendance = (db, u, sid, present) => { R.need(u, 'approve'); return R.atomic(db, () => {
  const s = R.must(db, 'sessions', sid, 'buổi học');
  checkBranchAccess(u, R.by(db, 'classes', s.classId)?.branchId);
  if (!s.held || !s.assistantId || typeof present !== 'boolean') fail('Chỉ ghi nhận trợ giảng được phân công ở buổi đã điểm danh.');
  if (s.assistantPresent !== present) {
    s.assistantPresent = present;
    if (s.confirm) { delete s.confirm; s.confirmReset = U.today(); }
  }
  return 'Đã ghi nhận trợ giảng';
}); };
const clockMinutes = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
R.sessionPay = (db, s, previous = []) => {
  const minutes = clockMinutes(s.end) - clockMinutes(s.start);
  const personPay = (col, id) => {
    const person = R.by(db, col, id) || {};
    const config = previous.find((r) => r.id === id && r.col === col && r.rate !== null) || person.compensation;
    const rate = config?.rate ?? config?.amount ?? null, unit = config?.unit ?? '';
    return { col, id, name: person.name || id, minutes, unit, rate, amount: rate === null ? null : (unit === 'hour' ? Math.round(rate * minutes / 60) : rate) };
  };
  const result = [personPay('teachers', s.teacherId)];
  if (s.assistantId) result.push(personPay('assistants', s.assistantId));
  return result;
};
R.payroll = (db, u, month) => {
  if (!R.canView(u, 'pay')) fail('Bạn không có quyền xem bảng thù lao.');
  const rows = new Map(), details = [];
  for (const s of db.sessions.filter((x) => x.held && x.date.startsWith(month + '-') && x.confirm?.status === 'Đã xác nhận')) {
    const snapshot = s.paySnapshot || R.sessionPay(db, s).map((r) => ({ ...r, rate: null, unit: '', amount: null }));
    for (const item of snapshot) {
      if (item.col === 'assistants' && !s.assistantPresent) continue;
      const key = `${item.col}:${item.id}`;
      const row = rows.get(key) || { id: item.id, role: item.col === 'teachers' ? 'Giáo viên' : 'Trợ giảng', name: item.name, count: 0, minutes: 0, unpriced: 0, amount: 0 };
      row.count++; row.minutes += item.minutes;
      if (item.amount === null) row.unpriced++; else row.amount += item.amount;
      rows.set(key, row);
      details.push({ ...item, role: row.role, date: s.date, classCode: R.by(db, 'classes', s.classId)?.code || '' });
    }
  }
  return { rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi')), details };
};

/* ---------- danh mục: học viên, giáo viên, chi nhánh, phòng, khóa học, đợt ---------- */
/* f = [khóa, nhãn, kiểu]; kiểu: 's' bắt buộc, 'o' tùy chọn, 'c' mã tự sinh nếu trống, 'p' điện thoại, 'x' email bắt buộc, 'm' email tùy chọn,
 * 'd' ngày, mảng = liệt kê, {ref} = tham chiếu bảng khác, {n} = số */
R.MASTER = {
  students: { perm: 'student', pre: 'hv', init: { balance: 0, status: 'Hoạt động', level: 'A1' }, f: [['code', 'Mã học viên', 'c'], ['name', 'Họ và tên', 's'], ['dob', 'Ngày sinh', 'd'], ['phone', 'Điện thoại', 'p'], ['email', 'Email', 'm'], ['level', 'Trình độ', ['A1', 'A2', 'B1', 'B2', 'C1']], ['status', 'Trạng thái', ['Hoạt động', 'Ngừng']], ['parentName', 'Tên phụ huynh', 'o'], ['parentPhone', 'Điện thoại phụ huynh', 'o']] },
  teachers: { perm: 'master', pre: 'gv', init: { status: 'Đang dạy' }, f: [['code', 'Mã giáo viên', 'c'], ['name', 'Họ và tên', 's'], ['phone', 'Điện thoại', 'p'], ['email', 'Email', 'x'], ['specialty', 'Chuyên môn', 's'], ['status', 'Trạng thái', ['Đang dạy', 'Nghỉ']], ['photo', 'Ảnh', 'o'], ['degree', 'Bằng cấp', 'o'], ['ielts', 'Điểm IELTS', 'o'], ['bio', 'Giới thiệu ngắn', 'o']] },
  assistants: { perm: 'master', pre: 'tg', init: { status: 'Đang dạy' }, f: [['code', 'Mã trợ giảng', 'c'], ['name', 'Họ và tên', 's'], ['phone', 'Điện thoại', 'p'], ['email', 'Email', 'm'], ['status', 'Trạng thái', ['Đang dạy', 'Nghỉ']]] },
  branches: { perm: 'master', pre: 'br', f: [['code', 'Mã chi nhánh', 's'], ['name', 'Tên chi nhánh', 's'], ['address', 'Địa chỉ', 's'], ['phone', 'Điện thoại', 'p']] },
  rooms: { perm: 'master', pre: 'rm', f: [['branchId', 'Chi nhánh', { ref: 'branches' }], ['name', 'Tên phòng', 's'], ['capacity', 'Sức chứa', { n: { int: 1, min: 1 } }]] },
  courses: { perm: 'master', pre: 'co', f: [['code', 'Mã khóa', 's'], ['name', 'Tên khóa học', 's'], ['level', 'Cấp độ', { n: { int: 1, min: 0 } }], ['fee', 'Học phí', { n: { int: 1, min: 1 } }], ['sessions', 'Số buổi', { n: { int: 1, min: 1, max: 200 } }], ['desc', 'Mô tả', 'o']] },
  terms: { perm: 'master', pre: 'tm', f: [['code', 'Mã đợt', 's'], ['name', 'Tên đợt', 's'], ['start', 'Ngày bắt đầu', 'd'], ['end', 'Ngày kết thúc', 'd']] },
};
R.saveMaster = (db, u, col, id, raw) => {
  const M = R.MASTER[col]; if (!M) fail('Danh mục không hợp lệ.');
  R.need(u, M.perm);
  return R.atomic(db, () => {
    const old = id ? R.must(db, col, id, 'mục cần sửa') : null, o = {};
    for (const [k, label, type] of M.f) {
      let v = raw[k]; v = v == null ? '' : typeof v === 'string' ? v.trim() : v;
      if (type === 'o' || type === 'c' || type === 'm') { if (v && type === 'm' && !/^\S+@\S+\.\S+$/.test(v)) fail(`${label} không hợp lệ.`); o[k] = v; continue; }
      if (v === '') fail(`Vui lòng nhập ${label.toLowerCase()}.`);
      if (Array.isArray(type)) { if (!type.includes(v)) fail(`${label} không hợp lệ.`); }
      else if (type && type.ref) { if (!R.by(db, type.ref, v)) fail(`${label} không tồn tại.`); }
      else if (type && type.n) {
        v = Number(v); const { int, min, max } = type.n;
        if (!Number.isFinite(v) || (int && !Number.isInteger(v))) fail(`${label} phải là số${int ? ' nguyên' : ''}.`);
        if (min != null && v < min) fail(`${label} phải từ ${min} trở lên.`);
        if (max != null && v > max) fail(`${label} tối đa ${max}.`);
      }
      else if (type === 'd') { if (!validIso(v)) fail(`${label} không hợp lệ.`); }
      else if (type === 'p') { if (!/^[0-9+()\-. ]{8,16}$/.test(v) || v.replace(/\D/g, '').length < 8) fail(`${label} không hợp lệ.`); }
      else if (type === 'x') { if (!/^\S+@\S+\.\S+$/.test(v)) fail(`${label} không hợp lệ.`); }
      o[k] = v;
    }
    if (col === 'students') {
      if (o.dob > U.today()) fail('Ngày sinh không được ở tương lai.');
      if (o.parentPhone && (!/^[0-9+()\-. ]{8,16}$/.test(o.parentPhone) || o.parentPhone.replace(/\D/g, '').length < 8)) fail('Điện thoại phụ huynh không hợp lệ.');
      const dupSt = db.students.find((x) => x.id !== id && normalizedPhone(x.phone) === normalizedPhone(o.phone) && normalizedLeadText(x.name) === normalizedLeadText(o.name));
      if (dupSt) fail(`Học viên "${dupSt.name}" (${dupSt.code}) cùng số điện thoại đã tồn tại.`);
    }
    if (col === 'terms') {
      if (o.start >= o.end) fail('Ngày kết thúc phải sau ngày bắt đầu.');
    }
    if (col === 'students' && raw.branchId !== undefined) {
      const scope = branchOfUser(u);
      const branchId = scope || String(raw.branchId || '').trim();
      if (branchId) R.must(db, 'branches', branchId, 'cơ sở quản lý học viên');
      o.branchId = branchId;
    }
    if (col === 'courses' && raw.examMax !== undefined) {
      const scale = Number(raw.examMax);
      if (![9, 10, 100].includes(scale)) fail('Chọn thang điểm thi là 9, 10 hoặc 100.');
      if (old && R.examMax(old) !== scale) {
        const classIds = new Set(db.classes.filter((c) => c.courseId === id).map((c) => c.id));
        const saved = db.enrollments.filter((e) => classIds.has(e.classId)).flatMap((e) => [
          e.entryScore, e.finalScore, ...Object.values(e.entrySkills || {}), ...Object.values(e.finalSkills || {}),
        ]).filter((n) => n != null);
        if (saved.length) fail('Khóa đã có điểm thi nên không thể đổi thang điểm. Hãy giữ nguyên thang điểm để bảo toàn kết quả.');
      }
      o.examMax = scale;
    }
    if (M.f[0][0] === 'code') {
      const pre = M.pre.toUpperCase(), re = new RegExp(`^${pre}(\\d+)$`, 'i');
      if (!o.code) {
        const rows = db[col] || [];
        const base = col === 'students' ? Math.max(rows.length, db.meta?.studentSeq || 0) : rows.length;
        const max = rows.reduce((m, x) => { const g = re.exec(x.code || ''); return g ? Math.max(m, +g[1]) : m; }, base);
        o.code = pre + String(max + 1).padStart(4, '0');
      }
      if (db[col]?.some((x) => x.id !== id && x.code && x.code.toLowerCase() === o.code.toLowerCase())) fail('Mã này đã tồn tại.');
      if (col === 'students' && db.meta) {
        const g = re.exec(o.code || '');
        if (g) db.meta.studentSeq = Math.max(db.meta.studentSeq || 0, +g[1]);
      }
    }
    if (old) { // sửa mục đang được dùng: chặn thay đổi làm dữ liệu lớp/lịch không còn nhất quán
      const inClass = (key) => db.classes.some((c) => c[key] === id);
      if (col === 'rooms' && o.branchId !== old.branchId && (inClass('roomId') || db.sessions.some((s) => s.roomId === id))) fail('Phòng đang có lịch học nên không thể chuyển sang chi nhánh khác.');
      if (col === 'rooms' && o.capacity < old.capacity) {
        const tight = db.classes.find((c) => ['Nháp', 'Mở đăng ký', 'Đang học'].includes(c.status) && R.classMax(c) > o.capacity
          && (c.roomId === id || db.sessions.some((s) => s.classId === c.id && !s.held && s.roomId === id)));
        if (tight) fail(`Phòng đang gắn với lớp ${tight.code} có sĩ số tối đa ${R.classMax(tight)} học viên. Hãy giảm sĩ số lớp trước khi giảm sức chứa phòng.`);
        const crowded = db.sessions.find((s) => {
          if (s.roomId !== id || s.held) return false;
          const c = R.by(db, 'classes', s.classId);
          return c && ['Mở đăng ký', 'Đang học'].includes(c.status) && R.seatsNeeded(db, s, R.live(db, c.id).length) > o.capacity;
        });
        if (crowded) {
          const c = R.by(db, 'classes', crowded.classId), totalNeed = R.seatsNeeded(db, crowded, R.live(db, c.id).length);
          fail(`Buổi ${crowded.no} lớp ${c.code} đang có ${totalNeed} học viên (gồm học bù), vượt sức chứa phòng mới (${o.capacity} chỗ).`);
        }
      }
      if (col === 'courses' && inClass('courseId') && (o.sessions !== old.sessions || o.level !== old.level || o.code !== old.code)) fail('Khóa học đã có lớp nên không thể đổi mã, cấp độ hoặc số buổi (chỉ đổi được tên, học phí, mô tả).');
      if (col === 'terms' && inClass('termId') && (o.start !== old.start || o.end !== old.end || o.code !== old.code)) fail('Đợt đào tạo đã có lớp nên không thể đổi mã hoặc thời gian.');
      if (col === 'branches' && inClass('branchId') && o.code !== old.code) fail('Chi nhánh đã có lớp nên không thể đổi mã.');
      if (['teachers', 'assistants'].includes(col) && o.status === 'Nghỉ' && old.status !== 'Nghỉ') {
        const key = col === 'teachers' ? 'teacherId' : 'assistantId';
        if (db.sessions.some((s) => s[key] === id && !s.held && ['Nháp', 'Mở đăng ký', 'Đang học'].includes(R.by(db, 'classes', s.classId)?.status))) fail('Nhân sự còn ca chưa hoàn tất (sắp tới hoặc chưa điểm danh). Hãy xử lý hoặc đổi phân công trước khi chuyển sang trạng thái Nghỉ.');
      }
    }
    if (col === 'branches' && db.branches.some((x) => x.id !== id && normalizedLeadText(x.name) === normalizedLeadText(o.name))) {
      fail('Tên chi nhánh này đã tồn tại.');
    }
    if (col === 'rooms' && db.rooms.some((x) => x.id !== id && x.branchId === o.branchId && x.name.trim().toLowerCase() === o.name.toLowerCase())) {
      fail('Tên phòng học này đã tồn tại trong chi nhánh.');
    }
    if (old) Object.assign(old, o); else (db[col] ??= []).push({ id: U.id(M.pre), ...(M.init || {}), ...o });
    return 'Đã lưu';
  });
};
const hasNestedRef = (val, id) => {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some((item) => hasNestedRef(item, id));
  return Object.entries(val).some(([key, v]) => (key.endsWith('Id') && v === id) || (v && typeof v === 'object' && hasNestedRef(v, id)));
};
const REF_LABELS = { users: 'Tài khoản', branches: 'Chi nhánh', rooms: 'Phòng học', courses: 'Khóa học', terms: 'Đợt đào tạo', teachers: 'Giáo viên', assistants: 'Trợ giảng', students: 'Học viên', classes: 'Lớp học', sessions: 'Buổi học', enrollments: 'Đăng ký học', payments: 'Phiếu thu', attendance: 'Điểm danh', requests: 'Yêu cầu học vụ', reservations: 'Bảo lưu', leads: 'Tư vấn', ledger: 'Sổ số dư', expenses: 'Khoản chi', remindLog: 'Nhắc học viên', placements: 'Nguyện vọng xếp lớp' };
R.usedBy = (db, col, id) => Object.keys(db).filter((k) => k !== col && !['audit', 'placements'].includes(k) && Array.isArray(db[k])
  && db[k].some((x) => !(k === 'expenses' && x?.voided) && hasNestedRef(x, id)));
R.isUsed = (db, col, id) => R.usedBy(db, col, id).length > 0;
R.deleteMaster = (db, u, col, id) => {
  const M = R.MASTER[col]; if (!M) fail('Danh mục không hợp lệ.');
  R.need(u, M.perm);
  return R.atomic(db, () => {
    const item = R.must(db, col, id, 'mục cần xóa');
    if (col === 'students' && (item.balance || 0) > 0) fail('Học viên vẫn còn số dư học phí nên không thể xóa.');
    const refs = R.usedBy(db, col, id);
    if (refs.length) {
      if (col === 'students') fail('Học viên đã có dữ liệu liên quan – hãy đặt trạng thái "Ngừng" thay vì xóa.');
      const names = refs.map((k) => REF_LABELS[k] || k).join(', ');
      fail(`Mục này đang được sử dụng (${names}) nên không thể xóa.`);
    }
    db[col] = db[col].filter((x) => x.id !== id); return 'Đã xóa';
  });
};

/* ---------- báo cáo ---------- */
R.report = (db, { termId, from, to } = {}) => {
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const classOf = (eid) => { const e = R.by(db, 'enrollments', eid); return e && R.by(db, 'classes', e.classId); };
  const okClass = (c) => c.status !== 'Đã hủy' && (!termId || c.termId === termId);
  const uniq = (ens) => new Set(ens.map((e) => e.studentId)).size;
  const activeClassIds = new Set(db.classes.filter((c) => c.status === 'Đang học' && okClass(c)).map((c) => c.id));
  const active = db.enrollments.filter((e) => e.status === 'Đã xác nhận' && activeClassIds.has(e.classId));
  const receivables = new Map();
  for (const { cls, due } of R.receivables(db)) {
    if (okClass(cls)) receivables.set(cls.branchId, (receivables.get(cls.branchId) || 0) + due);
  }
  const byBranch = db.branches.map((b) => {
    const cls = db.classes.filter((c) => c.branchId === b.id && okClass(c));
    const ids = new Set(cls.map((c) => c.id));
    const registered = db.enrollments.filter((e) => ids.has(e.classId));
    const ens = registered.filter((e) => LIVE.includes(e.status));
    const revenue = db.payments.filter((p) => p.type === 'Thu' && !p.voided && inRange(p.date) && (() => { const c = classOf(p.enrollmentId); return c && c.branchId === b.id && (!termId || c.termId === termId); })()).reduce((s, p) => s + p.amount, 0);
    const receivable = receivables.get(b.id) || 0;
    return { b, classes: cls.length, running: cls.filter((c) => c.status === 'Đang học').length, students: ens.length, uniqueStudents: uniq(ens), revenue, receivable };
  });
  const byCourse = db.courses.map((co) => {
    const cls = db.classes.filter((c) => c.courseId === co.id && okClass(c));
    const ens = db.enrollments.filter((e) => LIVE.includes(e.status) && cls.some((c) => c.id === e.classId));
    const ids = new Set(cls.map((c) => c.id));
    return { co, classes: cls.length, students: ens.length, uniqueStudents: uniq(ens), activeStudents: uniq(active.filter((e) => ids.has(e.classId))) };
  });
  const cs = db.classes.filter((c) => !termId || c.termId === termId).map((c) => c.id);
  const sess = new Set(db.sessions.filter((s) => cs.includes(s.classId) && inRange(s.date)).map((s) => s.id));
  const marks = db.attendance.filter((a) => sess.has(a.sessionId) && !a.makeupReq);
  const madeUp = new Set(db.requests.filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data.done).map((r) => `${r.data.missedSessionId}:${r.data.enrollmentId}`));
  const att = marks.length ? marks.filter((a) => R.isPresent(a.status) || (R.isAbsent(a.status) && madeUp.has(`${a.sessionId}:${a.enrollmentId}`))).length / marks.length : null;
  let refunded = 0, unallocatedRefunds = 0;
  for (const l of refundLedger(db).filter((l) => inRange(l.date))) {
    for (const part of l.allocations) {
      if (!part.termId) unallocatedRefunds += part.amount;
      if (!termId || part.termId === termId) refunded += part.amount;
    }
  }
  return { byBranch, byCourse, attRate: att, refunded, unallocatedRefunds, uniqueStudents: uniq(active) };
};

/* ---------- Thu chi & lãi lỗ (theo dòng tiền) ----------
 * Tiền vào = phiếu thu học phí (loại "Thu", chưa hủy). "Trừ số dư"/"Chuyển nội bộ" không phải tiền mới nên không tính.
 * Tiền ra  = hoàn tiền cho học viên (sổ số dư) + các khoản chi ghi ở trang Thu chi. */
R.EXPENSE_CATS = ['Lương giáo viên', 'Thù lao trợ giảng', 'Lương nhân viên', 'Thuê mặt bằng', 'Điện, nước, internet', 'Marketing, quảng cáo', 'Tài liệu, giáo trình', 'Thiết bị, sửa chữa', 'Thuế, phí', 'Khác'];
R.addExpense = (db, u, { date, category, amount, branchId, note }) => { R.need(u, 'finance'); return R.atomic(db, () => {
  R.migrate(db); amount = Math.round(Number(amount)); date = String(date || '').trim(); note = String(note || '').trim().slice(0, 300);
  branchId ||= branchOfUser(u);
  checkBranchAccess(u, branchId);
  if (!validIso(date)) fail('Ngày chi không hợp lệ.');
  if (date > U.today()) fail('Không ghi khoản chi cho ngày trong tương lai.');
  if (!R.EXPENSE_CATS.includes(category)) fail('Hạng mục chi không hợp lệ.');
  if (!Number.isFinite(amount) || amount <= 0) fail('Số tiền chi phải lớn hơn 0.');
  if (branchId && !R.by(db, 'branches', branchId)) fail('Chi nhánh không tồn tại.');
  if (category === 'Khác' && !note) fail('Hạng mục "Khác" cần ghi nội dung chi.');
  db.expenses.push({ id: U.id('ex'), date, category, amount, branchId: branchId || '', note, by: u.name, createdAt: U.today() });
  return `Đã ghi khoản chi ${U.vnd(amount)}`;
}); };
R.deleteExpense = (db, u, id, reason) => { R.need(u, 'finance'); return R.atomic(db, () => {
  R.migrate(db); const x = R.must(db, 'expenses', id, 'khoản chi');
  checkBranchAccess(u, x.branchId);
  if (x.voided) fail('Khoản chi này đã hủy.');
  if (!String(reason || '').trim()) fail('Vui lòng ghi lý do hủy khoản chi.');
  x.voided = { by: u.name, date: U.today(), reason: String(reason).trim() }; return 'Đã hủy khoản chi';
}); };
R.pnl = (db, { from, to, branchId } = {}) => {
  R.migrate(db);
  const inRange = (d) => (!from || d >= from) && (!to || d <= to), month = (d) => d.slice(0, 7);
  const branchOf = (p) => { const e = R.by(db, 'enrollments', p.enrollmentId), c = e && R.by(db, 'classes', e.classId); return c ? c.branchId : ''; };
  const income = db.payments.filter((p) => p.type === 'Thu' && !p.voided && inRange(p.date) && (!branchId || branchOf(p) === branchId));
  const refunds = refundLedger(db, branchId).filter((l) => inRange(l.date));
  const exps = db.expenses.filter((x) => !x.voided && inRange(x.date) && (!branchId || x.branchId === branchId));
  const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const revenue = sum(income, (p) => p.amount), refunded = sum(refunds, (l) => -l.amount), spent = sum(exps, (x) => x.amount);
  const byCat = R.EXPENSE_CATS.map((cat) => ({ cat, amount: sum(exps.filter((x) => x.category === cat), (x) => x.amount) })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  const months = [...new Set([...income.map((p) => month(p.date)), ...refunds.map((l) => month(l.date)), ...exps.map((x) => month(x.date))])].sort();
  const byMonth = months.map((m) => { const r = sum(income.filter((p) => month(p.date) === m), (p) => p.amount), f = sum(refunds.filter((l) => month(l.date) === m), (l) => -l.amount), e = sum(exps.filter((x) => month(x.date) === m), (x) => x.amount); return { month: m, revenue: r, refunded: f, spent: e, profit: r - f - e }; });
  const unassignedRefunds = sum(refunds.flatMap((l) => l.allocations).filter((part) => !part.branchId), (part) => part.amount);
  const out = refunded + spent;
  return { revenue, refunded, unassignedRefunds, spent, profit: revenue - out, margin: revenue ? Math.round(((revenue - out) / revenue) * 1000) / 10 : null, byCat, byMonth, expenses: exps.slice().sort((a, b) => b.date.localeCompare(a.date)) };
};

/* ---------- Kết quả kiểm tra trình độ và điểm thi của lớp ---------- */
R.SKILLS = [['listening', 'Nghe'], ['speaking', 'Nói'], ['reading', 'Đọc'], ['writing', 'Viết']];
R.LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
R.examMax = (course) => Number(course?.examMax) || 100;
R.parseExam = (v, max = 100) => {
  const t = String(v ?? '').trim().replace(',', '.'); if (!t) return null;
  const n = Number(t);
  if (!/^\d+(\.\d+)?$/.test(t) || n > max) fail(`Điểm "${v}" không hợp lệ (nhập số từ 0 đến ${max}, vd 6.5).`);
  return n;
};
const parseSkills = (raw, max, previous) => Object.fromEntries(R.SKILLS.map(([k]) => [
  k, raw && Object.hasOwn(raw, k) ? R.parseExam(raw[k], max) : previous?.[k] ?? null,
]));
const copyEntryScores = (from, to) => {
  if (from.entryScore != null) to.entryScore = from.entryScore;
  if (from.entrySkills) to.entrySkills = { ...from.entrySkills };
};
R.saveExamScores = (db, u, eid, { entry, final, entrySkills, finalSkills }) => { R.need(u, 'grade'); return R.atomic(db, () => {
  if (!activeTeacher(db, u)) fail('Tài khoản giáo viên đã ngừng hoạt động.');
  const e = R.must(db, 'enrollments', eid, 'đăng ký học');
  if (!R.LIVE.includes(e.status)) fail('Chỉ nhập điểm cho học viên đang theo học hoặc đã hoàn thành.');
  const cls = R.scoreClasses(db, u).find((c) => c.id === e.classId);
  if (!cls) fail('Bạn không có quyền nhập điểm cho lớp này.');
  const max = R.examMax(R.by(db, 'courses', cls.courseId));
  if (entry !== undefined) e.entryScore = R.parseExam(entry, max);
  if (final !== undefined) e.finalScore = R.parseExam(final, max);
  if (entrySkills !== undefined) e.entrySkills = parseSkills(entrySkills, max, e.entrySkills);
  if (finalSkills !== undefined) e.finalSkills = parseSkills(finalSkills, max, e.finalSkills);
  return 'Đã lưu điểm thi';
}); };
R.examGain = (e, skill) => {
  const entry = skill ? e.entrySkills?.[skill] : e.entryScore, final = skill ? e.finalSkills?.[skill] : e.finalScore;
  return entry != null && final != null ? Math.round((final - entry) * 100) / 100 : null;
};
R.savePlacement = (db, u, col, id, p) => {
  if (!['leads', 'students'].includes(col)) fail('Hồ sơ kiểm tra đầu vào không hợp lệ.');
  R.need(u, col === 'leads' ? 'lead' : 'student');
  return R.atomic(db, () => {
    const record = R.must(db, col, id, 'hồ sơ');
    if (col === 'leads') checkBranchAccess(u, leadBranch(db, record));
    if (col === 'students' && record.sharedAcrossBranches) fail('Học viên học ở nhiều cơ sở. Vui lòng nhờ ghi danh toàn trung tâm cập nhật hồ sơ.');
    const max = Number(p.max), level = p.level, day = p.day;
    if (![9, 10, 100].includes(max)) fail('Chọn thang điểm kiểm tra là 9, 10 hoặc 100.');
    if (!R.LEVELS.includes(level)) fail('Chọn trình độ đề xuất.');
    if (!validIso(day) || day > U.today()) fail('Ngày kiểm tra phải hợp lệ và không ở tương lai.');
    const score = R.parseExam(p.score, max), skills = parseSkills(p.skills, max);
    if (score === null && Object.values(skills).every((n) => n === null)) fail('Nhập điểm tổng hoặc ít nhất một điểm kỹ năng.');
    const courseId = p.courseId || '';
    if (courseId) R.must(db, 'courses', courseId, 'khóa đề xuất');
    const placement = { day, max, score, skills, level, courseId, note: String(p.note || '').trim().slice(0, 500), by: u.name };
    record.placement = placement;
    const student = col === 'students' ? record : R.by(db, 'students', record.studentId);
    if (student && !student.sharedAcrossBranches && (!student.placement || day >= student.placement.day)) { student.placement = placement; student.level = level; }
    return 'Đã lưu kết quả kiểm tra đầu vào';
  });
};

/* ---------- Nhắc phụ huynh / học viên (soạn sẵn tin nhắn gửi qua Zalo hoặc SMS) ----------
 * Phần mềm không tự gửi (cần Zalo OA / SMS brandname + máy chủ); nhân viên bấm để mở Zalo/SMS với nội dung soạn sẵn.
 * key cố định theo sự việc để đánh dấu "đã nhắc" không bị nhắc trùng. */
R.reminders = (db, { center = 'Trung tâm tiếng Anh ABC', hotline = '' } = {}, today = U.today()) => {
  R.migrate(db);
  const out = [], cls = (id) => R.by(db, 'classes', id) || {}, crs = (c) => (R.by(db, 'courses', c.courseId) || {}).name || '';
  const sign = `${center}${hotline ? ' – ' + hotline : ''}`;
  const who = (st) => (st.parentName ? `Kính gửi anh/chị ${st.parentName}` : `Chào ${st.name}`);
  const of = (st) => (st.parentName ? `học viên ${st.name}` : 'bạn');
  const push = (type, key, e, text) => { const st = R.by(db, 'students', e.studentId) || {}; const log = db.remindLog.find((x) => x.key === key); out.push({ type, key, e, st, phone: st.parentPhone || st.phone || '', to: st.parentPhone ? `PH ${st.parentName || ''}`.trim() : 'Học viên', text, done: log || null }); };
  const alerts = R.installmentAlerts(db, today);
  for (const x of alerts) {
    const c = cls(x.e.classId), st = R.by(db, 'students', x.e.studentId) || {};
    push('fee', `fee:${x.e.id}:${x.no}:${x.due}`, x.e, `${who(st)}, ${center} xin nhắc: đợt ${x.no} học phí lớp ${c.code} của ${of(st)} ${x.state === 'Quá hạn' ? 'đã quá hạn' : 'sắp đến hạn'} ngày ${U.dmy(x.due)}, số tiền còn lại ${U.vnd(x.short)}. Anh/chị có thể đóng tại quầy hoặc chuyển khoản. Xin cảm ơn! ${sign}`);
  }
  const planned = new Set(alerts.map((x) => x.e.id));
  for (const e of db.enrollments) {
    const c = cls(e.classId), st = R.by(db, 'students', e.studentId) || {};
    const settled = R.hasExitSettlement(e), due = R.due(db, e);
    if (R.canCollect(e) && due > 0 && ['Đang học', 'Kết thúc'].includes(c.status) && (settled || (!planned.has(e.id) && !e.plan?.length))) {
      const fee = settled ? 'học phí các buổi đã học của lớp' : 'học phí lớp';
      push('fee', `debt:${e.id}:${due}`, e, `${who(st)}, ${center} xin thông báo ${fee} ${c.code} (${crs(c)}) của ${of(st)} còn ${U.vnd(due)} chưa đóng. Mong anh/chị sắp xếp đóng sớm. Xin cảm ơn! ${sign}`);
    }
    if (e.status === 'Đã xác nhận' && c.status === 'Đang học') {
      const n = R.absentStreak(db, e);
      if (n >= CFG.absentAlert) push('absent', `absent:${e.id}:${n}`, e, `${who(st)}, ${center} nhận thấy ${of(st)} đã vắng ${n} buổi liên tiếp ở lớp ${c.code}. Trung tâm mong được biết lý do để hỗ trợ học bù kịp bài (tối đa ${CFG.maxMakeup} buổi). Xin cảm ơn! ${sign}`);
      else if (n) {
        const madeUpSet = new Set(db.requests.filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data.enrollmentId === e.id && r.data.done).map((r) => r.data.missedSessionId));
        let missed = null;
        for (const s of R.sessions(db, c.id).filter((x) => x.held && x.date <= today).reverse()) {
          const a = db.attendance.find((x) => x.sessionId === s.id && x.enrollmentId === e.id && !x.makeupReq);
          if (!a || !a.status) continue;
          if (!R.isAbsent(a.status) || madeUpSet.has(s.id)) break; // dừng tại buổi có tham dự gần nhất (không đào lại buổi vắng cũ trước đó)
          if (a.status === 'Vắng' && s.date >= U.addDays(today, -7)) { missed = s; break; }
        }
        if (missed) {
          push('missed', `missed:${e.id}:${missed.id}`, e, `${who(st)}, ${center} ghi nhận ${of(st)} vắng buổi học lớp ${c.code} ngày ${U.dmy(missed.date)}. Vui lòng liên hệ để trung tâm hỗ trợ. ${sign}`);
        }
      }
    }
    if (['Chờ đóng phí', 'Đã xác nhận'].includes(e.status) && c.startDate && c.startDate >= today && c.startDate <= U.addDays(today, 3) && ['Mở đăng ký', 'Đang học'].includes(c.status)) {
      const first = R.sessions(db, c.id)[0];
      if (!first || first.held || first.date < today || first.date > U.addDays(today, 3)) continue;
      const room = R.by(db, 'rooms', first.roomId) || {}, br = R.by(db, 'branches', c.branchId) || {};
      const changed = first.history?.length ? `:${first.start}:${first.end}:${first.roomId}` : '';
      push('start', `start:${e.id}:${first.date}${changed}`, e, `${who(st)}, lớp ${c.code} (${crs(c)}) của ${of(st)} khai giảng ngày ${U.dmy(first.date)}, lúc ${first.start}–${first.end}${room.name ? `, phòng ${room.name}` : ''} tại ${br.name || 'trung tâm'}${br.address ? ` (${br.address})` : ''}. Hẹn gặp ${st.parentName ? 'con' : 'bạn'} ở buổi học đầu tiên! ${sign}`);
    }
  }
  const rank = { fee: 0, missed: 1, absent: 1, start: 2 };
  return out.sort((a, b) => (!!a.done - !!b.done) || rank[a.type] - rank[b.type]);
};
R.canRemind = (u, type) => R.can(u, 'remind')
  && (u.role === 'accountant' ? type === 'fee' : ['start', 'absent', 'missed'].includes(type));
R.markReminded = (db, u, key, channel) => { R.need(u, 'remind'); return R.atomic(db, () => {
  R.migrate(db); if (!key) fail('Thiếu mã nhắc.');
  if (!['Zalo', 'SMS', 'Điện thoại', 'Khác'].includes(channel)) fail('Kênh gửi không hợp lệ.');
  const [type, enrollmentId] = key.split(':');
  if (!R.canRemind(u, type === 'debt' ? 'fee' : type)) fail('Bạn không có quyền gửi loại nhắc nhở này.');
  if (branchOfUser(u)) checkEnrollmentBranch(db, u, R.must(db, 'enrollments', enrollmentId, 'đăng ký học'));
  if (['fee', 'debt', 'start'].includes(type) && R.pendingExitRequests(db).get(enrollmentId)?.type === 'cancel') fail('Đăng ký đang chờ duyệt hủy. Tạm dừng nhắc học phí và khai giảng.');
  db.remindLog = db.remindLog.filter((x) => x.key !== key); db.remindLog.push({ key, channel, by: u.name, date: U.today() });
  if (db.remindLog.length > 3000) db.remindLog.splice(0, db.remindLog.length - 3000);
  return 'Đã đánh dấu đã nhắc';
}); };

/* ---------- Tư vấn tuyển sinh ---------- */
R.LEAD_NEEDS = ['Tư vấn lộ trình', 'Học thử', 'Kiểm tra đầu vào'];
R.CONTACT_CHANNELS = ['Điện thoại', 'Zalo', 'Trực tiếp', 'Email', 'Khác'];
R.APPOINTMENT_TYPES = ['Tư vấn', 'Học thử', 'Kiểm tra đầu vào', 'Gọi lại'];
R.APPOINTMENT_RESULTS = ['Hoàn thành', 'Không đến', 'Đã hủy'];
R.appointmentEnded = (a, now = new Date()) => a.date < U.iso(now) || (a.date === U.iso(now) && a.end <= U.clock(now));
R.leadStaff = (db, branchId) => (Array.isArray(db.leadStaff) ? db.leadStaff : db.users).filter((u) => !u.pendingSetup && R.can(u, 'lead')
  && (branchId === undefined || !branchOfUser(u) || branchOfUser(u) === branchId));
const hasOpenAppointments = (db, id) => db.leads.some((l) => (l.appointments || []).some((a) => a.ownerId === id && a.status === 'Đã hẹn'));
const normalizedPhone = (value) => String(value || '').replace(/[^\d]/g, '').replace(/^84(?=\d{9,10}$)/, '0');
const normalizedLeadText = (value) => String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
R.leadImportKey = (db, lead) => JSON.stringify([
  normalizedPhone(lead.phone).replace(/^([1-9]\d{8})$/, '0$1'),
  normalizedLeadText(lead.name), lead.createdAt || '',
  leadBranch(db, lead) || normalizedLeadText(lead.branch),
]);
R.saveLead = (db, u, id, raw) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const old = id ? R.must(db, 'leads', id, 'khách tư vấn') : null;
  const name = String(raw.name || '').trim(), phone = normalizedPhone(raw.phone), branchId = raw.branchId || branchOfUser(u), courseId = raw.courseId || '';
  if (!name || !/^\d{8,15}$/.test(phone)) fail('Nhập họ tên và số điện thoại hợp lệ.');
  const branch = branchId ? R.must(db, 'branches', branchId, 'chi nhánh').name : String(raw.branch || '').trim();
  const course = courseId ? R.must(db, 'courses', courseId, 'khóa học').name : String(raw.course || '').trim();
  const ownerId = raw.ownerId || '';
  const scope = branchId || leadBranch(db, { branch });
  if (old) checkBranchAccess(u, leadBranch(db, old));
  checkBranchAccess(u, scope);
  const staff = R.leadStaff(db, scope);
  const sameAssignment = old?.ownerId === ownerId && leadBranch(db, old) === scope;
  if (ownerId && !sameAssignment && !staff.some((x) => x.id === ownerId)) fail('Chọn người phụ trách có quyền tư vấn ở cơ sở này.');
  const ownerOf = (uid) => (Array.isArray(db.leadStaff) ? db.leadStaff : db.users).find((x) => x.id === uid);
  if (scope !== (old && leadBranch(db, old)) && old?.appointments?.some((a) => a.status === 'Đã hẹn'
    && branchOfUser(ownerOf(a.ownerId)) && !staff.some((x) => x.id === a.ownerId))) {
    fail('Hãy chuyển người phụ trách hoặc đóng lịch hẹn đang chờ trước khi đổi cơ sở.');
  }
  const source = String(raw.source || '').trim();
  if (!source) fail('Nhập nguồn khách quan tâm.');
  const fields = { name, phone, branch, branchId, course, courseId, ownerId, source, need: String(raw.need || '').trim(), note: String(raw.note || '').trim().slice(0, 500) };
  if (old) Object.assign(old, fields); else db.leads.push({ id: U.id('ld'), status: 'Mới', createdAt: U.today(), ...fields });
  return old ? 'Đã cập nhật khách tư vấn' : 'Đã thêm khách tư vấn';
}); };
R.recordLeadContact = (db, u, leadId, raw) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const lead = R.must(db, 'leads', leadId, 'khách tư vấn'), note = String(raw.note || '').trim();
  checkBranchAccess(u, leadBranch(db, lead));
  if (!R.CONTACT_CHANNELS.includes(raw.channel) || !note || note.length > 500) fail('Chọn kênh và nhập nội dung liên hệ (tối đa 500 ký tự).');
  lead.contacts = [...(lead.contacts || []), { id: U.id('lc'), at: new Date().toISOString(), by: u.name, channel: raw.channel, note }];
  if (lead.status === 'Mới') lead.status = 'Đã liên hệ';
  return 'Đã ghi lịch sử liên hệ';
}); };
R.checkLeadAppointmentConflict = (db, leadId, id, slot) => {
  if (db.leads.some((l) => (l.appointments || []).some((a) => !(l.id === leadId && a.id === id) && a.status === 'Đã hẹn'
    && (l.id === leadId || a.ownerId === slot.ownerId) && overlap(a, slot)))) fail('Lịch hẹn trùng với một lịch khác của khách hoặc nhân viên này.');
};
R.saveLeadAppointment = (db, u, leadId, id, raw) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const lead = R.must(db, 'leads', leadId, 'khách tư vấn'), list = lead.appointments || [];
  const appointment = id ? list.find((a) => a.id === id) : null;
  if (id && appointment?.status !== 'Đã hẹn') fail('Chỉ đổi được lịch hẹn đang chờ.');
  const { date, start, end, type, ownerId } = raw;
  if (!R.APPOINTMENT_TYPES.includes(type) || !validIso(date) || date < U.today() || !TIME_RE.test(start || '') || !TIME_RE.test(end || '') || start >= end) fail('Chọn loại hẹn, ngày và khoảng giờ hợp lệ.');
  if (date === U.today() && start < U.clock()) fail('Không thể đặt lịch hẹn vào khung giờ đã qua.');
  if (!R.leadStaff(db, leadBranch(db, lead)).some((x) => x.id === ownerId)) fail('Chọn nhân viên phụ trách lịch hẹn tại cơ sở này.');
  const next = { date, start, end, type, ownerId, note: String(raw.note || '').trim().slice(0, 500) };
  R.checkLeadAppointmentConflict(db, leadId, id, next);
  if (appointment) {
    const { date: oldDate, start: oldStart, end: oldEnd, ownerId: oldOwner } = appointment;
    appointment.history = [...(appointment.history || []), { date: oldDate, start: oldStart, end: oldEnd, ownerId: oldOwner, by: u.name, at: U.today() }];
    Object.assign(appointment, next);
  } else lead.appointments = [...list, { id: U.id('ap'), status: 'Đã hẹn', ...next }];
  return appointment ? 'Đã đổi lịch hẹn' : 'Đã đặt lịch hẹn';
}); };
R.resolveLeadAppointment = (db, u, leadId, id, status, rawNote) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const lead = R.must(db, 'leads', leadId, 'khách tư vấn'), a = (lead.appointments || []).find((x) => x.id === id);
  checkBranchAccess(u, leadBranch(db, lead));
  if (a?.status !== 'Đã hẹn' || !R.APPOINTMENT_RESULTS.includes(status)) fail('Lịch hẹn hoặc kết quả không hợp lệ.');
  if (status !== 'Đã hủy' && !R.appointmentEnded(a)) fail('Chưa đến giờ kết thúc lịch hẹn.');
  if (status === 'Hoàn thành' && a.type === 'Kiểm tra đầu vào' && (!lead.placement || lead.placement.day < a.date)) fail('Hãy lưu kết quả kiểm tra của lịch hẹn trước.');
  const note = String(rawNote || '').trim().slice(0, 500);
  if (status === 'Đã hủy' && !note) fail('Nhập lý do hủy lịch hẹn.');
  Object.assign(a, { status, result: note, resolvedBy: u.name, resolvedAt: U.today() });
  if (status === 'Hoàn thành' && lead.status === 'Mới') lead.status = 'Đã liên hệ';
  return 'Đã lưu kết quả lịch hẹn';
}); };
R.convertLead = (db, u, id, raw) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const lead = R.must(db, 'leads', id, 'khách tư vấn');
  checkBranchAccess(u, leadBranch(db, lead));
  if (lead.studentId || lead.status === 'Đã ghi danh') fail('Yêu cầu này đã được xử lý.');
  let student;
  if (raw.studentId) {
    student = R.must(db, 'students', raw.studentId, 'học viên');
    if (student.status !== 'Hoạt động') fail('Hồ sơ học viên đang ngừng hoạt động.');
  } else {
    if (db.students.some((s) => normalizedPhone(s.phone) === normalizedPhone(raw.phone) && s.name.trim().toLowerCase() === String(raw.name || '').trim().toLowerCase())) fail('Học viên đã có hồ sơ. Chọn hồ sơ hiện có để liên kết.');
    const inheritedBranch = leadBranch(db, lead);
    R.saveMaster(db, u, 'students', null, { ...raw, ...(inheritedBranch ? { branchId: inheritedBranch } : {}), level: lead.placement?.level || raw.level, status: 'Hoạt động' });
    student = db.students.at(-1);
  }
  if (lead.placement && !student.sharedAcrossBranches && (!student.placement || lead.placement.day >= student.placement.day)) {
    student.placement = lead.placement; student.level = lead.placement.level;
  }
  lead.studentId = student.id; lead.status = 'Đã tạo hồ sơ';
  return 'Đã liên kết hồ sơ học viên. Có thể đăng ký lớp từ mục Tư vấn.';
}); };
R.leadEnrollmentIndex = (db) => {
  const students = new Map(), enrollments = new Map();
  for (const lead of db.leads.filter((l) => l.studentId && l.createdAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const list = students.get(lead.studentId) || [];
    list.push(lead); students.set(lead.studentId, list);
  }
  for (const e of db.enrollments) {
    const candidates = students.get(e.studentId);
    let id = e.leadId;
    if (!id && candidates?.length) {
      const cls = R.by(db, 'classes', e.classId);
      let best = -1;
      for (const lead of candidates) {
        if (!(lead.createdAt <= e.createdAt)) continue;
        const branch = leadBranch(db, lead);
        if (branch && cls && branch !== cls.branchId) continue;
        const score = (branch ? 2 : 0) + (lead.courseId && lead.courseId === cls?.courseId ? 1 : 0);
        if (score > best) { id = lead.id; best = score; }
      }
    }
    if (!id) continue;
    const list = enrollments.get(id) || [];
    list.push(e); enrollments.set(id, list);
  }
  return enrollments;
};
const isConfirmedEnrollment = (e) => ['Đã xác nhận', 'Hoàn thành', 'Bảo lưu'].includes(e.status);
const hasConfirmed = (e) => isConfirmedEnrollment(e);
R.leadStatus = (db, l, index = R.leadEnrollmentIndex(db)) => {
  const es = index.get(l.id) || [];
  if (es.some(isConfirmedEnrollment) || (l.status === 'Đã ghi danh' && !l.studentId)) return 'Đã ghi danh';
  if (es.some((e) => e.status === 'Chờ đóng phí')) return 'Chờ đóng phí';
  return l.studentId ? 'Đã tạo hồ sơ' : l.status;
};
R.admissionReport = (db, { from, to, termId } = {}) => {
  const inRange = (date) => !!date && (!from || date >= from) && (!to || date <= to);
  const bySource = new Map(), index = R.leadEnrollmentIndex(db);
  const term = termId ? R.by(db, 'terms', termId) : null;
  const termClasses = new Set(db.classes.filter((c) => c.termId === termId).map((c) => c.id));
  for (const lead of db.leads) {
    if (!inRange(lead.createdAt)) continue;
    const enrollments = index.get(lead.id) || [];
    const scoped = termId ? enrollments.filter((e) => termClasses.has(e.classId)) : enrollments;
    if (termId && !scoped.length && (!term || lead.createdAt < term.start || lead.createdAt > term.end)) continue;
    const source = lead.source?.trim() || 'Chưa ghi nguồn', key = source.toLocaleLowerCase('vi');
    const row = bySource.get(key) || { source, leads: 0, contacted: 0, trials: 0, enrolled: 0 };
    const status = R.leadStatus(db, lead, index);
    row.leads++;
    if (status !== 'Mới') row.contacted++;
    if ((lead.appointments || []).some((a) => a.type === 'Học thử' && a.status === 'Hoàn thành')) row.trials++;
    if (scoped.some(hasConfirmed) || (!termId && lead.status === 'Đã ghi danh' && !lead.studentId)) row.enrolled++;
    bySource.set(key, row);
  }
  const finished = new Map();
  for (const e of db.enrollments.filter((x) => x.status === 'Hoàn thành')) {
    const c = R.by(db, 'classes', e.classId), day = c?.finishedAt || c?.endDate;
    if (!inRange(day) || (termId && c?.termId !== termId)) continue;
    const list = finished.get(e.studentId) || [];
    list.push({ id: e.id, day }); finished.set(e.studentId, list);
  }
  const rootOf = (e) => {
    let cur = e; const seen = new Set();
    while (cur?.transferredFrom && !seen.has(cur.id)) { seen.add(cur.id); const prev = R.by(db, 'enrollments', cur.transferredFrom); if (!prev) break; cur = prev; }
    return cur;
  };
  const renewed = new Set(db.enrollments.filter((e) => {
    if (!hasConfirmed(e)) return false;
    const root = rootOf(e);
    if (e.resumedFrom || root.resumedFrom) return false;
    return (finished.get(e.studentId) || []).some((p) => e.renewedFrom === p.id || (root.id !== p.id && root.createdAt > p.day));
  }).map((e) => e.studentId)).size;
  return { sources: [...bySource.values()].sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source, 'vi')),
    completed: finished.size, renewed };
};
R.updateLeadStatus = (db, u, id, status) => { R.need(u, 'lead'); return R.atomic(db, () => {
  const l = R.must(db, 'leads', id, 'yêu cầu tư vấn');
  if (l.studentId || l.status === 'Đã ghi danh') fail('Yêu cầu đã tạo hồ sơ/ghi danh nên không thể đổi trạng thái.');
  if (!['Mới', 'Đã liên hệ'].includes(status)) fail('Trạng thái tư vấn không hợp lệ.');
  l.status = status; return 'Đã cập nhật trạng thái tư vấn';
}); };
R.importLeads = (db, u, items) => { R.need(u, 'lead'); return R.atomic(db, () => {
  if (!Array.isArray(items) || !items.length) return 'Không có khách mới để nhập';
  const scope = branchOfUser(u);
  const existingKeys = new Set(db.leads.map((l) => R.leadImportKey(db, l)));
  const ids = new Set(db.leads.map((l) => l.id));
  const clean = [];
  items.forEach((raw, idx) => {
    const name = String(raw?.name || '').trim();
    const phone = normalizedPhone(raw?.phone);
    if (!name || !/^\d{8,15}$/.test(phone)) fail(`Dòng ${idx + 1}: thiếu họ tên hoặc số điện thoại không hợp lệ.`);
    const createdAt = String(raw?.createdAt || '').trim() || U.today();
    if (!validIso(createdAt)) fail(`Dòng ${idx + 1}: ngày gửi không hợp lệ.`);
    let branchId = raw?.branchId ? String(raw.branchId).trim() : leadBranch(db, raw || {});
    if (branchId && !R.by(db, 'branches', branchId)) fail(`Dòng ${idx + 1}: chi nhánh không tồn tại.`);
    if (scope) {
      if ((branchId && branchId !== scope) || (!branchId && String(raw?.branch || '').trim())) fail(`Dòng ${idx + 1}: khách tư vấn không thuộc cơ sở của bạn.`);
      branchId = scope;
    }
    const branch = branchId ? R.by(db, 'branches', branchId).name : String(raw?.branch || '').trim();
    const key = R.leadImportKey(db, { name, phone, createdAt, branch, branchId });
    if (existingKeys.has(key)) return;
    const courseId = raw?.courseId && R.by(db, 'courses', raw.courseId) ? raw.courseId : '';
    const course = courseId ? R.by(db, 'courses', courseId).name : String(raw?.course || '').trim();
    const source = String(raw?.source || '').trim() || 'Nhập từ tệp';
    existingKeys.add(key);
    let id = typeof raw?.id === 'string' && raw.id.trim() && !ids.has(raw.id) ? raw.id : U.id('ld');
    while (ids.has(id)) id = U.id('ld');
    ids.add(id);
    clean.push({
      id,
      name, phone, branch, branchId, course, courseId,
      need: String(raw?.need || '').trim(),
      note: String(raw?.note || '').trim().slice(0, 500),
      source, ownerId: '', status: 'Mới', createdAt,
    });
  });
  if (!clean.length) return 'Không có khách mới để nhập';
  db.leads.push(...clean);
  return `Nhập ${clean.length} khách tư vấn từ tệp`;
}); };

export { R, U, CFG, RuleError, fail, LIVE, validIso };
