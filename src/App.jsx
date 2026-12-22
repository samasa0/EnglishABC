import { Component, useEffect, useRef, useState } from 'react';
import { StoreProvider, useStore, useHash } from './store.jsx';
import { Login } from './pages/public.jsx';
import { Dashboard, Classes, ClassDetail, Enrollments, Payments, Requests, Attendance, Timetable, Scores, Timekeeping, Reports, AuditPage } from './pages/pages.jsx';
import { Leads } from './pages/admission.jsx';
import { Finance, Remind } from './pages/ops.jsx';
import { R } from './lib/rules.js';
import { Students, Master, Staff } from './pages/master.jsx';
import { branchOfManager, isSystemManager, menuFor } from './lib/access.js';
import { ROLE } from './lib/util.js';
import { ChangePasswordForm, BackupCenter } from './forms.jsx';
import { useAsk } from './ui.jsx';
import { AmbientAura } from './fx.jsx';
import { Icon } from './icons.jsx';

const MENU = {
  dashboard: ['chart-pie', 'Tổng quan'],
  classes: ['chalkboard-user', 'Lớp học'],
  timetable: ['calendar-days', 'Thời khóa biểu'],
  students: ['user-graduate', 'Học viên'],
  enrollments: ['file-signature', 'Đăng ký học'],
  payments: ['credit-card', 'Học phí'],
  requests: ['arrows-rotate', 'Đơn yêu cầu'],
  attendance: ['clipboard-check', 'Điểm danh'],
  scores: ['star', 'Bảng điểm'],
  timekeeping: ['calendar-check', 'Chấm công GV'],
  staff: ['users-gear', 'Nhân viên'],
  master: ['sliders', 'Danh mục'],
  leads: ['bullseye', 'Tư vấn'],
  remind: ['bell', 'Nhắc phụ huynh'],
  finance: ['sack-dollar', 'Thu chi & lãi lỗ'],
  reports: ['chart-line', 'Báo cáo'],
  audit: ['list-check', 'Nhật ký']
};
const PAGES = {
  dashboard: Dashboard,
  classes: Classes,
  timetable: Timetable,
  students: Students,
  enrollments: Enrollments,
  payments: Payments,
  requests: Requests,
  attendance: Attendance,
  scores: Scores,
  timekeeping: Timekeeping,
  staff: Staff,
  master: Master,
  leads: Leads,
  remind: Remind,
  finance: Finance,
  reports: Reports,
  audit: AuditPage
};

function Shell({ page = 'dashboard', arg, query = '' }) {
  const { db, user, setUser, reset, exportData, importData, openModal } = useStore(), ask = useAsk(), fileRef = useRef(null), [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [page, arg]);
  const key = page === 'class' ? 'classes' : page, menu = menuFor(user);
  const branchId = branchOfManager(user), branch = R.by(db, 'branches', branchId);
  useEffect(() => { if (!menu.includes(key)) location.hash = '#/app/dashboard'; }, [key, menu]);
  if (!menu.includes(key)) return null;
  const Page = page === 'class' ? ClassDetail : PAGES[page] || Dashboard;
  return (
    <div className="min-h-screen md:grid md:grid-cols-[260px_1fr] relative">
      <AmbientAura />
      <div className="no-print sticky top-0 z-40 flex items-center justify-between border-b border-[#e2eaf6] bg-white px-4 py-3 text-[#132347] md:hidden">
        <a href="#/app/dashboard" className="flex items-center gap-2.5 font-extrabold no-underline"><span className="abc-logo !size-9 !text-base">A</span>ABC English</a>
        <button type="button" aria-label="Mở menu" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)} className="grid size-9 cursor-pointer place-items-center rounded-none border border-[#dce4f2] bg-[#f5f8ff] text-lg text-[#132347] hover:bg-[#e8f0ff]"><Icon name={navOpen ? 'xmark' : 'bars'} /></button>
      </div>
      <aside className={`no-print ${navOpen ? 'flex' : 'hidden'} flex-wrap gap-1 border-r border-[#d6dfec] bg-white p-4 text-[#475569] md:sticky md:top-0 md:!block md:h-screen md:overflow-auto md:px-4 md:py-5`}>
        <a href="#/app/dashboard" className="flex w-full items-center gap-3 px-2 pb-5 text-[#0f172a] no-underline">
          <span className="abc-logo shrink-0">A</span>
          <span className="leading-tight">
            <b className="font-display block text-[17px] font-extrabold tracking-tight text-[#0f172a]">ABC English</b>
            <small className="text-xs font-medium tracking-wide text-[#64748b]">{branch?.name || 'Quản lý đào tạo'}</small>
          </span>
        </a>
        <nav className="space-y-1 w-full" aria-label="Menu chính">
          {[["Tổng quan",["dashboard"]],["Tuyển sinh",["leads","students","enrollments","remind"]],["Đào tạo",["classes","timetable","attendance","scores","timekeeping","requests"]],["Tài chính",["payments","finance","reports"]],["Hệ thống",["staff","master","audit"]]].filter(([,keys])=>keys.some(k=>menu.includes(k))).map(([label,keys])=><div key={label} className="mb-3.5"><p className="px-3 pt-2 pb-1.5 text-[11.5px] font-bold uppercase tracking-wider text-[#64748b]">{label}</p>{keys.filter(k=>menu.includes(k)).map((k) => (
            <a
              key={k}
              href={`#/app/${k}`}
              aria-current={k === key ? 'page' : undefined}
              className={`nav-item flex items-center gap-3 rounded-none px-3 py-2 text-sm ${
                k === key
                  ? 'fintora-nav-active font-semibold'
                  : 'border border-transparent font-medium text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
              }`}
            >
              <Icon name={MENU[k][0]} size={18} weight={k === key ? "bold" : "regular"} className={k === key ? 'text-[#2557d6]' : 'text-[#64748b]'} />
              <span className="flex-1">{k === 'timetable' && user.role === 'teacher' ? 'Lịch dạy' : MENU[k][1]}</span>
            </a>
          ))}</div>)}
        </nav>
        <div className="mt-5 w-full border-t border-[#e2e8f0] pt-4 text-[13px]">
          <div className="flex items-center gap-3 rounded-none border border-[#dce3ee] bg-[#f8fafc] p-2.5">
            <i className="grid size-9 place-items-center rounded-none bg-[#e2e8f0] font-bold text-[#0f172a] not-italic">
              {user.name.split(' ').slice(-1)[0][0]}
            </i>
            <div className="min-w-0 flex-1">
              <b className="block truncate text-sm text-[#0f172a]">{user.name}</b>
              <span className="inline-block text-xs font-medium text-[#64748b]">{branchId ? 'Quản lý cơ sở' : ROLE[user.role]}</span>
            </div>
          </div>
          <div className="mt-3 space-y-1">
            <a href="#/app/dashboard" onClick={(e) => { e.preventDefault(); openModal(<ChangePasswordForm />); }} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]">
              <Icon name="key" size={16} className="text-[#64748b]" /> Đổi mật khẩu
            </a>
            <a href="#/login" onClick={() => setUser(null)} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#334155] hover:bg-[#fff1f2] hover:text-[#be123c]">
              <Icon name="arrow-right-from-bracket" size={16} className="text-[#64748b]" /> Đăng xuất
            </a>
            {isSystemManager(user) && (
              <>
                <div className="my-2 border-t border-[#e2e8f0]" />
                <a href="#/app/dashboard" data-testid="open-backup" onClick={(e) => { e.preventDefault(); openModal(<BackupCenter />); }} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]">
                  <Icon name="shield-halved" size={16} className="text-[#64748b]" /> Sao lưu tự động
                </a>
                <a href="#/app/dashboard" onClick={(e) => { e.preventDefault(); exportData(); }} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]">
                  <Icon name="download" size={16} className="text-[#64748b]" /> Sao lưu dữ liệu (JSON)
                </a>
                <a href="#/app/dashboard" onClick={(e) => { e.preventDefault(); fileRef.current?.click(); }} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]">
                  <Icon name="upload" size={16} className="text-[#64748b]" /> Nạp bản sao lưu
                </a>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) ask({ title: 'Nạp bản sao lưu?', message: 'Toàn bộ dữ liệu hiện tại sẽ được thay bằng nội dung tệp sao lưu.', ok: 'Nạp', danger: true, onConfirm: () => importData(f) }); }} />
                <a href="#/app/dashboard" onClick={(e) => { e.preventDefault(); ask({ title: 'Khôi phục dữ liệu demo?', message: 'Toàn bộ thay đổi bạn đã thực hiện sẽ bị xóa và dữ liệu demo ban đầu được nạp lại.', ok: 'Khôi phục', danger: true, onConfirm: reset }); }} className="flex items-center gap-2.5 rounded-none px-3 py-1.5 text-[13px] font-medium text-[#475569] hover:bg-[#fffbeb] hover:text-[#b45309]">
                  <Icon name="rotate-left" size={16} className="text-[#64748b]" /> Khôi phục dữ liệu demo
                </a>
              </>
            )}
          </div>
        </div>
      </aside>
      <main className="work-bg min-w-0 bg-paper px-4 py-6 md:px-8 md:py-8 lg:px-12 md:pb-24">
        <div key={`${page}/${arg}?${query}`} className="page-in mx-auto max-w-[1440px]">
          {branchId && <p className="no-print mb-4 text-sm font-semibold text-slate-600">Cơ sở phụ trách · {branch?.name || 'Chưa có cơ sở hợp lệ'}</p>}
          {R.readOnly(user) && <p className="no-print mb-4 flex items-center gap-2 rounded-none border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-800"><Icon name="eye" /> Chế độ chỉ xem: bạn xem được mọi số liệu nhưng không thay đổi được dữ liệu.</p>}
          <Page id={arg} params={new URLSearchParams(query)} />
        </div>
      </main>
    </div>
  );
}

function Router() {
  const { user } = useStore();
  const [a, segment, c] = useHash();
  const [b, query = ''] = (segment || '').split('?');
  const quickCredential = useRef(null);
  if (!user) return <Login quickCredential={quickCredential} />;
  if (a === 'app') return <Shell page={b || undefined} arg={c} query={query} />;
  return <Shell />;
}

/* Chặn lỗi hiển thị */
class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(e) { console.error(e); }
  canRecover = () => {
    try {
      const id = sessionStorage.getItem('abc_center_user_react');
      const db = JSON.parse(localStorage.getItem('abc_center_db_react_v1') || '{}');
      return isSystemManager(db.users?.find((u) => u.id === id));
    } catch { return false; }
  };
  download = () => {
    if (!this.canRecover()) return;
    const raw = localStorage.getItem('abc_center_db_react_v1') || '{}', a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' })); a.download = 'abc-english-du-lieu-hien-tai.json'; a.click();
  };
  restore = () => {
    if (!this.canRecover()) return;
    const K = 'abc_center_db_react_v1', raw = localStorage.getItem(K);
    if (raw) localStorage.setItem(K + '_backup_' + Date.now(), raw);
    localStorage.removeItem(K); location.hash = '#/'; location.reload();
  };
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center bg-[#f4f7fe] p-6">
        <div className="max-w-lg rounded-none border border-[#e2eaf6] bg-white p-8 shadow-soft">
          <h1 className="flex items-center gap-2 text-xl font-bold text-rose-700"><Icon name="triangle-exclamation" /> Ứng dụng gặp lỗi khi hiển thị</h1>
          <p className="mt-2 text-sm text-[#4e5f80]">Hãy tải lại trang. Nếu lỗi vẫn còn, liên hệ quản lý toàn hệ thống.</p>
          <pre className="mt-3 max-h-32 overflow-auto rounded-none border border-[#e2eaf6] bg-[#f6f9ff] p-3 text-xs whitespace-pre-wrap text-[#132347]">{String(this.state.error.message || this.state.error)}</pre>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <button className="cursor-pointer rounded-none border border-[#2b4cb0] bg-[#3458c4] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2a49aa]" onClick={() => location.reload()}>Tải lại trang</button>
            {this.canRecover() && <>
              <button className="cursor-pointer rounded-none border border-[#d6e1f4] bg-white px-4 py-2 text-sm font-semibold text-[#132347] hover:bg-[#f0f5ff]" onClick={this.download}>Tải dữ liệu hiện tại</button>
              <button className="cursor-pointer rounded-none border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100" onClick={() => confirm('Nạp lại dữ liệu demo? Bản dữ liệu hiện tại được sao lưu trong trình duyệt.') && this.restore()}>Nạp lại dữ liệu demo</button>
            </>}
          </div>
        </div>
      </div>
    );
  }
}

export default function App() { return <ErrorBoundary><StoreProvider><Router /></StoreProvider></ErrorBoundary>; }
