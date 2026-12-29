import { R, U, CFG } from './rules.js';

/* Trích xuất bản tóm tắt an toàn cho Cổng Phụ huynh & Học sinh từ CSDL nội bộ.
 * Tuyệt đối KHÔNG chứa users nội bộ, mật khẩu, chi phí vận hành, thù lao giáo viên hay nhật ký audit. */
export function buildPortalSnapshotFromDb(db) {
  const byId = (col, id) => (db[col] || []).find((x) => x.id === id) || {};
  const today = U.today();
  const pendingCancelIds = new Set(
    (db.requests || [])
      .filter((r) => r.type === 'cancel' && r.status === 'Chờ duyệt' && r.data?.enrollmentId)
      .map((r) => r.data.enrollmentId)
  );

  const students = (db.students || []).map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    dob: s.dob || '',
    level: s.level || '',
    status: s.status || 'Hoạt động',
    balance: s.balance || 0,
    phone: s.phone || '',
    parentPhone: s.parentPhone || '',
    parentName: s.parentName || '',
  }));

  const enrollments = (db.enrollments || []).map((e) => {
    const cls = byId('classes', e.classId);
    const course = byId('courses', cls.courseId);
    const branch = byId('branches', cls.branchId);
    const term = byId('terms', cls.termId);
    const room = byId('rooms', cls.roomId);
    const teacher = byId('teachers', cls.teacherId);
    const feeToCollect = R.feeToCollect(e);
    const paid = R.paid(db, e.id);
    const canCollect = R.canCollect(e);
    const due = canCollect ? R.due(db, e) : 0;
    const minToConfirm = e.status === 'Chờ đóng phí'
      ? Math.max(0, Math.ceil(feeToCollect * CFG.minPaidPct) - paid)
      : 0;
    const hasScores = e.entryScore != null || e.finalScore != null || Boolean(e.entrySkills) || Boolean(e.finalSkills);
    const scores = hasScores ? {
      entry: e.entryScore ?? null,
      final: e.finalScore ?? null,
      entrySkills: e.entrySkills ? { ...e.entrySkills } : null,
      finalSkills: e.finalSkills ? { ...e.finalSkills } : null,
    } : null;
    const remark = e.remark
      ? (typeof e.remark === 'string'
        ? { text: e.remark, by: '', at: '' }
        : { text: String(e.remark.text || ''), by: String(e.remark.by || ''), at: String(e.remark.at || '') })
      : null;
    return {
      id: e.id,
      studentId: e.studentId,
      classId: e.classId,
      classCode: cls.code || '',
      courseName: course.name || '',
      examMax: R.examMax(course),
      branchName: branch.name || '',
      branchAddress: branch.address || '',
      roomName: room.name || '',
      teacherName: teacher.name || '',
      termName: term.name || '',
      scheduleText: cls.weekdays ? R.scheduleText(cls) : '',
      startDate: cls.startDate || '',
      classStatus: cls.status || '',
      status: e.status,
      createdAt: e.createdAt || '',
      fee: e.fee || 0,
      feeToCollect,
      paid,
      due,
      canCollect,
      minToConfirm,
      holdDeadline: R.holdDeadline(db, e) || '',
      holdExpired: Boolean(R.holdDeadline(db, e) && R.holdDeadline(db, e) < today),
      pendingCancel: pendingCancelIds.has(e.id),
      hasExitSettlement: R.hasExitSettlement(e),
      discount: e.discount ? { amount: Number(e.discount.amount) || 0, reason: String(e.discount.reason || '') } : null,
      scores,
      remark: remark && remark.text ? remark : null,
    };
  });

  // Chỉ xuất buổi học của các lớp có đăng ký (bỏ lớp Nháp / Đã hủy)
  const activeClassIds = new Set(
    (db.enrollments || [])
      .filter((e) => ['Chờ đóng phí', 'Đã xác nhận', 'Hoàn thành'].includes(e.status))
      .map((e) => e.classId)
  );
  const makeupTargetIds = new Set(
    (db.requests || [])
      .filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data?.targetSessionId)
      .map((r) => r.data.targetSessionId)
  );
  const sessions = (db.sessions || [])
    .filter((s) => activeClassIds.has(s.classId) || makeupTargetIds.has(s.id))
    .map((s) => {
      const cls = byId('classes', s.classId);
      const course = byId('courses', cls.courseId);
      const branch = byId('branches', cls.branchId);
      const room = byId('rooms', s.roomId || cls.roomId);
      const teacher = byId('teachers', s.teacherId || cls.teacherId);
      const assistant = byId('assistants', s.assistantId || cls.assistantId);
      return {
        id: s.id,
        classId: s.classId,
        classCode: cls.code || '',
        courseName: course.name || '',
        no: s.no,
        date: s.date,
        start: s.start,
        end: s.end,
        roomName: room.name || '',
        branchName: branch.name || '',
        teacherName: teacher.name || '',
        assistantName: assistant.name || '',
        held: Boolean(s.held),
      };
    });

  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  // Điểm danh & bài tập về nhà
  const attendance = (db.attendance || []).map((a) => {
    const s = sessionMap.get(a.sessionId) || byId('sessions', a.sessionId);
    const cls = s.classId ? byId('classes', s.classId) : {};
    const room = s.roomId ? byId('rooms', s.roomId) : {};
    return {
      id: a.id,
      sessionId: a.sessionId,
      enrollmentId: a.enrollmentId,
      studentId: a.studentId,
      status: a.status || '',
      hw: a.hw ?? null,
      absenceReason: a.absenceReason || '',
      makeupReq: a.makeupReq || '',
      date: s.date || '',
      start: s.start || '',
      end: s.end || '',
      sessionNo: s.no || 0,
      classCode: s.classCode || cls.code || '',
      roomName: s.roomName || room.name || '',
    };
  });

  // Lịch học bù đã được duyệt
  const makeups = (db.requests || [])
    .filter((r) => r.type === 'makeup' && r.status === 'Đã duyệt' && r.data?.targetSessionId)
    .map((r) => {
      const target = sessionMap.get(r.data.targetSessionId) || {};
      return {
        id: r.id,
        studentId: r.studentId,
        enrollmentId: r.data.enrollmentId,
        targetSessionId: r.data.targetSessionId,
        done: Boolean(r.data.done),
        date: target.date || '',
        start: target.start || '',
        end: target.end || '',
        no: target.no || 0,
        classCode: target.classCode || '',
        courseName: target.courseName || '',
        roomName: target.roomName || '',
        branchName: target.branchName || '',
        teacherName: target.teacherName || '',
        held: Boolean(target.held),
      };
    });

  // Lời nhắc tự động từ hệ thống R.reminders(db) (bỏ nhắc học phí/khai giảng nếu đăng ký đang chờ duyệt hủy)
  let reminders = [];
  try {
    reminders = R.reminders(db)
      .filter((rem) => !(['fee', 'start'].includes(rem.type) && rem.e?.id && pendingCancelIds.has(rem.e.id)))
      .map((rem) => {
        const cls = rem.e?.classId ? byId('classes', rem.e.classId) : {};
        return {
          key: rem.key,
          type: rem.type, // 'fee' | 'absent' | 'missed' | 'start' | 'reserve'
          studentId: rem.st?.id || rem.e?.studentId || '',
          enrollmentId: rem.e?.id || '',
          classCode: cls.code || '',
          to: rem.to || '',
          text: rem.text || '',
          sent: Boolean(rem.done),
          sentBy: rem.done?.by || '',
          sentDate: rem.done?.date || '',
          sentChannel: rem.done?.channel || '',
        };
      });
  } catch { reminders = []; }

  const payments = (db.payments || [])
    .filter((p) => !p.voided)
    .map((p) => ({
      id: p.id,
      no: p.no,
      enrollmentId: p.enrollmentId,
      studentId: p.studentId,
      amount: p.amount,
      method: p.method,
      type: p.type,
      date: p.date,
      note: p.note || '',
      qrOrderCode: p.qrOrderCode || '',
      bankTxnId: p.bankTxnId || '',
    }));

  const reservations = (db.reservations || [])
    .filter((r) => r.status === 'Đang bảo lưu' || r.status === 'Còn hiệu lực')
    .map((r) => ({
      id: r.id,
      studentId: r.studentId,
      enrollmentId: r.enrollmentId,
      credit: r.credit || 0,
      expires: r.expires || '',
      status: r.status,
    }));

  return {
    schemaVersion: 3,
    updatedAt: Date.now(),
    minPaidPct: CFG.minPaidPct,
    students,
    enrollments,
    sessions,
    attendance,
    makeups,
    reminders,
    payments,
    reservations,
  };
}
