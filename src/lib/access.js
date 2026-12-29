export const ROLE_MENU = {
  manager: ['dashboard', 'classes', 'timetable', 'students', 'enrollments', 'requests', 'attendance', 'scores', 'timekeeping', 'reports', 'audit'],
  enroll: ['dashboard', 'students', 'classes', 'enrollments', 'requests', 'timetable', 'leads', 'remind'],
  accountant: ['dashboard', 'payments', 'finance', 'enrollments', 'remind', 'reports'],
  teacher: ['dashboard', 'timetable', 'attendance', 'scores'],
  owner: ['dashboard', 'classes', 'timetable', 'students', 'enrollments', 'requests', 'payments', 'finance', 'reports', 'leads', 'staff', 'master', 'audit'],
};
export const BRANCH_ROLES = ['manager', 'enroll', 'accountant'];
export const branchOfUser = (user) => BRANCH_ROLES.includes(user?.role) ? user.branchId || '' : '';
export const branchOfManager = (user) => user?.role === 'manager' ? branchOfUser(user) : '';
export const isOwner = (user) => user?.role === 'owner';
export const isLegacyManager = (user) => user?.role === 'manager' && !branchOfManager(user);
export function leadBranch(db, lead) {
  if (lead.branchId) return lead.branchId;
  const name = String(lead.branch || '').trim().toLocaleLowerCase('vi');
  return db.branches.find((b) => b.name.trim().toLocaleLowerCase('vi') === name || b.code.toLowerCase() === name)?.id || '';
}

export const menuFor = (user) => isLegacyManager(user) ? [] : ROLE_MENU[user?.role] || [];
export const canPage = (user, page) => menuFor(user).includes(page === 'class' ? 'classes' : page);
