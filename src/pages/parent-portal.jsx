import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { confetti } from '../fx.jsx';
import { dmy, vnd } from '../lib/util.js';
import { SITE } from '../site.config.js';
import '../website.css';
import {
  cancelQrOrder,
  checkPaymentServer,
  createQrOrder,
  lookupParentPortal,
  simulateQrPayment,
  subscribeQrOrder,
} from '../lib/qr-payment.js';
import { aiProgressCoach } from '../lib/ai-client.js';

const PORTAL_SESSION_KEY = 'abc_portal_session_v1';

const fmtTimer = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const DEMO_ACCOUNTS = [
  { role: 'parent', code: 'HV0002', phone: '0913100102', label: 'Trần Thị Mai · Phụ huynh' },
  { role: 'student', code: 'HV0011', phone: '0912300470', label: 'Nguyễn Minh Phúc · Học sinh' },
  { role: 'parent', code: 'HV0010', phone: '0912300433', label: 'Ngô Thị Oanh · Phụ huynh' },
];

const PORTAL_SECTIONS = [
  ['timetable', 'calendar-days', 'Lịch học'],
  ['attendance', 'clipboard-check', 'Điểm danh'],
  ['reminders', 'bell', 'Thông báo'],
  ['tuition', 'credit-card', 'Học phí'],
];

const STATUS_BADGE = {
  'Đã xác nhận': 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'Chờ đóng phí': 'border-amber-200 bg-amber-50 text-amber-800',
  'Hoàn thành': 'border-blue-200 bg-blue-50 text-blue-800',
  'Bảo lưu': 'border-purple-200 bg-purple-50 text-purple-800',
  'Đã hủy': 'border-rose-200 bg-rose-50 text-rose-700',
  'Đã chuyển lớp': 'border-slate-200 bg-slate-100 text-slate-700',
};

const ATT_BADGE = {
  'Có mặt': 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'Đi muộn': 'border-amber-200 bg-amber-50 text-amber-800',
  'Nghỉ có phép': 'border-sky-200 bg-sky-50 text-sky-800',
  'Vắng': 'border-rose-200 bg-rose-50 text-rose-700',
  'Đã học bù': 'border-indigo-200 bg-indigo-50 text-indigo-800',
};

const REM_META = {
  fee: { title: 'Nhắc học phí', tone: 'warning', icon: 'credit-card' },
  absent: { title: 'Vắng nhiều buổi', tone: 'alert', icon: 'triangle-exclamation' },
  missed: { title: 'Vắng buổi học', tone: 'alert', icon: 'bell' },
  start: { title: 'Lịch khai giảng', icon: 'calendar-days' },
  reserve: { title: 'Hạn bảo lưu', tone: 'warning', icon: 'hourglass-half' },
};

const SKILL_LABELS = [['listening', 'Nghe'], ['speaking', 'Nói'], ['reading', 'Đọc'], ['writing', 'Viết']];

function reminderMessage(text = '') {
  const signature = ` ${SITE.fullName}`;
  const message = text.trim();
  if (!message.endsWith(signature)) return message;
  return message.slice(0, -signature.length).replace(/^(Kính gửi anh\/chị |Chào )[^,]+,\s*/u, '');
}

function readRemark(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') return raw.trim() ? { text: raw.trim(), by: '', at: '' } : null;
  if (typeof raw === 'object' && raw.text) {
    return { text: String(raw.text), by: String(raw.by || ''), at: String(raw.at || '') };
  }
  return null;
}

function renderSkillChips(skills) {
  if (!skills || typeof skills !== 'object') return null;
  const items = SKILL_LABELS.filter(([k]) => skills[k] !== null && skills[k] !== undefined && skills[k] !== '' && typeof skills[k] !== 'object');
  if (!items.length) return null;
  return items.map(([k, lbl]) => (
    <span key={k} className="rounded bg-white px-2 py-0.5 border border-slate-200 text-xs text-slate-700">
      {lbl}: <b className="text-[var(--abc-ink)]">{skills[k]}</b>
    </span>
  ));
}

function ParentQrModal({ student, enrollment, amount, actorRole, onClose, onPaid }) {
  const [health, setHealth] = useState(null);
  const [order, setOrder] = useState(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [simBusy, setSimBusy] = useState(false);
  const paidRef = useRef(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  const startOrder = useCallback(async () => {
    setLoading(true);
    setErr('');
    paidRef.current = false;
    try {
      const h = await checkPaymentServer();
      setHealth(h);
      const created = await createQrOrder({
        enrollmentId: enrollment.id,
        studentId: student.id,
        studentCode: student.code,
        studentName: student.name,
        classCode: enrollment.classCode,
        amount: Math.min(Math.round(Number(amount) || enrollment.due), enrollment.due),
        dueAmount: enrollment.due,
        note: `${actorRole === 'student' ? 'Học sinh' : 'Phụ huynh'} nộp trực tuyến qua Cổng học phí`,
      });
      setOrder(created);
      setRemainingSec(created.remainingSec || (h.ttlMinutes || 15) * 60);
    } catch (x) {
      setErr(x.message);
    } finally {
      setLoading(false);
    }
  }, [enrollment.id, enrollment.classCode, enrollment.due, student.id, student.code, student.name, amount, actorRole]);

  useEffect(() => { startOrder(); }, [startOrder]);

  useEffect(() => {
    if (!order?.orderCode) return undefined;
    return subscribeQrOrder(order.orderCode, (next) => {
      setOrder(next);
      setRemainingSec(next.status === 'PENDING' ? next.remainingSec : 0);
      if (['PAID', 'UNDERPAID', 'OVERPAID'].includes(next.status) && !paidRef.current) {
        paidRef.current = true;
        confetti();
        onPaidRef.current?.(next);
      }
    });
  }, [order?.orderCode]);

  useEffect(() => {
    if (!order || order.status !== 'PENDING') return undefined;
    const t = setInterval(() => {
      const left = Math.max(0, Math.ceil((order.expiresAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 0) {
        setOrder((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'EXPIRED', remainingSec: 0 } : prev));
      }
    }, 1000);
    return () => clearInterval(t);
  }, [order?.orderCode, order?.status, order?.expiresAt]);

  const copyText = async (key, value) => {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(key);
      setTimeout(() => setCopied(''), 1800);
    } catch { /* bỏ qua */ }
  };

  const handleClose = async () => {
    if (order?.status === 'PENDING') {
      try { await cancelQrOrder(order.orderCode, 'Đóng cửa sổ thanh toán'); } catch { /* bỏ qua */ }
    }
    onClose();
  };

  const handleSimulate = async (mode) => {
    if (!order?.orderCode || simBusy) return;
    setSimBusy(true);
    setErr('');
    try { await simulateQrPayment(order.orderCode, mode); }
    catch (x) { setErr(x.message); }
    finally { setSimBusy(false); }
  };

  const isSuccess = order && ['PAID', 'UNDERPAID', 'OVERPAID'].includes(order.status);
  const isLate = order?.status === 'LATE_PAID';
  const isExpired = order?.status === 'EXPIRED';
  const urgent = order?.status === 'PENDING' && remainingSec <= 120;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[var(--abc-ink)]/50 p-4" onMouseDown={(ev) => ev.target === ev.currentTarget && handleClose()}>
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-[var(--abc-ink)] px-6 py-4 text-white">
          <div>
            <h3 className="text-lg font-bold">Thanh toán học phí qua VietQR</h3>
            <p className="text-xs text-blue-100">{student.name} ({student.code}) · Lớp {enrollment.classCode}</p>
          </div>
          <button type="button" aria-label="Đóng" onClick={handleClose} className="grid size-8 cursor-pointer place-items-center rounded-lg text-xl text-blue-100 hover:bg-white/15">×</button>
        </div>

        <div className="overflow-auto px-6 py-5">
          {loading && <div className="py-10 text-center text-sm text-slate-500">Đang tạo mã VietQR và phiên thanh toán…</div>}

          {err && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <Icon name="triangle-exclamation" className="mt-0.5 text-rose-600" />
              <span className="font-medium">{err}</span>
            </div>
          )}

          {!loading && order && (
            <>
              {order.status === 'PENDING' && (
                <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm ${urgent ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-[var(--abc-ink)]'}`}>
                  <span className="flex items-center gap-2 font-semibold">
                    <Icon name="clock" className={urgent ? 'text-amber-600' : 'text-blue-600'} />
                    Mở app ngân hàng quét mã để thanh toán
                  </span>
                  <span className={`font-mono text-base font-bold ${urgent ? 'text-rose-600' : 'text-blue-700'}`}>
                    Hết hạn sau {fmtTimer(remainingSec)}
                  </span>
                </div>
              )}

              {isExpired && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                  <span className="font-semibold">Mã QR đã hết hiệu lực sau {health?.ttlMinutes || 15} phút. Không chuyển khoản theo mã cũ.</span>
                  <button type="button" onClick={startOrder} className="cursor-pointer rounded-lg bg-[var(--abc-brand)] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[var(--abc-brand-hover)]">
                    Tạo mã QR mới
                  </button>
                </div>
              )}

              {isLate && (
                <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-950">
                  <p className="font-bold text-amber-900">Hệ thống đã nhận khoản chuyển khoản muộn {vnd(order.paidAmount)}</p>
                  <p className="mt-1 text-xs">Tiền đã về tài khoản trung tâm (mã GD: <b>{order.bankTxnId}</b>). Bộ phận kế toán sẽ tự động đối soát và cập nhật phiếu thu cho học viên.</p>
                </div>
              )}

              {isSuccess && (
                <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-950">
                  <p className="flex items-center gap-2 text-base font-bold text-emerald-800">
                    <Icon name="circle-check" className="text-emerald-600" />
                    Thanh toán học phí thành công!
                  </p>
                  <p className="mt-1.5">
                    Trung tâm đã nhận được <b>{vnd(order.paidAmount)}</b> (mã GD: <span className="font-mono">{order.referenceCode || order.bankTxnId}</span>).
                    Công nợ của học viên đã được cập nhật tự động.
                  </p>
                  {order.overpaidAmount > 0 && (
                    <p className="mt-1 font-semibold text-blue-800">
                      Khoản chuyển dư {vnd(order.overpaidAmount)} đã được ghi nhận vào Số dư học phí của học viên.
                    </p>
                  )}
                  {order.status === 'UNDERPAID' && (
                    <p className="mt-1 text-amber-900">
                      Bạn đã thanh toán một phần ({vnd(order.paidAmount)} / {vnd(order.amount)}). Bạn có thể nộp tiếp phần còn lại bất kỳ lúc nào.
                    </p>
                  )}
                </div>
              )}

              <div className="grid gap-5 sm:grid-cols-[230px_1fr]">
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <img
                    src={order.qrUrl}
                    alt={`Mã VietQR ${order.orderCode}`}
                    className={`h-52 w-52 rounded-lg border border-slate-200 bg-white p-1.5 object-contain ${isExpired ? 'opacity-30 grayscale' : ''}`}
                  />
                  <span className="mt-2 text-center text-[11px] text-slate-500">Hỗ trợ mọi app ngân hàng &amp; ví có VietQR</span>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Ngân hàng</span>
                    <span className="font-bold text-[var(--abc-ink)]">{order.bank}</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Số tài khoản</span>
                    <span className="flex items-center gap-2 font-mono font-bold text-[var(--abc-ink)]">
                      {order.account}
                      <button type="button" onClick={() => copyText('acc', order.account)} className="cursor-pointer font-sans text-xs font-semibold text-blue-700 hover:underline">
                        {copied === 'acc' ? 'Đã chép' : 'Sao chép'}
                      </button>
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Chủ tài khoản</span>
                    <span className="text-right font-semibold text-[var(--abc-ink)]">{order.accountName}</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Số tiền cần chuyển</span>
                    <span className="text-base font-bold text-blue-700">{vnd(order.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
                    <div>
                      <div className="text-[11px] text-slate-500">Nội dung chuyển khoản (giữ nguyên để tự xác nhận)</div>
                      <div className="font-mono text-base font-bold tracking-wider text-[var(--abc-ink)]">{order.orderCode}</div>
                    </div>
                    <button type="button" onClick={() => copyText('code', order.orderCode)} className="cursor-pointer rounded-md border border-blue-300 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                      {copied === 'code' ? 'Đã chép' : 'Sao chép'}
                    </button>
                  </div>
                </div>
              </div>

              {health?.allowSimulate && order.status === 'PENDING' && (
                <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                    Mô phỏng chuyển khoản thành công (chế độ DEV / Demo)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={simBusy} onClick={() => handleSimulate('exact')} className="cursor-pointer rounded-md bg-[var(--abc-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--abc-brand-hover)] disabled:opacity-50">
                      Giả lập chuyển đủ ({vnd(order.amount)})
                    </button>
                    <button type="button" disabled={simBusy} onClick={() => handleSimulate('underpaid')} className="cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                      Chuyển 50%
                    </button>
                    <button type="button" disabled={simBusy} onClick={() => handleSimulate('overpaid')} className="cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                      Chuyển dư +200.000đ
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button type="button" onClick={handleClose} className={`cursor-pointer rounded-lg px-5 py-2 text-sm font-bold ${isSuccess ? 'bg-[var(--abc-brand)] text-white hover:bg-[var(--abc-brand-hover)]' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}>
            {isSuccess ? 'Hoàn tất & xem công nợ' : 'Đóng'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ParentPortal({ backHref = '#/login', backLabel = 'Đăng nhập nội bộ' }) {
  const [role, setRole] = useState('parent'); // 'parent' | 'student'
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [tab, setTab] = useState('timetable'); // 'timetable' | 'attendance' | 'reminders' | 'tuition'
  const [ttFilter, setTtFilter] = useState('upcoming'); // 'upcoming' | 'all' | 'past'
  const [payAmounts, setPayAmounts] = useState({});
  const [activePay, setActivePay] = useState(null);
  const [aiCoach, setAiCoach] = useState(null);
  const [aiCoachLoading, setAiCoachLoading] = useState(false);
  const [aiCoachErr, setAiCoachErr] = useState('');
  const panel = useRef(null);

  const openPanel = (id) => {
    setTab(id);
    requestAnimationFrame(() => panel.current?.focus());
  };

  const loadAiCoach = useCallback(async (portalData) => {
    if (!portalData?.student?.id) return;
    setAiCoachLoading(true);
    setAiCoachErr('');
    try {
      const data = await aiProgressCoach({ portalData });
      setAiCoach(data);
    } catch (x) {
      setAiCoachErr(x.message || 'Không tải được phân tích AI.');
    } finally {
      setAiCoachLoading(false);
    }
  }, []);

  const doLogin = useCallback(async (rVal, cVal, pVal, opts = {}) => {
    if (!opts.silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const data = await lookupParentPortal({ role: rVal, code: cVal, phone: pVal });
      setResult((prev) => {
        if (!prev || prev.student?.id !== data.student?.id || prev.updatedAt !== data.updatedAt) {
          setAiCoach(null);
          setAiCoachErr('');
        }
        return data;
      });
      if (!opts.silent) {
        const defaults = {};
        for (const e of data.enrollments || []) {
          if (e.due > 0) defaults[e.id] = String(e.due);
        }
        setPayAmounts(defaults);
      }
      try {
        sessionStorage.setItem(PORTAL_SESSION_KEY, JSON.stringify({ role: rVal, code: cVal, phone: pVal }));
      } catch { /* bỏ qua */ }
      if (opts.chooseDefaultTab) {
        if (rVal === 'student') setTab('timetable');
        else if ((data.reminders || []).length > 0) setTab('reminders');
        else if ((data.totalDue || 0) > 0) setTab('tuition');
        else setTab('attendance');
      }
    } catch (x) {
      if (!opts.silent) {
        setErr(x.message);
        if (!opts.keepResultOnError) setResult(null);
      }
    } finally {
      if (!opts.silent) setLoading(false);
    }
  }, []);

  // Tự khôi phục phiên đăng nhập Phụ huynh / Học sinh khi F5
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PORTAL_SESSION_KEY) || 'null');
      if (saved?.code && saved?.phone) {
        setRole(saved.role === 'student' ? 'student' : 'parent');
        setCode(saved.code);
        setPhone(saved.phone);
        doLogin(saved.role || 'parent', saved.code, saved.phone, { chooseDefaultTab: true });
      }
    } catch { /* bỏ qua */ }
  }, [doLogin]);

  const handleSubmit = (ev) => {
    ev.preventDefault();
    doLogin(role, code, phone, { chooseDefaultTab: true });
  };

  const quickLogin = (item) => {
    setRole(item.role);
    setCode(item.code);
    setPhone(item.phone);
    doLogin(item.role, item.code, item.phone, { chooseDefaultTab: true });
  };

  const logout = () => {
    try { sessionStorage.removeItem(PORTAL_SESSION_KEY); } catch { /* bỏ qua */ }
    setResult(null);
    setActivePay(null);
    setAiCoach(null);
    setAiCoachErr('');
    setErr('');
  };

  useEffect(() => {
    if (tab === 'attendance' && result?.student?.id && !aiCoach && !aiCoachLoading && !aiCoachErr) {
      loadAiCoach(result);
    }
  }, [tab, result, aiCoach, aiCoachLoading, aiCoachErr, loadAiCoach]);

  // Tự đồng bộ nền khi quay lại tab hoặc định kỳ 10 giây (cập nhật ngay khi Kế toán/Ghi danh vừa nhắc hoặc Giáo viên điểm danh)
  useEffect(() => {
    if (!result?.student?.id || activePay) return undefined;
    const silentRefresh = () => {
      if (document.hidden) return;
      doLogin(result.actorRole, code, phone, { silent: true, keepResultOnError: true });
    };
    const timer = setInterval(silentRefresh, 10000);
    window.addEventListener('focus', silentRefresh);
    document.addEventListener('visibilitychange', silentRefresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', silentRefresh);
      document.removeEventListener('visibilitychange', silentRefresh);
    };
  }, [result?.student?.id, result?.actorRole, code, phone, activePay, doLogin]);

  const upcomingCount = useMemo(
    () => (result?.timetable || []).filter((s) => s.isUpcoming).length,
    [result]
  );

  const visibleTimetable = useMemo(() => {
    const list = result?.timetable || [];
    if (ttFilter === 'upcoming') return list.filter((s) => s.isUpcoming);
    if (ttFilter === 'past') return list.filter((s) => !s.isUpcoming).reverse();
    return list;
  }, [result, ttFilter]);

  const attSummary = result?.attendance?.summary || { total: 0, present: 0, late: 0, excused: 0, absent: 0, makeupAttended: 0, ratePct: null, avgHw: null };
  const attRows = result?.attendance?.rows || [];
  const reminders = result?.reminders || [];

  return (
    <div className="abc-public abc-route abc-portal">
      <header className="abc-header">
        <div className="abc-wrap abc-header-row">
          <a href={backHref} className="abc-lockup"><span className="abc-logo shrink-0" aria-hidden="true">A</span>{SITE.name}</a>
          <div className="abc-portal-header-actions">
            <a href={backHref} className="abc-navlink">
              <Icon name="arrow-left" /> {backLabel}
            </a>
            {result && (
              <button type="button" onClick={logout} className="abc-secondary" aria-label="Đăng xuất">
                <Icon name="arrow-right-from-bracket" /><span className="abc-logout-label">Đăng xuất</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="abc-wrap abc-portal-main">
        {!result ? (
          <section className="abc-portal-login">
            <div className="abc-portal-intro">
              <span className="abc-finder-icon" aria-hidden="true"><Icon name="user-graduate" size={24} /></span>
              <h1 className="abc-heading">Cổng học viên và phụ huynh</h1>
              <p>Xem lịch học, điểm danh, thông báo và học phí.</p>
            </div>

            <div className="abc-card p-5 sm:p-8">
              <h2 className="text-2xl font-extrabold tracking-tight">Đăng nhập</h2>
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <fieldset>
                  <legend className="mb-2 text-sm font-bold text-slate-700">Bạn là</legend>
                  <div className="grid grid-cols-2 gap-2 sm:gap-3">
                    {[['parent', 'Phụ huynh', 'users'], ['student', 'Học sinh', 'user-graduate']].map(([value, label, icon]) => (
                      <label className="abc-choice abc-choice-inline" key={value}>
                        <input type="radio" name="portal-role" value={value} checked={role === value} onChange={() => setRole(value)} />
                        <Icon name={icon} />{label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-bold text-slate-700">Mã học viên</span>
                  <input
                    required
                    value={code}
                    onChange={(ev) => setCode(ev.target.value)}
                    placeholder="VD: HV0002"
                    className="abc-field"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-sm font-bold text-slate-700">
                    {role === 'parent' ? 'Số điện thoại phụ huynh hoặc học viên' : 'Số điện thoại đã đăng ký'}
                  </span>
                  <input
                    required
                    value={phone}
                    onChange={(ev) => setPhone(ev.target.value)}
                    autoComplete="tel"
                    inputMode="tel"
                    placeholder="Nhập số điện thoại hoặc 4 số cuối"
                    className="abc-field"
                  />
                </label>

                {err && (
                  <p role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                    <Icon name="triangle-exclamation" /> {err}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="abc-primary w-full"
                >
                  {loading ? 'Đang đăng nhập…' : 'Đăng nhập'}
                </button>
              </form>

              {/* Đăng nhập nhanh dữ liệu mẫu */}
              <details className="mt-5 border-t border-slate-200 pt-3">
                <summary className="cursor-pointer py-2 text-sm font-bold text-slate-600">Dùng tài khoản mẫu</summary>
                <div className="mt-2 space-y-2">
                  {DEMO_ACCOUNTS.map((item) => (
                    <button
                      key={`${item.role}_${item.code}`}
                      type="button"
                      disabled={loading}
                      onClick={() => quickLogin(item)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                    >
                      <span>{item.label}</span>
                      <span className="shrink-0 text-xs font-bold text-blue-700">{item.code}</span>
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </section>
        ) : (
          <>
            <div className="abc-portal-title-row">
              <div className="abc-portal-student">
                <p className="abc-portal-context">Cổng học viên</p>
                <h1 className="abc-heading">{result.student.name}</h1>
              </div>
              <div className="abc-portal-identity">
                <span className="abc-student-code">{result.student.code}</span>
                {result.student.level && <span>Trình độ {result.student.level}</span>}
                {result.student.status && <span>{result.student.status}</span>}
                {result.actorRole === 'parent' && result.actorName !== result.student.name && (
                  <span>Phụ huynh {result.actorName}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => doLogin(result.actorRole, code, phone, { keepResultOnError: true })}
                disabled={loading}
                className="abc-secondary"
              >
                <Icon name="arrows-rotate" /> {loading ? 'Đang cập nhật…' : 'Làm mới'}
              </button>
            </div>

            {err && <p className="abc-portal-error" role="alert">{err}</p>}

            <div className="abc-portal-summary" role="group" aria-label="Tổng quan">
              <button type="button" onClick={() => openPanel('timetable')} className="abc-portal-stat">
                <span className="abc-status-icon"><Icon name="calendar-days" size={20} /></span>
                <span><span className="abc-stat-label">Buổi học sắp tới</span><strong>{upcomingCount} buổi</strong></span>
              </button>
              <button type="button" onClick={() => openPanel('attendance')} className="abc-portal-stat">
                <span className="abc-status-icon"><Icon name="clipboard-check" size={20} /></span>
                <span><span className="abc-stat-label">Chuyên cần</span><strong>{attSummary.ratePct !== null ? `${attSummary.ratePct}%` : 'Chưa có'}</strong></span>
              </button>
              <button type="button" onClick={() => openPanel('tuition')} className="abc-portal-stat">
                <span className="abc-status-icon" data-tone={result.totalDue > 0 ? 'warning' : 'success'}><Icon name="credit-card" size={20} /></span>
                <span><span className="abc-stat-label">Học phí còn lại</span><strong>{vnd(result.totalDue)}</strong></span>
              </button>
            </div>

            <div className="abc-portal-workspace">
              <nav className="abc-portal-nav" aria-label="Cổng học viên">
                {PORTAL_SECTIONS.map(([id, icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={tab === id ? 'true' : undefined}
                    aria-controls="abc-portal-panel"
                    onClick={() => setTab(id)}
                  >
                    <Icon name={icon} size={18} />
                    <span>{label}</span>
                    {id === 'reminders' && reminders.length > 0 && <span className="abc-notice-count">{reminders.length}</span>}
                  </button>
                ))}
              </nav>
              <div className="abc-portal-content" id="abc-portal-panel" role="region" tabIndex={-1} ref={panel} aria-label={PORTAL_SECTIONS.find(([id]) => id === tab)?.[2]}>

                {/* TAB 1: THỜI KHÓA BIỂU */}
                {tab === 'timetable' && (
                  <section className="abc-card abc-portal-panel">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <h2 className="abc-panel-title">Lịch học</h2>
                      <div className="flex gap-1.5">
                        {[['upcoming', 'Sắp tới'], ['past', 'Đã học'], ['all', 'Tất cả']].map(([k, lbl]) => (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={ttFilter === k}
                            onClick={() => setTtFilter(k)}
                            className="abc-filter-button"
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    {visibleTimetable.length === 0 ? (
                      <p className="py-6 text-center text-sm text-slate-500">Không có buổi học nào trong mục này.</p>
                    ) : (
                      <div className="abc-table-scroll">
                        <table className="abc-schedule-table w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                              <th className="px-3 py-2.5">Ngày học</th>
                              <th className="px-3 py-2.5">Khung giờ</th>
                              <th className="px-3 py-2.5">Lớp &amp; Khóa học</th>
                              <th className="px-3 py-2.5">Phòng &amp; Cơ sở</th>
                              <th className="px-3 py-2.5">Giáo viên</th>
                              <th className="px-3 py-2.5">Trạng thái</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleTimetable.map((s) => (
                              <tr key={s.id} className={`border-b border-slate-100 ${s.isToday ? 'bg-blue-50/60' : ''}`}>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <b className="text-[var(--abc-ink)]">{dmy(s.date)}</b>
                                  <div className="text-xs text-slate-500">
                                    {s.weekday} {s.isToday && <span className="ml-1 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">Hôm nay</span>}
                                  </div>
                                </td>
                                <td className="px-3 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">{s.start} – {s.end}</td>
                                <td className="px-3 py-3">
                                  <div className="font-bold text-[var(--abc-ink)]">
                                    {s.classCode} · Buổi {s.no}
                                    {s.isMakeup && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">Học bù</span>}
                                  </div>
                                  <div className="text-xs text-slate-500">{s.courseName}</div>
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-700">
                                  <b>{s.roomName || '—'}</b>
                                  <div className="text-slate-500">{s.branchName}</div>
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-700">
                                  <b>{s.teacherName || '—'}</b>
                                  {s.assistantName && <div className="text-slate-500">TG: {s.assistantName}</div>}
                                </td>
                                <td className="px-3 py-3">
                                  {s.attendanceStatus ? (
                                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold ${ATT_BADGE[s.attendanceStatus] || 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                                      {s.attendanceStatus}
                                    </span>
                                  ) : s.isUpcoming ? (
                                    <span className="inline-block rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">Sắp diễn ra</span>
                                  ) : (
                                    <span className="text-xs text-slate-400">Đã qua</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                )}

                {/* TAB 2: ĐIỂM DANH & HỌC TẬP (PHỤ HUYNH KIỂM TRA HỌC SINH ĐI HỌC KHÔNG) */}
                {tab === 'attendance' && (
                  <div className="space-y-6">
                    <section className="abc-card abc-portal-panel">
                      <h2 className="abc-panel-title">Điểm danh</h2>

                      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-center">
                          <div className="text-xs font-semibold text-emerald-800">Có mặt</div>
                          <div className="mt-0.5 text-xl font-extrabold text-emerald-700">{attSummary.present}</div>
                        </div>
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-center">
                          <div className="text-xs font-semibold text-amber-800">Đi muộn</div>
                          <div className="mt-0.5 text-xl font-extrabold text-amber-700">{attSummary.late}</div>
                        </div>
                        <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-center">
                          <div className="text-xs font-semibold text-sky-800">Nghỉ có phép</div>
                          <div className="mt-0.5 text-xl font-extrabold text-sky-700">{attSummary.excused}</div>
                        </div>
                        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-center">
                          <div className="text-xs font-semibold text-rose-800">Vắng không phép</div>
                          <div className="mt-0.5 text-xl font-extrabold text-rose-700">{attSummary.absent}</div>
                        </div>
                        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-center">
                          <div className="text-xs font-semibold text-blue-800">TB Bài tập về nhà</div>
                          <div className="mt-0.5 text-xl font-extrabold text-blue-700">{attSummary.avgHw !== null ? `${attSummary.avgHw}/10` : '—'}</div>
                        </div>
                      </div>

                      {attRows.length === 0 ? (
                        <p className="mt-6 text-center text-sm text-slate-500">Chưa có buổi học nào được giáo viên điểm danh.</p>
                      ) : (
                        <div className="abc-table-scroll mt-5">
                          <table className="abc-schedule-table w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                                <th className="px-3 py-2.5">Ngày học</th>
                                <th className="px-3 py-2.5">Lớp · Buổi</th>
                                <th className="px-3 py-2.5">Trạng thái đi học</th>
                                <th className="px-3 py-2.5">Điểm BTVN</th>
                                <th className="px-3 py-2.5">Ghi chú / Lý do nghỉ</th>
                              </tr>
                            </thead>
                            <tbody>
                              {attRows.map((a) => (
                                <tr key={a.id} className="border-b border-slate-100">
                                  <td className="px-3 py-2.5 whitespace-nowrap">
                                    <b>{dmy(a.date)}</b>
                                    {a.start && <span className="ml-1.5 text-xs text-slate-500">{a.start}</span>}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="font-bold text-[var(--abc-ink)]">{a.classCode}</span>
                                    {a.sessionNo > 0 && <span className="text-xs text-slate-500"> · Buổi {a.sessionNo}</span>}
                                    {a.makeupReq && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">Học bù</span>}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold ${ATT_BADGE[a.status] || 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                                      {a.status || '—'}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 font-bold text-blue-700">
                                    {a.hw !== null && a.hw !== undefined && a.hw !== '' ? `${a.hw} / 10` : '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-xs text-slate-600">{a.absenceReason || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>

                    {/* Bảng điểm & nhận xét giáo viên */}
                    <section className="abc-card abc-portal-panel">
                      <h2 className="abc-panel-title mb-3">Kết quả học tập</h2>
                      <div className="space-y-3">
                        {result.enrollments.map((en) => {
                          const rm = readRemark(en.remark);
                          const sc = en.scores && typeof en.scores === 'object' ? en.scores : null;
                          const entryChips = renderSkillChips(sc?.entrySkills);
                          const finalChips = renderSkillChips(sc?.finalSkills);
                          const hasAnyScore = sc && (sc.entry != null || sc.final != null || entryChips || finalChips);
                          return (
                            <div key={en.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-bold text-[var(--abc-ink)]">{en.courseName} ({en.classCode})</div>
                                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_BADGE[en.status] || 'border-slate-200 bg-white text-slate-700'}`}>{en.status}</span>
                              </div>
                              {hasAnyScore ? (
                                <div className="mt-2.5 space-y-2 text-xs text-slate-700">
                                  {(sc.entry != null || entryChips) && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-slate-600">Đầu vào:</span>
                                      {sc.entry != null && <b className="text-[var(--abc-ink)]">{sc.entry}/{en.examMax}</b>}
                                      {entryChips}
                                    </div>
                                  )}
                                  {(sc.final != null || finalChips) && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-slate-600">Cuối kỳ:</span>
                                      {sc.final != null && <b className="text-blue-700">{sc.final}/{en.examMax}</b>}
                                      {finalChips}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <p className="mt-1.5 text-xs text-slate-500">Chưa có điểm bài thi cho lớp này.</p>
                              )}
                              {rm && (
                                <div className="mt-2.5 rounded-md border border-blue-100 bg-white px-3 py-2 text-xs text-slate-700">
                                  <p><b>Nhận xét giáo viên:</b> {rm.text}</p>
                                  {(rm.by || rm.at) && (
                                    <p className="mt-1 text-[11px] text-slate-500">
                                      {[rm.by ? `GV ${rm.by}` : '', rm.at ? dmy(rm.at) : ''].filter(Boolean).join(' · ')}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                    {/* KHỐI AI THEO DÕI TIẾN ĐỘ, ĐIỀU CHỈNH LỘ TRÌNH & CẢNH BÁO NGUY CƠ */}
                    <section className="abc-card abc-portal-panel">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="abc-panel-title flex items-center gap-2">
                            <Icon name="wand-magic-sparkles" weight="fill" className="text-blue-600" />
                            Phân tích tiến độ bằng AI
                          </h2>
                        </div>
                        <button
                          type="button"
                          disabled={aiCoachLoading}
                          onClick={() => loadAiCoach(result)}
                          className="abc-secondary"
                        >
                          <Icon name="arrows-rotate" /> {aiCoachLoading ? 'Đang phân tích…' : aiCoach ? 'Phân tích lại' : 'Phân tích'}
                        </button>
                      </div>

                      {aiCoachErr && (
                        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">{aiCoachErr}</p>
                      )}

                      {aiCoach && (
                        <div className="mt-4 space-y-4">
                          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm font-bold ${aiCoach.riskLevel === 'high' ? 'border-rose-300 bg-rose-100/70 text-rose-900' : aiCoach.riskLevel === 'warning' ? 'border-amber-300 bg-amber-100/70 text-amber-950' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                            <span className="flex items-center gap-2">
                              <Icon name={aiCoach.riskLevel === 'safe' ? 'circle-check' : 'triangle-exclamation'} />
                              {aiCoach.riskHeadline}
                            </span>
                            <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                              {aiCoach.provider === 'gemini' ? 'Google Gemini AI' : 'ABC English AI'}
                            </span>
                          </div>

                          <p className="text-sm leading-relaxed text-slate-700">{aiCoach.progressSummary}</p>

                          {aiCoach.evidence?.summary && (
                            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/90 px-3.5 py-2 text-[11.5px] text-slate-600">
                              <Icon name="circle-check" className="text-blue-600" />
                              <span><b className="text-slate-700">Căn cứ đối chiếu:</b> {aiCoach.evidence.summary}</span>
                            </div>
                          )}

                          {aiCoach.riskFactors?.length > 0 && (
                            <div className="rounded-lg border border-rose-200 bg-white px-4 py-3 text-xs">
                              <b className="text-rose-800">Yếu tố cảnh báo nguy cơ không đạt mục tiêu:</b>
                              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-slate-700">
                                {aiCoach.riskFactors.map((rf, idx) => <li key={idx}>{rf}</li>)}
                              </ul>
                            </div>
                          )}

                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="rounded-lg border border-emerald-200 bg-white p-3.5 text-xs">
                              <b className="text-emerald-800">Điểm mạnh hiện tại</b>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700">
                                {(aiCoach.skillProfile?.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
                              </ul>
                            </div>
                            <div className="rounded-lg border border-amber-200 bg-white p-3.5 text-xs">
                              <b className="text-amber-900">Điểm cần ưu tiên cải thiện</b>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700">
                                {(aiCoach.skillProfile?.weaknesses || []).map((w, i) => <li key={i}>{w}</li>)}
                              </ul>
                            </div>
                          </div>

                          {aiCoach.adjustedRoadmap?.length > 0 && (
                            <div className="rounded-lg border border-slate-200 bg-white p-4">
                              <h3 className="text-xs font-extrabold uppercase tracking-wide text-blue-700">Lộ trình điều chỉnh đề xuất</h3>
                              <div className="mt-2.5 grid gap-3 md:grid-cols-3">
                                {aiCoach.adjustedRoadmap.map((step, i) => (
                                  <div key={i} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                                    <div className="font-bold text-blue-700">{step.weekLabel}</div>
                                    <div className="mt-0.5 font-extrabold text-[var(--abc-ink)]">{step.focus}</div>
                                    <p className="mt-1 leading-relaxed text-slate-600">{step.action}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {aiCoach.parentActions?.length > 0 && (
                            <div className="rounded-lg border border-blue-100 bg-blue-50/50 px-4 py-3 text-xs text-[#0f295c]">
                              <b>Gợi ý hành động ngay:</b>
                              <ul className="mt-1 list-disc space-y-1 pl-5">
                                {aiCoach.parentActions.map((act, i) => <li key={i}>{act}</li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* TAB 3: LỜI NHẮC & THÔNG BÁO TỪ TRUNG TÂM */}
                {tab === 'reminders' && (
                  <section className="abc-card abc-portal-panel">
                    <h2 className="abc-panel-title">Thông báo</h2>

                    {reminders.length === 0 ? (
                      <div className="abc-empty-state">
                        <Icon name="bell" size={24} />
                        <p>Chưa có thông báo.</p>
                      </div>
                    ) : (
                      <ul className="abc-notice-list">
                        {reminders.map((rem) => {
                          const meta = REM_META[rem.type] || { title: 'Thông báo', icon: 'bell' };
                          const message = reminderMessage(rem.text);
                          return (
                            <li key={rem.key} className="abc-notice" data-tone={meta.tone}>
                              <span className="abc-status-icon" data-tone={meta.tone}><Icon name={meta.icon} size={20} /></span>
                              <div className="min-w-0">
                                <div className="abc-notice-header">
                                  <h3>{meta.title}</h3>
                                  {rem.sent && (
                                    <span>Đã nhắc{rem.sentBy ? ` bởi ${rem.sentBy}` : ''} qua {rem.sentChannel || 'Zalo/SMS'}{rem.sentDate && ` · ${dmy(rem.sentDate)}`}</span>
                                  )}
                                </div>
                                {rem.classCode && !message.includes(rem.classCode) && <p className="text-xs text-slate-600">{rem.classCode}</p>}
                                <p className="abc-notice-message">{message}</p>
                                {rem.type === 'fee' && result.totalDue > 0 && (
                                  <button type="button" onClick={() => openPanel('tuition')} className="abc-text-action">
                                    Xem học phí <Icon name="arrow-right" />
                                  </button>
                                )}
                                {(rem.type === 'missed' || rem.type === 'absent') && (
                                  <button type="button" onClick={() => openPanel('attendance')} className="abc-text-action">
                                    Xem điểm danh <Icon name="arrow-right" />
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                )}

                {/* TAB 4: HỌC PHÍ & NỘP VIETQR 15 PHÚT */}
                {tab === 'tuition' && (
                  <div className="space-y-6">
                    <section className="abc-card abc-portal-panel">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="abc-panel-title">Học phí theo lớp</h2>
                          <p className="text-xs text-slate-500">Số dư hiện có: <b className="text-blue-700">{vnd(result.student.balance)}</b>{result.reservations?.length ? ` · Phiếu bảo lưu: ${vnd(result.reservations.reduce((s, r) => s + r.credit, 0))}` : ''}</p>
                        </div>
                      </div>

                      {result.enrollments.length === 0 ? (
                        <p className="text-sm text-slate-500">Học viên chưa có đăng ký lớp học nào.</p>
                      ) : (
                        <div className="space-y-4">
                          {result.enrollments.map((en) => {
                            const inputVal = payAmounts[en.id] ?? String(en.due || '');
                            const parsedAmt = Math.round(Number(inputVal) || 0);
                            const canPay = en.due > 0 && parsedAmt > 0 && parsedAmt <= en.due;
                            return (
                              <div key={en.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-base font-extrabold text-[var(--abc-ink)]">{en.courseName || en.classCode}</span>
                                      <span className="rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">{en.classCode}</span>
                                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_BADGE[en.status] || 'border-slate-200 bg-white text-slate-700'}`}>
                                        {en.status}
                                      </span>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-600">
                                      {[en.branchName, en.termName, en.scheduleText].filter(Boolean).join(' · ')}
                                    </p>
                                    {en.status === 'Chờ đóng phí' && en.holdDeadline && (
                                      <p className="mt-1 text-xs font-semibold text-amber-800">
                                        Hạn giữ chỗ đến ngày {dmy(en.holdDeadline)} · Cần đóng tối thiểu {vnd(en.minToConfirm)} để xác nhận chỗ học.
                                      </p>
                                    )}
                                  </div>

                                  <div className="text-right text-sm">
                                    <div className="text-xs text-slate-500">
                                      {en.hasExitSettlement ? 'Phí buổi đã học' : 'Học phí'}: <b className="text-slate-800">{vnd(en.feeToCollect)}</b> · Đã đóng: <b className="text-emerald-700">{vnd(en.paid)}</b>
                                    </div>
                                    <div className={`mt-0.5 text-lg font-extrabold ${en.due > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                      {en.due > 0 ? `Còn phải nộp: ${vnd(en.due)}` : 'Đã đóng đủ'}
                                    </div>
                                  </div>
                                </div>

                                {en.holdExpired && (
                                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                                    Đăng ký này đã quá hạn giữ chỗ 7 ngày ({dmy(en.holdDeadline)}). Vui lòng liên hệ trung tâm để hỗ trợ đăng ký lại.
                                  </div>
                                )}

                                {!en.holdExpired && en.pendingCancel && (
                                  <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                                    Đăng ký này đang có yêu cầu hủy chờ Quản lý cơ sở phê duyệt. Tạm khóa thanh toán trực tuyến để tránh nhầm lẫn.
                                  </div>
                                )}

                                {en.due > 0 && !en.holdExpired && !en.pendingCancel && (
                                  <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-4">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs font-semibold text-slate-600">Chọn nhanh:</span>
                                      <button
                                        type="button"
                                        onClick={() => setPayAmounts((p) => ({ ...p, [en.id]: String(en.due) }))}
                                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold ${parsedAmt === en.due ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
                                      >
                                        Đóng đủ ({vnd(en.due)})
                                      </button>
                                      {en.minToConfirm > 0 && en.minToConfirm < en.due && (
                                        <button
                                          type="button"
                                          onClick={() => setPayAmounts((p) => ({ ...p, [en.id]: String(en.minToConfirm) }))}
                                          className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold ${parsedAmt === en.minToConfirm ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
                                        >
                                          Mốc xác nhận 50% ({vnd(en.minToConfirm)})
                                        </button>
                                      )}
                                      <input
                                        type="number"
                                        min={1000}
                                        max={en.due}
                                        value={inputVal}
                                        onChange={(ev) => setPayAmounts((p) => ({ ...p, [en.id]: ev.target.value }))}
                                        aria-label="Số tiền muốn nộp"
                                        className="h-8 w-36 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-[var(--abc-ink)]"
                                      />
                                    </div>

                                    <button
                                      type="button"
                                      disabled={!canPay}
                                      onClick={() => setActivePay({ enrollment: en, amount: parsedAmt })}
                                      className="abc-primary"
                                    >
                                      <Icon name="credit-card" /> Nộp học phí VietQR
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* Lịch sử thanh toán */}
                    <section className="abc-card abc-portal-panel">
                      <h2 className="abc-panel-title mb-3">Lịch sử thanh toán</h2>
                      {result.payments.length === 0 ? (
                        <p className="text-sm text-slate-500">Chưa có giao dịch thanh toán nào.</p>
                      ) : (
                        <div className="abc-table-scroll">
                          <table className="abc-schedule-table w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                                <th className="px-3 py-2.5">Số phiếu</th>
                                <th className="px-3 py-2.5">Ngày</th>
                                <th className="px-3 py-2.5">Hình thức</th>
                                <th className="px-3 py-2.5">Ghi chú</th>
                                <th className="px-3 py-2.5 text-right">Số tiền</th>
                              </tr>
                            </thead>
                            <tbody>
                              {result.payments.map((p) => (
                                <tr key={p.id} className="border-b border-slate-100">
                                  <td className="px-3 py-2.5 font-mono font-bold text-[var(--abc-ink)]">{p.no}</td>
                                  <td className="px-3 py-2.5 text-slate-600">{dmy(p.date)}</td>
                                  <td className="px-3 py-2.5 text-slate-700">{p.method}</td>
                                  <td className="px-3 py-2.5 text-xs text-slate-600">{p.note || '—'}</td>
                                  <td className="px-3 py-2.5 text-right font-bold text-emerald-700">{vnd(p.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </main>

      {activePay && result && (
        <ParentQrModal
          student={result.student}
          enrollment={activePay.enrollment}
          amount={activePay.amount}
          actorRole={result.actorRole}
          onClose={() => setActivePay(null)}
          onPaid={() => doLogin(result.actorRole, code, phone, { keepResultOnError: true })}
        />
      )}
    </div>
  );
}
