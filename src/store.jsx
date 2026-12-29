import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Seed } from './lib/seed.js';
import { R } from './lib/rules.js';
import { AUDIT_RETENTION, normalizeAudit, recordAudit, recoverLegacyAudit, retentionCutoff, retentionDays } from './lib/audit.js';
import { archiveAudit, discardAuditRestore, finishAuditRestore, readAuditArchive, stageAuditRestore } from './lib/audit-archive.js';
import { branchOfUser, isOwner } from './lib/access.js';
import { branchView, mergeBranchView } from './lib/branch-db.js';
import { hasDbTables, validateBackup } from './lib/backup-data.js';
import { buildPortalSnapshotFromDb } from './lib/portal-snapshot.js';
import { getUnsettledQrOrders, markQrOrderSettled, syncParentPortal } from './lib/qr-payment.js';
import { confetti } from './fx.jsx';
import * as Backup from './lib/backup.js';

const KEY = 'abc_center_db_react_v1', SKEY = 'abc_center_user_react', BKEY = 'abc_center_last_backup_react', BACKUP_DAYS = 7;
const Ctx = createContext(null);

async function backupPayload(json, capturedAt = new Date().toISOString()) {
  const data = JSON.parse(json);
  const cutoff = retentionCutoff(retentionDays(data.meta.auditRetentionDays));
  const pending = recoverLegacyAudit(data.audit || [], data).map(normalizeAudit).filter((entry) => entry && (!cutoff || entry.at >= cutoff));
  try {
    await finishAuditRestore(data.meta.auditRestoreId, cutoff);
    const archive = await readAuditArchive(cutoff);
    data.auditArchive = [...new Map([...pending, ...archive.filter((entry) => entry.at <= capturedAt)].map((entry) => [entry.id, entry])).values()];
    data.audit = [];
  } catch {
    data.audit = pending;
    data.auditIncomplete = true;
  }
  delete data.meta.auditRestoreId;
  return JSON.stringify(data);
}

function backupAuditEntries(data) {
  if (data.auditArchive === undefined) return [];
  if (!Array.isArray(data.auditArchive)) throw new Error('Kho nhật ký trong bản sao lưu không hợp lệ.');
  return data.auditArchive.map((entry) => {
    if (!entry || typeof entry.id !== 'string' || typeof entry.action !== 'string' || !Array.isArray(entry.details)
      || !entry.details.every((item) => item && typeof item.label === 'string'
        && (!item.fields || Object.values(item.fields).every((pair) => Array.isArray(pair) && pair.length === 2
          && pair.every((value) => value === null || typeof value === 'string'))))) {
      throw new Error('Một mục trong kho nhật ký sao lưu không hợp lệ.');
    }
    const row = normalizeAudit(entry);
    if (!row || !row.types.every((type) => typeof type === 'string')) throw new Error('Thông tin mục nhật ký không hợp lệ.');
    return row;
  });
}
export const useStore = () => useContext(Ctx);

const readRaw = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const storedRev = () => { try { const s = localStorage.getItem(KEY); return s === null ? 0 : JSON.parse(s).meta?.rev ?? 0; } catch { return null; } };
const write = (db) => { try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch { return false; } };

/* Nạp dữ liệu: không bao giờ làm trắng trang và không tự xóa dữ liệu người dùng */
function loadDb() {
  let notice = null;
  let raw;
  try { raw = localStorage.getItem(KEY); }
  catch { return { error: 'Không đọc được bộ nhớ trình duyệt. Hãy kiểm tra quyền lưu trữ của trang rồi tải lại.' }; }
  if (raw !== null) {
    let d = null; try { d = JSON.parse(raw); } catch { /* dữ liệu hỏng */ }
    if (hasDbTables(d)) {
      R.migrate(d);
      const rolesChanged = R.migrateAccountRoles(d);
      const branchManagersPrepared = R.prepareDefaultBranchManagers(d);
      const branchEnrollPrepared = R.prepareDefaultBranchEnroll(d);
      if (rolesChanged || branchManagersPrepared || branchEnrollPrepared) {
        const rev = d.meta.rev || 0;
        d.meta.rev = rev + 1;
        if (readRaw() !== raw || !write(d)) {
          d.meta.rev = rev;
          if (branchManagersPrepared) delete d.meta.branchManagersPrepared;
          if (branchEnrollPrepared) delete d.meta.branchEnrollPrepared;
        }
      }
      return { db: d, notice };
    }
    const archive = KEY + '_corrupt_' + Date.now();
    try { localStorage.setItem(archive, raw); }
    catch { return { error: 'Dữ liệu hiện tại gặp lỗi và trình duyệt không ghi được bản lưu riêng. Bản gốc vẫn được giữ. Hãy liên hệ Chủ trung tâm để khôi phục.' }; }
    notice = 'Dữ liệu đã lưu không hợp lệ. Bản gốc đã được lưu riêng và hệ thống nạp lại dữ liệu demo.';
  }
  let d;
  try { d = Seed.build(); } catch (e) {
    console.error('Seed.build lỗi', e); d = Seed.minimal();
    notice = (notice ? notice + ' ' : '') + 'Không tạo được dữ liệu demo đầy đủ nên đã nạp dữ liệu nền (chưa có lớp).';
  }
  R.migrate(d); R.prepareDefaultBranchManagers(d); R.prepareDefaultBranchEnroll(d); d.meta.rev = 0;
  if (raw !== null && readRaw() !== raw) return { error: 'Dữ liệu đã thay đổi trong lúc tạo bản lưu riêng. Hãy tải lại trang.' };
  if (!write(d) && raw !== null) return { error: 'Bản gốc đã được lưu riêng. Trình duyệt không ghi được dữ liệu demo. Hãy kiểm tra dung lượng rồi tải lại trang.' };
  return { db: d, notice };
}

export function StoreProvider({ children }) {
  const [boot] = useState(loadDb);
  if (boot.error) return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fe] p-6">
      <div role="alert" className="max-w-lg rounded-none border border-[#e2eaf6] bg-white p-8 shadow-soft">
        <h1 className="text-xl font-bold text-rose-700">Chưa thể mở dữ liệu</h1>
        <p className="mt-3 text-sm text-[#4e5f80]">{boot.error}</p>
        <button type="button" onClick={() => location.reload()} className="mt-5 rounded-none border border-[#2b4cb0] bg-[#2b4cb0] px-4 py-2 text-sm font-semibold text-white">Tải lại trang</button>
      </div>
    </main>
  );
  return <LoadedStore boot={boot}>{children}</LoadedStore>;
}

function LoadedStore({ boot, children }) {
  const db = boot.db; // lớp rules sửa db rồi commit() để lưu và vẽ lại
  const [ver, setVer] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const [auditUnavailable, setAuditUnavailable] = useState(false);
  const archiveState = useRef({ busy: false, copied: new Set() });
  const [user, setUserState] = useState(() => { try { return db.users.find((u) => R.isActiveAccount(db, u) && u.id === sessionStorage.getItem(SKEY)) || null; } catch { return null; } });
  const branchId = branchOfUser(user);
  const visibleDb = useMemo(() => branchId ? branchView(db, user) : db, [db, user, branchId, ver]);
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null);
  // Nhắc sao lưu: dữ liệu chỉ nằm trong trình duyệt này, xóa dữ liệu duyệt web là mất. Tính số ngày kể từ lần sao lưu gần nhất (hoặc lần dùng đầu tiên).
  const [backupAge, setBackupAge] = useState(() => {
    try { const t = Number(localStorage.getItem(BKEY)); if (!t) { localStorage.setItem(BKEY, String(Date.now())); return 0; } return Math.floor((Date.now() - t) / 864e5); } catch { return 0; }
  });
  const [remindHidden, setRemindHidden] = useState(false);
  const [bk, setBk] = useState({ state: 'none', name: '', snapAt: 0, folderAt: 0, error: '' });
  const refreshBk = useCallback(async () => { const f = await Backup.folder.state().catch(() => ({ state: 'none', name: '' })), m = Backup.status(); setBk({ state: f.state, name: f.name, snapAt: m.snapAt, folderAt: m.folderAt, error: m.lastError, warning: m.lastWarning }); return f; }, []);
  const runAuto = useCallback(async (json, force) => {
    const capturedAt = new Date().toISOString();
    const r = await Backup.auto(() => backupPayload(json, capturedAt), { force });
    if (r?.folder && !r.partial) { try { localStorage.setItem(BKEY, String(Date.now())); } catch { /* bỏ qua */ } setBackupAge(0); }
    await refreshBk(); return r;
  }, [refreshBk]);
  useEffect(() => { refreshBk(); }, [refreshBk]);
  useEffect(() => { try { navigator.storage?.persist?.(); } catch { /* xin trình duyệt không tự dọn dữ liệu; bỏ qua nếu không hỗ trợ */ } }, []);
  const snap = useRef(JSON.stringify(db)), userRef = useRef(null); // snap = trạng thái đã lưu gần nhất, dùng để lập nhật ký thay đổi
  userRef.current = user;
  const visibleRef = useRef(visibleDb);
  visibleRef.current = visibleDb;

  const toast = useCallback((msg, type) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'err' ? 7000 : 3000);
  }, []);
  useEffect(() => { if (boot.notice) toast(boot.notice, 'err'); }, [boot, toast]);

  const replaceDb = useCallback((d) => {
    const active = userRef.current, updated = active && d.users.find((x) => x.id === active.id && R.isActiveAccount(d, x));
    if (active && (!updated || active.role !== updated.role || branchOfUser(active) !== branchOfUser(updated))) setModal(null);
    Object.keys(db).forEach((k) => delete db[k]); Object.assign(db, d); snap.current = JSON.stringify(db);
    userRef.current = updated || null;
    if (active && !updated) { try { sessionStorage.removeItem(SKEY); } catch { /* bỏ qua */ } }
    setUserState(userRef.current); setUnsaved(false); setVer((v) => v + 1);
  }, [db]);
  const reload = useCallback(() => { // nạp lại bản đã lưu (bỏ thay đổi chưa lưu)
    try {
      const d = JSON.parse(readRaw());
      if (hasDbTables(d)) { R.migrateAccountRoles(d); replaceDb(R.migrate(d)); return true; }
    } catch { /* bỏ qua */ }
    return false;
  }, [replaceDb]);

  const syncAudit = useCallback(async () => {
    const state = archiveState.current;
    if (state.busy) return;
    const pending = (db.audit || []).filter((entry) => !state.copied.has(entry.id));
    const cutoff = retentionCutoff(retentionDays(db.meta.auditRetentionDays));
    if (!pending.length && !cutoff && !db.meta.auditRestoreId) return;
    state.busy = true;
    try {
      if (await finishAuditRestore(db.meta.auditRestoreId, cutoff)) setVer((v) => v + 1);
      await archiveAudit(recoverLegacyAudit(pending, db), cutoff);
      // Chỉ bỏ khỏi bản lưu nghiệp vụ ở lần ghi tiếp theo, sau khi IndexedDB đã xác nhận.
      const current = new Set((db.audit || []).map((entry) => entry.id));
      for (const entry of pending) if (current.has(entry.id)) state.copied.add(entry.id);
      setAuditUnavailable(false);
    } catch { setAuditUnavailable(true); }
    finally { state.busy = false; }
  }, [db]);
  useEffect(() => { syncAudit(); }, [syncAudit, ver]);
  useEffect(() => {
    const timer = setInterval(syncAudit, 60000);
    return () => clearInterval(timer);
  }, [syncAudit]);

  /* Lưu dữ liệu. Trả về true khi đã lưu. Thất bại (hết dung lượng, bị chặn, tab khác đã ghi trước) thì hoàn tác và báo lỗi rõ ràng. */
  const commit = useCallback((label, opts = {}) => {
    const { system = false, replacement } = opts || {};
    if (replacement && !isOwner(userRef.current)) return false;
    if (storedRev() !== (db.meta.rev || 0)) {
      reload(); toast('Dữ liệu đã được thay đổi ở tab/cửa sổ khác. Đã tải bản mới nhất – hãy thực hiện lại thao tác vừa rồi.', 'err'); return false;
    }
    const actor = userRef.current, scoped = !system && branchOfUser(actor);
    let candidate = replacement || db;
    if (scoped) {
      try { candidate = mergeBranchView(db, visibleRef.current, actor); }
      catch (e) { setVer((v) => v + 1); toast(e.message, 'err'); return false; }
    }
    const previousRev = candidate.meta.rev, previousAudit = candidate.audit;
    const copied = archiveState.current.copied;
    let saved = false, auditError = false;
    try {
      const pending = replacement
        ? [...new Map([...(candidate.audit || []), ...(db.audit || [])].map((entry) => [entry.id, entry])).values()]
        : candidate.audit || [];
      candidate.audit = pending.filter((entry) => !copied.has(entry.id));
      if (replacement) {
        candidate.meta.auditRetentionDays = retentionDays(db.meta.auditRetentionDays);
        candidate.meta.auditRestoreId ||= db.meta.auditRestoreId;
      }
      candidate.meta.rev = (db.meta.rev || 0) + 1;
      recordAudit(candidate, JSON.parse(snap.current), actor, label, { system, replacement: !!replacement });
      saved = write(candidate);
    } catch { auditError = true; }
    if (!saved) {
      candidate.audit = previousAudit;
      candidate.meta.rev = previousRev;
      if (candidate !== db) setVer((v) => v + 1);
      const rolledBack = replacement || scoped || reload();
      if (!rolledBack) setUnsaved(true);
      const reason = auditError ? 'Không tạo được nhật ký cho thao tác.' : 'Không lưu được dữ liệu (bộ nhớ trình duyệt đầy hoặc bị chặn).';
      toast(reason + (rolledBack ? ' Thao tác vừa rồi đã được hoàn tác.' : ' Thay đổi chỉ tồn tại tạm thời – hãy bấm “Sao lưu dữ liệu”.'), 'err');
      return false;
    }
    copied.clear();
    if (replacement) replaceDb(candidate);
    else {
      if (candidate !== db) Object.assign(db, candidate);
      snap.current = JSON.stringify(db); setUnsaved(false); setVer((v) => v + 1);
    }
    runAuto(snap.current, false); // sao lưu tự động (bản chụp + thư mục), chạy nền, không chặn thao tác
    return true;
  }, [db, reload, replaceDb, toast, runAuto]);

  const syncDue = useCallback(() => {
    if (!userRef.current) return;
    try {
      const { reservations, holds, repaired } = R.syncAuto(db);
      if (holds || reservations || repaired) commit('Tự động cập nhật đăng ký và yêu cầu học vụ', { system: true });
    } catch (e) { toast(e.message, 'err'); }
  }, [db, commit, toast]);
  useEffect(() => {
    if (!user) return undefined;
    syncDue();
    const timer = setInterval(syncDue, 60000);
    const onVisible = () => { if (!document.hidden) syncDue(); };
    addEventListener('focus', syncDue);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', syncDue);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user, syncDue]);

  // Đồng bộ 2 chiều với máy chủ Cổng Phụ huynh & Học viên (chạy nền, im lặng bỏ qua nếu chưa bật server cổng 3001)
  useEffect(() => {
    syncParentPortal(buildPortalSnapshotFromDb(db)).catch(() => {});
  }, [db, ver]);

  useEffect(() => {
    let busy = false;
    const SYSTEM_QR_ACTOR = { id: 'sys_qr', name: 'Hệ thống VietQR (Phụ huynh)', role: 'accountant' };
    const pullPortalPayments = async () => {
      if (busy) return;
      busy = true;
      try {
        const orders = await getUnsettledQrOrders();
        for (const ord of orders) {
          const exists = R.by(db, 'enrollments', ord.enrollmentId);
          if (!exists) continue;
          let res;
          try {
            res = R.addBankTransfer(db, SYSTEM_QR_ACTOR, ord.enrollmentId, {
              amount: ord.paidAmount,
              orderCode: ord.orderCode,
              bankTxnId: ord.bankTxnId,
              referenceCode: ord.referenceCode,
              note: 'Phụ huynh nộp trực tuyến qua Cổng học phí',
            });
          } catch (e) {
            if (/đã được ghi nhận/.test(String(e?.message || ''))) {
              await markQrOrderSettled(ord.orderCode, { settledNote: 'Đã tồn tại trong sổ thu' }).catch(() => {});
            }
            continue;
          }
          const label = res.payment
            ? `Phụ huynh nộp học phí VietQR ${ord.orderCode} (${res.payment.no})`
            : `Cộng số dư từ VietQR phụ huynh ${ord.orderCode}`;
          if (commit(label, { system: true })) {
            await markQrOrderSettled(ord.orderCode, { receiptNo: res.payment?.no || null, settledNote: label }).catch(() => {});
            if (userRef.current) {
              toast(res.payment ? `Phụ huynh vừa nộp học phí qua VietQR · Đã lập ${res.payment.no}` : `Đã cộng khoản chuyển khoản QR ${ord.orderCode} vào số dư`, 'ok');
            }
          }
        }
      } catch { /* máy chủ thanh toán chưa bật: bỏ qua im lặng */ }
      finally { busy = false; }
    };
    pullPortalPayments();
    const timer = setInterval(pullPortalPayments, 5000);
    const onFocus = () => pullPortalPayments();
    addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', onFocus);
    };
  }, [db, commit, toast]);

  // Tab khác ghi dữ liệu → đồng bộ ngay để không ghi đè mất thay đổi
  useEffect(() => {
    const f = (e) => { if (e.key === KEY && e.newValue && reload()) toast('Dữ liệu vừa được cập nhật từ tab/cửa sổ khác.', 'info'); };
    addEventListener('storage', f); return () => removeEventListener('storage', f);
  }, [reload, toast]);
  // Nhấn phím Esc để đóng hộp thoại đang mở
  useEffect(() => {
    if (!modal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setModal(null); };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [modal]);

  const act = useCallback((fn, okMsg, celebrate) => { // chạy một thao tác nghiệp vụ, báo kết quả bằng toast
    try { const r = fn(); if (!commit((typeof r === 'string' ? r : okMsg) || 'Thao tác')) return false; toast(typeof r === 'string' ? r : okMsg || 'Thành công', 'ok'); if (celebrate) confetti(); return true; }
    catch (e) { toast(e.message, 'err'); return false; }
  }, [commit, toast]);
  const setAuditRetention = useCallback((days) => {
    if (!isOwner(userRef.current) || !AUDIT_RETENTION.includes(days)) return false;
    return act(() => {
      db.meta.auditRetentionDays = days;
      return 'Đã đổi thời hạn lưu nhật ký';
    });
  }, [act, db]);
  const setUser = useCallback((u) => {
    userRef.current = u;
    if (!u) setModal(null); // đăng xuất thì đóng mọi hộp thoại đang mở
    setUserState(u); try { u ? sessionStorage.setItem(SKEY, u.id) : sessionStorage.removeItem(SKEY); } catch { /* bỏ qua */ }
  }, []);
  const reset = useCallback(() => {
    if (!isOwner(userRef.current)) return;
    const fresh = Seed.build(); R.prepareDefaultBranchManagers(fresh); R.prepareDefaultBranchEnroll(fresh);
    if (commit('Khôi phục dữ liệu demo', { replacement: fresh })) toast('Đã khôi phục dữ liệu demo', 'ok');
  }, [commit, toast]);

  const exportData = useCallback(async () => {
    const actor = userRef.current;
    if (!isOwner(actor)) return;
    try {
      const payload = await backupPayload(JSON.stringify(db));
      if (userRef.current?.id !== actor.id || !isOwner(userRef.current)) return;
      const partial = Backup.isPartial(payload);
      const blob = new Blob([payload], { type: 'application/json' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `abc-english-backup-${new Date().toISOString().slice(0, 10)}${partial ? '-nghiep-vu' : ''}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (partial) toast(Backup.PARTIAL_NOTICE, 'info');
      else {
        try { localStorage.setItem(BKEY, String(Date.now())); } catch { /* Tệp đã được tạo. */ }
        setBackupAge(0);
      }
    } catch (e) { toast('Không tạo được bản sao lưu đầy đủ. ' + e.message, 'err'); }
  }, [db, toast]);
  const applyBackup = useCallback(async (json, label, requireSnapshot) => {
    const actor = userRef.current;
    if (!isOwner(actor)) return false;
    const revision = db.meta.rev || 0;
    const candidate = validateBackup(JSON.parse(json));
    R.migrateAccountRoles(candidate);
    const archive = backupAuditEntries(candidate), partial = candidate.auditIncomplete === true;
    delete candidate.auditArchive;
    delete candidate.auditIncomplete;
    delete candidate.meta.auditRestoreId;
    R.syncAuto(candidate);
    R.prepareDefaultBranchManagers(candidate);
    R.prepareDefaultBranchEnroll(candidate);
    try { await Backup.snapshots.add(await backupPayload(JSON.stringify(db)), 'Trước khi khôi phục'); }
    catch (e) { if (requireSnapshot || archive.length) throw e; }
    let restoreId, saved = false;
    try {
      if (archive.length) {
        restoreId = crypto.randomUUID();
        await stageAuditRestore(restoreId, archive);
        candidate.meta.auditRestoreId = restoreId;
      }
      if (userRef.current?.id !== actor.id || !isOwner(userRef.current)) return false;
      if ((db.meta.rev || 0) !== revision) throw new Error('Dữ liệu vừa thay đổi trong lúc chuẩn bị khôi phục. Vui lòng thử lại.');
      saved = commit(label, { replacement: candidate });
      if (saved) toast(partial ? label + '. Tệp có dữ liệu nghiệp vụ và các mục nhật ký chờ lưu.' : label, partial ? 'info' : 'ok');
      return saved;
    } finally {
      if (restoreId && !saved) await discardAuditRestore(restoreId).catch(() => {});
    }
  }, [db, commit, toast]);
  const importData = useCallback(async (file) => {
    const actor = userRef.current;
    if (!isOwner(actor)) return;
    try {
      const json = await file.text();
      if (userRef.current?.id === actor.id) await applyBackup(json, 'Đã nạp bản sao lưu', false);
    } catch (e) { toast(e.message || 'Không đọc được tệp sao lưu.', 'err'); }
  }, [applyBackup, toast]);

  /* --- Trung tâm sao lưu --- */
  const backupNow = useCallback(async () => {
    if (!isOwner(userRef.current)) return;
    const r = await runAuto(JSON.stringify(db), true);
    if (r.error) toast(r.error, 'err');
    else if (r.warning) toast(r.warning, 'info');
    else if (r.folder?.retainedNewer) toast(`Đã giữ bản mới hơn trong thư mục (${r.folder.file}).`, 'ok');
    else toast(r.folder ? `Đã sao lưu vào thư mục (${r.folder.file})` : 'Đã lưu bản chụp trong trình duyệt', 'ok');
  }, [db, runAuto, toast]);
  const pickFolder = useCallback(async () => {
    if (!isOwner(userRef.current)) return;
    try {
      await Backup.folder.pick();
      const r = await runAuto(JSON.stringify(db), true);
      const msg = r.folder?.retainedNewer ? 'Đã chọn thư mục và giữ bản sao lưu mới hơn'
        : r.folder ? `Đã chọn thư mục và ghi bản sao lưu (${r.folder.file})` : 'Đã chọn thư mục sao lưu';
      toast(r.error || r.warning || msg, r.error ? 'err' : r.warning ? 'info' : 'ok');
    }
    catch (e) { if (e && e.name !== 'AbortError') toast(e.message || 'Không chọn được thư mục.', 'err'); }
  }, [db, runAuto, toast]);
  const regrantFolder = useCallback(async () => {
    if (!isOwner(userRef.current)) return;
    try { const f = await Backup.folder.regrant(); if (f.state === 'granted') await runAuto(JSON.stringify(db), true); else await refreshBk(); toast(f.state === 'granted' ? 'Đã cho phép ghi vào thư mục sao lưu' : 'Chưa được cấp quyền ghi vào thư mục', f.state === 'granted' ? 'ok' : 'err'); }
    catch (e) { toast(e.message || 'Không cấp lại được quyền.', 'err'); }
  }, [db, runAuto, refreshBk, toast]);
  const forgetFolder = useCallback(async () => { if (!isOwner(userRef.current)) return; await Backup.folder.forget(); await refreshBk(); toast('Đã bỏ thư mục sao lưu (các tệp trong thư mục vẫn còn nguyên).', 'ok'); }, [refreshBk, toast]);
  const restoreJson = useCallback(async (json, from) => { // khôi phục từ chuỗi JSON (bản chụp hoặc tệp trong thư mục)
    try {
      if (await applyBackup(json, `Đã khôi phục dữ liệu từ ${from}`, true)) { await refreshBk(); return true; }
    } catch (e) { toast(e.message || 'Không khôi phục được.', 'err'); }
    return false;
  }, [applyBackup, refreshBk, toast]);
  const value = useMemo(() => ({ bk, backupNow, pickFolder, regrantFolder, forgetFolder, restoreJson, refreshBk, db: visibleDb, ver, user, setUser, commit, toast, act, reset, exportData, importData, modal, auditUnavailable, setAuditRetention, openModal: setModal, closeModal: () => setModal(null) }),
    [bk, backupNow, pickFolder, regrantFolder, forgetFolder, restoreJson, refreshBk, visibleDb, ver, user, setUser, commit, toast, act, reset, exportData, importData, modal, auditUnavailable, setAuditRetention]);
  return (
    <Ctx.Provider value={value}>
      {unsaved && <div className="fixed inset-x-0 top-0 z-[98] flex flex-wrap items-center justify-center gap-3 bg-red-600 px-4 py-2 text-sm font-semibold text-white">⚠️ Dữ liệu CHƯA được lưu vào trình duyệt – có thể mất khi tải lại trang. {isOwner(user) ? <button onClick={exportData} className="rounded-none bg-white px-3 py-1 text-red-700">Sao lưu dữ liệu</button> : 'Liên hệ Chủ trung tâm để sao lưu.'}</div>}
      {isOwner(user) && !unsaved && bk.state === 'prompt' && <div className="fixed inset-x-0 top-0 z-[96] flex flex-wrap items-center justify-center gap-3 bg-sky-600 px-4 py-2 text-sm font-semibold text-white">📁 Thư mục sao lưu “{bk.name}” cần được cho phép lại sau khi mở trình duyệt. <button onClick={regrantFolder} className="cursor-pointer rounded-none bg-white px-3 py-0.5 font-bold text-sky-700">Cho phép</button></div>}
      {isOwner(user) && !unsaved && !remindHidden && backupAge >= BACKUP_DAYS && <div className="fixed inset-x-0 top-0 z-[97] flex flex-wrap items-center justify-center gap-3 bg-amber-500 px-4 py-2 text-sm font-semibold text-white">💾 Đã {backupAge} ngày chưa sao lưu. Dữ liệu chỉ nằm trong trình duyệt này – xóa dữ liệu duyệt web sẽ mất hết. <button onClick={exportData} className="rounded-none bg-white px-3 py-1 text-amber-700">Sao lưu ngay</button><button onClick={() => setRemindHidden(true)} className="rounded-none bg-white/20 px-3 py-1 hover:bg-white/30">Để sau</button></div>}
      {children}
      {modal}
      <div className="fixed right-4 bottom-4 z-[99] flex flex-col gap-2">
        {toasts.map((t) => <div key={t.id} className={`max-w-sm rounded-none px-4 py-2.5 text-sm font-semibold text-white shadow-lg ${t.type === 'err' ? 'bg-rose-600' : t.type === 'ok' ? 'bg-teal-600' : 'bg-[#132347]'}`}>{t.msg}</div>)}
      </div>
    </Ctx.Provider>
  );
}

export function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\/?/, '').split('/');
}
