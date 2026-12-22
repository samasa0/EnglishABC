/* Sao lưu tự động cho bản chạy trong trình duyệt.
 * Hai lớp bảo vệ, không cần máy chủ:
 *  1) Bản chụp (snapshot) trong IndexedDB: giữ SNAP_KEEP bản gần nhất, cách nhau tối thiểu SNAP_EVERY_MS. Khôi phục được ngay trong ứng dụng.
 *  2) Thư mục trên máy (File System Access API – Chrome/Edge): mỗi ngày một tệp abc-backup-YYYY-MM-DD.json, ghi đè trong ngày, tự dọn tệp quá FOLDER_KEEP_DAYS ngày.
 *     Thư mục là nơi dữ liệu còn nguyên ngay cả khi người dùng xóa dữ liệu duyệt web.
 * Mọi hàm không bao giờ ném lỗi ra ngoài luồng lưu dữ liệu chính: lỗi được trả về/ghi vào state.
 */
const DB_NAME = 'abc_center_backups', SNAP = 'snapshots', KV = 'kv';
export const SNAP_KEEP = 10, SNAP_EVERY_MS = 30 * 60 * 1000, FOLDER_EVERY_MS = 10 * 60 * 1000, FOLDER_KEEP_DAYS = 30;
const FILE_RE = /^abc-backup-(\d{4}-\d{2}-\d{2})(-nghiep-vu)?\.json$/;
export const PARTIAL_NOTICE = 'Đã sao lưu dữ liệu nghiệp vụ và các mục nhật ký chờ lưu. Kho nhật ký đang không đọc được.';

const idb = () => new Promise((res, rej) => {
  if (typeof indexedDB === 'undefined') return rej(new Error('Trình duyệt không hỗ trợ IndexedDB.'));
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains(SNAP)) d.createObjectStore(SNAP, { keyPath: 'id', autoIncrement: true }); if (!d.objectStoreNames.contains(KV)) d.createObjectStore(KV); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error || new Error('Không mở được kho sao lưu.'));
});
const tx = async (store, mode, fn) => { const d = await idb(); try { return await new Promise((res, rej) => { const t = d.transaction(store, mode), out = fn(t.objectStore(store)); t.oncomplete = () => res(out && 'result' in out ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { d.close(); } };
const kvGet = (k) => tx(KV, 'readonly', (s) => s.get(k));
const kvSet = (k, v) => tx(KV, 'readwrite', (s) => s.put(v, k));
const kvDel = (k) => tx(KV, 'readwrite', (s) => s.delete(k));

const dayOf = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const summarize = (json) => { try { const d = JSON.parse(json); return { students: (d.students || []).length, classes: (d.classes || []).length, payments: (d.payments || []).length, rev: d.meta && d.meta.rev, auditIncomplete: d.auditIncomplete === true }; } catch { return {}; } };

export const isPartial = (json) => summarize(json).auditIncomplete === true;

/* ---------- Bản chụp trong IndexedDB ---------- */
export const snapshots = {
  async list() { const all = await tx(SNAP, 'readonly', (s) => s.getAll()); return all.map(({ id, at, label, size, info }) => ({ id, at, label, size, info })).sort((a, b) => b.at - a.at); },
  async get(id) { return tx(SNAP, 'readonly', (s) => s.get(id)); },
  async add(json, label = 'Tự động', at = Date.now()) {
    await tx(SNAP, 'readwrite', (s) => s.add({ at, label, size: json.length, info: summarize(json), json }));
    const all = await snapshots.list(); // giữ SNAP_KEEP bản mới nhất; riêng bản "Trước khi khôi phục" giữ thêm 3 bản gần nhất
    const ordinary = all.filter((x) => x.label !== 'Trước khi khôi phục');
    // Bản sao thiếu nhật ký không được làm mất bản đầy đủ cuối cùng.
    const newestComplete = ordinary.find((x) => !x.info.auditIncomplete);
    const retained = ordinary.slice(0, SNAP_KEEP);
    if (newestComplete && !retained.includes(newestComplete)) retained[SNAP_KEEP - 1] = newestComplete;
    const drop = [...ordinary.filter((x) => !retained.includes(x)), ...all.filter((x) => x.label === 'Trước khi khôi phục').slice(3)];
    if (drop.length) await tx(SNAP, 'readwrite', (s) => { drop.forEach((x) => s.delete(x.id)); });
    return true;
  },
  async remove(id) { await tx(SNAP, 'readwrite', (s) => s.delete(id)); },
};

/* ---------- Thư mục trên máy ---------- */
export const folderSupported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
export const folder = {
  async handle() { try { return (await kvGet('dir')) || null; } catch { return null; } },
  /* 'unsupported' | 'none' | 'granted' | 'prompt' | 'denied' */
  async state() {
    if (!folderSupported()) return { state: 'unsupported', name: '' };
    const h = await folder.handle(); if (!h) return { state: 'none', name: '' };
    try { return { state: (await h.queryPermission({ mode: 'readwrite' })) || 'prompt', name: h.name }; } catch { return { state: 'prompt', name: h.name }; }
  },
  async pick() { // phải gọi từ thao tác bấm chuột của người dùng
    const h = await window.showDirectoryPicker({ id: 'abc-backup', mode: 'readwrite' });
    await kvSet('dir', h); return { state: 'granted', name: h.name };
  },
  async regrant() { // phải gọi từ thao tác bấm chuột; xin lại quyền ghi sau khi mở lại trình duyệt
    const h = await folder.handle(); if (!h) throw new Error('Chưa chọn thư mục sao lưu.');
    const r = await h.requestPermission({ mode: 'readwrite' }); return { state: r, name: h.name };
  },
  async forget() { await kvDel('dir'); },
  async write(json, now = Date.now()) {
    const h = await folder.handle(); if (!h) throw new Error('Chưa chọn thư mục sao lưu.');
    if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Cần cho phép ghi vào thư mục sao lưu.');
    const suffix = isPartial(json) ? '-nghiep-vu' : '';
    const name = `abc-backup-${dayOf(now)}${suffix}.json`, f = await h.getFileHandle(name, { create: true });
    const previous = await f.getFile();
    const existingRev = previous.size ? summarize(await previous.text()).rev : undefined;
    const revision = summarize(json).rev;
    if (Number.isSafeInteger(existingRev) && Number.isSafeInteger(revision) && existingRev > revision) {
      return { file: name, retainedNewer: true };
    }
    const w = await f.createWritable();
    try { await w.write(json); await w.close(); } catch (e) { try { await w.abort(); } catch { /* bỏ qua */ } throw e; }
    const cut = dayOf(now - FOLDER_KEEP_DAYS * 864e5); let removed = 0;
    try { for await (const [n, ent] of h.entries()) { const m = FILE_RE.exec(n); if (m && ent.kind === 'file' && m[1] < cut) { await h.removeEntry(n); removed++; } } } catch { /* dọn tệp cũ lỗi không quan trọng */ }
    return { file: name, removed };
  },
  async files() {
    const h = await folder.handle(), out = []; if (!h) return out;
    for await (const [n, ent] of h.entries()) if (FILE_RE.test(n) && ent.kind === 'file') out.push(n);
    return out.sort().reverse();
  },
  async read(name) { const h = await folder.handle(); const f = await (await h.getFileHandle(name)).getFile(); return f.text(); },
};

/* ---------- Điều phối: gọi sau mỗi lần lưu dữ liệu thành công ---------- */
const meta = { snapAt: 0, folderAt: 0, busy: false, lastError: '', lastWarning: '' };
let queue = Promise.resolve();
export const status = () => ({ ...meta });
/* json: chuỗi dữ liệu hiện tại. force=true bỏ qua giới hạn thời gian ("Sao lưu ngay"). onChange(info) để cập nhật giao diện. */
export function auto(json, { force = false, now = Date.now(), onChange } = {}) {
  const task = () => writeBackup(json, force, now, onChange);
  const queued = queue.then(async () => {
    try {
      const locks = globalThis.navigator?.locks;
      return locks ? await locks.request('abc-center-backup', task) : await task();
    } catch (e) {
      meta.lastError = 'Không thể sao lưu: ' + (e.message || e);
      return { snapshot: false, folder: null, error: meta.lastError };
    }
  });
  queue = queued;
  return queued;
}

async function writeBackup(json, force, now, onChange) {
  meta.busy = true; const res = { snapshot: false, folder: null, error: '', warning: '', partial: false };
  let payload;
  const getPayload = () => payload ??= Promise.resolve(typeof json === 'function' ? json() : json).then((value) => {
    res.partial = isPartial(value);
    return value;
  });
  try {
    if (force || now - meta.snapAt >= SNAP_EVERY_MS) {
      if (!meta.snapAt) { const l = await snapshots.list().catch(() => []); if (l[0]) meta.snapAt = l[0].at; }
      if (force || now - meta.snapAt >= SNAP_EVERY_MS) { await snapshots.add(await getPayload(), force ? 'Thủ công' : 'Tự động', now); meta.snapAt = Math.max(meta.snapAt, now); res.snapshot = true; }
    }
  } catch (e) { res.error = 'Bản chụp trong trình duyệt: ' + (e.message || e); }
  try {
    const st = await folder.state();
    if (st.state === 'granted' && (force || now - meta.folderAt >= FOLDER_EVERY_MS)) {
      res.folder = await folder.write(await getPayload(), now);
      if (!res.folder.retainedNewer) meta.folderAt = Math.max(meta.folderAt, now);
    }
    else if (st.state === 'prompt' || st.state === 'denied') res.error = res.error || 'Thư mục sao lưu cần được cho phép lại.';
  } catch (e) { res.error = res.error || 'Thư mục sao lưu: ' + (e.message || e); }
  if (res.snapshot || res.folder) {
    res.warning = res.partial ? PARTIAL_NOTICE : '';
    meta.lastWarning = res.warning;
  }
  meta.lastError = res.error; meta.busy = false;
  if (onChange) try { onChange({ ...meta }); } catch { /* bỏ qua */ }
  return res;
}
export const _reset = () => { meta.snapAt = 0; meta.folderAt = 0; meta.busy = false; meta.lastError = ''; meta.lastWarning = ''; };
