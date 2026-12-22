import { R, U } from './rules.js';
import { searchKey } from './enrollment-tools.js';

export const route = (page, params) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return '#/app/' + page + (query ? '?' + query : '');
};
export const lookup = (rows) => new Map(rows.map((row) => [row.id, row]));
export const matchesText = (query, ...fields) => {
  const text = searchKey(fields.join(' '));
  return searchKey(query).split(' ').every((word) => text.includes(word));
};
export const opensSoon = (c, confirmed, today = U.today()) =>
  c.status === 'Mở đăng ký' && !!c.startDate && c.startDate <= U.addDays(today, 14) && confirmed < R.classMin(c);

export function classCounts(db) {
  const result = new Map();
  for (const e of db.enrollments) {
    const counts = result.get(e.classId) || { occupied: 0, confirmed: 0, waiting: 0, receivable: 0 };
    if (R.LIVE.includes(e.status)) counts.occupied++;
    if (['Đã xác nhận', 'Hoàn thành'].includes(e.status)) counts.confirmed++;
    if (e.status === 'Chờ đóng phí') counts.waiting++;
    result.set(e.classId, counts);
  }
  for (const row of R.receivables(db)) {
    if (result.has(row.e.classId)) result.get(row.e.classId).receivable += row.due;
  }
  return result;
}

const placementKey = (studentId, cls) => [studentId, cls.branchId, cls.courseId, cls.termId].join(':');
export function placementEnrollments(db) {
  const classes = lookup(db.classes);
  const active = new Map();
  for (const e of db.enrollments) {
    const cls = classes.get(e.classId);
    if (cls && R.LIVE.includes(e.status)) active.set(placementKey(e.studentId, cls), e);
  }
  return active;
}
export const placementEnrollment = (index, item) => index.get(placementKey(item.studentId, item));

export const waitingStatus = (item, enrollment) => {
  if (item.closedAt) return 'Đã đóng';
  if (!enrollment || !R.LIVE.includes(enrollment.status)) return 'Chờ xếp lớp';
  return 'Đã xếp lớp';
};

export function waitingMatches(db, cls) {
  const enrollments = placementEnrollments(db);
  return new Map((db.placements || []).filter((item) =>
    item.branchId === cls.branchId && item.termId === cls.termId && item.courseId === cls.courseId
    && waitingStatus(item, placementEnrollment(enrollments, item)) === 'Chờ xếp lớp'
  ).map((item) => [item.studentId, item]));
}

export function scheduleMatches(item, cls, sessions = []) {
  if (!item.days.length && !item.from && !item.to) return true;
  if (sessions.length) return sessions.every((session) =>
    (!item.days.length || item.days.includes(U.dow(session.date)))
    && (!item.from || session.start >= item.from) && (!item.to || session.end <= item.to));
  if (!cls.start || !cls.end || !cls.weekdays?.length) return false;
  return (!item.days.length || cls.weekdays.every((day) => item.days.includes(day)))
    && (!item.from || cls.start >= item.from) && (!item.to || cls.end <= item.to);
}
