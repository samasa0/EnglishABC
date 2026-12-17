export const ROLE_MENU = {
  manager: ['dashboard','classes','timetable','students','enrollments','payments','finance','requests','attendance','scores','timekeeping','staff','master','leads','remind','reports','audit'],
  enroll: ['dashboard', 'students', 'classes', 'enrollments', 'requests', 'timetable', 'leads', 'remind'],
  accountant: ['dashboard', 'payments', 'finance', 'enrollments', 'remind', 'reports'],
  teacher: ['dashboard', 'timetable', 'attendance', 'scores'],
  // Chủ trung tâm: chỉ xem số liệu, mọi thao tác ghi đều bị chặn (xem store.jsx → commit)
  owner: ['dashboard', 'classes', 'timetable', 'students', 'enrollments', 'payments', 'finance', 'reports', 'leads', 'audit'],
};
export const branchOfManager = (user) => user?.role === 'manager' ? user.branchId || '' : '';
export const isSystemManager = (user) => user?.role === 'manager' && !branchOfManager(user);
export function leadBranch(db, lead) {
  if (lead.branchId) return lead.branchId;
  const name = String(lead.branch || '').trim().toLocaleLowerCase('vi');
  return db.branches.find((b) => b.name.trim().toLocaleLowerCase('vi') === name || b.code.toLowerCase() === name)?.id || '';
}

const branchMenu = ROLE_MENU.manager.filter((key) => !['staff', 'master'].includes(key));
export const menuFor = (user) => branchOfManager(user) ? branchMenu : ROLE_MENU[user?.role] || [];
export const canPage = (user, page) => menuFor(user).includes(page === 'class' ? 'classes' : page);
