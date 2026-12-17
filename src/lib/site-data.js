/* site-data.js – dữ liệu CÔNG KHAI cho trang chủ (khóa học, lớp mở, cơ sở, giáo viên, con số).
 * Trang chủ trong phần mềm nội bộ lấy trực tiếp từ CSDL; website công khai (npm run build:web)
 * đọc tệp public/site-data.json do Quản lý xuất từ trang Danh mục → "Xuất dữ liệu website".
 * Chỉ chứa thông tin được phép công khai: không có học viên, điện thoại giáo viên, học phí đã thu... */
import { R, CFG } from './rules.js';

export const NEEDS = [['trial', 'Học thử miễn phí'], ['test', 'Kiểm tra trình độ miễn phí'], ['advise', 'Tư vấn lộ trình học']];

export function publicData(db) {
  const live = (cid) => db.enrollments.filter((e) => e.classId === cid && R.LIVE.includes(e.status)).length;
  const teachers = db.teachers.filter((t) => t.status === 'Đang dạy');
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    branches: db.branches.map(({ id, name, address, phone }) => ({ id, name, address, phone })),
    courses: db.courses.map(({ id, code, name, level, sessions, fee, desc }) => ({ id, code, name, level: level ?? 0, sessions, fee, desc: desc || '' })),
    teachers: teachers.map(({ id, name, specialty, photo, degree, ielts, bio }) => ({ id, name, specialty: specialty || '', photo: photo || '', degree: degree || '', ielts: ielts || '', bio: bio || '' })),
    classes: db.classes.filter((c) => c.status === 'Mở đăng ký').map((c) => ({
      id: c.id, code: c.code, courseId: c.courseId, branchId: c.branchId, teacherId: c.teacherId || '', startDate: c.startDate || '', endDate: c.endDate || '',
      maxStudents: R.classMax(c), schedule: R.scheduleText(c), seats: Math.max(0, R.classMax(c) - live(c.id)),
    })),
    stats: {
      branches: db.branches.length,
      courses: db.courses.length,
      teachers: teachers.length,
      students: new Set(db.enrollments.filter((e) => R.LIVE.includes(e.status)).map((e) => e.studentId)).size,
      completions: db.enrollments.filter((e) => e.status === 'Hoàn thành').length,
    },
  };
}

export const EMPTY_DATA = { version: 1, generatedAt: '', branches: [], courses: [], teachers: [], classes: [], stats: {} };

export function validPublicData(d) {
  return !!d && typeof d === 'object' && ['branches', 'courses', 'teachers', 'classes'].every((k) => Array.isArray(d[k]));
}
