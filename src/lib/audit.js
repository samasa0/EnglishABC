import { branchOfManager, canPage } from './access.js';

export const AUDIT_COLUMNS = {
  users: 'Tài khoản', branches: 'Chi nhánh', rooms: 'Phòng', courses: 'Khóa học', terms: 'Đợt',
  teachers: 'Giáo viên', students: 'Học viên', classes: 'Lớp', sessions: 'Buổi học', enrollments: 'Đăng ký',
  payments: 'Phiếu thu', requests: 'Yêu cầu', reservations: 'Bảo lưu', leads: 'Tư vấn', ledger: 'Sổ số dư',
  assistants: 'Trợ giảng', placements: 'Nguyện vọng xếp lớp', attendance: 'Điểm danh', expenses: 'Khoản chi', remindLog: 'Nhắc học viên', meta: 'Thiết lập'
};
export const AUDIT_TYPES = {
  enroll: 'Ghi danh', cancel: 'Hủy đăng ký', payment: 'Thu phí và phiếu thu', refund: 'Hoàn tiền và số dư', refundCash: 'Hoàn tiền cho học viên', refundCredit: 'Hoàn vào số dư',
  access: 'Tài khoản và phân quyền', request: 'Đơn yêu cầu', class: 'Lớp và lịch học', other: 'Thao tác khác'
};
export const AUDIT_RETENTION = [0, 90, 180, 365];
const GLOBAL = new Set(['users', 'branches', 'rooms', 'courses', 'terms', 'teachers', 'assistants', 'meta']);
const HIDDEN = /password|secret|token/i;
const keyOf = (col, x) => col === 'remindLog' ? x.key : x.id;
const label = (x) => x.code || x.name || x.no || x.username || x.id || x.key;
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
const present = (value) => value != null && value !== '';
const shown = (value) => value == null ? null : typeof value === 'string' ? value : JSON.stringify(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function contextOf(db) {
  const lookup = (col) => new Map((db[col] || []).map((row) => [row.id, row]));
  return {
    branches: lookup('branches'), classes: lookup('classes'), sessions: lookup('sessions'),
    enrollments: lookup('enrollments'), students: lookup('students'), payments: lookup('payments')
  };
}

function rowContext(ctx, col, row) {
  if (!row) return { branches: [], refs: [] };
  const payment = col === 'payments' ? row : ctx.payments.get(row.ref);
  const enrollmentId = row.enrollmentId || row.data?.enrollmentId || payment?.enrollmentId
    || (col === 'enrollments' ? row.id : undefined) || row.ref
    || (col === 'remindLog' ? String(row.key || '').split(':')[1] : undefined);
  const enrollment = ctx.enrollments.get(enrollmentId);
  const student = col === 'students' ? row : ctx.students.get(row.studentId || enrollment?.studentId);
  const classId = col === 'classes' ? row.id : row.classId || enrollment?.classId || ctx.sessions.get(row.sessionId)?.classId;
  const cls = ctx.classes.get(classId);
  const target = ctx.classes.get(row.data?.toClassId || ctx.sessions.get(row.data?.targetSessionId)?.classId);
  const leadBranch = col === 'leads' && normalize(row.branch);
  const branch = row.branchId || (leadBranch && [...ctx.branches.values()].find((b) => normalize(b.name) === leadBranch || normalize(b.code) === leadBranch)?.id);
  return {
    branches: [branch, cls?.branchId, target?.branchId].filter(Boolean),
    refs: [row.id, row.code, student?.code, student?.name, cls?.code, target?.code, payment?.no, enrollment?.id].filter(present),
    enrollmentLabel: [student?.code && `${student.name} (${student.code})`, cls?.code].filter(Boolean).join(' · ')
  };
}

function typesFor(col, old, next) {
  const row = next || old;
  if (col === 'enrollments') {
    if (next?.status === 'Đã hủy' && old?.status !== next.status) return ['cancel'];
    if (!old && next && !next.transferredFrom && !next.resumedFrom) return ['enroll'];
    return [];
  }
  if (col === 'requests') return row.type === 'cancel' ? ['cancel', 'request'] : ['request'];
  if (col === 'payments') return ['payment'];
  if (col === 'ledger') {
    if (row.type === 'Hoàn tiền' && row.amount < 0) return ['refund', 'refundCash'];
    if (row.amount > 0 && normalize(row.type).includes('hoan')) return ['refund', 'refundCredit'];
    return ['payment'];
  }
  if (col === 'users') return ['access'];
  if (col === 'classes' || col === 'sessions') return ['class'];
  return ['other'];
}

const CREATE_FIELDS = {
  enrollments: ['status', 'fee', 'classId', 'transferredFrom', 'resumedFrom'], requests: ['type', 'status', 'reason'],
  payments: ['amount', 'method', 'type'], ledger: ['amount', 'type', 'note'],
  users: ['role', 'branchId', 'status'], students: ['status'], classes: ['status']
};

function fieldsFor(col, old, next) {
  const keys = old && next ? [...new Set([...Object.keys(old), ...Object.keys(next)])] : CREATE_FIELDS[col] || [];
  return Object.fromEntries(keys.filter((key) => !same(old?.[key], next?.[key]))
    .map((key) => [key, HIDDEN.test(key) ? ['•••', '•••'] : [shown(old?.[key]), shown(next?.[key])]]));
}

export function diffDb(before, after) {
  const summary = [], details = [], refs = new Set(), types = new Set(), branchIds = new Set();
  const previous = contextOf(before), current = contextOf(after);
  let global = false;
  const record = (col, old, next, fields) => {
    const source = rowContext(previous, col, old), destination = rowContext(current, col, next);
    global ||= GLOBAL.has(col);
    for (const id of [...source.branches, ...destination.branches]) branchIds.add(id);
    for (const ref of [...source.refs, ...destination.refs]) refs.add(ref);
    for (const type of typesFor(col, old, next)) types.add(type);
    const entity = next || old;
    details.push({
      col, id: keyOf(col, entity), op: !old ? 'thêm' : !next ? 'xóa' : 'sửa',
      label: (col === 'enrollments' && (destination.enrollmentLabel || source.enrollmentLabel)) || label(entity),
      ...(Object.keys(fields).length ? { fields } : {})
    });
  };

  for (const [col, rows] of Object.entries(after)) {
    if (col === 'audit' || !Array.isArray(rows)) continue;
    const previousRows = new Map((before[col] || []).map((x) => [keyOf(col, x), x]));
    let add = 0, del = 0, mod = 0;
    for (const row of rows) {
      const id = keyOf(col, row), old = previousRows.get(id);
      previousRows.delete(id);
      if (old && same(old, row)) continue;
      const fields = fieldsFor(col, old, row);
      if (!old) add++;
      else if (Object.keys(fields).length) mod++;
      else continue;
      record(col, old, row, fields);
    }
    for (const old of previousRows.values()) {
      del++;
      record(col, old, null, fieldsFor(col, old, null));
    }
    if (add || del || mod) summary.push(`${AUDIT_COLUMNS[col] || col}: ${[add && `+${add}`, del && `−${del}`, mod && `~${mod}`].filter(Boolean).join(' ')}`);
  }
  const oldDays = retentionDays(before.meta?.auditRetentionDays), nextDays = retentionDays(after.meta?.auditRetentionDays);
  if (oldDays !== nextDays) {
    global = true;
    types.add('other');
    summary.push('Thiết lập: ~1');
    const describe = (days) => days ? `${days} ngày` : 'Giữ toàn bộ';
    details.push({ col: 'meta', op: 'sửa', label: 'Thời hạn lưu nhật ký', fields: { auditRetentionDays: [describe(oldDays), describe(nextDays)] } });
  }
  return { summary, details, refs: [...refs], types: [...types], branchIds: [...branchIds], global };
}

export function recordAudit(db, before, user, action, { system = false, replacement = false } = {}) {
  const change = replacement
    ? { summary: ['Khôi phục dữ liệu'], details: [], refs: [], types: ['other'], branchIds: [], global: true }
    : diffDb(before, db);
  const { summary, details, refs, types, branchIds, global } = change;
  if (!summary.length && !replacement) return null;
  const branchId = replacement || global ? undefined : (!system && user?.branchId) || (branchIds.length === 1 ? branchIds[0] : undefined);
  const entry = {
    id: 'au_' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)),
    at: new Date().toISOString(), by: system ? 'Hệ thống' : user?.name || 'Khách', actorId: system ? undefined : user?.id,
    role: system ? 'system' : user?.role || 'guest', branchId,
    action: action || 'Cập nhật dữ liệu', summary, details, refs, types: types.length ? types : ['other'], detailCount: details.length, categoryVersion: 2
  };
  (db.audit ||= []).push(entry);
  return entry;
}

export function normalizeAudit(entry) {
  const at = new Date(entry.at);
  if (!entry.id || typeof entry.at !== 'string' || !Number.isFinite(at.getTime())) return null;
  const details = Array.isArray(entry.details) ? entry.details : [];
  const summary = Array.isArray(entry.summary) ? entry.summary : [];
  const refs = Array.isArray(entry.refs) ? entry.refs : details.flatMap((d) => [d.id, d.label]);
  const action = normalize(entry.action);
  const inferred = new Set();
  if (action.includes('huy dang ky')) inferred.add('cancel');
  if (action.includes('hoan tien') || action.includes('hoan tu')) inferred.add('refund');
  for (const detail of details) {
    if (detail.col === 'requests') inferred.add('request');
    if (detail.col === 'users') inferred.add('access');
    if (detail.col === 'classes' || detail.col === 'sessions') inferred.add('class');
    if (detail.col === 'enrollments' && !inferred.has('cancel')) inferred.add('enroll');
    if (detail.col === 'payments') inferred.add('payment');
  }
  for (const detail of details) {
    if (detail.col !== 'ledger') continue;
    const type = detail.fields?.type?.[1], amount = Number(detail.fields?.amount?.[1]);
    if (type === 'Hoàn tiền' && amount < 0) inferred.add('refundCash');
    else if (amount > 0 && normalize(type).includes('hoan')) inferred.add('refundCredit');
  }
  const categories = new Set(Array.isArray(entry.types) && entry.types.length
    ? [...entry.types, ...[...inferred].filter((type) => type.startsWith('refund'))] : inferred);
  if (entry.categoryVersion !== 2 && categories.has('enroll')) {
    const added = details.some((d) => d.col === 'enrollments' && d.op === 'thêm'
      && !d.fields?.transferredFrom?.[1] && !d.fields?.resumedFrom?.[1]);
    const olderAddition = (entry.legacy || entry.detailCount === undefined)
      && summary.some((row) => /^Đăng ký:\s*\+\d/.test(row));
    const fromRequest = action.startsWith('chuyen lop') || action.startsWith('hoc lai');
    if ((!added && !olderAddition) || fromRequest) categories.delete('enroll');
  }
  return {
    ...entry, at: at.toISOString(), branchId: entry.branchId || '', details, summary, refs,
    types: categories.size ? [...categories] : ['other'], categoryVersion: 2,
    detailCount: entry.detailCount ?? details.length, legacy: entry.legacy || entry.detailCount === undefined
  };
}

export function restrictAuditDetails(details, user) {
  if (!branchOfManager(user)) return details;
  return details.map((detail) => {
    const hidden = detail.col === 'students' ? ['balance'] : detail.col === 'ledger' ? ['balanceAfter', 'allocations'] : [];
    if (!detail.fields || !hidden.some((field) => Object.hasOwn(detail.fields, field))) return detail;
    return { ...detail, fields: Object.fromEntries(Object.entries(detail.fields).filter(([field]) => !hidden.includes(field))) };
  });
}

export function recoverLegacyAudit(entries, db) {
  if (!entries.some((entry) => entry.detailCount === undefined)) return entries;
  const ctx = contextOf(db);
  const collections = {
    students: ctx.students, classes: ctx.classes, enrollments: ctx.enrollments,
    payments: new Map([...ctx.payments.values()].flatMap((row) => [[row.id, row], [row.no, row]])),
    requests: new Map((db.requests || []).map((row) => [row.id, row])),
    ledger: new Map((db.ledger || []).map((row) => [row.id, row]))
  };
  return entries.map((entry) => {
    if (entry.detailCount !== undefined) return entry;
    const refs = new Set(entry.refs || []);
    for (const d of entry.details || []) {
      const row = collections[d.col]?.get(d.id ?? d.label);
      if (!row) continue;
      const context = rowContext(ctx, d.col, row);
      if (entry.branchId && context.branches.some((id) => id !== entry.branchId)) continue;
      for (const ref of context.refs) refs.add(ref);
    }
    for (const d of entry.details || []) if (d.label) refs.add(d.label);
    return { ...entry, refs: [...refs] };
  });
}

export const retentionDays = (value) => AUDIT_RETENTION.includes(value) ? value : 0;
export const localAuditDay = (date = new Date()) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')
].join('-');

function midnight(day, offset = 0) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return '';
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (localAuditDay(date) !== day) return '';
  date.setDate(date.getDate() + offset);
  return date.toISOString();
}

export const retentionCutoff = (days, date = new Date()) => days ? midnight(localAuditDay(date), 1 - days) : '';
export const auditOrder = (a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0);

export function auditCriteria(user, filters, cutoff) {
  if (!canPage(user, 'audit')) return null;
  const ownBranch = branchOfManager(user);
  if (ownBranch && filters.branch && filters.branch !== ownBranch) return null;
  const from = midnight(filters.from), to = midnight(filters.to, 1);
  const start = [from, cutoff].sort().at(-1);
  if (start && to && start >= to) return null;
  return {
    start, to, branch: ownBranch || filters.branch || '', actor: normalize(filters.actor),
    type: filters.type || '', words: normalize(filters.query).split(' ').filter(Boolean)
  };
}
export function matchesAudit(entry, criteria, before) {
  if (!criteria || entry.at < criteria.start || (criteria.to && entry.at >= criteria.to)) return false;
  if (before && auditOrder(entry, before) <= 0) return false;
  if (criteria.branch && entry.branchId !== criteria.branch) return false;
  if (criteria.actor && !normalize(entry.by).includes(criteria.actor)) return false;
  if (criteria.type && !entry.types.includes(criteria.type)) return false;
  if (!criteria.words.length) return true;
  const haystack = entry.search ?? normalize([entry.by, entry.action, ...entry.summary, ...entry.refs].join(' '));
  return criteria.words.every((word) => haystack.includes(word));
}
export function indexAudit({ details, refs, ...entry }) {
  return { ...entry, refs, search: normalize([entry.by, entry.action, ...entry.summary, ...refs].join(' ')) };
}
