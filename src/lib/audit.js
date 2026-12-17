/* audit.js – nhật ký thao tác: so sánh dữ liệu trước/sau mỗi lần lưu để biết AI đã đổi GÌ, LÚC NÀO, giá trị trước/sau. */
const NAMES = { users: 'Tài khoản', branches: 'Chi nhánh', rooms: 'Phòng', courses: 'Khóa học', terms: 'Đợt', teachers: 'Giáo viên', students: 'Học viên', classes: 'Lớp', sessions: 'Buổi học', enrollments: 'Đăng ký', payments: 'Phiếu thu', attendance: 'Điểm danh', requests: 'Yêu cầu', reservations: 'Bảo lưu', leads: 'Tư vấn', ledger: 'Sổ số dư' };
Object.assign(NAMES, { assistants: 'Trợ giảng', expenses: 'Khoản chi', remindLog: 'Nhắc học viên' });
const SKIP = new Set(['audit']);
const GLOBAL_COLS = new Set(['users', 'branches', 'rooms', 'courses', 'terms', 'teachers', 'assistants']);
const SECRET = new Set(['password']);
const MAX_DETAILS = 14, MAX_LOG = 500;
const keyOf = (col, x) => col === 'remindLog' ? x.key : x.id;
const label = (x) => x.code || x.name || x.no || x.username || x.id || x.key;
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s == null ? '' : s.length > 60 ? s.slice(0, 57) + '…' : s; };

function inferBranchId(before, after, user) {
  if (user?.branchId) return user.branchId;
  const mergeMap = (col) => new Map([...(before[col] || []).map((x) => [x.id, x]), ...(after[col] || []).map((x) => [x.id, x])]);
  const classes = mergeMap('classes'), sessions = mergeMap('sessions'), enrollments = mergeMap('enrollments'), students = mergeMap('students');
  const branches = [...mergeMap('branches').values()];
  const classBranch = (id) => classes.get(id)?.branchId || '';
  const sessionBranch = (id) => classBranch(sessions.get(id)?.classId);
  const enrollmentBranch = (id) => classBranch(enrollments.get(id)?.classId);
  const leadBranchOf = (row) => {
    if (row.branchId) return row.branchId;
    const name = String(row.branch || '').trim().toLocaleLowerCase('vi');
    return branches.find((b) => b.name.trim().toLocaleLowerCase('vi') === name || b.code.toLowerCase() === name)?.id || '';
  };
  const rowBranches = (col, row) => {
    if (!row) return [];
    if (col === 'classes' || col === 'expenses') return row.branchId ? [row.branchId] : [];
    if (col === 'sessions') return [classBranch(row.classId)].filter(Boolean);
    if (col === 'enrollments') return [classBranch(row.classId)].filter(Boolean);
    if (col === 'payments' || col === 'reservations') return [enrollmentBranch(row.enrollmentId)].filter(Boolean);
    if (col === 'attendance') return [sessionBranch(row.sessionId) || enrollmentBranch(row.enrollmentId)].filter(Boolean);
    if (col === 'requests') return [enrollmentBranch(row.data?.enrollmentId), row.data?.toClassId && classBranch(row.data.toClassId), row.data?.targetSessionId && sessionBranch(row.data.targetSessionId)].filter(Boolean);
    if (col === 'leads') return [leadBranchOf(row)].filter(Boolean);
    if (col === 'ledger') return [row.branchId || (row.ref ? enrollmentBranch(row.ref) : '') || students.get(row.studentId)?.branchId || ''].filter(Boolean);
    if (col === 'students') return row.branchId ? [row.branchId] : [];
    if (col === 'remindLog') return [enrollmentBranch(String(row.key || '').split(':')[1])].filter(Boolean);
    return [];
  };
  const found = new Set();
  for (const col of Object.keys(after)) {
    if (SKIP.has(col) || !Array.isArray(after[col])) continue;
    const bm = new Map((before[col] || []).map((x) => [keyOf(col, x), x]));
    const am = new Map(after[col].map((x) => [keyOf(col, x), x]));
    const changedRows = [];
    for (const [id, x] of am) if (!bm.has(id) || JSON.stringify(bm.get(id)) !== JSON.stringify(x)) changedRows.push([bm.get(id), x]);
    for (const [id, x] of bm) if (!am.has(id)) changedRows.push([x, null]);
    if (!changedRows.length) continue;
    if (GLOBAL_COLS.has(col)) return undefined;
    for (const [o, x] of changedRows) {
      for (const b of [...rowBranches(col, o), ...rowBranches(col, x)]) found.add(b);
    }
  }
  return found.size === 1 ? [...found][0] : undefined;
}

export function diffDb(before, after) {
  const summary = [], details = [];
  for (const col of Object.keys(after)) {
    if (SKIP.has(col) || !Array.isArray(after[col])) continue;
    const bm = new Map((before[col] || []).map((x) => [keyOf(col, x), x])), am = new Map(after[col].map((x) => [keyOf(col, x), x]));
    let add = 0, del = 0, mod = 0;
    for (const [id, x] of am) {
      const o = bm.get(id);
      if (!o) { add++; if (details.length < MAX_DETAILS && add <= 3) details.push({ col, op: 'thêm', label: label(x) }); continue; }
      const fields = {};
      for (const k of new Set([...Object.keys(o), ...Object.keys(x)])) if (JSON.stringify(o[k]) !== JSON.stringify(x[k])) fields[k] = SECRET.has(k) ? ['•••', '•••'] : [short(o[k]), short(x[k])]; // không bao giờ ghi mật khẩu vào nhật ký
      if (Object.keys(fields).length) { mod++; if (details.length < MAX_DETAILS) details.push({ col, op: 'sửa', label: label(x), fields }); }
    }
    for (const [id, x] of bm) if (!am.has(id)) { del++; if (details.length < MAX_DETAILS && del <= 3) details.push({ col, op: 'xóa', label: label(x) }); }
    if (add || del || mod) summary.push(`${NAMES[col] || col}: ${[add && `+${add}`, del && `−${del}`, mod && `~${mod}`].filter(Boolean).join(' ')}`);
  }
  return { summary, details };
}

/* Ghi một mục nhật ký vào db.audit (nếu có thay đổi). Trả về mục đã ghi hoặc null. */
export function recordAudit(db, before, user, action) {
  const { summary, details } = diffDb(before, db);
  if (!summary.length) return null;
  if (!Array.isArray(db.audit)) db.audit = [];
  const branchId = inferBranchId(before, db, user);
  const entry = { id: 'au_' + Math.random().toString(36).slice(2, 9), at: new Date().toISOString(), by: user ? user.name : 'Khách', role: user ? user.role : 'guest', branchId: branchId || undefined, action: action || 'Cập nhật dữ liệu', summary, details };
  db.audit.push(entry); if (db.audit.length > MAX_LOG) db.audit.splice(0, db.audit.length - MAX_LOG);
  return entry;
}
