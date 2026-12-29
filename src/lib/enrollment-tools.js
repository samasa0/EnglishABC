import { CFG, R, RuleError } from './rules.js';

export function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function matchesStudent(student, query, extra = '') {
  const key = searchKey(query);
  if (!key) return true;
  const phones = [student.phone, student.parentPhone].filter(Boolean).flatMap((value) => {
    const phone = String(value).replace(/\D/g, '');
    return [phone, phone.replace(/^84(?=\d{9,10}$)/, '0')];
  });
  const phoneQuery = key.replace(/ /g, '').replace(/^84(?=\d{9,10}$)/, '0');
  if (/^\d+$/.test(phoneQuery) && phones.some((phone) => phone.includes(phoneQuery))) return true;
  const fields = searchKey(`${student.name || ''} ${student.code || ''} ${phones.join(' ')} ${extra}`);
  return key.split(' ').every((word) => fields.includes(word));
}

export function pendingCancellationIds(db) {
  return new Set(db.requests.filter((r) => r.type === 'cancel' && r.status === 'Chờ duyệt').map((r) => r.data.enrollmentId));
}

export function listRequests(db, { query, type, status, termId, branchId } = {}) {
  const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
  const enrollments = byId(db.enrollments), classes = byId(db.classes);
  const students = byId(db.students), sessions = byId(db.sessions);
  const rows = [];
  for (const request of db.requests) {
    if ((type && request.type !== type) || (status && request.status !== status)) continue;
    const { enrollmentId, toClassId, targetSessionId } = request.data;
    const source = classes.get(enrollments.get(enrollmentId)?.classId);
    const target = classes.get(toClassId || sessions.get(targetSessionId)?.classId);
    const terms = [...new Set([source?.termId, target?.termId].filter(Boolean))];
    if (termId && !terms.includes(termId)) continue;
    if (branchId && ![source?.branchId, target?.branchId].includes(branchId)) continue;
    const classCodes = [source?.code, target?.code].filter(Boolean).join(' ');
    if (!matchesStudent(students.get(request.studentId) || {}, query, classCodes + ' ' + request.id)) continue;
    rows.push({ request, terms });
  }
  // Giữ thứ tự mới nhất trong mỗi nhóm, ưu tiên các đơn cần xử lý.
  return rows.reverse().sort((a, b) => (
    Number(b.request.status === 'Chờ duyệt') - Number(a.request.status === 'Chờ duyệt')
    || String(b.request.createdAt ?? '').localeCompare(String(a.request.createdAt ?? ''))
  ));
}

export function newestClasses(classes) {
  const closed = (c) => Number(['Kết thúc', 'Đã hủy'].includes(c.status));
  const recent = (c) => c.openedAt || c.registrationOpenedAt || c.createdAt || '';
  return [...classes].reverse().sort((a, b) => closed(a) - closed(b) || recent(b).localeCompare(recent(a)));
}

export function enrollmentIssue(db, studentId, classId) {
  try { R.enrollCheck(db, studentId, classId); return ''; }
  catch (error) {
    if (!(error instanceof RuleError)) throw error;
    return error.message;
  }
}

export function enrollmentSeats(db, c) {
  if (!['Mở đăng ký', 'Đang học'].includes(c.status) || (c.status === 'Đang học' && R.held(db, c.id) > CFG.lateJoin)) return 0;
  const regular = R.live(db, c.id).length;
  const room = R.by(db, 'rooms', c.roomId);
  let free = Math.min(R.classMax(c), room?.capacity ?? Infinity) - regular;
  for (const session of R.sessions(db, c.id)) {
    const sessionRoom = R.by(db, 'rooms', session.roomId);
    if (!session.held && sessionRoom) {
      free = Math.min(free, sessionRoom.capacity - R.seatsNeeded(db, session, regular));
    }
  }
  return Math.max(0, free);
}

export function enrollmentClassOptions(db, { studentId, placement, branchId, suggestionsOnly = false }) {
  const level = R.LEVELS.indexOf(placement?.level) + 1;
  const courses = new Map(db.courses.map((course) => [course.id, course]));
  const options = [];
  for (const cls of db.classes) {
    const course = courses.get(cls.courseId);
    if (!course) continue;
    let match = 0;
    if (course.id === placement?.courseId) match = 2;
    else if (level > 0 && course.level === level) match = 1;
    if (suggestionsOnly && !match) continue;
    const seats = enrollmentSeats(db, cls);
    if (!seats || (studentId && enrollmentIssue(db, studentId, cls.id))) continue;
    options.push({ cls, course, seats, match });
  }
  const local = (cls) => Number(!!branchId && cls.branchId === branchId);
  return options.sort((a, b) => b.match - a.match || local(b.cls) - local(a.cls)
    || (a.cls.startDate || '').localeCompare(b.cls.startDate || ''));
}

const CODE_HEADERS = ['ma hoc vien', 'ma', 'student code'];
const codeKey = (s) => String(s ?? '').trim().toUpperCase();

export function planEnrollmentImport(db, classId, rows) {
  const populated = rows.map((cells, index) => ({ cells, line: index + 1 }))
    .filter(({ cells }) => cells.some((value) => String(value ?? '').trim()));
  if (!populated.length) throw new Error('Tệp chưa có dữ liệu.');
  const [header, ...data] = populated;
  const columns = header.cells.map((value, index) => CODE_HEADERS.includes(searchKey(value)) ? index : -1)
    .filter((index) => index >= 0);
  if (columns.length !== 1) throw new Error('Hàng tiêu đề phải có đúng một cột Mã học viên.');
  if (!data.length) throw new Error('Tệp chưa có dòng học viên.');
  if (data.length > R.IMPORT_MAX) throw new Error(`Mỗi lần chỉ đọc tối đa ${R.IMPORT_MAX} dòng học viên.`);

  const studentsByCode = new Map();
  for (const student of db.students) {
    const key = codeKey(student.code);
    if (key) studentsByCode.set(key, studentsByCode.has(key) ? null : student);
  }
  const seen = new Set();
  return data.map(({ cells, line }) => {
    const code = codeKey(cells[columns[0]]);
    if (!code) return { line, code, issue: 'Thiếu mã học viên.' };
    if (seen.has(code)) return { line, code, issue: 'Mã bị lặp trong tệp.' };
    seen.add(code);
    if (!studentsByCode.has(code)) return { line, code, issue: 'Không tìm thấy hồ sơ trong phạm vi quản lý.' };
    const student = studentsByCode.get(code);
    if (!student) return { line, code, issue: 'Mã khớp nhiều hồ sơ. Hãy kiểm tra danh sách học viên.' };
    return { line, code, student, issue: enrollmentIssue(db, student.id, classId) };
  });
}
