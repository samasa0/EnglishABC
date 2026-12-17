/* Khóa đăng nhập tạm thời khi nhập sai nhiều lần (chống đoán mật khẩu bằng tay).
 * - Mỗi tên đăng nhập: sai MAX_USER lần liên tiếp thì khóa LOCK_MS. Ghi nhận cả tên không tồn tại (không lộ tên nào có thật).
 * - Toàn trình duyệt: sai MAX_ALL lần trong WINDOW_MS (đổi tên liên tục để né) cũng bị khóa LOCK_MS.
 * Lưu ở localStorage nên tải lại trang không xóa được bộ đếm. Đây chỉ là rào chắn ở giao diện (không phải bảo mật thật). */
export const MAX_USER = 5, MAX_ALL = 15, LOCK_MS = 5 * 60 * 1000, WINDOW_MS = 10 * 60 * 1000;
const KEY = 'abc_center_login_fail_react', norm = (u) => String(u || '').trim().toLowerCase();

export function makeLockout(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const load = () => { try { const d = JSON.parse(storage.getItem(KEY) || '{}'); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
  const save = (d) => { try { storage.setItem(KEY, JSON.stringify(d)); } catch { /* bỏ qua: không có bộ nhớ thì không khóa được */ } };
  const prune = (d, now) => { for (const k of Object.keys(d)) { const x = d[k]; if (!(x.until > now) && !(k !== '*' && x.n > 0 && now - x.last < WINDOW_MS) && !(k === '*' && x.list && x.list.some((t) => now - t < WINDOW_MS))) delete d[k]; } return d; };
  /* Còn bị khóa không? -> { locked, secs } */
  const status = (username, now = Date.now()) => {
    const d = load(), u = d[norm(username)], g = d['*'], until = Math.max(u && u.until > now ? u.until : 0, g && g.until > now ? g.until : 0);
    return until > now ? { locked: true, secs: Math.ceil((until - now) / 1000) } : { locked: false, secs: 0 };
  };
  /* Ghi nhận một lần sai -> { locked, secs, left } (left = số lần thử còn lại trước khi khóa) */
  const fail = (username, now = Date.now()) => {
    const d = prune(load(), now), k = norm(username), u = d[k] || { n: 0, last: now };
    if (u.until && u.until <= now) { u.n = 0; u.until = 0; }
    u.n++; u.last = now; if (u.n >= MAX_USER) u.until = now + LOCK_MS; d[k] = u;
    const g = d['*'] || { list: [] }; g.list = (g.list || []).filter((t) => now - t < WINDOW_MS).concat(now); if (g.list.length >= MAX_ALL) { g.until = now + LOCK_MS; g.list = []; } d['*'] = g;
    save(d); const s = status(username, now); return { ...s, left: Math.max(0, MAX_USER - u.n) };
  };
  const ok = (username) => { const d = load(); delete d[norm(username)]; save(d); };
  const reset = () => { try { storage.removeItem(KEY); } catch { /* bỏ qua */ } };
  return { status, fail, ok, reset };
}
export const lockout = makeLockout();
export const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
