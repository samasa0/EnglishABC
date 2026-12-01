import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Seed } from './lib/seed.js';
import { R } from './lib/rules.js';
import { recordAudit } from './lib/audit.js';
import { Api } from './lib/api.js';
import { confetti } from './fx.jsx';

const SKEY = 'abc_center_user_react';
const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }) {
  // Khởi tạo khung dữ liệu rỗng trong lúc chờ tải từ SQL Server
  const [db] = useState(() => Seed.minimal());
  const [loading, setLoading] = useState(true);
  const [ver, setVer] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const [user, setUserState] = useState(() => {
    try {
      const saved = sessionStorage.getItem(SKEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null);
  const snap = useRef(JSON.stringify(db));
  const userRef = useRef(null);
  userRef.current = user;

  const toast = useCallback((msg, type) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'err' ? 7000 : 3000);
  }, []);

  const replaceDb = useCallback((d) => {
    Object.keys(db).forEach((k) => delete db[k]);
    Object.assign(db, d);
    snap.current = JSON.stringify(db);
    setVer((v) => v + 1);
  }, [db]);

  // Nạp dữ liệu từ SQL Server khi mở ứng dụng
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const serverDb = await Api.fetchDb();
        if (!active) return;

        // Nếu SQL Server chưa có đợt học/học viên (mới chỉ có dữ liệu nền), tự sinh dữ liệu demo và đồng bộ lên DB
        if (!serverDb.terms || serverDb.terms.length === 0) {
          const demo = Seed.build();
          R.migrate(demo);
          await Api.commitDb(demo);
          replaceDb(demo);
        } else {
          R.migrate(serverDb);
          R.syncAuto(serverDb);
          replaceDb(serverDb);
        }
      } catch (e) {
        if (active) toast('Không kết nối được Backend (.NET): ' + e.message, 'err');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [replaceDb, toast]);

  // Lưu thay đổi đồng bộ lên SQL Server
  const commit = useCallback((label) => {
    db.meta.rev = (db.meta.rev || 0) + 1;
    let entry = null;
    try {
      entry = recordAudit(db, JSON.parse(snap.current), userRef.current, label);
    } catch { /* bỏ qua lỗi audit */ }

    snap.current = JSON.stringify(db);
    setVer((v) => v + 1);

    Api.commitDb(db)
      .then(() => setUnsaved(false))
      .catch((e) => {
        if (entry) db.audit.pop();
        setUnsaved(true);
        toast('Lỗi lưu dữ liệu xuống SQL Server: ' + e.message, 'err');
      });

    return true;
  }, [db, toast]);

  const act = useCallback((fn, okMsg, celebrate) => {
    try {
      const r = fn();
      if (!commit((typeof r === 'string' ? r : okMsg) || 'Thao tác')) return false;
      toast(typeof r === 'string' ? r : okMsg || 'Thành công', 'ok');
      if (celebrate) confetti();
      return true;
    } catch (e) {
      toast(e.message, 'err');
      return false;
    }
  }, [commit, toast]);

  const setUser = useCallback((u) => {
    if (u) {
      const n = R.syncAuto(db);
      if (n.holds || n.reservations) commit('Tự động cập nhật giữ chỗ quá hạn / hạn bảo lưu');
    }
    setUserState(u);
    try {
      u ? sessionStorage.setItem(SKEY, JSON.stringify(u)) : sessionStorage.removeItem(SKEY);
    } catch { /* bỏ qua */ }
  }, [db, commit]);

  const reset = useCallback(async () => {
    try {
      const fresh = Seed.build();
      R.migrate(fresh);
      await Api.commitDb(fresh);
      replaceDb(fresh);
      toast('Đã khôi phục dữ liệu demo lên SQL Server', 'ok');
    } catch (e) {
      toast('Lỗi khôi phục dữ liệu: ' + e.message, 'err');
    }
  }, [replaceDb, toast]);

  const exportData = useCallback(() => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `abc-english-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, [db]);

  const importData = useCallback(async (file) => {
    try {
      const d = JSON.parse(await file.text());
      R.migrate(d);
      await Api.commitDb(d);
      replaceDb(d);
      toast('Đã nạp bản sao lưu lên SQL Server', 'ok');
    } catch (e) {
      toast(e.message || 'Không đọc được tệp sao lưu.', 'err');
    }
  }, [replaceDb, toast]);

  const value = useMemo(
    () => ({ db, ver, loading, user, setUser, commit, toast, act, reset, exportData, importData, modal, openModal: setModal, closeModal: () => setModal(null) }),
    [db, ver, loading, user, setUser, commit, toast, act, reset, exportData, importData, modal]
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        Đang tải dữ liệu từ SQL Server...
      </div>
    );
  }

  return (
    <Ctx.Provider value={value}>
      {unsaved && (
        <div className="fixed inset-x-0 top-0 z-[98] flex flex-wrap items-center justify-center gap-3 bg-red-600 px-4 py-2 text-sm font-semibold text-white">
          ⚠️ Lỗi đồng bộ với SQL Server – vui lòng kiểm tra lại Backend .NET.
        </div>
      )}
      {children}
      {modal}
      <div className="fixed right-4 bottom-4 z-[99] flex flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`max-w-sm animate-toast rounded-xl px-4 py-2.5 text-sm text-white shadow-xl ${t.type === 'err' ? 'bg-red-600' : t.type === 'ok' ? 'bg-green-600' : 'bg-slate-900'}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => {
    const f = () => setH(location.hash);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h.replace(/^#\/?/, '').split('/');
}