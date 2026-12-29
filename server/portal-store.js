import fs from 'node:fs';
import path from 'node:path';
import { R, CFG } from '../src/lib/rules.js';
import { Seed } from '../src/lib/seed.js';
import { buildPortalSnapshotFromDb } from '../src/lib/portal-snapshot.js';

export { buildPortalSnapshotFromDb };

export function normalizeDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('84') && d.length >= 10) d = '0' + d.slice(2);
  return d;
}

export function maskPhone(phone) {
  const d = normalizeDigits(phone);
  if (d.length < 7) return d;
  return `${d.slice(0, 3)}****${d.slice(-3)}`;
}

const WEEKDAY_VN = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
function weekdayLabel(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : WEEKDAY_VN[d.getDay()];
}

export class PortalStore {
  constructor(opts = {}) {
    this.dataFile = opts.dataFile || null;
    this.snapshot = null;
    this._load();
    // Nếu chưa có snapshot hoặc snapshot phiên bản cũ thì tự khởi tạo lại từ Seed
    if (!this.snapshot || this.snapshot.schemaVersion !== 3 || !Array.isArray(this.snapshot.sessions) || !Array.isArray(this.snapshot.attendance)) {
      const demoDb = Seed.build();
      R.migrate(demoDb);
      this.snapshot = buildPortalSnapshotFromDb(demoDb);
      this._save();
    }
  }

  _load() {
    if (!this.dataFile || !fs.existsSync(this.dataFile)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
      if (raw && Array.isArray(raw.students) && Array.isArray(raw.enrollments)) {
        this.snapshot = raw;
      }
    } catch { /* bỏ qua tệp lỗi */ }
  }

  _save() {
    if (!this.dataFile || !this.snapshot) return;
    const dir = path.dirname(this.dataFile);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.dataFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.snapshot, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  syncSnapshot(data) {
    if (!data || !Array.isArray(data.students) || !Array.isArray(data.enrollments)) {
      throw new Error('Dữ liệu đồng bộ cổng phụ huynh không hợp lệ.');
    }
    this.snapshot = {
      schemaVersion: 3,
      updatedAt: Date.now(),
      minPaidPct: Number(data.minPaidPct || CFG.minPaidPct),
      students: data.students,
      enrollments: data.enrollments,
      sessions: Array.isArray(data.sessions) ? data.sessions : (this.snapshot?.sessions || []),
      attendance: Array.isArray(data.attendance) ? data.attendance : (this.snapshot?.attendance || []),
      makeups: Array.isArray(data.makeups) ? data.makeups : (this.snapshot?.makeups || []),
      reminders: Array.isArray(data.reminders) ? data.reminders : (this.snapshot?.reminders || []),
      payments: Array.isArray(data.payments) ? data.payments : [],
      reservations: Array.isArray(data.reservations) ? data.reservations : [],
    };
    this._save();
    return { ok: true, students: this.snapshot.students.length, updatedAt: this.snapshot.updatedAt };
  }

  /* Kiểm tra đăng ký có hợp lệ để tạo mã QR trực tuyến không (chặn quá hạn giữ chỗ & chờ duyệt hủy) */
  checkEnrollmentPayable(enrollmentId) {
    const en = (this.snapshot?.enrollments || []).find((e) => e.id === enrollmentId);
    if (!en) return { ok: true }; // không có trong snapshot (VD kiểm thử độc lập)
    const today = new Date().toISOString().slice(0, 10);
    if (en.holdExpired || (en.status === 'Chờ đóng phí' && en.holdDeadline && en.holdDeadline < today)) {
      return { ok: false, reason: 'Đăng ký đã quá hạn giữ chỗ 7 ngày. Vui lòng liên hệ trung tâm để đăng ký lại.' };
    }
    if (en.pendingCancel) {
      return { ok: false, reason: 'Đăng ký đang có yêu cầu hủy chờ Quản lý duyệt. Tạm khóa thanh toán trực tuyến.' };
    }
    return { ok: true };
  }

  /* Đăng nhập & tra cứu Cổng Phụ huynh / Học sinh bằng vai trò + Mã học viên + SĐT (hoặc 4 số cuối) */
  lookup({ role = 'parent', code, phone }, qrOrders = []) {
    const actorRole = role === 'student' ? 'student' : 'parent';
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanPhone = normalizeDigits(phone);
    if (!cleanCode) throw new Error('Vui lòng nhập Mã học viên (ví dụ: HV0011).');
    if (cleanPhone.length < 4) throw new Error('Vui lòng nhập Số điện thoại (hoặc ít nhất 4 số cuối SĐT đăng ký).');

    const st = this.snapshot.students.find((s) => String(s.code || '').toUpperCase() === cleanCode);
    if (!st) throw new Error('Không tìm thấy học viên khớp với Mã học viên và Số điện thoại này.');

    const studentPhone = normalizeDigits(st.phone);
    const parentPhone = normalizeDigits(st.parentPhone);
    const phones = [studentPhone, parentPhone].filter(Boolean);
    const phoneOk = phones.some((p) => p === cleanPhone || (cleanPhone.length >= 4 && p.endsWith(cleanPhone)));
    if (!phoneOk) throw new Error('Không tìm thấy học viên khớp với Mã học viên và Số điện thoại này.');

    // Gộp các giao dịch QR đã thanh toán trên server nhưng chưa kịp đồng bộ về máy Kế toán
    const recordedTxnIds = new Set(this.snapshot.payments.map((p) => p.bankTxnId).filter(Boolean));
    const pendingOrders = qrOrders.filter((o) =>
      o.studentId === st.id
      && ['PAID', 'UNDERPAID', 'OVERPAID'].includes(o.status)
      && !o.settled
      && (!o.bankTxnId || !recordedTxnIds.has(o.bankTxnId))
    );

    const extraPayments = [];
    let extraBalance = 0;

    const todayIso = new Date().toISOString().slice(0, 10);
    const enrollments = this.snapshot.enrollments
      .filter((e) => e.studentId === st.id)
      .map((e) => {
        const clone = { ...e };
        clone.holdExpired = Boolean(clone.holdExpired || (clone.status === 'Chờ đóng phí' && clone.holdDeadline && clone.holdDeadline < todayIso));
        clone.pendingCancel = Boolean(clone.pendingCancel);
        clone.canPayOnline = clone.due > 0 && !clone.holdExpired && !clone.pendingCancel;
        const matched = pendingOrders.filter((o) => o.enrollmentId === e.id);
        for (const o of matched) {
          const applied = Math.min(o.paidAmount, clone.due);
          const excess = Math.max(0, o.paidAmount - applied);
          clone.paid += applied;
          clone.due = Math.max(0, clone.due - applied);
          clone.canPayOnline = clone.due > 0 && !clone.holdExpired && !clone.pendingCancel;
          extraBalance += excess;
          if (clone.status === 'Chờ đóng phí' && clone.feeToCollect > 0 && clone.paid >= Math.ceil(clone.feeToCollect * this.snapshot.minPaidPct)) {
            clone.status = 'Đã xác nhận';
            clone.minToConfirm = 0;
          } else if (clone.status === 'Chờ đóng phí') {
            clone.minToConfirm = Math.max(0, Math.ceil(clone.feeToCollect * this.snapshot.minPaidPct) - clone.paid);
          }
          extraPayments.push({
            id: `qr_${o.orderCode}`,
            no: `QR ${o.orderCode}`,
            enrollmentId: e.id,
            studentId: st.id,
            amount: applied,
            method: 'Chuyển khoản (VietQR)',
            type: 'Thu',
            date: new Date(o.paidAt || Date.now()).toISOString().slice(0, 10),
            note: 'Đã nhận qua ngân hàng · chờ máy kế toán cấp số phiếu PT',
            pendingSync: true,
          });
        }
        return clone;
      });

    // Điểm danh & chuyên cần
    const attRows = (this.snapshot.attendance || [])
      .filter((a) => a.studentId === st.id)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const attMap = new Map(attRows.map((a) => [`${a.sessionId}:${a.enrollmentId}`, a]));

    let present = 0, late = 0, excused = 0, absent = 0, makeupAttended = 0;
    let hwSum = 0, hwCount = 0;
    for (const a of attRows) {
      if (a.hw !== null && a.hw !== undefined && a.hw !== '' && Number.isFinite(Number(a.hw))) {
        hwSum += Number(a.hw);
        hwCount++;
      }
      if (a.makeupReq) {
        if (a.status === 'Có mặt' || a.status === 'Đi muộn') makeupAttended++;
        continue;
      }
      if (a.status === 'Có mặt') present++;
      else if (a.status === 'Đi muộn') late++;
      else if (a.status === 'Nghỉ có phép') excused++;
      else if (a.status === 'Vắng') absent++;
    }
    const regularTotal = present + late + excused + absent;
    const attendedTotal = present + late + makeupAttended;
    const ratePct = regularTotal > 0 ? Math.min(100, Math.round((attendedTotal / regularTotal) * 100)) : null;
    const avgHw = hwCount > 0 ? Math.round((hwSum / hwCount) * 10) / 10 : null;

    // Thời khóa biểu của các lớp đang học / chờ đóng phí + buổi học bù đã duyệt
    const today = new Date().toISOString().slice(0, 10);
    const activeEnrollments = enrollments.filter((e) => ['Chờ đóng phí', 'Đã xác nhận'].includes(e.status));
    const sessionsByClass = new Map();
    for (const s of this.snapshot.sessions || []) {
      if (!sessionsByClass.has(s.classId)) sessionsByClass.set(s.classId, []);
      sessionsByClass.get(s.classId).push(s);
    }

    const timetable = [];
    for (const en of activeEnrollments) {
      for (const s of sessionsByClass.get(en.classId) || []) {
        const att = attMap.get(`${s.id}:${en.id}`);
        timetable.push({
          id: `${s.id}_${en.id}`,
          sessionId: s.id,
          enrollmentId: en.id,
          classCode: s.classCode || en.classCode,
          courseName: s.courseName || en.courseName,
          no: s.no,
          date: s.date,
          weekday: weekdayLabel(s.date),
          start: s.start,
          end: s.end,
          roomName: s.roomName || en.roomName,
          branchName: s.branchName || en.branchName,
          teacherName: s.teacherName || en.teacherName,
          assistantName: s.assistantName || '',
          held: Boolean(s.held),
          isToday: s.date === today,
          isUpcoming: s.date >= today && !s.held,
          isMakeup: false,
          attendanceStatus: att?.status || '',
          hw: att?.hw ?? null,
        });
      }
    }

    for (const mk of (this.snapshot.makeups || []).filter((m) => m.studentId === st.id)) {
      if (!mk.date) continue;
      timetable.push({
        id: `mk_${mk.id}`,
        sessionId: mk.targetSessionId,
        enrollmentId: mk.enrollmentId,
        classCode: mk.classCode,
        courseName: `${mk.courseName} (Học bù)`,
        no: mk.no,
        date: mk.date,
        weekday: weekdayLabel(mk.date),
        start: mk.start,
        end: mk.end,
        roomName: mk.roomName,
        branchName: mk.branchName,
        teacherName: mk.teacherName,
        assistantName: '',
        held: Boolean(mk.held),
        isToday: mk.date === today,
        isUpcoming: mk.date >= today && !mk.held,
        isMakeup: true,
        attendanceStatus: mk.done ? 'Đã học bù' : '',
        hw: null,
      });
    }
    timetable.sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`));

    // Lời nhắc dành riêng cho học viên/phụ huynh (tự ẩn nhắc nợ nếu khoản đó vừa thanh toán xong qua QR)
    const dueByEnrollment = new Map(enrollments.map((e) => [e.id, e.due]));
    const reminders = (this.snapshot.reminders || [])
      .filter((r) => r.studentId === st.id)
      .filter((r) => !(r.type === 'fee' && r.enrollmentId && (dueByEnrollment.get(r.enrollmentId) ?? 0) <= 0));

    const payments = [
      ...extraPayments,
      ...this.snapshot.payments.filter((p) => p.studentId === st.id),
    ].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const reservations = this.snapshot.reservations.filter((r) => r.studentId === st.id);
    const totalDue = enrollments.reduce((sum, e) => sum + (e.due || 0), 0);

    return {
      actorRole,
      actorName: actorRole === 'parent' && st.parentName ? st.parentName : st.name,
      student: {
        id: st.id,
        code: st.code,
        name: st.name,
        dob: st.dob || '',
        level: st.level,
        status: st.status,
        balance: (st.balance || 0) + extraBalance,
        phoneMasked: maskPhone(st.phone),
        parentName: st.parentName,
        parentPhoneMasked: maskPhone(st.parentPhone),
      },
      totalDue,
      enrollments,
      timetable,
      attendance: {
        summary: { total: regularTotal, present, late, excused, absent, makeupAttended, ratePct, avgHw },
        rows: attRows,
      },
      reminders,
      payments,
      reservations,
      updatedAt: this.snapshot.updatedAt,
    };
  }
}
