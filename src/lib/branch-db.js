import { branchOfUser, leadBranch } from './access.js';
import { restrictAuditDetails } from './audit.js';
import { R, U, RuleError, fail } from './rules.js';
import { balanceHistory, refundLedger } from './balance.js';

const operational = ['classes', 'sessions', 'students', 'enrollments', 'payments', 'attendance', 'requests', 'reservations', 'leads', 'expenses', 'ledger', 'remindLog'];
const catalog = ['branches', 'rooms', 'courses', 'terms', 'teachers', 'assistants', 'audit', 'leadStaff', 'blockedExits', 'externalMakeupSeats'];
const keyOf = (col, row) => col === 'remindLog' ? row.key : row.id;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lookup = (rows = []) => new Map(rows.map((row) => [row.id, row]));

function relations(db) {
  const classes = lookup(db.classes), sessions = lookup(db.sessions), enrollments = lookup(db.enrollments);
  const classBranch = (id) => classes.get(id)?.branchId;
  const sessionBranch = (id) => classBranch(sessions.get(id)?.classId);
  const enrollmentBranch = (id) => classBranch(enrollments.get(id)?.classId);
  const studentBranches = new Map(db.students.map((s) => [s.id, new Set(s.branchId ? [s.branchId] : [])]));
  for (const e of db.enrollments) if (enrollmentBranch(e.id)) studentBranches.get(e.studentId)?.add(enrollmentBranch(e.id));
  for (const lead of db.leads) {
    const branch = leadBranch(db, lead);
    if (lead.studentId && branch) studentBranches.get(lead.studentId)?.add(branch);
  }
  const requestBranches = (r) => [
    enrollmentBranch(r.data.enrollmentId),
    ...(r.data.toClassId ? [classBranch(r.data.toClassId)] : []),
    ...(r.data.targetSessionId ? [sessionBranch(r.data.targetSessionId)] : []),
  ];
  return { sessions, classBranch, sessionBranch, enrollmentBranch, studentBranches, requestBranches };
}

const normalizedPhone = (value) => String(value || '').replace(/[^\d]/g, '').replace(/^84(?=\d{9,10}$)/, '0');
const normalizedName = (value) => String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
const maxStudentSeq = (db) => (db.students || []).reduce((m, s) => {
  const g = /^HV(\d+)$/i.exec(s.code || '');
  return g ? Math.max(m, +g[1]) : m;
}, Math.max((db.students || []).length, db.meta?.studentSeq || 0));

export function branchView(db, user) {
  const branch = branchOfUser(user);
  const { sessions, classBranch, sessionBranch, enrollmentBranch, studentBranches, requestBranches } = relations(db);
  const shared = (id) => (studentBranches.get(id)?.size || 0) > 1;
  const refunds = lookup(refundLedger(db, branch));
  const today = U.today(), externalMakeupSeats = {};
  for (const request of db.requests) {
    if (request.type !== 'makeup') continue;
    const id = request.data?.targetSessionId, session = sessions.get(id);
    if (session && !session.held && sessionBranch(id) === branch && enrollmentBranch(request.data.enrollmentId) !== branch
      && R.reservesMakeupSeat(db, request, session, today)) {
      externalMakeupSeats[id] = (externalMakeupSeats[id] || 0) + 1;
    }
  }
  const leads = db.leads.filter((x) => leadBranch(db, x) === branch);
  const assignedStaff = new Set(leads.flatMap((x) => [x.ownerId, ...(x.appointments || []).map((a) => a.ownerId)]));
  const view = {
    meta: { ...db.meta, receiptSeq: R.receiptSequence(db), studentSeq: maxStudentSeq(db) },
    users: db.users.filter((x) => x.id === user.id),
    leadStaff: db.users.filter((x) => assignedStaff.has(x.id)
      || (!x.pendingSetup && R.can(x, 'lead') && (!branchOfUser(x) || branchOfUser(x) === branch)))
      .map(({ id, name, role, title, branchId }) => ({ id, name, role, title, branchId })),
    branches: db.branches.filter((x) => x.id === branch),
    rooms: db.rooms.filter((x) => x.branchId === branch),
    courses: db.courses,
    terms: db.terms,
    teachers: db.teachers,
    assistants: db.assistants || [],
    students: db.students.filter((x) => studentBranches.get(x.id)?.has(branch)).map((x) => shared(x.id) ? { ...x, balance: 0, sharedAcrossBranches: true } : x),
    classes: db.classes.filter((x) => x.branchId === branch),
    sessions: db.sessions.filter((x) => classBranch(x.classId) === branch),
    enrollments: db.enrollments.filter((x) => classBranch(x.classId) === branch),
    payments: db.payments.filter((x) => enrollmentBranch(x.enrollmentId) === branch),
    attendance: db.attendance.filter((x) => sessionBranch(x.sessionId) === branch && enrollmentBranch(x.enrollmentId) === branch),
    blockedExits: db.requests.filter((r) => r.status === 'Chờ duyệt' && ['reserve', 'transfer', 'cancel'].includes(r.type)
      && enrollmentBranch(r.data.enrollmentId) === branch && requestBranches(r).some((id) => id !== branch)).map((r) => r.data.enrollmentId),
    requests: db.requests.filter((x) => requestBranches(x).every((b) => b === branch)
      || (x.type === 'makeup' && x.status === 'Đã duyệt' && x.data.done && enrollmentBranch(x.data.enrollmentId) === branch)),
    reservations: db.reservations.filter((x) => enrollmentBranch(x.enrollmentId) === branch),
    leads,
    expenses: (db.expenses || []).filter((x) => x.branchId === branch),
    ledger: (db.ledger || []).flatMap((x) => {
      if (x.type === 'Hoàn tiền') return refunds.has(x.id) ? [refunds.get(x.id)] : [];
      if (x.branchId !== branch && (x.branchId || shared(x.studentId) || !studentBranches.get(x.studentId)?.has(branch))) return [];
      if (!shared(x.studentId) || !x.allocations) return [x];
      const { allocations, ...local } = x;
      return [local];
    }),
    remindLog: (db.remindLog || []).filter((x) => enrollmentBranch(x.key.split(':')[1]) === branch),
    externalMakeupSeats,
    audit: (db.audit || []).filter((x) => x.branchId === branch).map((row) => ({
      ...row, details: restrictAuditDetails(row.details || [], user)
    })),
  };
  return structuredClone(view);
}

function prepareRow(db, col, row, previous, branch) {
  const result = structuredClone(row);
  if (col === 'leads') {
    const own = leadBranch(db, result);
    if ((own && own !== branch) || (!own && result.branch)) fail('Khách tư vấn thuộc cơ sở khác hoặc tên cơ sở không khớp. Hãy nhờ ghi danh toàn trung tâm kiểm tra.');
    result.branchId = branch;
    result.branch = db.branches.find((b) => b.id === branch).name;
  } else if (col === 'expenses' || col === 'ledger' || (col === 'students' && !previous)) {
    if (result.branchId && result.branchId !== branch) fail('Dữ liệu không thuộc cơ sở của bạn.');
    result.branchId = branch;
  }
  return result;
}

export function mergeBranchView(db, view, user) {
  const branch = branchOfUser(user), base = branchView(db, user);
  if (!branch || base.branches.length !== 1) fail('Tài khoản chưa được gắn với cơ sở hợp lệ.');
  if (catalog.some((col) => !equal(view[col], base[col]))) fail('Danh mục dùng chung do Chủ trung tâm cập nhật.');

  const next = structuredClone(db);
  const own = base.users[0], updated = view.users[0];
  if (!own || !updated || view.users.length !== 1 || !equal({ ...updated, password: own.password }, own)) fail('Chỉ được đổi mật khẩu của tài khoản đang dùng.');
  if (updated.password !== own.password) next.users.find((x) => x.id === user.id).password = updated.password;
  next.meta.receiptSeq = Math.max(R.receiptSequence(db), R.receiptSequence(view));
  if ((view.meta.studentSeq || 0) > (next.meta.studentSeq || 0)) next.meta.studentSeq = view.meta.studentSeq;

  const changes = new Map();
  const befores = new Map();
  const { requestBranches } = relations(db);
  for (const col of operational) {
    const key = (row) => keyOf(col, row);
    const before = new Map(base[col].map((x) => [key(x), x]));
    const after = new Map(view[col].map((x) => [key(x), x]));
    const all = next[col] || [];
    const foreign = new Set(all.map(key).filter((id) => !before.has(id)));
    const changed = new Map();
    if (after.size !== view[col].length || [...after.keys()].some((id) => !id || foreign.has(id))) fail('Mã dữ liệu trùng hoặc thuộc cơ sở khác.');
    for (const [id, row] of after) if (!equal(row, before.get(id))) changed.set(id, prepareRow(db, col, row, before.get(id), branch));
    for (const id of before.keys()) if (!after.has(id)) changed.set(id, null);
    if (col === 'ledger' && [...changed.keys()].some((id) => before.get(id)?.type === 'Hoàn tiền')) fail('Khoản hoàn tiền đã ghi sổ cần được giữ trong lịch sử.');
    if (col === 'requests' && [...changed.keys()].some((id) => before.has(id) && requestBranches(before.get(id)).some((b) => b !== branch))) {
      fail('Buổi học bù đã được điểm danh ở cơ sở khác. Liên hệ cơ sở tổ chức buổi học bù để đối chiếu.');
    }
    befores.set(col, before);
    if (changed.size) changes.set(col, changed);
  }

  // Học viên học ở nhiều cơ sở: chặn sửa hồ sơ và trừ/hoàn số dư dùng chung, nhưng cho phép cộng hoàn số dư từ lớp thuộc chính cơ sở này
  const studentChanges = changes.get('students') || new Map();
  const ledgerChanges = changes.get('ledger') || new Map();
  const beforeStudents = befores.get('students') || new Map();
  const beforeLedger = befores.get('ledger') || new Map();
  const touchedShared = new Set();
  for (const [id] of studentChanges) if (beforeStudents.get(id)?.sharedAcrossBranches) touchedShared.add(id);
  for (const [id, row] of ledgerChanges) {
    const sid = row?.studentId || beforeLedger.get(id)?.studentId;
    if (sid && beforeStudents.get(sid)?.sharedAcrossBranches) touchedShared.add(sid);
  }
  if (touchedShared.size) {
    const allClasses = new Map([...(db.classes || []).map((c) => [c.id, c]), ...[...(changes.get('classes') || []).values()].filter(Boolean).map((c) => [c.id, c])]);
    const allEnrollments = new Map([...(db.enrollments || []).map((e) => [e.id, e]), ...[...(changes.get('enrollments') || []).values()].filter(Boolean).map((e) => [e.id, e])]);
    const enrollmentBranchOf = (eid) => allClasses.get(allEnrollments.get(eid)?.classId)?.branchId;
    for (const sid of touchedShared) {
      const stRow = studentChanges.get(sid), stBefore = beforeStudents.get(sid);
      const realStudent = db.students.find((x) => x.id === sid);
      const relatedLedger = [...ledgerChanges.entries()].filter(([id, row]) => (row?.studentId || beforeLedger.get(id)?.studentId) === sid);
      const delta = stRow && stBefore ? (stRow.balance || 0) - (stBefore.balance || 0) : 0;
      const profileUnchanged = !!stRow && !!stBefore && equal({ ...stRow, balance: stBefore.balance }, stBefore);
      const validCredits = relatedLedger.length > 0 && relatedLedger.every(([id, row]) => !beforeLedger.has(id) && row && row.amount > 0 && row.ref && enrollmentBranchOf(row.ref) === branch);
      const ledgerSum = relatedLedger.reduce((t, [, row]) => t + (row?.amount || 0), 0);
      if (!realStudent || !profileUnchanged || !(delta > 0) || !validCredits || ledgerSum !== delta) {
        fail('Học viên học ở nhiều cơ sở. Ghi danh toàn trung tâm cập nhật hồ sơ và kế toán toàn trung tâm xử lý số dư.');
      }
      let running = realStudent.balance || 0;
      for (const [, row] of relatedLedger) {
        if (row.type === 'Hoàn lại do hủy phiếu thu' && row.paymentId) {
          const payment = R.must(db, 'payments', row.paymentId, 'phiếu trừ số dư');
          row.allocations = balanceHistory(db).sourceForPayment(payment);
        }
        running += row.amount;
        row.branchId = branch;
        row.balanceAfter = running;
      }
      studentChanges.set(sid, { ...structuredClone(realStudent), balance: running });
    }
  }

  for (const [col, changed] of changes) {
    const key = (row) => keyOf(col, row);
    const before = befores.get(col);
    const all = next[col] || [];
    next[col] = all.map((x) => changed.has(key(x)) ? changed.get(key(x)) : x).filter(Boolean);
    for (const [id, row] of changed) if (row && !before.has(id)) next[col].push(row);
  }

  const result = branchView(next, user);
  for (const [col, rows] of changes) {
    const allowed = new Set(result[col].map((x) => keyOf(col, x)));
    if ([...rows].some(([id, row]) => row && !allowed.has(id))) fail('Không thể lưu dữ liệu ra ngoài phạm vi cơ sở.');
  }
  checkBranchConflicts(db, next, changes);
  for (const c of (changes.get('classes') || new Map()).values()) {
    if (c?.status === 'Kết thúc' && R.by(db, 'classes', c.id)?.status !== 'Kết thúc') {
      // Áp dụng việc đóng lịch học bù vào lớp này ngay trên dữ liệu chung.
      R._dropClassRequests(next, c.id, 'Lớp đã kết thúc', { unheldOnly: true });
    }
  }
  return next;
}

function checkBranchConflicts(before, next, changes) {
  const enrollments = changes.get('enrollments') || new Map();
  const sessions = changes.get('sessions') || new Map();
  const capacityClasses = new Set();
  const oldSessions = lookup(before.sessions);
  const schedules = ['classId', 'date', 'start', 'end', 'roomId', 'teacherId', 'assistantId'];
  const scheduled = (s) => s && schedules.some((field) => s[field] !== oldSessions.get(s.id)?.[field]);
  const checkSeats = (s, regular) => {
    if (s.held) return;
    const room = R.by(next, 'rooms', s.roomId);
    if (room && R.seatsNeeded(next, s, regular) > room.capacity) fail('Buổi học không đủ chỗ khi tính cả học viên học bù giữa các cơ sở.');
  };
  for (const [, s] of sessions) {
    if (!scheduled(s)) continue;
    const live = R.live(next, s.classId);
    if (s.roomId !== oldSessions.get(s.id)?.roomId) checkSeats(s, live.length);
    if (R.resourceConflicts(next, [s], s.roomId, s.teacherId, null, s.id).length) fail('Trùng lịch phòng, giáo viên hoặc trợ giảng. Kiểm tra lịch dùng chung giữa các cơ sở.');
    for (const e of live) {
      if (R.studentConflictWith(next, e.studentId, [s], { excludeClass: s.classId })) fail('Học viên bị trùng lịch với một lớp hoặc buổi học bù khác.');
    }
    for (const r of next.requests) {
      if (r.type === 'makeup' && r.data.targetSessionId === s.id && ['Chờ duyệt', 'Đã duyệt'].includes(r.status)
        && R.studentConflictWith(next, r.studentId, [s], { excludeReq: r.id })) fail('Học viên học bù bị trùng lịch ở một cơ sở.');
    }
  }
  const oldEnrollments = lookup(before.enrollments);
  for (const [id, e] of enrollments) {
    const old = oldEnrollments.get(id);
    if (!e || !R.LIVE.includes(e.status) || (e.classId === old?.classId && R.LIVE.includes(old.status))) continue;
    capacityClasses.add(e.classId);
    const cls = R.by(next, 'classes', e.classId);
    if (next.enrollments.some((x) => {
      if (x.id === id || x.studentId !== e.studentId || !R.LIVE.includes(x.status)) return false;
      const other = R.by(next, 'classes', x.classId);
      return other && other.courseId === cls.courseId && other.termId === cls.termId;
    })) fail('Học viên đã đăng ký khóa này trong cùng đợt.');
    if (R.studentConflict(next, e.studentId, e.classId, id)) fail('Học viên bị trùng lịch với một lớp hoặc buổi học bù khác.');
  }
  for (const cid of capacityClasses) {
    const regular = R.live(next, cid).length;
    for (const s of R.sessions(next, cid)) checkSeats(s, regular);
  }
  const oldLeads = lookup(before.leads);
  for (const lead of (changes.get('leads') || new Map()).values()) {
    if (!lead) continue;
    const oldSlots = lookup(oldLeads.get(lead.id)?.appointments);
    for (const slot of lead.appointments || []) {
      const old = oldSlots.get(slot.id);
      if (slot.status === 'Đã hẹn' && ['status', 'date', 'start', 'end', 'ownerId'].some((key) => slot[key] !== old?.[key])) {
        R.checkLeadAppointmentConflict(next, lead.id, slot.id, slot);
      }
    }
  }
  for (const r of (changes.get('requests') || new Map()).values()) {
    if (!r || r.type !== 'makeup' || !['Chờ duyệt', 'Đã duyệt'].includes(r.status) || r.data.done) continue;
    const s = R.by(next, 'sessions', r.data.targetSessionId);
    if (!s?.held) {
      try { R.V.makeup(next, r.data, r); }
      catch (e) {
        if (!(e instanceof RuleError)) throw e;
        fail('Không thể lưu học bù. Hãy kiểm tra lịch và sức chứa dùng chung giữa các cơ sở.');
      }
    }
  }
  const oldStudents = lookup(before.students);
  for (const [id, st] of (changes.get('students') || new Map())) {
    if (!st) continue;
    const code = String(st.code || '').trim().toLowerCase();
    if (code && next.students.some((x) => x.id !== id && String(x.code || '').trim().toLowerCase() === code)) {
      fail('Mã học viên này đã tồn tại ở một cơ sở khác. Hãy để trống để hệ thống tự cấp mã hoặc dùng mã khác.');
    }
    const phone = normalizedPhone(st.phone), name = normalizedName(st.name);
    if (phone && name && next.students.some((x) => x.id !== id && normalizedPhone(x.phone) === phone && normalizedName(x.name) === name)) {
      fail('Học viên cùng họ tên và số điện thoại đã có hồ sơ ở cơ sở khác. Vui lòng nhờ ghi danh toàn trung tâm liên kết hồ sơ.');
    }
  }
  const { requestBranches } = relations(before);
  const attendanceChanges = changes.get('attendance') || new Map();
  const oldAttendance = lookup(before.attendance);
  const attTouched = (sid, eid) => !!sid && !!eid && [...attendanceChanges.entries()].some(([aid, row]) => {
    const rec = row || oldAttendance.get(aid);
    return rec && rec.sessionId === sid && rec.enrollmentId === eid;
  });
  for (const r of before.requests) {
    if (!['Chờ duyệt', 'Đã duyệt'].includes(r.status) || new Set(requestBranches(r)).size < 2) continue;
    if (r.type === 'makeup' && (attTouched(r.data.missedSessionId, r.data.enrollmentId) || attTouched(r.data.targetSessionId, r.data.enrollmentId))) {
      fail('Có yêu cầu học bù hoặc chuyển lớp giữa các cơ sở. Vui lòng liên hệ Chủ trung tâm để kiểm tra đơn.');
    }
    if (r.status === 'Đã duyệt' && (r.type !== 'makeup' || r.data.done || oldSessions.get(r.data.targetSessionId)?.held)) continue;
    const e = enrollments.get(r.data.enrollmentId), former = oldEnrollments.get(r.data.enrollmentId);
    const target = sessions.get(r.data.targetSessionId), missed = sessions.get(r.data.missedSessionId);
    const markInTarget = target?.held && !oldSessions.get(target.id)?.held;
    const classChanged = (id) => id && changes.get('classes')?.has(id);
    if ((enrollments.has(r.data.enrollmentId) && e?.status !== former?.status) || markInTarget || scheduled(target) || scheduled(missed)
      || (r.status === 'Chờ duyệt' && (classChanged(r.data.toClassId) || classChanged(former?.classId)))) {
      fail('Có yêu cầu học bù hoặc chuyển lớp giữa các cơ sở. Vui lòng liên hệ Chủ trung tâm để kiểm tra đơn.');
    }
  }
}
