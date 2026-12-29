import { useEffect, useMemo, useState } from 'react';
import { canPage, branchOfManager, isOwner } from '../lib/access.js';
import { AUDIT_COLUMNS, AUDIT_TYPES, AUDIT_RETENTION, localAuditDay, retentionCutoff, retentionDays } from '../lib/audit.js';
import { auditExportRows, queryAudit, readAuditDetails } from '../lib/audit-archive.js';
import { classCounts, lookup, matchesText, opensSoon, route } from '../lib/management.js';
import { enrollmentSeats } from '../lib/enrollment-tools.js';
import { ProfileView } from '../forms.jsx';
import { CountUp } from '../fx.jsx';
import { paginate, useAsk, Btn, LinkBtn, Badge, Card, Note, H3, Bar, Meter, Table, In, Sel, Filter, Form, Fld } from '../ui.jsx';
import { useStore } from '../store.jsx';
import { R, U, CFG } from '../lib/rules.js';
import { listRequests, matchesStudent, newestClasses, searchKey } from '../lib/enrollment-tools.js';
import { by, vnd, dmy, TYPE, ROLE, reqDesc, canViewClass, downloadXlsx, printReceipt, printResultSlips, printCertificate } from '../lib/util.js';
import { BulkShiftForm, DiscountForm, PlanForm, CancelForm, RescheduleForm, ReassignTeacherForm, ResumeForm, VoidForm, RefundForm, FinishForm, NewClassForm, ClassEditForm, ClassCapacityForm, ScheduleForm, EnrollForm, PayForm, ReserveForm, TransferForm, MakeupForm, RejectForm } from '../forms.jsx';
import { Icon } from '../icons.jsx';
import { aiStudentRemark } from '../lib/ai-client.js';
import { GroupedBarChart, HorizontalBarChart, FunnelChart, RingGauge } from '../charts.jsx';

export const Head = ({ title, children }) => (
  <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#d6dfec] pb-4">
    <h1 className="text-2xl md:text-[1.75rem] font-bold tracking-tight text-[#0f172a] flex items-center gap-2.5">
      {title}
    </h1>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
const Stu = ({ id }) => {
  const { db, user, openModal } = useStore(), student = by(db, 'students', id);
  if (!student.id) return '—';
  const label = <>{student.name} <span className="text-[13px] font-normal text-[#64748b]">({student.code})</span></>;
  return canPage(user, 'students')
    ? <button type="button" className="cursor-pointer text-left font-semibold text-blue-800 hover:underline" onClick={() => openModal(<ProfileView id={id} />)}>{label}</button>
    : <span className="font-semibold text-[#0f172a]">{label}</span>;
};
const Muted = ({ children }) => <span className="text-[13px] text-[#64748b]">{children}</span>;
const statuses = (a) => a.map((s) => [s, s]);
const ENROLLMENT_STATUSES = ['Chờ đóng phí', 'Đã xác nhận', 'Bảo lưu', 'Đã chuyển lớp', 'Hoàn thành', 'Đã hủy'];

function EnrollmentStatus({ db, enrollment, pendingExit }) {
  const { user } = useStore();
  const deadline = R.holdDeadline(db, enrollment);
  return (
    <>
      <Badge t={enrollment.status} />
      {deadline && <p className={`mt-1 whitespace-nowrap text-xs ${deadline < U.today() ? 'text-rose-700' : 'text-slate-600'}`}>
        Hạn giữ chỗ <time dateTime={deadline}>{dmy(deadline)}</time>
      </p>}
      {pendingExit && <p className="mt-1 whitespace-nowrap text-xs font-semibold text-amber-800">
        {pendingExit.external ? 'Có yêu cầu liên cơ sở chờ duyệt' : canPage(user, 'requests')
          ? <a className="underline" href={route('requests', { request: pendingExit.id })}>{pendingExit.type === 'cancel' ? 'Chờ duyệt hủy' : 'Chờ duyệt ' + TYPE[pendingExit.type].toLocaleLowerCase('vi')}</a>
          : pendingExit.type === 'cancel' ? 'Chờ duyệt hủy' : 'Chờ duyệt ' + TYPE[pendingExit.type].toLocaleLowerCase('vi')}
      </p>}
    </>
  );
}

/* ---------------- Tổng quan ---------------- */
/* ---------------- Việc cần làm hôm nay ---------------- */
const TONE = {
  rose: ['border-l-[#e11d48]', 'text-[#be123c]', 'bg-[#fff1f2] text-[#be123c] border border-[#fecdd3]'],
  amber: ['border-l-[#d97706]', 'text-[#b45309]', 'bg-[#fffbeb] text-[#b45309] border border-[#fde68a]'],
  sky: ['border-l-[#2557d6]', 'text-[#1d4ed8]', 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]'],
  slate: ['border-l-[#64748b]', 'text-[#475569]', 'bg-[#f1f5f9] text-[#334155] border border-[#cbd5e1]'],
};
const TODO_GROUPS = [
  { key: 'training', label: 'Đào tạo', keys: ['att', 'rej', 'conf', 'req', 'low', 'ready', 'abs', 'rv'] },
  { key: 'fee', label: 'Học phí', keys: ['inst', 'debt', 'hold'] },
  { key: 'admission', label: 'Tuyển sinh', keys: ['lead', 'appointment'] },
];
function TodoCard({ db, user }) {
  const items = R.todo(db, user), [open, setOpen] = useState(null), [group, setGroup] = useState('all');
  const groupOf = (k) => TODO_GROUPS.find((g) => g.keys.includes(k))?.key || 'training';
  const groups = TODO_GROUPS.map((g) => ({ ...g, items: items.filter((it) => groupOf(it.key) === g.key) })).filter((g) => g.items.length > 0);
  const activeGroup = group !== 'all' && groups.some((g) => g.key === group) ? group : 'all';
  const visibleGroups = activeGroup === 'all' ? groups : groups.filter((g) => g.key === activeGroup);
  const renderCard = (it) => {
    const [bar, iconClr, pill] = TONE[it.tone] || TONE.slate, isOpen = open === it.key;
    return (
      <div key={it.key} data-testid={`todo-${it.key}`} className={`rounded-none border border-[#e2e8f0] border-l-[3.5px] bg-[#f8fafc] px-4 py-3.5 transition-colors hover:bg-white hover:border-[#cbd5e1] ${bar}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Icon name={it.icon} size={20} className={`mt-0.5 ${iconClr}`} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-[14.5px] font-bold text-[#0f172a]">
                <span>{it.title}</span>
                <span className={`inline-flex items-center rounded-none px-2 py-0.5 text-xs font-bold leading-none ${pill}`}>{it.count}</span>
              </div>
              <div className="mt-0.5 text-[13px] text-[#475569]">{it.sub}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {it.items.length > 0 && <button type="button" onClick={() => setOpen(isOpen ? null : it.key)} className="cursor-pointer rounded-none px-2.5 py-1.5 text-[13px] font-medium text-[#475569] hover:bg-[#e2e8f0]/60 hover:text-[#0f172a]">{isOpen ? 'Thu gọn' : 'Chi tiết'}</button>}
            <a href={it.href} className="rounded-none border border-[#cbd5e1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0f172a] hover:border-[#2557d6] hover:text-[#2557d6]">Xử lý →</a>
          </div>
        </div>
        {isOpen && <ul className="mt-3 space-y-1.5 border-t border-[#e2e8f0] pt-2.5 pl-8 text-sm">{it.items.map((x, i) => <li key={i}><a href={x.href} className="text-[#334155] hover:text-[#2557d6] hover:underline">• {x.text}</a></li>)}{it.count > it.items.length && <li className="text-[13px] text-[#64748b]">…và {it.count - it.items.length} mục khác</li>}</ul>}
      </div>
    );
  };
  return (
    <section data-testid="todo-card" className="mb-6 rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <H3>
          <Icon name="list-check" size={20} className="text-[#2557d6]" />
          <span>Việc cần làm</span>
          {items.length > 0 && <span className="rounded-none bg-[#eff6ff] px-2.5 py-0.5 text-xs font-bold text-[#1d4ed8] border border-[#bfdbfe]">{items.length}</span>}
        </H3>
        <div className="flex flex-wrap items-center gap-3">
          {groups.length > 1 && (
            <div className="inline-flex rounded-none border border-[#cbd5e1] bg-white p-0.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <button type="button" onClick={() => setGroup('all')} className={`cursor-pointer rounded-none px-3 py-1 whitespace-nowrap ${activeGroup === 'all' ? 'bg-[#2557d6] text-white font-semibold' : 'font-medium text-[#475569] hover:text-[#0f172a]'}`}>
                Tất cả ({items.length})
              </button>
              {groups.map((g) => (
                <button key={g.key} type="button" onClick={() => setGroup(g.key)} className={`cursor-pointer rounded-none px-3 py-1 whitespace-nowrap ${activeGroup === g.key ? 'bg-[#2557d6] text-white font-semibold' : 'font-medium text-[#475569] hover:text-[#0f172a]'}`}>
                  {g.label} ({g.items.length})
                </button>
              ))}
            </div>
          )}
          <span className="text-[13px] font-medium text-[#64748b]">{dmy(U.today())}</span>
        </div>
      </div>
      {!items.length ? <div className="rounded-none border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3.5 text-sm font-semibold text-[#047857] flex items-center gap-2"><Icon name="circle-check" size={18} /> Không còn việc tồn đọng.</div> :
        groups.length <= 1 ? (
          <div className="grid gap-3 md:grid-cols-2">{items.map(renderCard)}</div>
        ) : (
          <div className="space-y-4">
            {visibleGroups.map((g) => (
              <div key={g.key}>
                {activeGroup === 'all' && (
                  <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#64748b]">
                    <span>{g.label}</span>
                    <span className="rounded-none bg-[#f1f5f9] px-1.5 py-0.5 text-[11px] font-bold text-[#475569]">{g.items.length}</span>
                  </div>
                )}
                <div className="grid gap-3 md:grid-cols-2">{g.items.map(renderCard)}</div>
              </div>
            ))}
          </div>
        )}
    </section>
  );
}

export function Dashboard() {
  const { db, user, openModal } = useStore();
  const today = U.today(), month = today.slice(0, 7);

  if (user.role === 'teacher') {
    const mine = db.sessions.filter((s) => s.teacherId === user.teacherId && s.date >= today && R.isActiveSession(db, s)).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)).slice(0, 8);
    const todaySessions = mine.filter((s) => s.date === today);
    return (
      <>
        {/* Banner Giảng viên – tinh gọn */}
        <div className="fintora-banner rounded-none p-6 md:p-7 text-[#132347] shadow-soft mb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-semibold text-[#5c6f91] mb-1">Giáo viên · {dmy(today)}</p>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[#132347]">
                Xin chào, {user.name}
              </h1>
              <p className="mt-1.5 text-[#4e5f80] text-[15px]">
                Hôm nay: <b className="text-[#132347] font-bold">{todaySessions.length} buổi dạy</b>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <LinkBtn v="line" href="#/app/timetable"><Icon name="calendar-days" /> Lịch dạy</LinkBtn>
              <LinkBtn v="pri" href="#/app/attendance"><Icon name="clipboard-check" /> Điểm danh</LinkBtn>
            </div>
          </div>
        </div>

        <TodoCard db={db} user={user} />
        <div className="mb-4 flex items-center justify-between">
          <H3><Icon name="chalkboard-user" className="text-[#5c6f91]" /> Các buổi dạy sắp tới</H3>
          <LinkBtn v="ghost" sm href="#/app/timetable">Xem toàn bộ lịch dạy →</LinkBtn>
        </div>
        <Table head={['Ngày', 'Giờ', 'Lớp', 'Phòng', 'Buổi', 'Thao tác']} rows={mine.map((s) => (
          <tr key={s.id}>
            <td>{dmy(s.date)} {s.date === today && <Badge t="Hôm nay" />}</td>
            <td><span className="font-semibold text-[#132347]">{s.start}-{s.end}</span></td>
            <td><b className="text-[#132347]">{by(db, 'classes', s.classId).code}</b></td>
            <td><span className="rounded-none bg-[#f4f7fc] px-2.5 py-0.5 text-[13px] font-medium text-[#475569]">{by(db, 'rooms', s.roomId).name}</span></td>
            <td>Buổi {s.no}</td>
            <td>
              {s.date <= today && by(db,'classes',s.classId).status === 'Đang học' ? <LinkBtn v="ghost" sm href={`#/app/attendance/${s.id}`}><Icon name="clipboard-check" className="mr-1" /> Điểm danh</LinkBtn> : <Muted>Chưa đến buổi học</Muted>}
            </td>
          </tr>
        ))} />
      </>
    );
  }

  const rev = db.payments.filter((p) => p.type === 'Thu' && !p.voided && p.date.startsWith(month) && p.date <= today).reduce((s, p) => s + p.amount, 0);
  const runningClassIds = new Set(db.classes.filter((c) => c.status === 'Đang học').map((c) => c.id));
  const activeStudents = new Set(db.enrollments.filter((e) => e.status === 'Đã xác nhận' && runningClassIds.has(e.classId)).map((e) => e.studentId)).size;
  const debt = R.receivables(db).reduce((sum, row) => sum + row.due, 0);
  const pendingRequests = db.requests.filter((r) => r.status === 'Chờ duyệt').length;

  const stat = [
    { label: 'Lớp đang học', val: runningClassIds.size, icon: 'fa-chalkboard-user', href: route('classes', { status: 'Đang học' }) },
    { label: 'Lớp mở tuyển sinh', val: db.classes.filter((c) => c.status === 'Mở đăng ký').length, icon: 'fa-bullhorn', href: route('classes', { status: 'Mở đăng ký' }) },
    { label: 'Học viên đang học', val: activeStudents, icon: 'fa-user-graduate', href: route('students', { study: 'studying' }) },
    { label: 'Thu trong tháng', val: rev, isVnd: true, icon: 'fa-sack-dollar', href: route('payments', { tab: 'receipts', from: month + '-01', to: today, receipt: 'paid' }) },
    { label: 'Còn phải thu', val: debt, isVnd: true, icon: 'fa-hourglass-half', href: canPage(user, 'payments') ? '#/app/payments' : '#/app/enrollments?view=receivable' },
    { label: 'Yêu cầu chờ duyệt', val: pendingRequests, icon: 'fa-envelope-open-text', badge: pendingRequests > 0, href: route('requests', { status: 'Chờ duyệt' }) },
  ];

  const risk = db.classes.filter((c) => c.status === 'Mở đăng ký'), ts = db.sessions.filter((s) => s.date === today && R.isActiveSession(db, s)).sort((a, b) => a.start.localeCompare(b.start));
  const showClasses = canPage(user, 'classes'), showTimetable = canPage(user, 'timetable'), showRequests = canPage(user, 'requests');
  const summaryBits = [
    showTimetable && <span key="ts"><b className="text-[#132347] font-bold">{ts.length} buổi học</b></span>,
    showClasses && <span key="rk"><b className="text-[#132347] font-bold">{risk.length} lớp tuyển sinh</b></span>,
    showRequests && <span key="rq"><b className="text-[#132347] font-bold">{pendingRequests} đơn chờ duyệt</b></span>,
  ].filter(Boolean);

  return (
    <>
      {/* Banner Quản trị viên & Nhân viên – tinh gọn */}
      <div className="fintora-banner rounded-none p-6 md:px-7 md:py-6 text-[#0f172a] shadow-soft mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13px] font-semibold text-[#64748b] mb-1">{ROLE[user.role]} · {dmy(today)}</p>
            <h1 className="text-2xl md:text-[1.75rem] font-bold tracking-tight text-[#0f172a]">
              Xin chào, {user.name}
            </h1>
            <p className="mt-1 text-[#475569] text-[14.5px]">
              {summaryBits.length
                ? <>Hôm nay: {summaryBits.map((el, i) => <span key={i}>{i > 0 && ' · '}{el}</span>)}</>
                : <>Thu tháng này: <b className="text-[#0f172a] font-bold">{vnd(rev)}</b> · Còn phải thu: <b className="text-[#0f172a] font-bold">{vnd(debt)}</b></>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {R.can(user, 'klass') && (
              <Btn v="pri" onClick={() => openModal(<NewClassForm />)}>
                <Icon name="plus" size={16} weight="bold" /> Tạo lớp mới
              </Btn>
            )}
            {showClasses && <LinkBtn v="line" href="#/app/classes">
              <Icon name="chalkboard-user" size={17} /> Lớp học
            </LinkBtn>}
            {showRequests && <LinkBtn v="line" href="#/app/requests">
              <Icon name="bell" size={17} className="text-[#475569]" /> Chờ duyệt {pendingRequests > 0 && <span className="rounded-none bg-[#eff6ff] px-2 py-0.5 text-xs font-bold text-[#1d4ed8] border border-[#bfdbfe]">{pendingRequests}</span>}
            </LinkBtn>}
            {!showClasses && canPage(user, 'payments') && <LinkBtn v="pri" href="#/app/payments">
              <Icon name="sack-dollar" size={17} /> Học phí
            </LinkBtn>}
            {!showClasses && canPage(user, 'finance') && <LinkBtn v="line" href="#/app/finance">
              <Icon name="chart-line" size={17} /> Thu chi & lãi lỗ
            </LinkBtn>}
          </div>
        </div>
      </div>

      {/* 6 KPI Cards – đặt trên cùng để nhìn số liệu ngay không cần cuộn, bỏ khung bọc icon */}
      <div className="mb-6 grid grid-cols-2 gap-3.5 lg:grid-cols-3 2xl:grid-cols-6">
        {stat.filter(item=>canPage(user,item.href.split('/').at(-1))).map((item) => (
          <a
            key={item.label}
            href={item.href}
            className="group rounded-none bg-white px-5 py-4 border border-[#d6dfec] shadow-soft block transition-colors hover:border-[#2557d6]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#475569]">
                {item.label}
              </span>
              <Icon name={item.icon} size={19} className="text-[#64748b] transition-colors group-hover:text-[#2557d6]" />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <b className={`font-display text-2xl font-extrabold tracking-tight whitespace-nowrap 2xl:text-[1.4rem] ${item.label === 'Còn phải thu' && item.val > 0 ? 'text-[#be123c]' : 'text-[#0f172a]'}`}>
                <CountUp to={item.val} format={item.isVnd ? vnd : undefined} />
              </b>
              {item.badge && item.val > 0 && (
                <span className="inline-flex items-center gap-1 rounded-none border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11.5px] font-bold text-[#b45309]">
                  Cần duyệt
                </span>
              )}
            </div>
          </a>
        ))}
      </div>

      <TodoCard db={db} user={user} />

      {/* Main Operational Panels */}
      {(showClasses || showTimetable) && <div className="grid grid-cols-[minmax(0,1fr)] gap-6 mb-8">
        {showClasses && <div className="flat-tables rounded-none border border-[#d6dfec] bg-white p-6 shadow-soft">
          <div className="mb-4 flex items-center justify-between">
            <H3><Icon name="bullhorn" size={19} className="text-[#475569]" /> Lớp đang mở đăng ký ({risk.length})</H3>
            <LinkBtn v="ghost" sm href="#/app/classes">Tất cả lớp →</LinkBtn>
          </div>
          <Table head={['Lớp', 'Chi nhánh', 'Khai giảng', 'Đã xác nhận', 'Trạng thái']} rows={risk.map((c) => {
            const n = R.confirmed(db, c.id).length, minNeed = R.classMin(c);
            return (
              <tr key={c.id}>
                <td>{canViewClass(user) ? <a className="font-bold text-[#2557d6] hover:text-[#1d46b3] hover:underline" href={`#/app/class/${c.id}`}>{c.code}</a> : <b>{c.code}</b>}</td>
                <td>{by(db, 'branches', c.branchId).name}</td>
                <td>{dmy(c.startDate)}</td>
                <td><div className="w-40"><span className="mb-1 inline-block text-[13.5px] font-semibold text-[#334155]">{n}/{minNeed}</span><Meter v={n} min={minNeed} /></div></td>
                <td>{n >= minNeed ? <Badge t="Đủ điều kiện mở" /> : <Badge t={`Thiếu ${minNeed - n}`} c="amber" />}</td>
              </tr>
            );
          })} />
        </div>}

        {showTimetable && <div className="flat-tables rounded-none border border-[#d6dfec] bg-white p-6 shadow-soft">
          <div className="mb-4 flex items-center justify-between">
            <H3><Icon name="calendar-check" size={19} className="text-[#475569]" /> Buổi học hôm nay ({ts.length})</H3>
            <LinkBtn v="ghost" sm href="#/app/timetable">Thời khóa biểu →</LinkBtn>
          </div>
          <Table head={['Giờ', 'Lớp', 'Chi nhánh', 'Phòng', 'Giáo viên']} rows={ts.map((s) => (
            <tr key={s.id}>
              <td><span className="font-semibold text-[#0f172a]">{s.start}-{s.end}</span></td>
              <td className="font-bold text-[#0f172a]">{canViewClass(user) ? <a className="text-[#2557d6] hover:underline" href={`#/app/class/${s.classId}`}>{by(db, 'classes', s.classId).code}</a> : by(db, 'classes', s.classId).code}</td>
              <td>{by(db, 'branches', by(db, 'classes', s.classId).branchId).name}</td>
              <td><span className="rounded-none bg-[#f1f5f9] px-2.5 py-0.5 text-[13px] font-medium text-[#334155]">{by(db, 'rooms', s.roomId).name}</span></td>
              <td>{by(db, 'teachers', s.teacherId).name}</td>
            </tr>
          ))} />
        </div>}
      </div>}
    </>
  );
}

/* ---------------- Lớp học ---------------- */
const CLASS_STATUS = {
  'Nháp': { icon: 'pen-to-square', color: 'text-[#64748b]' },
  'Mở đăng ký': { icon: 'calendar-check', color: 'text-[#1d4ed8]' },
  'Đang học': { icon: 'book-open', color: 'text-[#047857]' },
  'Kết thúc': { icon: 'graduation-cap', color: 'text-[#475569]' },
  'Đã hủy': { icon: 'xmark', color: 'text-[#be123c]' },
};

function ClassStatus({ status }) {
  const style = CLASS_STATUS[status];
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap text-sm font-semibold ${style?.color ?? 'text-slate-600'}`}>
      {style && <Icon name={style.icon} weight="bold" size="1em" />}
      {status}
    </span>
  );
}

export function Classes({ params }) {
  const { db, user, act, openModal, ver } = useStore(), ask = useAsk();
  const [cb, setCb] = useState(params.get('branch') || ''), [ct, setCt] = useState(params.get('term') || ''), [cs, setCs] = useState(params.get('status') || '');
  const [query, setQuery] = useState(''), [course, setCourse] = useState(params.get('course') || ''), [view, setView] = useState(params.get('view') || '');
  const [page, setPage] = useState(1);
  const counts = useMemo(() => classCounts(db), [db, ver]);
  const list = newestClasses(db.classes.filter((c) => (!cb || c.branchId === cb) && (!ct || c.termId === ct) && (!cs || c.status === cs)
    && (!course || c.courseId === course) && (!view || (view === 'receiving' ? ['Mở đăng ký', 'Đang học'].includes(c.status) : opensSoon(c, counts.get(c.id)?.confirmed || 0)))
    && matchesText(query, c.code, by(db, 'courses', c.courseId).name, by(db, 'teachers', c.teacherId).name)));
  const { rows, pager } = paginate(list, page, setPage, 20);
  return (
    <>
      <Head title="Quản lý lớp học">{R.can(user, 'klass') && <Btn onClick={() => openModal(<NewClassForm />)}>+ Tạo lớp mới</Btn>}</Head>
      <Note>Lớp chỉ được <b>xác nhận mở</b> khi đủ sĩ số tối thiểu đã xác nhận (đóng ≥ {CFG.minPaidPct * 100}% học phí); sĩ số tối đa chỉnh riêng theo từng lớp và không vượt quá sức chứa phòng học liên kết.</Note>
      <div className="mb-4 flex flex-wrap gap-2.5">
        <In type="search" className="max-w-xs" aria-label="Tìm lớp học" placeholder="Mã lớp, khóa học hoặc giáo viên…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <Filter aria-label="Mức độ sẵn sàng" value={view} onChange={(e) => { setView(e.target.value); setPage(1); }} ph="Mọi lớp" options={ [['shortage', 'Sắp khai giảng, thiếu sĩ số'], ['receiving', 'Lớp đang nhận ghi danh']] } />
        <Filter aria-label="Khóa học" value={course} onChange={(e) => { setCourse(e.target.value); setPage(1); }} ph="Tất cả khóa học" options={db.courses.map((c) => [c.id, c.name])} />
        <Filter aria-label="Chi nhánh" value={cb} onChange={(e) => { setCb(e.target.value); setPage(1); }} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />
        <Filter aria-label="Đợt đào tạo" value={ct} onChange={(e) => { setCt(e.target.value); setPage(1); }} ph="Tất cả đợt" options={db.terms.map((t) => [t.id, t.name])} />
        <Filter aria-label="Trạng thái lớp" value={cs} onChange={(e) => { setCs(e.target.value); setPage(1); }} ph="Tất cả trạng thái" options={statuses(['Nháp', 'Mở đăng ký', 'Đang học', 'Kết thúc', 'Đã hủy'])} />
      </div>
      <Table head={['Lớp', 'Khóa học', 'Chi nhánh', 'Đợt', 'Lịch học', 'Sĩ số', 'Trạng thái', 'Còn phải thu', '']} rows={rows.map((c) => {
        const { confirmed: conf = 0, occupied: live = 0, waiting = 0, receivable = 0 } = counts.get(c.id) || {};
        const max = R.classMax(c), minNeed = R.classMin(c);
        const open = ['Mở đăng ký', 'Đang học'].includes(c.status);
        const days = c.startDate ? Math.round((U.parse(c.startDate) - U.parse(U.today())) / 864e5) : null;
        return (
          <tr key={c.id}>
            <td className="font-bold text-slate-900">{c.code}</td>
            <td>{by(db, 'courses', c.courseId).name}</td>
            <td>{by(db, 'branches', c.branchId).name}</td>
            <td className="whitespace-nowrap font-medium text-slate-700">{by(db, 'terms', c.termId).name || '—'}</td>
            <td>{R.scheduleText(c)}{c.startDate && <div>Khai giảng {dmy(c.startDate)}{c.status === 'Mở đăng ký' && days !== null && <Muted> · {days < 0 ? 'qua ' + Math.abs(days) + ' ngày' : days ? 'còn ' + days + ' ngày' : 'hôm nay'}</Muted>}</div>}<Muted>{c.roomId ? `${by(db, 'rooms', c.roomId).name} · ${by(db, 'teachers', c.teacherId).name}` : ''}</Muted></td>
            <td className="min-w-40">{live}/{max} <Muted>(xác nhận {conf}, tối thiểu {minNeed})</Muted><Meter v={conf} min={minNeed} />{open && <Muted>Chờ phí {waiting} · Còn {enrollmentSeats(db, c)} chỗ</Muted>}</td>
            <td><ClassStatus status={c.status} />{c.status === 'Mở đăng ký' && <div><Muted>{conf < minNeed ? 'Thiếu ' + (minNeed - conf) + ' xác nhận' : 'Đủ sĩ số, cần kiểm tra lịch'}</Muted></div>}</td>
            <td className="whitespace-nowrap">{vnd(receivable)}</td>
            <td><div className="flex gap-1.5"><LinkBtn v="ghost" sm href={`#/app/class/${c.id}`}>Chi tiết</LinkBtn>
              {R.can(user, 'klass') && c.status === 'Nháp' && <Btn v="ghost" sm onClick={() => openModal(<ClassEditForm id={c.id} />)}>Sửa</Btn>}
              {R.can(user, 'klass') && ['Nháp', 'Đã hủy'].includes(c.status) && <Btn v="ghost" sm onClick={() => ask({ title: 'Bạn có chắc chắn muốn xóa lớp?', message: `Lớp ${c.code} sẽ bị xóa vĩnh viễn. Chỉ xóa được lớp chưa có dữ liệu đăng ký.`, ok: 'Xóa lớp', danger: true, onConfirm: () => act(() => R.deleteClass(db, user, c.id)) })}>Xóa</Btn>}
            </div></td>
          </tr>
        );
      })} />
      {pager}
    </>
  );
}

export function ClassDetail({ id }) {
  const { db, user, act, openModal } = useStore(), ask = useAsk();
  const [studentQuery, setStudentQuery] = useState(''), [studentStatus, setStudentStatus] = useState('current');
  const c = by(db, 'classes', id);
  if (!c.id) return <><Head title="Không tìm thấy lớp" /><LinkBtn v="ghost" href="#/app/classes">← Danh sách lớp</LinkBtn></>;
  const co = by(db, 'courses', c.courseId), ss = R.sessions(db, id), conf = R.confirmed(db, id).length;
  const ens = db.enrollments.filter((e) => e.classId === id
    && (!studentStatus || (studentStatus === 'current' ? R.LIVE.includes(e.status) : e.status === studentStatus))
    && matchesStudent(by(db, 'students', e.studentId), studentQuery))
    .sort((a, b) => (by(db, 'students', a.studentId).code || '').localeCompare(by(db, 'students', b.studentId).code || '', undefined, { numeric: true }));
  const pendingExit = R.pendingExitRequests(db);
  const k = R.can(user, 'klass'), en = R.can(user, 'enroll'), open = ['Mở đăng ký', 'Đang học'].includes(c.status), pre = ['Nháp', 'Mở đăng ký'].includes(c.status);
  const canCancel = pre || (c.status === 'Đang học' && R.held(db, id) === 0 && conf === 0);
  const hasUnheld = ss.some((s) => !s.held);
  const KV = ({ l, children }) => <><dt className="text-slate-400 font-medium">{l}</dt><dd className="font-semibold text-slate-800">{children}</dd></>;
  return (
    <>
      <Head title={<><span>Lớp {c.code}</span><ClassStatus status={c.status} /></>}>
        <LinkBtn v="ghost" href="#/app/classes">← Danh sách</LinkBtn>
        {en && open && <Btn disabled={!enrollmentSeats(db, c)} onClick={() => openModal(<EnrollForm cid={id} />)}>+ Đăng ký học viên</Btn>}
        {k && pre && <Btn v="ghost" onClick={() => openModal(<ScheduleForm id={id} />)}>{ss.length ? 'Sửa lịch' : 'Xếp lịch'}</Btn>}
        {k && c.status === 'Đang học' && hasUnheld && <Btn v="ghost" onClick={() => openModal(<ReassignTeacherForm id={id} />)}>Đổi giáo viên</Btn>}
        {k && c.status === 'Nháp' && <Btn onClick={() => ask({ title: 'Mở đăng ký cho lớp này?', message: 'Sau khi mở, nhân viên ghi danh có thể đăng ký học viên vào lớp.', ok: 'Mở đăng ký', onConfirm: () => act(() => R.openRegistration(db, user, id), 'Lớp đã mở đăng ký') })}>Mở đăng ký</Btn>}
        {k && c.status === 'Mở đăng ký' && <Btn v="ok" onClick={() => ask({ title: 'Xác nhận mở lớp?', message: 'Lớp sẽ chuyển sang “Đang học”. Hệ thống kiểm tra lại sĩ số tối thiểu và lịch học.', ok: 'Xác nhận mở lớp', onConfirm: () => act(() => { R.confirmOpen(db, user, id); }, 'Lớp đã được xác nhận mở – bắt đầu đào tạo', true) })}>Xác nhận mở lớp</Btn>}
        {k && c.status === 'Đang học' && <Btn v="warn" onClick={() => openModal(<FinishForm id={id} />)}>Kết thúc lớp</Btn>}
        {k && c.status === 'Nháp' && <Btn v="ghost" onClick={() => openModal(<ClassEditForm id={id} />)}><Icon name="pen-to-square" className="mr-1" /> Sửa thông tin</Btn>}
        {k && ['Nháp', 'Đã hủy'].includes(c.status) && <Btn v="bad" onClick={() => ask({ title: 'Bạn có chắc chắn muốn xóa lớp?', message: `Lớp ${c.code} sẽ bị xóa vĩnh viễn cùng lịch học. Chỉ xóa được lớp chưa có dữ liệu đăng ký.`, ok: 'Xóa lớp', danger: true, onConfirm: () => { if (act(() => R.deleteClass(db, user, id))) location.hash = '#/app/classes'; } })}><Icon name="trash-can" className="mr-1" /> Xóa lớp</Btn>}
        {k && canCancel && <Btn v="bad" onClick={() => ask({ title: 'Bạn có chắc chắn muốn hủy lớp?', message: `Lớp ${c.code} sẽ bị hủy, lịch học bị xóa và học phí đã đóng chuyển vào số dư của từng học viên.`, ok: 'Hủy lớp', danger: true, onConfirm: () => act(() => R.cancelClass(db, user, id), 'Đã hủy lớp') })}>Hủy lớp</Btn>}
      </Head>
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card><dl className="grid grid-cols-[140px_1fr] gap-2 text-sm">
          <KV l="Khóa học">{co.name}</KV><KV l="Học phí">{vnd(co.fee)}</KV><KV l="Chi nhánh">{by(db, 'branches', c.branchId).name}</KV><KV l="Đợt đào tạo">{by(db, 'terms', c.termId).name}</KV>
          <KV l="Lịch học">{R.scheduleText(c)}</KV><KV l="Phòng / Giáo viên">{c.roomId ? `${by(db, 'rooms', c.roomId).name} (${by(db, 'rooms', c.roomId).capacity} chỗ) · ${by(db, 'teachers', c.teacherId).name}` : '—'}</KV>
          {c.assistantId && <KV l="Trợ giảng">{R.by(db, 'assistants', c.assistantId)?.name || '—'}</KV>}
          <KV l="Thời gian">{c.startDate ? `${dmy(c.startDate)} → ${dmy(c.endDate)}` : '—'}</KV>
        </dl></Card>
        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#52627e]">Sĩ số học viên</span>
              <div className="flex items-center gap-1.5">
                <span className="rounded-none bg-[#f1f5f9] text-[#475569] px-2.5 py-0.5 text-[13px] font-semibold border border-[#e2e8f0]">Tối đa {R.classMax(c)}</span>
                {k && ['Nháp', 'Mở đăng ký', 'Đang học'].includes(c.status) && <Btn v="ghost" sm onClick={() => openModal(<ClassCapacityForm id={id} />)}>Sửa sĩ số</Btn>}
              </div>
            </div>
            <div className="my-2 flex items-baseline gap-2">
              <span className="text-4xl font-extrabold text-[#132347] tracking-tight">{R.live(db, id).length}</span>
              <span className="text-[#64748b] font-semibold text-sm">/ {R.classMax(c)} học viên</span>
            </div>
            {open && <p className="mt-1 text-sm text-slate-600">{c.status === 'Đang học' && R.held(db, id) > CFG.lateJoin ? 'Đã qua thời hạn nhận học viên mới' : 'Còn ' + enrollmentSeats(db, c) + ' chỗ có thể nhận'}</p>}
            <p className="my-1.5 text-sm text-[#475569]">Đã xác nhận: <b className="text-[#132347]">{conf}</b> / tối thiểu {R.classMin(c)}</p>
            <Meter v={conf} min={R.classMin(c)} />
          </div>
          <p className="mt-3 text-[13.5px] text-[#64748b]">Đã hoàn thành {R.held(db, id)}/{ss.length} buổi học</p>
        </Card>
      </div>
      <H3>Học viên trong lớp ({ens.length})</H3>
      <div className="mb-3 flex flex-wrap gap-2.5">
        <In type="search" className="max-w-xs" aria-label="Tìm học viên trong lớp" placeholder="Tìm tên, mã học viên hoặc điện thoại…"
          value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} />
        <Filter aria-label="Trạng thái đăng ký trong lớp" value={studentStatus} onChange={(e) => setStudentStatus(e.target.value)}
          ph="Mọi trạng thái" options={[['current', 'Ghi danh còn hiệu lực'], ...statuses(ENROLLMENT_STATUSES)]} />
      </div>
      <Table head={['Học viên', 'Trạng thái', 'Học phí', 'Đã đóng', 'Còn nợ', '']} right={[2, 3, 4]} rows={ens.map((e) => {
        const live = R.COLLECTIBLE.includes(e.status), collectible = R.canCollect(e), debtAmt = collectible ? R.due(db, e) : 0;
        const cancellable = R.can(user, 'request') && open && ['Chờ đóng phí', 'Đã xác nhận'].includes(e.status);
        return (
          <tr key={e.id}>
            <td><Stu id={e.studentId} /></td>
            <td><EnrollmentStatus db={db} enrollment={e} pendingExit={pendingExit.get(e.id)} /></td>
            <td className="text-right font-medium text-[#132347]">{vnd(R.feeToCollect(e))}{R.hasExitSettlement(e) ? <div className="text-[13px] text-[#64748b]">Phí các buổi đã học</div> : e.discount && <div className="text-[13px] text-[#5c6f91]" title={e.discount.reason}>giảm {vnd(e.discount.amount)}</div>}</td>
            <td className="text-right font-medium text-[#132347]">{vnd(R.paid(db, e.id))}</td>
            <td className={`text-right font-semibold ${debtAmt > 0 ? 'text-[#b42c43]' : 'text-[#64748b]'}`}>{vnd(debtAmt)}</td>
            <td><div className="flex flex-wrap justify-end gap-1.5">
              {R.can(user, 'pay') && collectible && debtAmt > 0 && <Btn sm onClick={() => openModal(<PayForm eid={e.id} />)}>Thu phí</Btn>}
              {R.can(user, 'discount') && live && (debtAmt > 0 || e.discount) && <Btn sm v="ghost" onClick={() => openModal(<DiscountForm eid={e.id} />)}>Giảm giá</Btn>}
              {cancellable && !pendingExit.has(e.id) && <Btn sm v="ghost" onClick={() => openModal(<CancelForm eid={e.id} />)}>Hủy đăng ký</Btn>}
            </div></td>
          </tr>
        );
      })} />
      <H3>Các buổi học ({ss.length})</H3>
      <Table head={['Buổi', 'Ngày', 'Thứ', 'Giờ', 'Phòng', 'Giáo viên', 'Trợ giảng', 'Trạng thái', '']} rows={ss.map((s) => <tr key={s.id}><td className="font-semibold text-[#52627e]">{s.no}</td><td>{dmy(s.date)}</td><td>{U.DOW[U.dow(s.date)]}</td><td><span className="font-medium text-[#132347]">{s.start}-{s.end}</span></td><td>{by(db, 'rooms', s.roomId).name}</td><td>{by(db, 'teachers', s.teacherId).name}</td><td>{R.by(db, 'assistants', s.assistantId)?.name || '—'}</td><td><div className="flex flex-wrap gap-1">{s.held ? <Badge t="Đã học" /> : c.status === 'Kết thúc' ? <Badge t="Không tổ chức" c="gray" /> : c.status === 'Đang học' && s.date < U.today() ? <Badge t="Chưa điểm danh" c="red" /> : s.date < U.today() ? <Badge t="Quá ngày dự kiến" c="amber" /> : <Badge t="Sắp tới" />}{s.history && s.history.length > 0 && <span title={`Đổi lần cuối: ${s.history[s.history.length - 1].reason}`}><Badge t="Đã đổi" c="amber" /></span>}</div></td><td>{k && !s.held && ['Mở đăng ký', 'Đang học'].includes(c.status) && <Btn v="ghost" sm onClick={() => openModal(<RescheduleForm sid={s.id} />)}>Đổi buổi</Btn>}</td></tr>)} />
    </>
  );
}

/* ---------------- Đăng ký học & học phí ---------------- */
const DEBT_VIEWS = [['training', 'Lớp đang học hoặc đã kết thúc'], ['recruiting', 'Lớp đang mở tuyển'],
  ['late', 'Đợt học phí quá hạn'], ['near', 'Đợt học phí sắp đến hạn'], ['alerts', 'Đợt quá hạn hoặc sắp đến hạn']];
const installmentState = (view) => view === 'late' ? 'Quá hạn' : view === 'near' ? 'Sắp đến hạn' : view === 'alerts' ? 'alerts' : '';
const debtScope = (row, view) => {
  if (!row) return false;
  if (view === 'training') return ['Đang học', 'Kết thúc'].includes(row.cls.status);
  if (view === 'recruiting') return row.recruiting;
  return true;
};
const expandInstallments = (items, view) => items.flatMap((item) => {
  const state = installmentState(view);
  return state ? item.debt?.plan.filter((part) => (state === 'alerts' ? ['Quá hạn', 'Sắp đến hạn'].includes(part.state) : part.state === state)).map((part) => ({ ...item, part })) || [] : [item];
});

export function Enrollments({ params }) {
  const { db, user, openModal, ver } = useStore();
  const [q, setQ] = useState(''), [es, setEs] = useState(''), [termId, setTermId] = useState('');
  const [branch, setBranch] = useState(''), [view, setView] = useState(params.get('view') || '');
  const [page, setPage] = useState(1), [focus, setFocus] = useState(params.get('enrollment') || '');
  const classes = useMemo(() => lookup(db.classes), [db, ver]);
  const students = useMemo(() => lookup(db.students), [db, ver]);
  const due = useMemo(() => new Map(R.receivables(db).map((row) => [row.e.id, row])), [db, ver]);
  const today = U.today();
  const list = db.enrollments.filter((e) => {
    const cls = classes.get(e.classId), deadline = view === 'hold' && R.holdDeadline(db, e);
    const visible = !view || (view === 'hold' ? deadline >= today && deadline <= U.addDays(today, 2) : debtScope(due.get(e.id), view));
    return visible && (!focus || e.id === focus) && (!es || e.status === es) && (!termId || cls?.termId === termId)
      && (!branch || cls?.branchId === branch) && matchesStudent(students.get(e.studentId) || {}, q, cls?.code);
  }).sort((a, b) => {
    const sa = students.get(a.studentId)?.code || '', sb = students.get(b.studentId)?.code || '';
    return sa.localeCompare(sb, undefined, { numeric: true }) || (classes.get(a.classId)?.code || '').localeCompare(classes.get(b.classId)?.code || '');
  });
  const { rows, pager } = paginate(expandInstallments(list.map((e) => ({ e, debt: due.get(e.id) })), view), page, setPage, 20);
  const canPay = R.can(user, 'pay'), canReq = R.can(user, 'request');
  const pendingExit = R.pendingExitRequests(db);
  return (
    <>
      <Head title="Quản lý đăng ký học" />
      {R.can(user, 'enroll') && <Note>Đăng ký mới được tạo tại <b>Lớp học → chi tiết lớp → Đăng ký học viên</b>.</Note>}
      <div className="mb-4 flex flex-wrap gap-2.5">
        <In type="search" className="max-w-xs" aria-label="Tìm đăng ký học" placeholder="Tên, mã học viên, điện thoại, mã lớp…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        {focus && <Btn sm v="ghost" onClick={() => { setFocus(''); setPage(1); }}>Xem mọi đăng ký</Btn>}
        <Filter aria-label="Chi nhánh" value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />
        <Filter aria-label="Đợt đào tạo" value={termId} onChange={(e) => { setTermId(e.target.value); setPage(1); }} ph="Tất cả đợt" options={db.terms.map((term) => [term.id, term.name])} />
        <Filter aria-label="Trạng thái đăng ký" value={es} onChange={(e) => { setEs(e.target.value); setPage(1); }} ph="Mọi trạng thái" options={statuses(ENROLLMENT_STATUSES)} />
        <Filter aria-label="Việc cần xử lý" value={view} onChange={(e) => { setView(e.target.value); setPage(1); }} ph="Mọi đăng ký" options={[['hold', 'Sắp hết hạn giữ chỗ'], ['receivable', 'Còn phải thu'], ...DEBT_VIEWS]} />
      </div>
      <Table head={['Học viên', 'Lớp', 'Đợt đào tạo', 'Học phí', 'Đã đóng', 'Còn nợ', 'Trạng thái', '']} right={[3, 4, 5]} rows={rows.map(({ e, part, debt }) => {
        const cls = classes.get(e.classId);
        const live = ['Chờ đóng phí', 'Đã xác nhận'].includes(e.status), coll = R.canCollect(e), running = cls?.status === 'Đang học', debtAmt = debt?.due || 0;
        const exitRequest = pendingExit.get(e.id), canRequestExit = canReq && !exitRequest;
        return (
          <tr key={part ? e.id + '-' + part.no : e.id}><td><Stu id={e.studentId} /></td><td>{canViewClass(user) ? <a className="text-[#3458c4] font-semibold hover:text-[#2a49aa]" href={`#/app/class/${e.classId}`}>{cls?.code}</a> : cls?.code}</td><td className="whitespace-nowrap">{by(db, 'terms', cls?.termId).name || '—'}</td><td className="text-right font-medium text-[#132347]">{vnd(R.feeToCollect(e))}{R.hasExitSettlement(e) && <div className="text-[13px] text-[#64748b]">Phí các buổi đã học</div>}</td><td className="text-right font-medium text-[#132347]">{vnd(R.paid(db, e.id))}</td><td className={`text-right font-semibold ${debtAmt > 0 ? 'text-[#b42c43]' : 'text-[#64748b]'}`}>{coll ? vnd(debtAmt) : '—'}{part && <div><Muted>Đợt {part.no} · {dmy(part.due)} · {vnd(part.short)}</Muted></div>}</td><td><EnrollmentStatus db={db} enrollment={e} pendingExit={exitRequest} /></td>
            <td><div className="flex flex-wrap gap-1.5">
              {canPay && coll && R.due(db, e) > 0 && <Btn sm onClick={() => openModal(<PayForm eid={e.id} />)}>Thu phí</Btn>}
              {R.can(user, 'discount') && R.COLLECTIBLE.includes(e.status) && e.discount && R.due(db, e) === 0 && <Btn v="ghost" sm onClick={() => openModal(<DiscountForm eid={e.id} />)}>Giảm giá</Btn>}
              {canRequestExit && e.status === 'Đã xác nhận' && running && <Btn v="ghost" sm onClick={() => openModal(<ReserveForm eid={e.id} />)}>Bảo lưu</Btn>}
              {canRequestExit && live && ['Đang học', 'Mở đăng ký'].includes(cls?.status) && <Btn v="ghost" sm onClick={() => openModal(<TransferForm eid={e.id} />)}>Chuyển lớp</Btn>}
              {canReq && e.status === 'Đã xác nhận' && running && <Btn v="ghost" sm onClick={() => openModal(<MakeupForm eid={e.id} />)}>Học bù</Btn>}
              {canRequestExit && live && ['Đang học', 'Mở đăng ký'].includes(cls?.status) && <Btn v="ghost" sm onClick={() => openModal(<CancelForm eid={e.id} />)}>Hủy đăng ký</Btn>}
            </div></td></tr>
        );
      })} />
      {pager}
    </>
  );
}

export function Payments({ params }) {
  const { db, user, openModal, toast, ver } = useStore();
  const [q, setQ] = useState(''), [from, setFrom] = useState(params.get('from') || ''), [to, setTo] = useState(params.get('to') || '');
  const [receiptState, setReceiptState] = useState(params.get('receipt') || ''), [page, setPage] = useState(1);
  const [tab, setTab] = useState(params.get('tab') || 'debts'), [dq, setDq] = useState('');
  const [view, setView] = useState(params.get('view') || ''), [branch, setBranch] = useState(params.get('branch') || ''), [term, setTerm] = useState(params.get('term') || '');
  const [focus, setFocus] = useState(params.get('enrollment') || ''), [debtPage, setDebtPage] = useState(1);
  const can = R.can(user, 'pay');
  const students = useMemo(() => lookup(db.students), [db, ver]);
  const enrollments = useMemo(() => lookup(db.enrollments), [db, ver]);
  const classes = useMemo(() => lookup(db.classes), [db, ver]);
  const allDebts = useMemo(() => R.receivables(db), [db, ver]);
  const pendingExit = R.pendingExitRequests(db);
  const scope = (cls) => (!branch || cls?.branchId === branch) && (!term || cls?.termId === term);
  const visible = allDebts.filter(({ e, cls }) => (!focus || e.id === focus) && scope(cls) && matchesStudent(students.get(e.studentId) || {}, dq, cls.code));
  const debts = expandInstallments(visible.filter((row) => debtScope(row, view)).map((debt) => ({ e: debt.e, debt })), view);
  const debtRows = paginate(debts, debtPage, setDebtPage, 20);
  const filtered = db.payments.slice().reverse().filter((p) => {
    const cls = classes.get(enrollments.get(p.enrollmentId)?.classId);
    return scope(cls) && (!from || p.date >= from) && (!to || p.date <= to)
      && (!receiptState || (receiptState === 'void' ? p.voided : !p.voided && (receiptState !== 'paid' || p.type === 'Thu')))
      && matchesStudent(students.get(p.studentId) || {}, q, [p.no, cls?.code, p.by].join(' '));
  });
  const { rows, pager } = paginate(filtered, page, setPage, 20);
  const balanceList = paginate(db.students.filter((s) => s.balance > 0 && matchesStudent(s, dq)), debtPage, setDebtPage, 20);
  return (
    <>
      <Head title="Quản lý học phí & phiếu thu">{tab === 'receipts' && <Btn v="ghost" className="no-print" onClick={() => downloadXlsx(`phieu-thu-${U.today()}`, [{ name: 'Phiếu thu', header: 0, rows: [['Số phiếu', 'Ngày', 'Mã học viên', 'Học viên', 'Lớp', 'Hình thức', 'Số tiền', 'Người thu', 'Ghi chú', 'Trạng thái'], ...filtered.map((p) => [p.no, p.date, by(db, 'students', p.studentId).code, by(db, 'students', p.studentId).name, by(db, 'classes', by(db, 'enrollments', p.enrollmentId).classId).code, p.method, p.amount, p.by, p.note, p.voided ? `Đã hủy: ${p.voidReason}` : 'Hiệu lực'])] }])}><Icon name="file-xls" className="mr-1.5" /> Xuất Excel</Btn>}</Head>
      <div className="mb-4 flex flex-wrap gap-2">
        {[['debts', 'Công nợ'], ['receipts', 'Phiếu thu'], ['balances', 'Số dư cần hoàn']].map(([key, name]) => <Btn key={key} v={tab === key ? 'pri' : 'ghost'} aria-pressed={tab === key} onClick={() => { setTab(key); setDebtPage(1); }}>{name}</Btn>)}
      </div>
      {tab !== 'balances' && <div className="mb-3 flex flex-wrap gap-2">
        <Filter aria-label="Chi nhánh" value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); setDebtPage(1); }} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />
        <Filter aria-label="Đợt đào tạo" value={term} onChange={(e) => { setTerm(e.target.value); setPage(1); setDebtPage(1); }} ph="Tất cả đợt" options={db.terms.map((t) => [t.id, t.name])} />
      </div>}
      {tab !== 'receipts' && <div className="mb-3 flex flex-wrap gap-2">
        <In type="search" aria-label="Tìm công nợ hoặc số dư" className="max-w-sm" placeholder="Tên, mã học viên, điện thoại hoặc mã lớp…" value={dq} onChange={(e) => { setDq(e.target.value); setDebtPage(1); }} />
        {tab === 'debts' && <Filter aria-label="Nhóm công nợ" value={view} onChange={(e) => { setView(e.target.value); setDebtPage(1); }} ph="Mọi khoản phải thu" options={DEBT_VIEWS} />}
        {tab === 'debts' && focus && <Btn sm v="ghost" onClick={() => { setFocus(''); setDebtPage(1); }}>Xem mọi khoản</Btn>}
      </div>}
      {tab === 'debts' && <>
      <H3>{installmentState(view) ? 'Đợt học phí' : 'Công nợ cần thu'} ({debts.length}) · {vnd(debts.reduce((sum, row) => sum + (row.part?.short ?? row.debt.due), 0))}</H3>
      <p className="mb-3 text-sm text-slate-600">Theo bộ lọc chi nhánh, đợt và học viên · Lớp mở tuyển {vnd(visible.filter((row) => row.recruiting).reduce((sum, row) => sum + row.due, 0))} · Lớp đang học hoặc đã kết thúc {vnd(visible.filter((row) => debtScope(row, 'training')).reduce((sum, row) => sum + row.due, 0))}</p>
      <Table head={['Học viên', 'Lớp', 'Học phí', 'Đã đóng', 'Còn nợ', 'Đợt tiếp theo', 'Trạng thái', '']} right={[2, 3, 4]} rows={debtRows.rows.map(({ e, debt, part }) => { const ps = debt.plan, nx = part || ps.find((x) => x.state !== 'Đã đóng'); return <tr key={part ? e.id + '-' + part.no : e.id} data-testid={`debt-${e.id}`}><td><Stu id={e.studentId} /></td><td>{by(db, 'classes', e.classId).code}</td>
        <td className="text-right font-medium text-[#132347]">{vnd(R.feeToCollect(e))}{R.hasExitSettlement(e) ? <div className="text-[13px] text-[#64748b]">Phí các buổi đã học</div> : e.discount && <div className="text-[13px] text-[#5c6f91]" title={e.discount.reason}><s className="text-[#94a3b8]">{vnd(e.listFee)}</s> · giảm {vnd(e.discount.amount)}</div>}</td>
        <td className="text-right font-medium text-[#132347]">{vnd(debt.paid)}</td><td className="text-right font-semibold text-[#b42c43]">{vnd(debt.due)}</td>
        <td className="text-sm">{nx ? <span className={nx.state === 'Quá hạn' ? 'font-semibold text-[#b42c43]' : nx.state === 'Sắp đến hạn' ? 'font-semibold text-[#92580e]' : 'text-[#475569]'}>Đợt {nx.no}/{ps.length}: {dmy(nx.due)}<br /><span className="text-[13px]">còn {vnd(nx.short)}{nx.state === 'Quá hạn' ? ' · quá hạn' : ''}</span></span> : <span className="text-[#94a3b8]">—</span>}</td>
        <td><EnrollmentStatus db={db} enrollment={e} pendingExit={pendingExit.get(e.id)} /></td><td><div className="flex flex-wrap justify-end gap-1.5">{can && <Btn sm onClick={() => openModal(<PayForm eid={e.id} />)}>Thu phí</Btn>}{can && !R.hasExitSettlement(e) && <Btn sm v="ghost" onClick={() => openModal(<PlanForm eid={e.id} />)}>Chia đợt</Btn>}{R.can(user, 'discount') && !R.hasExitSettlement(e) && <Btn sm v="ghost" onClick={() => openModal(<DiscountForm eid={e.id} />)}>Giảm giá</Btn>}</div></td></tr>; })} />
      {debtRows.pager}</>}
      {tab === 'balances' && <>
        <H3>Học viên có số dư cần hoàn ({balanceList.rows.length} trên trang)</H3>
        <Table head={['Học viên', 'Số dư', '']} right={[1]} rows={balanceList.rows.map((s) => <tr key={s.id}><td><Stu id={s.id} /></td><td className="text-right font-bold text-[#132347]">{vnd(s.balance)}</td><td>{can && <Btn v="ghost" sm onClick={() => openModal(<RefundForm studentId={s.id} />)}>Hoàn tiền</Btn>}</td></tr>)} />
      {balanceList.pager}</>}
      {tab === 'receipts' && <>
      <H3>Danh sách phiếu thu</H3>
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <In type="search" aria-label="Tìm phiếu thu" className="max-w-xs" placeholder="Số phiếu, học viên, lớp hoặc người thu…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <label className="flex items-center gap-1.5 text-sm text-slate-500">Từ <In type="date" className="w-auto" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
        <label className="flex items-center gap-1.5 text-sm text-slate-500">đến <In type="date" className="w-auto" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
        <Filter aria-label="Trạng thái phiếu thu" value={receiptState} onChange={(e) => { setReceiptState(e.target.value); setPage(1); }} ph="Mọi phiếu" options={ [['active', 'Còn hiệu lực'], ['paid', 'Thu thực tế'], ['void', 'Đã hủy']] } />
      </div>
      <Table head={['Số phiếu', 'Ngày', 'Học viên', 'Lớp', 'Hình thức', 'Số tiền', 'Người thu', '']} right={[5]} rows={rows.map((p) => (
        <tr key={p.id} className={p.voided ? 'text-slate-400' : ''}><td className={p.voided ? 'line-through' : 'font-semibold'}>{p.no}</td><td>{dmy(p.date)}</td><td><Stu id={p.studentId} /></td><td>{by(db, 'classes', by(db, 'enrollments', p.enrollmentId).classId).code}</td>
          <td>{p.method}{p.note && <><br /><Muted>{p.note}</Muted></>}{p.voided && <><br /><Badge t="Đã hủy" c="red" /> <Muted>{p.voidReason} ({p.voidBy}, {dmy(p.voidAt)})</Muted></>}</td>
          <td className={`text-right font-semibold ${p.voided ? 'line-through text-slate-400' : 'text-slate-900'}`}>{vnd(p.amount)}</td><td>{p.by}</td>
          <td className="whitespace-nowrap">{['Thu', 'Trừ số dư'].includes(p.type) && <Btn v="ghost" sm className="mr-1.5" onClick={() => { if (!printReceipt(db, p)) toast('Trình duyệt đang chặn cửa sổ in. Hãy cho phép cửa sổ bật lên (pop-up) rồi thử lại.', 'err'); }}><Icon name="print" className="mr-1" /> In</Btn>}{R.canVoidPayment(user, p, by(db, 'enrollments', p.enrollmentId)) && <Btn v="ghost" sm onClick={() => openModal(<VoidForm pid={p.id} />)}>Hủy phiếu</Btn>}</td></tr>
      ))} />
      {pager}</>}
    </>
  );
}

/* ---------------- Yêu cầu đặc biệt ---------------- */
export function Requests({ params }) {
  const { db, user, act, openModal, toast } = useStore(), ask = useAsk();
  const [query, setQuery] = useState(params.get('request') || ''), [type, setType] = useState('');
  const [status, setStatus] = useState(params.get('status') || ''), [termId, setTermId] = useState('');
  const [branchId, setBranch] = useState(''), [page, setPage] = useState(1), [rvPage, setRvPage] = useState(1);
  const [rvStatus, setRvStatus] = useState(''), [rvQuery, setRvQuery] = useState('');
  const { rows, pager } = paginate(listRequests(db, { query, type, status, termId, branchId }), page, setPage, 20);
  const reservations = db.reservations.filter((rv) => {
    const cls = by(db, 'classes', by(db, 'enrollments', rv.enrollmentId).classId);
    return (!rvStatus || R.rvStatus(rv) === rvStatus) && matchesStudent(by(db, 'students', rv.studentId), rvQuery, cls.code);
  }).sort((a, b) => a.expires.localeCompare(b.expires));
  const rv = paginate(reservations, rvPage, setRvPage, 20);
  const preview = (id) => R.approve(structuredClone(db), user, id).result;
  const approve = (r) => {
    try {
      const result = preview(r.id), student = by(db, 'students', r.studentId);
      ask({
        title: 'Duyệt yêu cầu này?',
        message: <><strong>{student.name} ({student.code})</strong> · {r.id}<br />{result || reqDesc(db, r)}</>,
        ok: 'Duyệt',
        onConfirm: () => {
          try {
            if (preview(r.id) !== result) {
              toast('Thông tin nghiệp vụ vừa thay đổi. Mở lại đơn để kiểm tra trước khi duyệt.', 'err');
              return;
            }
            act(() => R.approve(db, user, r.id).result, 'Đã duyệt', true);
          } catch (error) { toast(error.message, 'err'); }
        }
      });
    } catch (error) { toast(error.message, 'err'); }
  };
  return (
    <>
      <Head title="Đơn yêu cầu" />
      <Note>{isOwner(user) ? 'Chủ trung tâm duyệt đơn chuyển lớp hoặc học bù giữa các cơ sở.' : <>Có thể tạo đơn hủy từ <b>Chi tiết lớp</b> hoặc <b>Đăng ký học</b>. Quản lý cơ sở duyệt đơn trong cơ sở phụ trách.</>}</Note>
      <div className="mb-4 flex flex-wrap gap-2.5">
        <In type="search" className="max-w-xs" aria-label="Tìm đơn yêu cầu" placeholder="Mã đơn, học viên hoặc mã lớp…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <Filter aria-label="Chi nhánh" value={branchId} onChange={(e) => { setBranch(e.target.value); setPage(1); }} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />
        <Filter aria-label="Đợt đào tạo" value={termId} onChange={(e) => { setTermId(e.target.value); setPage(1); }} ph="Tất cả đợt" options={db.terms.map((term) => [term.id, term.name])} />
        <Filter aria-label="Loại yêu cầu" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} ph="Mọi loại" options={Object.entries(TYPE)} />
        <Filter aria-label="Trạng thái yêu cầu" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} ph="Mọi trạng thái" options={statuses(['Chờ duyệt', 'Đã duyệt', 'Từ chối', 'Đã hủy'])} />
      </div>
      <Table head={['Mã đơn / Loại', 'Học viên', 'Đợt đào tạo', 'Nội dung', 'Lý do', 'Người tạo', 'Trạng thái / kết quả', '']} rows={rows.map(({ request: r, terms }) => (
        <tr key={r.id}><td><b>{TYPE[r.type]}</b><br /><Muted>{r.id}</Muted><br /><Muted>{dmy(r.createdAt)}{r.status === 'Chờ duyệt' && r.createdAt && Number.isFinite(U.parse(r.createdAt).getTime()) && ' · Chờ ' + Math.max(0, Math.round((U.parse(U.today()) - U.parse(r.createdAt)) / 864e5)) + ' ngày'}</Muted></td><td><Stu id={r.studentId} /></td><td className="whitespace-nowrap">{terms.map((id) => by(db, 'terms', id).name).filter(Boolean).join(' → ') || '—'}</td><td>{reqDesc(db, r)}</td><td>{r.reason}</td><td>{r.createdBy}</td>
          <td><Badge t={r.status} />{(r.decidedBy || r.decidedAt) && <div><Muted>{[r.decidedBy, r.decidedAt && dmy(r.decidedAt)].filter(Boolean).join(' · ')}</Muted></div>}{r.status === 'Đã duyệt' && (r.type === 'makeup' || r.result) && <><br /><span className="text-[13px] text-[#1d635d] font-medium">{r.type === 'makeup' ? R.makeupResult(db, r) : r.result}</span></>}{['Từ chối', 'Đã hủy'].includes(r.status) && r.note && <><br /><span className="text-[13px] text-[#b42c43]">{r.note}</span></>}</td>
          <td>{r.status === 'Chờ duyệt' && R.canDecideRequest(db, user, r) && <div className="flex gap-1.5"><Btn v="ok" sm onClick={() => approve(r)}>Duyệt</Btn><Btn v="bad" sm onClick={() => openModal(<RejectForm id={r.id} />)}>Từ chối</Btn></div>}</td></tr>
      ))} />
      {pager}
      <H3>Phiếu bảo lưu hiện có</H3>
      <div className="mb-3 flex flex-wrap gap-2">
        <In type="search" className="max-w-xs" aria-label="Tìm phiếu bảo lưu" placeholder="Mã học viên hoặc mã lớp…" value={rvQuery} onChange={(e) => { setRvQuery(e.target.value); setRvPage(1); }} />
        <Filter aria-label="Trạng thái bảo lưu" value={rvStatus} onChange={(e) => { setRvStatus(e.target.value); setRvPage(1); }} ph="Mọi trạng thái bảo lưu" options={statuses([...new Set(db.reservations.map((row) => R.rvStatus(row)))])} />
      </div>
      <Table head={['Học viên', 'Lớp đã bảo lưu', 'Học phí giữ lại', 'Hạn bảo lưu', 'Trạng thái', '']} rows={rv.rows.map((v) => {
        const st = R.rvStatus(v);
        return <tr key={v.id}><td><Stu id={v.studentId} /></td><td>{by(db, 'classes', by(db, 'enrollments', v.enrollmentId).classId).code}</td><td className="font-semibold text-[#132347]">{vnd(v.credit)}</td><td>{dmy(v.expires)}</td><td><Badge t={st} /></td><td>{st === 'Đang bảo lưu' && R.can(user, 'enroll') && <Btn sm onClick={() => openModal(<ResumeForm rvId={v.id} />)}>Học lại</Btn>}</td></tr>;
      })} />
      {rv.pager}
    </>
  );
}

/* ---------------- Điểm danh ---------------- */
export function Attendance({id}) {
  const { db, user, act } = useStore();
  const today = U.today();
  const recent = U.addDays(today, -45), requested = id ? R.by(db, 'sessions', id)?.date : null;
  const [from, setFrom] = useState(requested && requested < recent ? requested : recent), [to, setTo] = useState(today), [pick, setPick] = useState(id || null), [draft, setDraft] = useState({}), [reason, setReason] = useState('');
  const canGrade = R.can(user, 'grade');
  const attendable = (s) => {
    const status = by(db, 'classes', s.classId).status;
    return (canGrade || s.held) && (status === 'Đang học' || (status === 'Kết thúc' && s.held && user.role === 'manager'));
  };
  const list = db.sessions.filter((s) => s.date <= today && s.date >= from && s.date <= to && attendable(s) && (user.role !== 'teacher' || s.teacherId === user.teacherId)).sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start));
  const filters = (
    <div className="mb-4 flex flex-wrap items-center gap-2.5">
      <label className="flex items-center gap-1.5 text-sm text-slate-500">Từ ngày <In type="date" className="w-auto" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPick(null); }} /></label>
      <label className="flex items-center gap-1.5 text-sm text-slate-500">đến <In type="date" className="w-auto" value={to} max={today} onChange={(e) => { setTo(e.target.value); setPick(null); }} /></label>
    </div>
  );
  const title = canGrade ? 'Điểm danh buổi học' : 'Điều chỉnh điểm danh';
  if (!list.length) return <><Head title={title} />{filters}<Note>{canGrade ? 'Không có buổi học nào cần điểm danh trong khoảng thời gian này.' : 'Không có buổi học đã lưu điểm danh trong khoảng thời gian này.'}</Note></>;
  const sid = list.some((s) => s.id === pick) ? pick : list[0].id, s = by(db, 'sessions', sid);
  const old = s.held && s.date < U.addDays(today, -CFG.attendanceEditDays);
  const locked = old && user.role === 'teacher';
  const recOf = (e) => db.attendance.find((x) => x.sessionId === sid && x.enrollmentId === e.id);
  const rows = R.attendees(db, sid).filter(({ e }) => canGrade || recOf(e));
  const val = (e, field, fallback) => draft[sid]?.[e.id]?.[field] ?? recOf(e)?.[field] ?? fallback;
  const setField = (e, field, value) => setDraft((prev) => ({ ...prev, [sid]: { ...prev[sid], [e.id]: { ...prev[sid]?.[e.id], [field]: value } } }));
  const setAll = (status) => setDraft((prev) => ({ ...prev, [sid]: Object.fromEntries(rows.map(({ e }) => [
    e.id, { ...prev[sid]?.[e.id], status },
  ])) }));
  const save = () => {
    const entries = rows.map(({ e }) => ({ enrollmentId: e.id, status: val(e, 'status', 'Có mặt'),
      hw: canGrade ? val(e, 'hw', '') : undefined, absenceReason: val(e, 'absenceReason', '') }));
    if (act(() => R.markAttendance(db, user, sid, entries, reason), canGrade ? 'Đã lưu điểm danh và điểm BTVN' : 'Đã cập nhật điểm danh')) { setDraft({}); setReason(''); }
  };
  return (
    <>
      <Head title={title} />
      {filters}
      <div className="mb-4"><Sel className="max-w-md" value={sid} onChange={(e) => { setPick(e.target.value); setDraft({}); setReason(''); }} options={list.map((x) => [x.id, `${dmy(x.date)} ${x.start} · ${by(db, 'classes', x.classId).code} · buổi ${x.no}${x.held ? ' ✔' : ''}`])} /></div>
      {old && <Note>Buổi học đã quá {CFG.attendanceEditDays} ngày. {user.role === 'teacher' ? 'Quản lý cơ sở phụ trách sửa điểm danh.' : 'Khi sửa điểm danh, cần nhập lý do. Hệ thống lưu lịch sử thay đổi.'}</Note>}
      {canGrade && <div className="mb-3 flex gap-2">{['Có mặt', 'Vắng'].map((v) => <Btn key={v} v="ghost" disabled={locked} onClick={() => setAll(v)}>Tất cả {v.toLowerCase()}</Btn>)}</div>}
      <Table head={['Học viên', 'Trạng thái', 'Lý do nghỉ', `Điểm BTVN (0–${CFG.maxScore})`]} rows={rows.map(({ e, makeup }) => {
        const rec = recOf(e), name = by(db, 'students', e.studentId).name, status = val(e, 'status', 'Có mặt');
        return (
          <tr key={e.id}><td><Stu id={e.studentId} /><div className="flex gap-1">{makeup && <Badge t="Học bù" />}{rec?.history?.length > 0 && <span title={rec.history.map((h) => [dmy(h.at), h.by, `${h.from} → ${h.to}`, h.reason, h.toReason].filter(Boolean).join(' · ')).join('\n')}><Badge t="Đã sửa" c="amber" /></span>}</div></td>
            <td><Sel className="min-w-36" aria-label={`Điểm danh ${name}`} disabled={locked} value={status} options={statuses(R.ATTENDANCE)} onChange={(ev) => setField(e, 'status', ev.target.value)} /></td>
            <td>{R.isAbsent(status) ? <In className="min-w-40" aria-label={`Lý do nghỉ của ${name}`} maxLength={300} placeholder={status === 'Nghỉ có phép' ? 'Bắt buộc' : 'Nếu đã biết'} disabled={locked} value={val(e, 'absenceReason', '')} onChange={(ev) => setField(e, 'absenceReason', ev.target.value)} /> : '—'}</td>
            <td>{canGrade ? <In className="!w-24" type="number" inputMode="decimal" min="0" max={CFG.maxScore} step="0.25" placeholder="—" aria-label={`Điểm BTVN ${name}`} disabled={locked} value={val(e, 'hw', '')} onChange={(ev) => setField(e, 'hw', ev.target.value)} /> : (rec?.hw ?? '—')}</td></tr>
        );
      })} />
      {old && user.role !== 'teacher' && <div className="mb-3 max-w-md"><In placeholder="Lý do sửa điểm danh (bắt buộc)" value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
      <div className="flex flex-wrap items-center gap-3"><Btn disabled={locked || !rows.length} onClick={save}>{canGrade ? (s.held ? 'Cập nhật điểm danh & điểm BTVN' : 'Lưu điểm danh & điểm BTVN') : 'Cập nhật điểm danh'}</Btn><LinkBtn v="ghost" href="#/app/scores"><Icon name="star" className="mr-1.5" /> Xem bảng điểm lớp</LinkBtn></div>
    </>
  );
}

/* ---------------- Thống kê ca dạy (giáo viên) ---------------- */
function TeacherStats({ db, user, stats }) {
  const mLabel = (m) => `Tháng ${m.slice(5)}/${m.slice(0, 4)}`;
  const exportXlsx = () => downloadXlsx(`ca-day-${user.username}-${U.today()}`, [{ name: 'Ca dạy', header: [3, 5 + stats.taughtList.length], rows: [
    ['Giáo viên', user.name, '', '', '', '', ''], ['Tổng ca đã dạy', stats.taught, 'Đã xác nhận', stats.confirmed, 'Chờ', stats.awaiting, ''], [],
    ['Ngày', 'Thứ', 'Giờ', 'Lớp', 'Phòng', 'Buổi', 'Số học viên có mặt', 'Xác nhận của quản lý', 'Ghi chú'],
    ...stats.taughtList.map((s) => [dmy(s.date), U.DOW[U.dow(s.date)], `${s.start}-${s.end}`, by(db, 'classes', s.classId).code, by(db, 'rooms', s.roomId).name, s.no, db.attendance.filter((a) => a.sessionId === s.id && R.isPresent(a.status)).length, s.confirm ? s.confirm.status : 'Chờ xác nhận', s.confirm ? s.confirm.note : '']),
    [], ['Theo tháng', 'Đã dạy', 'Đã xác nhận', 'Theo lịch'], ...stats.byMonth.map((m) => [mLabel(m.month), m.taught, m.confirmed, m.scheduled]),
  ] }]);
  const card = (t, v, sub, cls = '') => <div className={`lift rounded-none border border-[#e2eaf6] bg-white p-5 shadow-soft ${cls}`}><div className="text-[13px] font-semibold text-[#52627e]">{t}</div><div className="mt-1.5 text-3xl font-extrabold text-[#132347]">{v}</div><div className="mt-1 text-[13.5px] text-[#64748b]">{sub}</div></div>;
  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {card('Tổng ca đã dạy', stats.taught, `trên ${stats.total} ca theo lịch · tháng này ${stats.thisMonth} ca`)}
        {card('Đã được quản lý xác nhận', stats.confirmed, 'ca được công nhận')}
        {card('Chờ quản lý xác nhận', stats.awaiting, stats.awaiting ? 'đã điểm danh, đang chờ duyệt' : 'không có ca nào đang chờ', stats.awaiting ? 'border-[#ebd3a5]' : '')}
        {card('Ca còn lại', stats.remaining, 'chưa đến hoặc lớp chưa khai giảng')}
        {card('Chưa điểm danh', stats.pending, stats.pending ? 'buổi đã qua nhưng chưa nhập' : 'không có buổi nào bị sót', stats.pending ? 'border-[#ebd3a5]' : '')}
        {card('Bị từ chối', stats.rejected, stats.rejected ? 'xem lý do ở bảng bên dưới' : 'không có ca nào bị từ chối', stats.rejected ? 'border-[#f0c7cf]' : '')}
      </div>
      {stats.rejected > 0 && <Note>Quản lý đã từ chối {stats.rejected} ca. Nếu có nhầm lẫn, hãy liên hệ quản lý hoặc sửa lại điểm danh để ca được duyệt lại.</Note>}
      {stats.pending > 0 && <Note>Bạn có {stats.pending} buổi đã đến ngày nhưng chưa điểm danh nên <b>chưa được tính là ca đã dạy</b>. {stats.pendingList.slice(0, 4).map((s) => <a key={s.id} href={`#/app/attendance/${s.id}`} className="ml-2 font-bold text-[#3458c4] underline">{dmy(s.date)} · {by(db, 'classes', s.classId).code} · buổi {s.no}</a>)}</Note>}
      <div className="no-print mb-4 flex flex-wrap gap-2"><Btn v="ghost" onClick={exportXlsx}><Icon name="file-xls" className="mr-1.5" /> Xuất bảng ca dạy (Excel)</Btn><Btn v="ghost" onClick={() => window.print()}><Icon name="print" className="mr-1.5" /> In</Btn></div>
      <H3>Theo lớp</H3>
      <Table head={['Lớp', 'Khóa học', 'Đã dạy', 'Tổng ca', 'Tiến độ', 'Chưa điểm danh']} right={[2, 3]} rows={stats.byClass.map((r) => <tr key={r.cls.id}><td className="font-bold">{r.cls.code}</td><td>{by(db, 'courses', r.cls.courseId).name}</td><td className="text-right font-bold text-[#132347]">{r.taught}</td><td className="text-right">{r.total}</td><td className="w-48"><Meter v={r.taught} min={r.total} /></td><td>{r.pending ? <Badge t={`${r.pending} buổi`} c="amber" /> : <Muted>—</Muted>}</td></tr>)} />
      <H3>Theo tháng</H3>
      <Table head={['Tháng', 'Đã dạy', 'Đã xác nhận', 'Theo lịch']} right={[1, 2, 3]} rows={stats.byMonth.map((m) => <tr key={m.month}><td className="font-bold">{mLabel(m.month)}</td><td className="text-right font-bold text-[#132347]">{m.taught}</td><td className="text-right font-semibold">{m.confirmed}</td><td className="text-right">{m.scheduled}</td></tr>)} />
      <H3>Các ca đã dạy gần đây</H3>
      <Table head={['Ngày', 'Giờ', 'Lớp', 'Buổi', 'Xác nhận', 'Ghi chú']} rows={stats.taughtList.slice().reverse().slice(0, 15).map((s) => <tr key={s.id}><td>{dmy(s.date)}</td><td>{s.start}-{s.end}</td><td className="font-bold">{by(db, 'classes', s.classId).code}</td><td>Buổi {s.no}</td><td>{s.confirm ? <Badge t={s.confirm.status} /> : <Badge t="Chờ xác nhận" />}</td><td>{s.confirm ? <Muted>{s.confirm.by}, {dmy(s.confirm.at)}{s.confirm.note ? ` — ${s.confirm.note}` : ''}</Muted> : <Muted>—</Muted>}</td></tr>)} />
    </>
  );
}

/* ---------------- Nhận xét giáo viên + in phiếu kết quả / giấy chứng nhận ---------------- */
function RemarkTable({ db, user, sh }) {
  const { act, toast } = useStore(), [txt, setTxt] = useState({}), [aiBusy, setAiBusy] = useState({}), [aiMeta, setAiMeta] = useState({}), isMgr = R.can(user, 'klass');
  const canGrade = R.can(user, 'grade');
  const course = R.by(db, 'courses', sh.cls.courseId) || {};
  const val = (r) => (txt[r.e.id] !== undefined ? txt[r.e.id] : (r.e.remark ? r.e.remark.text : ''));
  const save = (r) => act(() => R.saveRemark(db, user, r.e.id, val(r))) && setTxt((t) => { const n = { ...t }; delete n[r.e.id]; return n; });
  const suggestAi = async (r) => {
    const id = r.e.id;
    setAiBusy((b) => ({ ...b, [id]: true }));
    try {
      const res = await aiStudentRemark({
        studentName: r.st.name,
        studentCode: r.st.code,
        classCode: sh.cls.code,
        courseName: course.name || sh.cls.code,
        examMax: R.examMax(course),
        rate: r.rate,
        present: r.present,
        absent: r.absent,
        absentStreak: R.absentStreak(db, r.e),
        avgHw: r.avg,
        entryScore: r.e.entryScore ?? null,
        finalScore: r.e.finalScore ?? null,
        entrySkills: r.e.entrySkills || null,
        finalSkills: r.e.finalSkills || null,
      });
      setTxt((t) => ({ ...t, [id]: res.remarkText }));
      setAiMeta((m) => ({ ...m, [id]: res }));
      toast(`AI (${res.provider === 'gemini' ? 'Gemini' : 'ABC AI'}) đã soạn nhận xét cho ${r.st.name} – bạn có thể chỉnh sửa trước khi Lưu.`, 'ok');
    } catch (err) {
      toast(err.message || 'Không gọi được AI gợi ý nhận xét.', 'err');
    } finally {
      setAiBusy((b) => ({ ...b, [id]: false }));
    }
  };
  const slip = (list) => { try { if (!printResultSlips(list.map((r) => R.resultSlip(db, user, r.e.id)))) toast('Trình duyệt đang chặn cửa sổ in. Hãy cho phép cửa sổ bật lên rồi thử lại.', 'err'); } catch (e) { toast(e.message, 'err'); } };
  const cert = (r) => { try { if (!printCertificate(R.certificate(db, user, r.e.id))) toast('Trình duyệt đang chặn cửa sổ in. Hãy cho phép cửa sổ bật lên rồi thử lại.', 'err'); } catch (e) { toast(e.message, 'err'); } };
  const done = sh.rows.filter((r) => r.e.remark).length;
  const riskBadge = {
    high: ['Nguy cơ cao', 'border-rose-200 bg-rose-50 text-rose-700'],
    warning: ['Cần lưu ý', 'border-amber-200 bg-amber-50 text-amber-800'],
    safe: ['Tiến độ tốt', 'border-emerald-200 bg-emerald-50 text-emerald-700'],
  };
  return (
    <div data-testid="remark-table" className="mb-5">
      <div className="no-print mb-3 flex flex-wrap items-center gap-2"><Btn v="ghost" onClick={() => slip(sh.rows)}><Icon name="print" className="mr-1.5" /> In phiếu kết quả cả lớp ({sh.rows.length})</Btn><span className="text-sm text-slate-500">Đã nhận xét {done}/{sh.rows.length} học viên{isMgr && sh.cls.status === 'Kết thúc' ? ' · Giấy chứng nhận cấp cho học viên Hoàn thành có chuyên cần ≥ ' + CFG.certMinAttendance + '%' : ''}</span></div>
      <div className="table-card overflow-auto rounded-none border border-[#e2eaf6] bg-white shadow-soft">
        <table className="w-full min-w-[820px] text-sm">
          <thead><tr className="bg-[#f7f9fc] text-[12.5px] font-semibold uppercase tracking-wide text-[#52627e]"><th className="px-4 py-3.5 text-left">Học viên</th><th className="px-3 py-3.5 text-center">Chuyên cần</th><th className="px-3 py-3.5 text-center">BTVN TB</th><th className="w-[40%] px-3 py-3.5 text-left">Nhận xét của giáo viên</th><th className="px-3 py-3.5 text-right">Thao tác</th></tr></thead>
          <tbody>{sh.rows.map((r) => { const ck = R.certCheck(db, r.e, r), dirty = txt[r.e.id] !== undefined && txt[r.e.id].trim() !== (r.e.remark ? r.e.remark.text : ''), ai = aiMeta[r.e.id], rb = ai && riskBadge[ai.riskLevel]; return (
            <tr key={r.e.id} data-testid={`rm-${r.st.code}`} className="border-t border-[#edf2fa] align-top">
              <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#132347]">{r.st.name}<br /><span className="text-[13px] font-normal text-[#64748b]">{r.st.code}</span></td>
              <td className="px-3 py-3 text-center font-bold">{r.rate === null ? '—' : `${r.rate}%`}</td>
              <td className="px-3 py-3 text-center font-bold">{r.avg === null ? '—' : String(r.avg).replace('.', ',')}</td>
              <td className="px-3 py-3">{canGrade ? <textarea rows={3} maxLength={R.REMARK_MAX} value={val(r)} onChange={(e) => setTxt((t) => ({ ...t, [r.e.id]: e.target.value }))} placeholder="Nhận xét về thái độ học, tiến bộ, điểm cần cải thiện…" className="w-full resize-y rounded-none border border-[#d4dff2] bg-white px-3 py-2 text-sm focus:border-[#3458c4] focus:outline-none" /> : <span className="whitespace-pre-wrap">{r.e.remark?.text || '—'}</span>}{rb && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs"><span className={`inline-block border px-2 py-0.5 font-semibold ${rb[1]}`}>AI: {rb[0]}</span>{ai.riskFactors?.[0] && <span className="text-slate-600">{ai.riskFactors[0]}</span>}</div>}{ai?.evidence?.summary && <div className="mt-1 text-[11.5px] leading-snug text-slate-500"><span className="font-semibold text-slate-600">Căn cứ:</span> {ai.evidence.summary}</div>}{r.e.remark && !dirty && <div className="mt-1 text-[13px] text-[#64748b]">{r.e.remark.by} · {dmy(r.e.remark.at)}</div>}</td>
              <td className="px-3 py-2 text-right"><div className="flex flex-wrap justify-end gap-1.5">
                {canGrade && <Btn sm v="ghost" disabled={aiBusy[r.e.id]} onClick={() => suggestAi(r)}><Icon name="wand-magic-sparkles" className="mr-1 text-[#2557d6]" /> {aiBusy[r.e.id] ? 'Đang viết…' : 'AI viết'}</Btn>}
                {canGrade && <Btn sm disabled={!dirty} onClick={() => save(r)}>Lưu</Btn>}
                <Btn sm v="ghost" onClick={() => slip([r])}><Icon name="print" className="mr-1" /> Phiếu</Btn>
                {isMgr && sh.cls.status === 'Kết thúc' && <Btn sm v="ghost" disabled={!ck.ok} title={ck.ok ? 'In giấy chứng nhận' : ck.why} onClick={() => cert(r)}><Icon name="graduation-cap" className="mr-1" /> Chứng nhận</Btn>}
              </div></td>
            </tr>); })}</tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Bảng điểm & điểm danh theo lớp ---------------- */
export function Scores() {
  const { db, user } = useStore();
  const classes = R.scoreClasses(db, user), [cid, setCid] = useState(''), [tab, setTab] = useState('hw');
  if (!R.can(user, 'attend')) return <Note>Không có quyền truy cập.</Note>;
  if (!classes.length) return <><Head title="Bảng điểm" /><Note>Chưa có lớp nào đang học để xem bảng điểm.</Note></>;
  const id = classes.some((c) => c.id === cid) ? cid : classes[0].id, sh = R.scoreSheet(db, user, id), fmt = (n) => (n === null ? '' : String(n).replace('.', ','));
  const sDate = (x) => dmy(x.date).slice(0, 5), code = sh.cls.code;
  const hwRows = [['Lớp', code, '', ''], ['Giáo viên xuất', user.name, 'Ngày xuất', dmy(U.today())], [], ['Mã HV', 'Họ tên', ...sh.sessions.map((x) => `Buổi ${x.no} (${sDate(x)})`), 'Số bài có điểm', 'Điểm TB BTVN'],
    ...sh.rows.map((r) => [r.st.code, r.st.name, ...r.cells.map((c) => c.hw), r.graded, r.avg]), [], ['', 'Trung bình lớp', ...sh.sessions.map(() => ''), '', sh.classAvg]];
  const attRows = [['Lớp', code, '', ''], ['Giáo viên xuất', user.name, 'Ngày xuất', dmy(U.today())], [], ['Mã HV', 'Họ tên', ...sh.sessions.map((x) => `Buổi ${x.no} (${sDate(x)})`), 'Có mặt', 'Vắng', 'Chuyên cần (%)'],
    ...sh.rows.map((r) => [r.st.code, r.st.name, ...r.cells.map((c) => [c.status, c.reason, c.madeUp ? 'Đã học bù' : ''].filter(Boolean).join(' · ')), r.present, r.absent, r.rate === null ? '' : r.rate])];
  const cell = (c, kind) => { const base = 'whitespace-nowrap px-2 py-2.5 text-center text-sm';
    if (kind === 'hw') return <td key={c.s.id} className={`${base} ${c.hw === null ? 'text-[#cbd5e1]' : c.hw >= 8 ? 'font-semibold text-[#1d635d]' : c.hw >= 5 ? 'font-medium text-[#132347]' : 'font-semibold text-[#b42c43]'}`}>{c.hw === null ? '·' : fmt(c.hw)}</td>;
    return <td key={c.s.id} title={[c.status, c.reason, c.madeUp ? 'Đã học bù' : ''].filter(Boolean).join(' · ') || undefined} className={`${base} ${R.isPresent(c.status) || c.madeUp ? 'text-[#1d635d] font-semibold' : R.isAbsent(c.status) ? 'font-semibold text-[#b42c43]' : 'text-[#cbd5e1]'}`}>{R.attendanceMark(c.status, c.madeUp)}</td>; };
  return (
    <>
      <Head title="Bảng điểm & điểm danh">
        <Btn v="ghost" className="no-print" onClick={() => downloadXlsx(`bang-diem-${code}-${U.today()}`, [{ name: 'Bảng điểm BTVN', header: 3, rows: hwRows }, { name: 'Điểm danh', header: 3, rows: attRows }])}><Icon name="file-xls" className="mr-1.5" /> Xuất bảng điểm</Btn>
        <Btn v="ghost" className="no-print" onClick={() => downloadXlsx(`diem-danh-${code}-${U.today()}`, [{ name: 'Điểm danh', header: 3, rows: attRows }, { name: 'Bảng điểm BTVN', header: 3, rows: hwRows }])}><Icon name="file-xls" className="mr-1.5" /> Xuất điểm danh</Btn>
      </Head>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <Sel className="max-w-md" value={id} onChange={(e) => setCid(e.target.value)} options={classes.map((c) => [c.id, `${c.code} · ${by(db, 'courses', c.courseId).name}`])} />
        <div className="inline-flex rounded-none border border-[#cbd5e1] bg-white p-1 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">{[['hw', 'Điểm BTVN'], ['att', 'Điểm danh'], ['exam', 'Điểm thi'], ['rm', 'Nhận xét & phiếu']].map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`cursor-pointer rounded-none px-3.5 py-1.5 ${tab === k ? 'bg-[#2557d6] text-white font-semibold' : 'font-medium text-[#475569] hover:text-[#0f172a]'}`}>{l}</button>)}</div>
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="lift rounded-none border border-[#e2eaf6] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#52627e]">Buổi đã dạy</div><div className="mt-1.5 text-3xl font-extrabold text-[#132347]">{sh.heldCount}<span className="text-base font-semibold text-[#64748b]"> / {sh.sessions.length}</span></div></div>
        <div className="lift rounded-none border border-[#e2eaf6] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#52627e]">Điểm BTVN trung bình lớp</div><div className="mt-1.5 text-3xl font-extrabold text-[#132347]">{sh.classAvg === null ? '—' : fmt(sh.classAvg)}</div></div>
        <div className="lift rounded-none border border-[#e2eaf6] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#52627e]">Chuyên cần trung bình</div><div className="mt-1.5 text-3xl font-extrabold text-[#132347]">{sh.classRate === null ? '—' : `${sh.classRate}%`}</div></div>
      </div>
      {!sh.rows.length ? <Note>Lớp chưa có học viên.</Note> : tab === 'rm' ? <RemarkTable key={sh.cls.id} db={db} user={user} sh={sh} /> : tab === 'exam' ? <ExamTable key={sh.cls.id} sh={sh} /> : (
        <div className="table-card mb-5 overflow-auto rounded-none border border-[#e2eaf6] bg-white shadow-soft">
          <table className="w-full min-w-max text-sm">
            <thead><tr className="bg-[#f7f9fc] text-[12.5px] font-semibold uppercase tracking-wide text-[#52627e]"><th className="sticky left-0 z-10 bg-[#f7f9fc] px-4 py-3.5 text-left">Học viên</th>{sh.sessions.map((x) => <th key={x.id} className="px-2 py-3 text-center font-semibold" title={dmy(x.date)}>B{x.no}<br /><span className="text-[12px] font-normal normal-case text-[#64748b]">{sDate(x)}</span></th>)}{tab === 'hw' ? <><th className="px-3 py-3.5 text-center">Số bài</th><th className="px-3 py-3.5 text-center">Điểm TB</th></> : <><th className="px-3 py-3.5 text-center">Có mặt</th><th className="px-3 py-3.5 text-center">Vắng</th><th className="px-3 py-3.5 text-center">Chuyên cần</th></>}</tr></thead>
            <tbody>{sh.rows.map((r) => <tr key={r.e.id} className="border-t border-[#edf2fa] hover:bg-[#f8faff]"><td className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-2.5 font-semibold text-[#132347]">{r.st.name}<br /><span className="text-[13px] font-normal text-[#64748b]">{r.st.code}</span></td>{r.cells.map((c) => cell(c, tab))}
              {tab === 'hw' ? <><td className="px-3 py-2.5 text-center">{r.graded}</td><td className="px-3 py-2.5 text-center text-base font-extrabold text-[#132347]">{r.avg === null ? '—' : fmt(r.avg)}</td></> : <><td className="px-3 py-2.5 text-center font-semibold text-[#132347]">{r.present}</td><td className={`px-3 py-2.5 text-center font-semibold ${r.absent > 0 ? 'text-[#b42c43]' : 'text-[#64748b]'}`}>{r.absent}</td><td className="px-3 py-2.5 text-center font-extrabold text-[#132347]">{r.rate === null ? '—' : `${r.rate}%`}</td></>}</tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="text-sm text-[#5c6f91]">✓ Có mặt · M Đi muộn · P Nghỉ có phép · <span className="font-semibold text-[#b42c43]">{R.attendanceMark('Vắng')}</span> Vắng · B Đã học bù. Đi muộn và buổi đã học bù được tính vào chuyên cần. {R.can(user, 'grade') && <>Nhập điểm bài tập ở trang <a href="#/app/attendance" className="font-semibold text-[#3458c4] underline">Điểm danh</a>.</>}</p>
    </>
  );
}

function ExamTable({ sh }) {
  const { db, user, act } = useStore();
  const [skill, setSkill] = useState('overall'), [draft, setDraft] = useState({});
  const canGrade = R.can(user, 'grade');
  const options = [['overall', 'Điểm tổng'], ...R.SKILLS], stages = [['entry', 'Đầu vào'], ['final', 'Cuối kỳ']];
  const stored = (e, key, stage) => (key === 'overall' ? e[stage + 'Score'] : e[stage + 'Skills']?.[key]) ?? '';
  const value = (e, key, stage) => draft[e.id]?.[key]?.[stage] ?? stored(e, key, stage);
  const edit = (id, stage, text) => setDraft((prev) => ({ ...prev, [id]: { ...prev[id], [skill]: { ...prev[id]?.[skill], [stage]: text } } }));
  const dirty = sh.rows.filter(({ e }) => options.some(([key]) => stages.some(([stage]) => String(value(e, key, stage)) !== String(stored(e, key, stage)))));
  const save = () => {
    if (act(() => {
      R.atomic(db, () => dirty.forEach(({ e }) => {
        const payload = {};
        for (const [stage] of stages) {
          if (draft[e.id]?.overall?.[stage] !== undefined) payload[stage] = value(e, 'overall', stage);
          if (R.SKILLS.some(([k]) => draft[e.id]?.[k]?.[stage] !== undefined)) {
            payload[stage + 'Skills'] = Object.fromEntries(R.SKILLS.map(([k]) => [k, value(e, k, stage)]));
          }
        }
        R.saveExamScores(db, user, e.id, payload);
      }));
      return `Đã lưu điểm thi của ${dirty.length} học viên`;
    })) setDraft({});
  };
  const gain = (e, key) => R.examGain(e, key === 'overall' ? undefined : key);
  const gains = sh.rows.map(({ e }) => gain(e, skill)).filter((g) => g !== null);
  const avgGain = gains.length ? Math.round(gains.reduce((a, b) => a + b, 0) / gains.length * 100) / 100 : null;
  const max = R.examMax(by(db, 'courses', sh.cls.courseId));
  const fmt = (n) => n === null ? '—' : (n > 0 ? '+' : '') + String(n).replace('.', ',');
  const exportXlsx = () => downloadXlsx(`diem-thi-${sh.cls.code}-${U.today()}`, [{ name: 'Điểm thi', header: 0, rows: [
    ['Mã HV', 'Họ tên', 'Thang điểm', ...options.flatMap(([, l]) => [`${l} đầu vào`, `${l} cuối kỳ`, `Tiến bộ ${l.toLowerCase()}`])],
    ...sh.rows.map(({ e, st }) => [st.code, st.name, max, ...options.flatMap(([k]) => [stored(e, k, 'entry'), stored(e, k, 'final'), gain(e, k) ?? ''])]),
  ] }]);
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Filter aria-label="Kỹ năng" value={skill} options={options} onChange={(e) => setSkill(e.target.value)} />
      <span className="text-sm text-slate-600">Thang điểm 0–{max}{avgGain !== null && ` · Tiến bộ trung bình ${fmt(avgGain)} (${gains.length} học viên)`}</span>
    </div>
    <Table head={['Học viên', 'Đầu vào', 'Cuối kỳ', 'Tiến bộ']} rows={sh.rows.map(({ e, st }) => <tr key={e.id}>
      <td><b>{st.name}</b><br /><Muted>{st.code}</Muted></td>
      {stages.map(([stage, label]) => <td key={stage}>{canGrade ? <In className="!w-28" inputMode="decimal" value={value(e, skill, stage)}
        onChange={(ev) => edit(e.id, stage, ev.target.value)} aria-label={`Điểm ${label.toLowerCase()} của ${st.name}`} /> : (stored(e, skill, stage) === '' ? '—' : stored(e, skill, stage))}</td>)}
      <td className="font-bold">{fmt(gain(e, skill))}</td>
    </tr>)} />
    <div className="mt-4 flex flex-wrap gap-3">
      {canGrade && <Btn disabled={!dirty.length} onClick={save}>Lưu điểm thi{dirty.length ? ` (${dirty.length})` : ''}</Btn>}
      <Btn v="ghost" onClick={exportXlsx}><Icon name="file-xls" className="mr-1.5" /> Xuất Excel</Btn>
    </div>
  </>;
}

/* ---------------- Chấm công giáo viên (Quản lý xác nhận ca dạy) ---------------- */
export function Timekeeping() {
  const { db, user, act, openModal } = useStore();
  const today = U.today(), [month, setMonth] = useState(today.slice(0, 7)), [tid, setTid] = useState(''), [sel, setSel] = useState({});
  if (!R.can(user, 'approve')) return <Note>Quản lý cơ sở xác nhận ca dạy của giáo viên.</Note>;
  const tk = R.timekeeping(db, { month }), pick = tk.rows.some((r) => r.teacher.id === tid) ? tid : (tk.rows.find((r) => r.awaiting > 0) || tk.rows[0] || { teacher: {} }).teacher.id;
  const cur = tk.rows.find((r) => r.teacher.id === pick), st = (x) => (x.confirm && x.confirm.status) || (x.held ? 'Chờ xác nhận' : '');
  const chosen = cur ? cur.list.filter((x) => sel[x.id] && x.held).map((x) => x.id) : [];
  const awaiting = cur ? cur.list.filter((x) => x.held && !x.confirm && (!x.assistantId || typeof x.assistantPresent === 'boolean')).map((x) => x.id) : [];
  const ok = (ids) => act(() => R.confirmSessions(db, user, ids, 'Đã xác nhận'), 'Đã xác nhận') && setSel({});
  const reject = () => openModal(<Form title={`Từ chối ${chosen.length} ca dạy`} ok="Từ chối ca" onSubmit={(fd) => { const m = R.confirmSessions(db, user, chosen, 'Từ chối', fd.get('note')); setSel({}); return m; }}><Fld label="Lý do từ chối (bắt buộc)"><In required name="note" placeholder="Ví dụ: giáo viên không có mặt tại trung tâm" /></Fld></Form>);
  const toggleAll = (on) => setSel(cur ? Object.fromEntries(cur.list.filter((x) => x.held).map((x) => [x.id, on])) : {});
  const exportXlsx = () => downloadXlsx(`cham-cong-giao-vien-${month}`, [{ name: 'Chấm công', header: [2, 5 + tk.rows.length], rows: [
    [`Bảng chấm công giáo viên tháng ${month.slice(5)}/${month.slice(0, 4)}`], [],
    ['Giáo viên', 'Ca theo lịch', 'Đã dạy', 'Đã xác nhận', 'Chờ xác nhận', 'Bị từ chối', 'Chưa điểm danh'], ...tk.rows.map((r) => [r.teacher.name, r.scheduled, r.taught, r.confirmed, r.awaiting, r.rejected, r.missing]), [],
    ['Chi tiết'], ['Giáo viên', 'Ngày', 'Giờ', 'Lớp', 'Buổi', 'Trợ giảng', 'Trợ giảng có mặt', 'Trạng thái', 'Người xác nhận', 'Ghi chú'],
    ...tk.rows.flatMap((r) => r.list.map((x) => [r.teacher.name, dmy(x.date), `${x.start}-${x.end}`, by(db, 'classes', x.classId).code, x.no, R.by(db, 'assistants', x.assistantId)?.name || '', x.assistantPresent === true ? 'Có' : x.assistantPresent === false ? 'Không' : '', x.held ? st(x) : 'Chưa điểm danh', x.confirm?.by || '', x.confirm?.note || ''])),
  ] }]);
  return (
    <>
      <Head title="Chấm công giảng dạy">{canPage(user, 'finance') && <LinkBtn v="ghost" href="#/app/finance/payroll">Bảng thù lao</LinkBtn>}<Btn v="ghost" className="no-print" onClick={exportXlsx}><Icon name="file-xls" className="mr-1.5" /> Xuất bảng chấm công (Excel)</Btn></Head>
      <Note>Giáo viên điểm danh học viên, sau đó quản lý xác nhận ca. Với buổi có phân công trợ giảng, hãy ghi nhận có mặt hoặc vắng trước khi duyệt. Thay đổi điểm danh sau khi duyệt sẽ đưa ca về chờ xác nhận lại.</Note>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-bold text-slate-600">Tháng <In type="month" className="!w-auto" value={month} max={today.slice(0, 7)} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setSel({}); } }} /></label>
      </div>
      {!tk.rows.length ? <Note>Tháng này chưa có ca dạy nào của lớp đang học.</Note> : <>
        <Table head={['Giáo viên', 'Ca theo lịch', 'Đã dạy', 'Đã xác nhận', 'Chờ xác nhận', 'Từ chối', 'Chưa điểm danh', '']} right={[1, 2, 3, 4, 5, 6]} rows={tk.rows.map((r) => (
          <tr key={r.teacher.id} className={r.teacher.id === pick ? 'bg-[#f4f7ff]' : ''}><td className="font-bold">{r.teacher.name}</td><td className="text-right">{r.scheduled}</td><td className="text-right font-semibold">{r.taught}</td><td className="text-right font-semibold text-[#132347]">{r.confirmed}</td>
            <td className={`text-right font-semibold ${r.awaiting > 0 ? 'text-[#92580e]' : 'text-[#64748b]'}`}>{r.awaiting}</td><td className={`text-right font-semibold ${r.rejected > 0 ? 'text-[#b42c43]' : 'text-[#64748b]'}`}>{r.rejected}</td><td className="text-right">{r.missing || <Muted>—</Muted>}</td>
            <td className="text-right"><Btn v={r.teacher.id === pick ? 'pri' : 'ghost'} sm onClick={() => { setTid(r.teacher.id); setSel({}); }}>Xem ca</Btn></td></tr>))} />
        {cur && <>
          <H3>Ca dạy của {cur.teacher.name}</H3>
          <div className="no-print mb-3 flex flex-wrap items-center gap-2">
            <Btn disabled={!chosen.length} onClick={() => ok(chosen)}><Icon name="circle-check" className="mr-1.5" /> Xác nhận {chosen.length ? `${chosen.length} ca đã chọn` : 'ca đã chọn'}</Btn>
            <Btn v="ghost" disabled={!awaiting.length} onClick={() => ok(awaiting)}>Xác nhận các ca đủ thông tin ({awaiting.length})</Btn>
            <Btn v="bad" disabled={!chosen.length} onClick={reject}>Từ chối ca đã chọn…</Btn>
            <Btn v="ghost" onClick={() => toggleAll(true)}>Chọn hết</Btn><Btn v="ghost" onClick={() => toggleAll(false)}>Bỏ chọn</Btn>
          </div>
          <Table head={['', 'Ngày', 'Giờ', 'Lớp', 'Phòng', 'Buổi', 'Học viên tham dự', 'Trợ giảng', 'Trạng thái', 'Ghi chú']} rows={cur.list.map((x) => {
            const pres = db.attendance.filter((a) => a.sessionId === x.id && R.isPresent(a.status)).length, tot = db.attendance.filter((a) => a.sessionId === x.id).length;
            return (<tr key={x.id}><td><input type="checkbox" aria-label={`Chọn buổi ${x.no} ngày ${dmy(x.date)}`} disabled={!x.held} checked={!!sel[x.id]} onChange={(e) => setSel({ ...sel, [x.id]: e.target.checked })} /></td>
              <td>{dmy(x.date)}</td><td>{x.start}-{x.end}</td><td className="font-bold">{by(db, 'classes', x.classId).code}</td><td>{by(db, 'rooms', x.roomId).name}</td><td>Buổi {x.no}</td>
              <td>{x.held ? `${pres}/${tot}` : <Muted>—</Muted>}</td>
              <td>{x.assistantId ? <div className="min-w-36">
                <div className="mb-1 text-sm">{R.by(db, 'assistants', x.assistantId)?.name || 'Trợ giảng'}</div>
                {x.held && <Sel aria-label={`Trợ giảng buổi ${x.no}`} ph="Chưa ghi nhận" value={x.assistantPresent === true ? 'yes' : x.assistantPresent === false ? 'no' : ''}
                  options={ [['yes', 'Có mặt'], ['no', 'Vắng']] } onChange={(ev) => { if (ev.target.value) act(() => R.setAssistantAttendance(db, user, x.id, ev.target.value === 'yes')); }} />}
              </div> : '—'}</td>
              <td>{x.held ? <Badge t={st(x)} /> : x.date <= today ? <Badge t="Chưa điểm danh" c="amber" /> : <Badge t="Chưa đến" c="gray" />}</td>
              <td>{x.confirm ? <Muted>{x.confirm.by}, {dmy(x.confirm.at)}{x.confirm.note ? ` — ${x.confirm.note}` : ''}</Muted> : x.confirmReset && x.held ? <Muted>Đã sửa điểm danh, cần duyệt lại</Muted> : null}</td></tr>);
          })} />
        </>}
      </>}
    </>
  );
}

/* ---------------- Thời khóa biểu ---------------- */
const TT_SLOTS = [
  { key: 'am', label: 'Sáng', sub: 'Trước 12:00', match: (t) => t < '12:00' },
  { key: 'pm', label: 'Chiều', sub: '12:00 – 17:30', match: (t) => t >= '12:00' && t < '17:30' },
  { key: 'ev', label: 'Tối', sub: 'Từ 17:30', match: (t) => t >= '17:30' },
];
export function Timetable() {
  const { db, user, openModal } = useStore();
  const isT = user.role === 'teacher', [mode, setMode] = useState('week'), stats = isT ? R.teacherStats(db, user.teacherId) : null;
  const [mon, setMon] = useState(U.monday(U.today())), [tb, setTb] = useState(''), [tt, setTt] = useState(''), [tr, setTr] = useState('');
  const today = U.today(), days = [...Array(7)].map((_, i) => U.addDays(mon, i));
  const mine = (s) => R.isActiveSession(db, s) && (!isT || s.teacherId === user.teacherId) && (!tb || by(db, 'classes', s.classId).branchId === tb) && (!tt || s.teacherId === tt) && (!tr || s.roomId === tr);
  const all = db.sessions.filter(mine).slice().sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
  const weekSessions = all.filter((s) => s.date >= days[0] && s.date <= days[6]);
  const weekCount = weekSessions.length;
  const nextS = all.find((s) => s.date >= today && !s.held) || all.find((s) => s.date >= today);
  const myClasses = new Set(all.filter((s) => s.date >= today).map((s) => s.classId)).size;
  const upcoming = all.filter((s) => s.date >= today);
  const listRows = isT ? upcoming : weekSessions;
  const gotoNext = () => nextS && setMon(U.monday(nextS.date));
  const canMark = (s) => s.date <= today && by(db, 'classes', s.classId).status === 'Đang học';
  const sessionState = (s) => {
    const c = by(db, 'classes', s.classId);
    if (s.held) return { key: 'held', label: 'Đã dạy', bar: 'border-l-[#059669]', bg: 'bg-white', time: 'text-[#047857]', badge: 'green' };
    if (s.date < today && c.status === 'Đang học') return { key: 'overdue', label: 'Chưa điểm danh', bar: 'border-l-[#e11d48]', bg: 'bg-[#fff5f6]', time: 'text-[#be123c]', badge: 'red' };
    if (c.status === 'Mở đăng ký') return { key: 'opening', label: 'Dự kiến mở', bar: 'border-l-[#d97706]', bg: 'bg-[#fffdf7]', time: 'text-[#b45309]', badge: 'amber' };
    return { key: 'active', label: 'Đang học', bar: 'border-l-[#2557d6]', bg: 'bg-white', time: 'text-[#1d4ed8]', badge: 'blue' };
  };
  const card = (s) => {
    const c = by(db, 'classes', s.classId), co = by(db, 'courses', c.courseId), rm = by(db, 'rooms', s.roomId), br = by(db, 'branches', c.branchId), tc = by(db, 'teachers', s.teacherId), asst = R.by(db, 'assistants', s.assistantId);
    const st = sessionState(s), tcShort = tc.name ? tc.name.split(' ').slice(-1)[0] : '';
    const tip = `${c.code} · ${co.name} · Buổi ${s.no}\n${s.start}–${s.end} · ${rm.name} (${br.name})\nGiáo viên: ${tc.name}${asst ? ` · Trợ giảng: ${asst.name}` : ''}\nTrạng thái: ${st.label}`;
    return (
      <div key={s.id} title={tip} className={`mb-2 last:mb-0 rounded-none border border-[#d6dfec] border-l-[3.5px] px-2.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors hover:border-[#94a3b8] ${st.bar} ${st.bg}`}>
        <div className="flex items-center justify-between gap-1">
          <b className={`text-[13px] tracking-tight whitespace-nowrap ${st.time}`}>{s.start}–{s.end}</b>
          {st.key === 'held' && <Icon name="circle-check" size={14} weight="bold" className="text-[#059669]" />}
          {st.key === 'overdue' && <span className="rounded-none bg-[#ffe4e6] px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#be123c]">Chưa ĐD</span>}
          {st.key === 'opening' && <span className="rounded-none bg-[#fef3c7] px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#b45309]">Dự kiến</span>}
        </div>
        <div className="mt-1 truncate text-[13px] font-bold text-[#0f172a]">
          {canViewClass(user) ? <a href={`#/app/class/${c.id}`} className="text-[#0f172a] hover:text-[#2557d6] hover:underline">{c.code}</a> : c.code}
        </div>
        <div className="mt-0.5 text-[12px] leading-snug text-[#475569]">
          Buổi {s.no} · {rm.name}{isT ? '' : ` · ${tcShort}`}
        </div>
        {asst && <div className="mt-0.5 truncate text-[12px] text-[#64748b]">TG: {asst.name}</div>}
        {isT && canMark(s) && <a href={`#/app/attendance/${s.id}`} className="no-print mt-1.5 inline-flex items-center gap-1 rounded-none border border-[#bfdbfe] bg-[#eff6ff] px-2 py-0.5 text-[12px] font-semibold text-[#1d4ed8] no-underline hover:bg-[#dbeafe]"><Icon name="clipboard-check" size={13} /> Điểm danh</a>}
      </div>
    );
  };
  const tabs = isT ? [['week', 'Lịch tuần'], ['list', 'Danh sách'], ['stats', 'Ca dạy']] : [['week', 'Lịch tuần'], ['list', 'Danh sách tuần']];
  return (
    <>
      <Head title={isT ? 'Lịch dạy của tôi' : 'Thời khóa biểu đào tạo'}>
        {isT && <Btn v="ghost" className="no-print" onClick={() => window.print()}><Icon name="print" className="mr-1" /> In lịch</Btn>}
        {R.can(user, 'klass') && <Btn v="ghost" className="no-print" data-testid="open-shift" onClick={() => openModal(<BulkShiftForm />)}><Icon name="calendar-days" className="mr-1" /> Dời lịch nghỉ lễ</Btn>}
        {(mode === 'week' || (!isT && mode === 'list')) && (
          <div className="inline-flex overflow-hidden rounded-none border border-[#cbd5e1] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <button type="button" onClick={() => setMon(U.addDays(mon, -7))} className="cursor-pointer border-r border-[#e2e8f0] px-3 py-2 text-sm font-semibold text-[#334155] hover:bg-[#f1f5f9]">‹ Tuần trước</button>
            <button type="button" onClick={() => setMon(U.monday(today))} className="cursor-pointer border-r border-[#e2e8f0] px-3.5 py-2 text-sm font-semibold text-[#0f172a] hover:bg-[#f1f5f9]">Tuần này</button>
            <button type="button" onClick={() => setMon(U.addDays(mon, 7))} className="cursor-pointer px-3 py-2 text-sm font-semibold text-[#334155] hover:bg-[#f1f5f9]">Tuần sau ›</button>
          </div>
        )}
      </Head>
      {isT && (
        <div className="mb-5 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <div className="lift rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#475569]">Buổi dạy tuần này</div><div className="mt-1.5 text-3xl font-extrabold text-[#0f172a]">{weekCount}</div></div>
          <div className="lift rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#475569]">Buổi dạy tiếp theo</div>{nextS ? <><div className="mt-1.5 text-lg font-extrabold text-[#0f172a]">{nextS.date === today ? 'Hôm nay' : `${U.DOW[U.dow(nextS.date)]}, ${dmy(nextS.date)}`} · {nextS.start}</div><div className="text-sm text-[#475569]">{by(db, 'classes', nextS.classId).code} · {by(db, 'rooms', nextS.roomId).name}</div></> : <div className="mt-1.5 text-sm text-[#64748b]">Chưa có buổi dạy nào sắp tới.</div>}</div>
          <button type="button" onClick={() => setMode('stats')} className="lift flex cursor-pointer flex-col items-start justify-start rounded-none border border-[#d6dfec] bg-white p-5 text-left shadow-soft"><div className="text-[13px] font-semibold text-[#475569]">Ca đã dạy</div><div className="mt-1.5 text-3xl font-extrabold text-[#0f172a]">{stats.taught}<span className="text-base font-semibold text-[#64748b]"> / {stats.total}</span></div><div className="text-sm text-[#475569]">Tháng này: <b className="text-[#0f172a]">{stats.thisMonth}</b> ca</div></button>
          <div className="lift rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft"><div className="text-[13px] font-semibold text-[#475569]">Lớp đang phụ trách</div><div className="mt-1.5 text-3xl font-extrabold text-[#0f172a]">{myClasses}</div></div>
        </div>
      )}
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-none border border-[#cbd5e1] bg-white p-1 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {tabs.map(([k, l]) => <button key={k} type="button" onClick={() => setMode(k)} className={`cursor-pointer rounded-none px-3.5 py-1.5 whitespace-nowrap ${mode === k ? 'bg-[#2557d6] text-white font-semibold' : 'font-medium text-[#475569] hover:text-[#0f172a]'}`}>{l}</button>)}
          </div>
          {(mode === 'week' || (!isT && mode === 'list')) && (
            <span className="inline-flex items-center gap-2 rounded-none border border-[#d6dfec] bg-white px-3.5 py-2 text-sm font-bold text-[#0f172a]">
              <Icon name="calendar-week" size={17} className="text-[#2557d6]" />
              {dmy(days[0]).slice(0, 5)} – {dmy(days[6])}
              <span className="rounded-none bg-[#f1f5f9] px-2 py-0.5 text-xs font-semibold text-[#334155]">{weekCount} buổi</span>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isT && <Filter value={tb} onChange={(e) => { setTb(e.target.value); setTr(''); }} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />}
          {!isT && <Filter data-testid="tt-teacher" value={tt} onChange={(e) => setTt(e.target.value)} ph="Tất cả giáo viên" options={db.teachers.map((t) => [t.id, t.name])} />}
          {!isT && <Filter data-testid="tt-room" value={tr} onChange={(e) => setTr(e.target.value)} ph="Tất cả phòng" options={db.rooms.filter((r) => !tb || r.branchId === tb).map((r) => [r.id, r.name])} />}
          {!isT && (tb || tt || tr) && <Btn v="ghost" sm onClick={() => { setTb(''); setTt(''); setTr(''); }}>Xóa bộ lọc</Btn>}
        </div>
      </div>
      {mode === 'stats' && isT ? <TeacherStats db={db} user={user} stats={stats} /> : mode === 'list' ? (
        listRows.length ? <Table head={isT ? ['Ngày', 'Thứ', 'Giờ', 'Lớp', 'Phòng', 'Buổi', ''] : ['Ngày', 'Giờ', 'Lớp', 'Chi nhánh', 'Phòng', 'Giáo viên', 'Trạng thái']} rows={listRows.map((s) => {
          const c = by(db, 'classes', s.classId), st = sessionState(s);
          return isT
            ? <tr key={s.id}><td>{dmy(s.date)}{s.date === today && <span className="ml-2"><Badge t="Hôm nay" /></span>}</td><td>{U.DOW[U.dow(s.date)]}</td><td className="font-semibold text-[#0f172a]">{s.start} – {s.end}</td><td className="font-bold">{c.code}</td><td>{by(db, 'rooms', s.roomId).name}</td><td>Buổi {s.no}</td><td>{canMark(s) ? <LinkBtn v="ghost" sm href={`#/app/attendance/${s.id}`}><Icon name="clipboard-check" className="mr-1" /> Điểm danh</LinkBtn> : <Muted>{s.held ? 'Đã dạy' : 'Chưa đến buổi học'}</Muted>}</td></tr>
            : <tr key={s.id}><td><span className="font-semibold text-[#0f172a]">{U.DOW[U.dow(s.date)]}, {dmy(s.date)}</span>{s.date === today && <span className="ml-2"><Badge t="Hôm nay" /></span>}</td><td className="font-semibold text-[#0f172a]">{s.start} – {s.end}</td><td>{canViewClass(user) ? <a href={`#/app/class/${c.id}`} className="font-bold text-[#2557d6] hover:underline">{c.code}</a> : <b>{c.code}</b>}<div className="text-[12.5px] text-[#64748b]">Buổi {s.no} · {by(db, 'courses', c.courseId).name}</div></td><td>{by(db, 'branches', c.branchId).name}</td><td>{by(db, 'rooms', s.roomId).name}</td><td>{by(db, 'teachers', s.teacherId).name}</td><td><Badge t={st.label} c={st.badge} /></td></tr>;
        })} /> : (
          <div className="rounded-none border border-[#d6dfec] bg-white p-8 text-center shadow-soft">
            <p className="text-sm font-medium text-[#475569]">{isT ? 'Chưa có buổi dạy nào sắp tới.' : 'Tuần này không có buổi học nào theo bộ lọc hiện tại.'}</p>
            {!isT && nextS && <div className="mt-3"><Btn v="ghost" sm onClick={gotoNext}>Đến tuần có buổi học gần nhất ({dmy(nextS.date)}) →</Btn></div>}
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-none border border-[#d6dfec] bg-white shadow-soft">
          {/* Thanh chú thích trạng thái gọn gàng trên đỉnh bảng lịch */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5 text-[13px] font-medium text-[#475569]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="inline-flex items-center gap-2"><i className="h-3.5 w-1 rounded-none bg-[#2557d6]" /> Đang học</span>
              <span className="inline-flex items-center gap-2"><i className="h-3.5 w-1 rounded-none bg-[#059669]" /> Đã dạy</span>
              <span className="inline-flex items-center gap-2"><i className="h-3.5 w-1 rounded-none bg-[#d97706]" /> Dự kiến mở</span>
              <span className="inline-flex items-center gap-2"><i className="h-3.5 w-1 rounded-none bg-[#e11d48]" /> Chưa điểm danh</span>
            </div>
            {weekCount === 0 && nextS && (
              <button type="button" onClick={gotoNext} className="cursor-pointer font-semibold text-[#2557d6] hover:underline">
                Đến tuần gần nhất ({dmy(nextS.date)}) →
              </button>
            )}
          </div>
          {/* Ma trận 3 khung giờ (Sáng / Chiều / Tối) × 7 ngày */}
          <div className="overflow-x-auto">
            <div className="min-w-[960px]">
              {/* Header 7 ngày */}
              <div className="grid grid-cols-[88px_repeat(7,minmax(0,1fr))] divide-x divide-[#e2e8f0] border-b border-[#d6dfec]">
                <div className="flex items-center justify-center bg-[#f8fafc] px-2 py-3 text-[11.5px] font-bold uppercase tracking-wider text-[#64748b]">
                  Ca học
                </div>
                {days.map((d) => {
                  const isToday = d === today;
                  const cnt = weekSessions.filter((s) => s.date === d).length;
                  const dayNum = d.slice(8, 10), monthNum = d.slice(5, 7);
                  return (
                    <div key={d} className={`px-2.5 py-2.5 text-center ${isToday ? 'bg-[#edf3ff]' : cnt === 0 ? 'bg-[#f8fafc]' : 'bg-white'}`}>
                      <div className={`text-[12px] font-bold uppercase tracking-wide ${isToday ? 'text-[#2557d6]' : cnt === 0 ? 'text-[#64748b]' : 'text-[#334155]'}`}>
                        {U.DOW[U.dow(d)]}
                      </div>
                      <div className="mt-1 flex items-center justify-center gap-1.5">
                        <span className={`inline-grid size-8 place-items-center rounded-none text-[15px] font-extrabold ${isToday ? 'bg-[#2557d6] text-white' : cnt === 0 ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>
                          {dayNum}
                        </span>
                        <span className={`text-xs font-medium ${isToday ? 'text-[#1d4ed8]' : 'text-[#64748b]'}`}>/{monthNum}</span>
                      </div>
                      <div className={`mt-1 text-[11.5px] font-semibold ${isToday ? 'text-[#2557d6]' : cnt > 0 ? 'text-[#475569]' : 'text-[#94a3b8]'}`}>
                        {isToday ? (cnt > 0 ? `Hôm nay · ${cnt} buổi` : 'Hôm nay') : cnt > 0 ? `${cnt} buổi` : 'Trống'}
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* 3 hàng khung giờ: Sáng / Chiều / Tối */}
              <div className="divide-y divide-[#e2e8f0]">
                {TT_SLOTS.map((slot) => {
                  const slotHasAny = weekSessions.some((s) => slot.match(s.start));
                  return (
                    <div key={slot.key} className="grid grid-cols-[88px_repeat(7,minmax(0,1fr))] divide-x divide-[#e2e8f0]">
                      <div className={`flex flex-col justify-center px-2.5 py-3 text-center ${slotHasAny ? 'bg-[#f8fafc]' : 'bg-[#fafbfd]'}`}>
                        <b className={`text-[13.5px] font-bold ${slotHasAny ? 'text-[#0f172a]' : 'text-[#64748b]'}`}>{slot.label}</b>
                        <span className="mt-0.5 text-[11.5px] font-medium text-[#64748b]">{slot.sub}</span>
                      </div>
                      {days.map((d) => {
                        const isToday = d === today;
                        const cellItems = weekSessions.filter((s) => s.date === d && slot.match(s.start));
                        const cellBg = isToday
                          ? 'bg-[#f4f8ff]/80'
                          : cellItems.length > 0
                            ? 'bg-white'
                            : 'bg-[#fafbfd]';
                        return (
                          <div key={d} className={`${slotHasAny ? 'min-h-[112px] p-2' : 'min-h-[48px] p-1.5'} ${cellBg}`}>
                            {cellItems.map(card)}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Tư vấn, báo cáo, kiểm thử ---------------- */
export function Reports() {
  const { db, user } = useStore();
  const [termId, setTermId] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [tab, setTab] = useState('revenue');
  const r = R.report(db, { termId, from, to }), maxRev = Math.max(1, ...r.byBranch.map((x) => x.revenue)), cls = db.classes.filter((c) => ['Mở đăng ký', 'Đang học'].includes(c.status) && (!termId || c.termId === termId));
  const admission = R.admissionReport(db, { termId, from, to });
  const percent = (n, d) => d ? Math.round(n * 1000 / d) / 10 : null;
  const renewRate = percent(admission.renewed, admission.completed);
  const attPct = r.attRate == null ? null : Math.round(r.attRate * 100);
  const totalRevenue = r.byBranch.reduce((s, x) => s + x.revenue, 0);
  const totalReceivable = r.byBranch.reduce((s, x) => s + x.receivable, 0);
  const totalRunning = r.byBranch.reduce((s, x) => s + x.running, 0);
  const branchChart = r.byBranch.map((x) => ({ id: x.b.id, label: x.b.name.replace(/^ABC\s+/i, ''), revenue: x.revenue, receivable: x.receivable }));
  const courseChart = r.byCourse.slice().sort((a, b) => b.activeStudents - a.activeStudents).map((x) => ({ id: x.co.id, label: x.co.name, value: x.activeStudents, display: `${x.activeStudents} HV` }));
  const fillChart = cls.map((c) => {
    const n = R.live(db, c.id).length, conf = R.confirmed(db, c.id).length, cap = R.classMax(c), minNeed = R.classMin(c);
    return { id: c.id, label: c.code, value: n, max: cap, threshold: minNeed, display: `${n}/${cap} · ${conf} xác nhận`, color: conf >= minNeed ? '#26736c' : '#c98a2e' };
  });
  const totalLeads = admission.sources.reduce((s, x) => s + x.leads, 0);
  const totalEnrolled = admission.sources.reduce((s, x) => s + x.enrolled, 0);
  const funnelSteps = [
    { label: 'Tiếp nhận', value: totalLeads },
    { label: 'Đã liên hệ', value: admission.sources.reduce((s, x) => s + x.contacted, 0) },
    { label: 'Đã học thử', value: admission.sources.reduce((s, x) => s + x.trials, 0) },
    { label: 'Đã ghi danh', value: totalEnrolled },
  ];
  const exportXlsx = () => downloadXlsx(`bao-cao-${U.today()}`, [{ name: 'Chi nhánh', header: 0, rows: [['Chi nhánh', 'Số lớp', 'Đang học', 'Số đăng ký', 'Học viên (không trùng)', 'Doanh thu đã thu', 'Còn phải thu'], ...r.byBranch.map((x) => [x.b.name, x.classes, x.running, x.students, x.uniqueStudents, x.revenue, x.receivable])] },
    { name: 'Khóa học', header: 0, rows: [['Khóa học', 'Số lớp', 'Số đăng ký', 'Học viên (không trùng)'], ...r.byCourse.map((x) => [x.co.name, x.classes, x.students, x.uniqueStudents])] },
    { name: 'Tuyển sinh', header: 0, rows: [['Nguồn', 'Khách', 'Đã liên hệ', 'Đã học thử', 'Đã ghi danh', 'Tỷ lệ ghi danh (%)'], ...admission.sources.map((x) => [x.source, x.leads, x.contacted, x.trials, x.enrolled, percent(x.enrolled, x.leads)])] },
    { name: 'Tái đăng ký', header: 0, rows: [['Học viên đã hoàn thành', 'Đã xác nhận học tiếp', 'Tỷ lệ (%)'], [admission.completed, admission.renewed, renewRate]] },
  ]);
  const StatCard = ({ label, value, sub, tone = 'text-[#132347]' }) => (
    <Card className="flex flex-col justify-center">
      <span className="text-[13.5px] font-semibold text-[#52627e]">{label}</span>
      <b className={`mt-1.5 text-2xl font-extrabold ${tone}`}>{value}</b>
      {sub && <span className="mt-1.5 text-[13px] text-[#64748b]">{sub}</span>}
    </Card>
  );
  return (
    <>
      <Head title="Báo cáo đào tạo & doanh thu">
        <Btn v="ghost" className="no-print" onClick={exportXlsx}><Icon name="file-xls" className="mr-1.5" /> Xuất Excel</Btn>
        <Btn v="ghost" className="no-print" onClick={() => window.print()}><Icon name="print" className="mr-1.5" /> In báo cáo</Btn>
      </Head>

      {/* Thanh tab + bộ lọc trên cùng */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-none border border-[#cbd5e1] bg-white p-1 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {[['revenue', 'Doanh thu'], ['training', 'Đào tạo'], ['admission', 'Tuyển sinh']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`cursor-pointer rounded-none px-4 py-1.5 whitespace-nowrap ${tab === k ? 'bg-[#2557d6] text-white font-semibold' : 'font-medium text-[#475569] hover:text-[#0f172a]'}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Filter value={termId} onChange={(e) => setTermId(e.target.value)} ph="Tất cả các đợt" options={db.terms.map((t) => [t.id, t.name])} />
          <label className="flex items-center gap-1.5 text-sm whitespace-nowrap text-[#475569]">Từ ngày <In type="date" className="!w-auto" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex items-center gap-1.5 text-sm whitespace-nowrap text-[#475569]">đến <In type="date" className="!w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          {(termId || from || to) && <Btn v="ghost" sm onClick={() => { setTermId(''); setFrom(''); setTo(''); }}>Xóa lọc</Btn>}
        </div>
      </div>

      {/* Tab 1: Doanh thu & Chi nhánh */}
      {tab === 'revenue' && <>
        <div className="mb-6 grid gap-4 md:grid-cols-3">
          <StatCard label="Tổng đã thu" value={vnd(totalRevenue)} sub={`${r.byBranch.filter((x) => x.revenue > 0).length}/${r.byBranch.length} chi nhánh phát sinh thu`} />
          <StatCard label="Còn phải thu" value={vnd(totalReceivable)} tone={totalReceivable > 0 ? 'text-[#b42c43]' : 'text-[#132347]'} sub="Công nợ học phí đang theo dõi" />
          <StatCard label="Đã hoàn tiền" value={vnd(r.refunded)} sub={termId && r.unallocatedRefunds > 0
            ? `Có ${vnd(r.unallocatedRefunds)} chưa gắn đợt, xem khi chọn tất cả các đợt`
            : 'Hoàn số dư theo ngày giao dịch và đợt của khoản học phí'} />
        </div>
        <div className="mb-6">
          <GroupedBarChart
            title="Doanh thu & công nợ theo chi nhánh"
            sub="So sánh tiền thực thu và khoản còn phải thu"
            items={branchChart}
            series={[{ key: 'revenue', label: 'Đã thu', color: '#3458c4' }, { key: 'receivable', label: 'Còn phải thu', color: '#c8707f' }]}
          />
        </div>
        <H3>Chi tiết theo chi nhánh</H3>
        <Table head={['Chi nhánh', 'Số lớp', 'Đang học', 'Số đăng ký', 'Học viên', 'Đã thu', '', 'Còn phải thu']} right={[5, 7]} rows={r.byBranch.map((x) => <tr key={x.b.id}><td><b>{x.b.name}</b></td><td>{x.classes}</td><td>{x.running}</td><td>{x.students}</td><td>{x.uniqueStudents}</td><td className="text-right font-semibold text-[#132347]">{canPage(user, 'payments') ? <a className="text-blue-700 underline" href={route('payments', { tab: 'receipts', branch: x.b.id, term: termId, from, to, receipt: 'paid' })}>{vnd(x.revenue)}</a> : vnd(x.revenue)}</td><td className="w-36"><Bar v={x.revenue} max={maxRev} /></td><td className={`text-right font-semibold ${x.receivable > 0 ? 'text-[#b42c43]' : 'text-[#64748b]'}`}>{canPage(user, 'payments') ? <a className="text-blue-700 underline" href={route('payments', { branch: x.b.id, term: termId })}>{vnd(x.receivable)}</a> : vnd(x.receivable)}</td></tr>)} />
      </>}

      {/* Tab 2: Đào tạo, Khóa học & Lớp mở */}
      {tab === 'training' && <>
        <div className="mb-6 grid gap-4 md:grid-cols-3">
          <RingGauge label="Tỷ lệ chuyên cần" value={attPct} sub="Tính trên các buổi đã điểm danh trong kỳ lọc" color="#3458c4" />
          <StatCard label="Học viên đang học" value={r.uniqueStudents} sub="Học viên đã xác nhận ở các lớp đang học trong đợt" />
          <StatCard label="Lớp đang học" value={totalRunning} sub={`${cls.length} lớp đang học hoặc mở đăng ký`} />
        </div>
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <HorizontalBarChart
            title="Học viên theo khóa học"
            sub="Số học viên không trùng đang theo học"
            items={courseChart}
            color="#3458c4"
          />
          <HorizontalBarChart
            title="Mức độ lấp đầy lớp đang mở"
            sub="Xanh: đủ sĩ số mở · Vàng: đang tuyển thêm"
            items={fillChart}
            thresholdNote="Vạch dọc trên từng thanh: mốc sĩ số tối thiểu để mở lớp đó."
          />
        </div>
        <H3>Chi tiết theo khóa học</H3>
        <Table head={['Khóa học', 'Số lớp', 'Số đăng ký', 'Học viên']} rows={r.byCourse.map((x) => <tr key={x.co.id}><td>{x.co.name}</td><td>{x.classes}</td><td>{x.students}</td><td>{x.uniqueStudents}</td></tr>)} />
      </>}

      {/* Tab 3: Tuyển sinh & Tái đăng ký */}
      {tab === 'admission' && <>
        <div className="mb-6 grid gap-4 md:grid-cols-3">
          <RingGauge label="Tỷ lệ tái đăng ký" value={renewRate} sub={`${admission.renewed}/${admission.completed} học viên hoàn thành khóa tiếp tục học`} color="#26736c" />
          <StatCard label="Khách tuyển sinh" value={totalLeads} sub={termId ? 'Khách tiếp nhận trong đợt hoặc có đăng ký thuộc đợt' : 'Theo nguồn tư vấn trong kỳ lọc'} />
          <StatCard label="Tỷ lệ ghi danh" value={totalLeads ? `${percent(totalEnrolled, totalLeads)}%` : '—'} sub={`${totalEnrolled}/${totalLeads} khách đã xác nhận chỗ`} />
        </div>
        <div className="mb-6">
          <FunnelChart
            title="Phễu chuyển đổi tuyển sinh"
            sub="Tỷ lệ chuyển đổi từ tiếp nhận đến xác nhận chỗ"
            steps={funnelSteps}
          />
        </div>
        <H3>Tuyển sinh theo nguồn</H3>
        <Table head={['Nguồn', 'Khách', 'Đã liên hệ', 'Đã học thử', 'Đã ghi danh', 'Tỷ lệ ghi danh']} right={[1, 2, 3, 4, 5]} rows={admission.sources.map((x) => <tr key={x.source}>
          <td><b>{x.source}</b></td><td className="text-right">{x.leads}</td><td className="text-right">{x.contacted}</td>
          <td className="text-right">{x.trials}</td><td className="text-right">{x.enrolled}</td><td className="text-right font-semibold">{percent(x.enrolled, x.leads) ?? 0}%</td>
        </tr>)} />
      </>}
    </>
  );
}

/* ---------------- Nhật ký thao tác ---------------- */
const AUDIT_FIELD_NAMES = {
  status: 'Trạng thái', fee: 'Học phí', role: 'Vai trò', amount: 'Số tiền',
  branchId: 'Chi nhánh', classId: 'Lớp', cancelNote: 'Lý do hủy',
  settledFee: 'Học phí đã chốt', reason: 'Lý do', decidedBy: 'Người duyệt',
  decidedAt: 'Ngày duyệt', method: 'Phương thức', type: 'Loại', auditRetentionDays: 'Thời hạn'
};
const auditPolicyName = (days) => days ? `${days} ngày` : 'Giữ toàn bộ';

function AuditDetails({ entry, pending, user, cutoff, query }) {
  const { db, openModal } = useStore();
  const [result, setResult] = useState(null);
  const load = async (event) => {
    if (!event.currentTarget.open || result?.loading || result?.items) return;
    setResult({ loading: true });
    try {
      const items = await readAuditDetails({ id: entry.id, pending, user, cutoff });
      setResult(items ? { items } : { error: true });
    } catch { setResult({ error: true }); }
  };
  const term = searchKey(query);
  const matches = (detail) => term && searchKey(`${detail.label || ''} ${detail.id || ''}`).includes(term);
  const rows = result?.items && [...result.items].sort((a, b) => Number(!!matches(b)) - Number(!!matches(a)));
  const fieldValue = (field, value) => {
    if (value == null || value === '') return '∅';
    return ['amount', 'fee', 'settledFee', 'balance'].includes(field) && Number.isFinite(Number(value)) ? vnd(Number(value)) : value;
  };
  return (
    <details className="mt-2 text-[13px]" onToggle={load}>
      <summary className="cursor-pointer font-medium text-blue-700">Chi tiết ({entry.detailCount})</summary>
      {entry.legacy && <p className="my-1 text-slate-600">Mục cũ · Hiển thị phần chi tiết đã được lưu.</p>}
      {result?.loading && <p role="status" className="mt-2 text-slate-600">Đang tải chi tiết…</p>}
      {result?.error && <p role="alert" className="mt-2 text-rose-700">Chi tiết hiện chưa đọc được. Mở lại dòng để thử lại.</p>}
      <ul className="mt-1 max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {rows?.map((d, i) => (
          <li key={`${d.col}-${d.id || i}`} className={`break-words py-2 ${matches(d) ? 'bg-blue-50' : ''}`}>
            <b>{AUDIT_COLUMNS[d.col] || d.col}</b> · {d.op} · <b>{d.label}</b>
            {d.col === 'requests' && canPage(user, 'requests') && by(db, 'requests', d.id).id && <a className="ml-2 text-blue-700 underline" href={route('requests', { request: d.id })}>Mở đơn</a>}
            {canPage(user, 'students') && ['enrollments', 'requests', 'students', 'payments', 'ledger'].includes(d.col) && (() => {
              const row = by(db, d.col, d.id);
              const student = by(db, 'students', d.col === 'students' ? row.id : row.studentId);
              return student.id && <Btn sm v="ghost" className="ml-2" onClick={() => openModal(<ProfileView id={student.id} />)}>Hồ sơ học viên</Btn>;
            })()}
            {d.fields && Object.entries(d.fields).map(([field, [before, after]]) => (
              <p key={field} className="text-slate-600">{AUDIT_FIELD_NAMES[field] || field}{' '}
                <s>{fieldValue(field, before)}</s> → {fieldValue(field, after)}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function AuditPage({ params }) {
  const { db, user, ver, auditUnavailable, setAuditRetention, toast } = useStore(), ask = useAsk();
  const [filters, setFilters] = useState(() => {
    const today = localAuditDay();
    return { from: params.get('range') === 'all' ? '' : today, to: params.get('range') === 'all' ? '' : today, branch: '', query: params.get('query') || '', actor: '', type: '' };
  });
  const [cursors, setCursors] = useState([null]), [result, setResult] = useState(null), [exporting, setExporting] = useState(false);
  const before = cursors.at(-1), pending = db.audit || [];
  const days = retentionDays(db.meta.auditRetentionDays), cutoff = retentionCutoff(days);
  const ownBranch = branchOfManager(user), canSetRetention = isOwner(user);
  const key = JSON.stringify([user.id, user.role, ownBranch, ver, cutoff, filters, before]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const value = await queryAudit({ user, filters, cutoff, pending, before });
        if (active) setResult({ key, ...value });
      } catch {
        if (active) setResult({ key, rows: [], unavailable: true });
      }
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [key, user, filters, cutoff, pending, before]);

  const page = result?.key === key ? result : null;
  const set = (field, value) => {
    setFilters((old) => ({ ...old, [field]: value }));
    setCursors([null]);
  };
  const dates = (from, to) => {
    setFilters((old) => ({ ...old, from, to }));
    setCursors([null]);
  };
  const exportAudit = async () => {
    setExporting(true);
    try {
      const entries = await auditExportRows({ user, filters, cutoff, pending });
      downloadXlsx('nhat-ky-' + U.today(), [{ name: 'Nhật ký', header: 0, rows: [
        ['Thời gian', 'Người thực hiện', 'Chi nhánh', 'Thao tác', 'Thay đổi', 'Số chi tiết'],
        ...entries.map((e) => [new Date(e.at).toLocaleString('vi-VN'), e.by, e.branchId ? by(db, 'branches', e.branchId).name || e.branchId : 'Toàn hệ thống hoặc nhiều chi nhánh', e.action, e.summary.join(' · '), e.detailCount]),
      ] }]);
    } catch (e) { toast(e.message, 'err'); }
    finally { setExporting(false); }
  };
  const changePolicy = (value) => {
    const next = Number(value);
    if (next === days) return;
    if (!next) { setAuditRetention(next); return; }
    const firstDay = localAuditDay(new Date(retentionCutoff(next)));
    ask({ title: `Lưu nhật ký trong ${next} ngày?`,
      message: `Các mục trước ${dmy(firstDay)} sẽ bị xóa khỏi nhật ký trên trình duyệt này.`,
      ok: 'Áp dụng thời hạn', danger: true, onConfirm: () => setAuditRetention(next) });
  };
  return (
    <>
      <Head title="Nhật ký thao tác hệ thống">
        <Btn v="ghost" disabled={exporting || !page?.rows.length || page.unavailable} onClick={exportAudit}>{exporting ? 'Đang xuất…' : 'Xuất danh sách Excel'}</Btn>
        {canSetRetention && <label className="flex items-center gap-2 text-sm font-medium">
          Thời hạn lưu
          <Filter value={days} onChange={(e) => changePolicy(e.target.value)}
            options={AUDIT_RETENTION.map((value) => [value, auditPolicyName(value)])} />
        </label>}
      </Head>
      <div className="mb-4 grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
        <Fld label="Tìm nhật ký"><In type="search" placeholder="Mã học viên, mã lớp, số phiếu, mã đơn…" value={filters.query} onChange={(e) => set('query', e.target.value)} /></Fld>
        <Fld label="Người thực hiện"><In type="search" placeholder="Tên người thực hiện" value={filters.actor} onChange={(e) => set('actor', e.target.value)} /></Fld>
        <Fld label="Loại thao tác"><Sel ph="Mọi loại" options={Object.entries(AUDIT_TYPES)} value={filters.type} onChange={(e) => set('type', e.target.value)} /></Fld>
        <Fld label="Từ ngày"><In type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} /></Fld>
        <Fld label="Đến ngày"><In type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} /></Fld>
        {!ownBranch && <Fld label="Chi nhánh"><Sel ph="Mọi chi nhánh" options={db.branches.map((branch) => [branch.id, branch.name])} value={filters.branch} onChange={(e) => set('branch', e.target.value)} /></Fld>}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Btn v="ghost" sm onClick={() => dates(U.today(), U.today())}>Hôm nay</Btn>
          <Btn v="ghost" sm onClick={() => dates(U.addDays(U.today(), -1), U.addDays(U.today(), -1))}>Hôm qua</Btn>
          <Btn v="ghost" sm onClick={() => dates(U.addDays(U.today(), -6), U.today())}>7 ngày qua</Btn>
          <Btn v="ghost" sm onClick={() => dates(U.today().slice(0, 7) + '-01', U.today())}>Tháng này</Btn>
          <Btn v="ghost" sm onClick={() => dates('', '')}>Bỏ giới hạn ngày</Btn>
        </div>
      </div>
      {(auditUnavailable || page?.unavailable) && <Note>Kho nhật ký IndexedDB đang gặp lỗi. Các mục chờ lưu vẫn có trong dữ liệu của ứng dụng.</Note>}
      {filters.from && filters.to && filters.from > filters.to && <p role="alert" className="mb-3 text-sm text-rose-700">Ngày kết thúc phải từ ngày bắt đầu trở đi.</p>}
      {!page ? <p role="status" className="text-sm text-slate-600">Đang tải nhật ký…</p> : (
        <>
          <Table head={['Thời gian', 'Người thực hiện', 'Chi nhánh', 'Thao tác', 'Thay đổi']} rows={page.rows.map((entry) => (
            <tr key={entry.id} className="[&>td]:!align-top">
              <td className="font-medium text-slate-600">{new Date(entry.at).toLocaleString('vi-VN')}</td>
              <td><b>{entry.by}</b><br /><Muted>{ROLE[entry.role] || (entry.role === 'system' ? 'Tự động' : 'Khách')}</Muted></td>
              <td>{entry.branchId ? by(db, 'branches', entry.branchId).name || entry.branchId : 'Toàn hệ thống hoặc nhiều chi nhánh'}</td>
              <td className="min-w-48 font-semibold">{entry.action}</td>
              <td className="min-w-48">
                <div className="flex flex-wrap gap-1">{entry.summary.map((text) => <Badge key={text} t={text} c="gray" />)}</div>
                {entry.detailCount > 0 && <AuditDetails entry={entry} pending={pending} user={user} cutoff={cutoff} query={filters.query} />}
              </td>
            </tr>
          ))} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span>Trang {cursors.length}</span>
            <div className="flex gap-2">
              <Btn v="ghost" sm disabled={cursors.length === 1} onClick={() => setCursors((old) => old.slice(0, -1))}>‹ Trước</Btn>
              <Btn v="ghost" sm disabled={!page.more} onClick={() => {
                const last = page.rows.at(-1);
                setCursors((old) => [...old, { at: last.at, id: last.id }]);
              }}>Sau ›</Btn>
            </div>
          </div>
        </>
      )}
    </>
  );
}
