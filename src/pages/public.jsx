import { useEffect, useRef, useState } from 'react';
import { lockout, fmtSecs, MAX_USER } from '../lib/lockout.js';
import { useStore } from '../store.jsx';
import { R } from '../lib/rules.js';
import { ROLE } from '../lib/util.js';
import { Icon } from '../icons.jsx';

const SHORT_ROLE = { enroll: 'Ghi danh' };
const DEMO_PASSWORD = '123456';
const REMEMBERABLE_LOGIN = 'quanlycoso1';
const DEMO_LOGINS = new Map([['u3', 'ketoan'], ['u4', 'gv1'], ['u5', 'gv2']]);
const QUICK_LOGINS = ['chutrungtam', REMEMBERABLE_LOGIN, 'quanlycoso2', 'ghidanhcoso1', 'ghidanhcoso2', 'ghidanhcoso3', 'ghidanhcoso4'];
const ACCOUNT_BUTTON = 'min-w-0 cursor-pointer rounded-none border border-[#dce4f2] bg-white px-3 py-2 text-left text-xs hover:border-[#a4c0fb] hover:bg-[#f2f6ff]';

export function Login({ quickCredential }) {
  const { db, setUser } = useStore();
  const quickUsers = QUICK_LOGINS.map((username) => db.users.find((u) => u.username === username && R.isActiveAccount(db, u) && u.password)).filter(Boolean);
  const seen = new Set();
  const loginChoices = [
    ...db.users.filter((u) => !u.branchId && R.isActiveAccount(db, u) && DEMO_LOGINS.get(u.id) === u.username && u.password === DEMO_PASSWORD),
    ...quickUsers,
  ].filter((u) => !seen.has(u.id) && seen.add(u.id));
  const accountLabel = (u) => {
    const br = db.branches.find((b) => b.id === u.branchId)?.name;
    if (br) return `${SHORT_ROLE[u.role] || (u.role === 'manager' ? 'QL' : ROLE[u.role])} · ${br.replace(/^ABC\s+/i, '')}`;
    return SHORT_ROLE[u.role] || ROLE[u.role];
  };
  const usernameInput = useRef(null), passwordInput = useRef(null);
  const [err, setErr] = useState(''), [lock, setLock] = useState({ locked: false, secs: 0, user: '' }), [showPw, setShowPw] = useState(false);
  const rememberableUser = quickUsers.find((u) => u.username === REMEMBERABLE_LOGIN && u.password !== DEMO_PASSWORD);
  const recalled = (u) => {
    const saved = quickCredential.current;
    return saved && u?.username === REMEMBERABLE_LOGIN && saved.userId === u.id && saved.password === u.password ? saved.password : '';
  };

  useEffect(() => {
    if (!lock.locked) return undefined;
    const t = setInterval(() => {
      const st = lockout.status(lock.user);
      setLock((x) => ({ ...x, ...st }));
      if (!st.locked) setErr('');
    }, 1000);
    return () => clearInterval(t);
  }, [lock.locked, lock.user]);

  const submit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), name = String(fd.get('u') || '').trim().toLowerCase(), password = fd.get('p');
    const st = lockout.status(name);
    if (st.locked) { setLock({ ...st, user: name }); return setErr(`Đăng nhập tạm khóa do nhập sai nhiều lần. Thử lại sau ${fmtSecs(st.secs)}.`); }
    const u = db.users.find((x) => !x.pendingSetup && x.password && x.username === name && x.password === password);
    if (!u) {
      const r = lockout.fail(name);
      if (r.locked) { setLock({ ...r, user: name }); return setErr(`Nhập sai quá ${MAX_USER} lần. Đăng nhập tạm khóa ${fmtSecs(r.secs)}.`); }
      return setErr(`Sai tên đăng nhập hoặc mật khẩu.${r.left <= 2 ? ` Còn ${r.left} lần thử trước khi bị khóa tạm.` : ''}`);
    }
    if (!R.isActiveAccount(db, u)) {
      return setErr(u.role === 'teacher' ? 'Tài khoản giáo viên hiện đang ở trạng thái Nghỉ và không thể đăng nhập.' : 'Tài khoản chưa được gắn với cơ sở hợp lệ.');
    }
    if (u.username === REMEMBERABLE_LOGIN) {
      quickCredential.current = password !== DEMO_PASSWORD && fd.has('rememberQuick') ? { userId: u.id, password } : null;
    }
    lockout.ok(name); setUser(u);
    location.hash = '#/app/dashboard';
  };

  const fill = (u) => {
    const password = u.password === DEMO_PASSWORD ? DEMO_PASSWORD : recalled(u);
    usernameInput.current.value = u.username;
    passwordInput.current.value = password;
    setShowPw(false);
    const st = lockout.status(u.username); setLock({ ...st, user: u.username }); setErr('');
    if (!password) passwordInput.current.focus();
  };

  return (
    <main className="fintora-bg flex min-h-dvh items-center justify-center px-4 py-10 sm:px-6">
      <div className="fintora-grid" aria-hidden="true" />

      <section aria-labelledby="login-title" className="relative z-10 w-full max-w-[430px] rounded-none border border-[#dfe8f8] bg-white px-7 py-10 shadow-[0_20px_50px_-24px_rgba(19,35,71,0.16),0_4px_14px_-6px_rgba(19,35,71,0.05)] sm:px-10 sm:py-11">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex items-center justify-center gap-2.5">
            <span aria-hidden="true" className="abc-logo">A</span>
            <span className="text-base font-extrabold tracking-tight text-[#132347]">ABC English</span>
          </div>
          <h1 id="login-title" className="text-[1.6rem] font-bold tracking-tight text-[#132347]">Đăng nhập</h1>
          <p className="mt-1 text-[13.5px] text-[#7c8ba8]">
            Quản lý lớp học, lịch dạy và học phí trung tâm.
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-[#132347]">Tên đăng nhập</span>
            <input
              required
              ref={usernameInput}
              name="u"
              autoComplete="username"
              autoFocus
              placeholder="Nhập tên đăng nhập"
              onChange={(e) => { const n = e.target.value.trim().toLowerCase(), st = lockout.status(n); setLock({ ...st, user: n }); if (!st.locked) setErr(''); }}
              className="h-11 w-full rounded-none border border-[#dce4f2] bg-white px-3.5 text-sm text-[#132347] placeholder:text-[#9ca9c2] focus:border-[#7ea4f5] focus:ring-3 focus:ring-[#e6efff] focus:outline-none"
            />
          </label>

          {rememberableUser && lock.user === REMEMBERABLE_LOGIN && (
            <label className="flex items-start gap-2 text-xs text-[#4e5f80]">
              <input type="checkbox" name="rememberQuick" defaultChecked={Boolean(recalled(rememberableUser))} className="mt-0.5" />
              <span>Nhớ mật khẩu để chọn nhanh đến khi tải lại hoặc đóng tab.</span>
            </label>
          )}

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-[#132347]">Mật khẩu</span>
            <div className="relative">
              <input
                required
                ref={passwordInput}
                name="p"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Nhập mật khẩu"
                className="h-11 w-full rounded-none border border-[#dce4f2] bg-white pl-3.5 pr-10 text-sm text-[#132347] placeholder:text-[#9ca9c2] focus:border-[#7ea4f5] focus:ring-3 focus:ring-[#e6efff] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-none text-[#8594b2] hover:bg-[#f2f6ff] hover:text-[#132347]"
              >
                <Icon name={showPw ? 'eye-slash' : 'eye'} size="1.1em" />
              </button>
            </div>
          </label>

          {(err || lock.locked) && (
            <p role="alert" className="rounded-none border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {lock.locked ? `Đăng nhập tạm khóa do nhập sai nhiều lần. Thử lại sau ${fmtSecs(lock.secs)}.` : err}
            </p>
          )}

          <button
            type="submit"
            disabled={lock.locked}
            className="fintora-btn mt-1 flex h-11 w-full cursor-pointer items-center justify-center rounded-none text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-55"
          >
            Đăng nhập
          </button>
        </form>

        {loginChoices.length > 0 && <div className="mt-6 border-t border-[#ebf0f9] pt-5">
          <details className="group">
            <summary className="flex h-10 cursor-pointer list-none items-center justify-between rounded-none border border-[#dce4f2] bg-white px-3.5 text-[13px] font-semibold text-[#132347] hover:bg-[#f5f8ff] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <Icon name="users-gear" size="1.1em" className="text-[#3e63c9]" />
                Chọn nhanh tài khoản demo
              </span>
            </summary>
            <div className="mt-3">
              {loginChoices.some((u) => u.password === DEMO_PASSWORD) && (
                <p className="mb-2 text-[11px] text-[#6b7c9c]">Mật khẩu {DEMO_PASSWORD} chỉ áp dụng cho tài khoản mẫu.</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {loginChoices.map((u) => (
                  <button
                    type="button"
                    key={u.id}
                    onClick={() => fill(u)}
                    title={`${u.username} · ${ROLE[u.role]}`}
                    className={ACCOUNT_BUTTON}
                  >
                    <span className="min-w-0 truncate">
                      <b className="block truncate text-[#132347]">{u.username}</b>
                      <span className="block truncate text-[11px] text-[#7c8ba8]">{accountLabel(u)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </details>
        </div>}

        <p className="mt-6 text-center text-xs text-[#8d9cb8]">
          ABC English Center
        </p>
      </section>
    </main>
  );
}
