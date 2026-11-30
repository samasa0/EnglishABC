export const ROLE_MENU = {
  manager: ['dashboard','classes','timetable','students','enrollments','payments','requests','attendance','staff','master','leads','reports','audit'],
  enroll: ['dashboard', 'students', 'classes', 'enrollments', 'requests', 'timetable', 'leads'],
  accountant: ['dashboard', 'payments', 'enrollments', 'reports'],
  teacher: ['dashboard', 'timetable', 'attendance']
};
export const canPage = (user, page) => (ROLE_MENU[user?.role] || []).includes(page === 'class' ? 'classes' : page);
