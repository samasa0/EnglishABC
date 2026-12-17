/* lead.js – gửi yêu cầu tư vấn từ website tới nơi trung tâm nhận được (Google Sheets / dịch vụ form / backend).
 * Cấu hình trong src/site.config.js → SITE.lead. */
import { SITE } from '../site.config.js';

export const leadEndpoint = () => String(SITE.lead?.endpoint || '').trim();
export const isLocalHost = () => typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname);

/* Chống gửi lặp: tối đa 1 lần / 30 giây và 5 lần / ngày trên một trình duyệt */
const RKEY = 'abc_lead_sent';
export function rateLimited() {
  try {
    const now = Date.now(), list = JSON.parse(localStorage.getItem(RKEY) || '[]').filter((t) => now - t < 864e5);
    if (list.length && now - list[list.length - 1] < 30e3) return 'Bạn vừa gửi yêu cầu. Vui lòng đợi ít phút, trung tâm sẽ liên hệ lại.';
    if (list.length >= 5) return 'Bạn đã gửi nhiều yêu cầu hôm nay. Vui lòng gọi hotline hoặc nhắn Zalo để được hỗ trợ ngay.';
  } catch { /* bỏ qua */ }
  return '';
}
function markSent() {
  try { const now = Date.now(), list = JSON.parse(localStorage.getItem(RKEY) || '[]').filter((t) => now - t < 864e5); list.push(now); localStorage.setItem(RKEY, JSON.stringify(list)); } catch { /* bỏ qua */ }
}

/* Trả về true nếu đã gửi đi. Ném lỗi nếu gửi thất bại. Không có endpoint → false. */
export async function sendLead(lead) {
  const url = leadEndpoint();
  if (!url) return false;
  const payload = { ...lead, source: 'website', page: typeof location !== 'undefined' ? location.href : '', sentAt: new Date().toISOString() };
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    if (SITE.lead.type === 'google-sheets') {
      // Apps Script không trả header CORS cho POST → gửi kiểu "no-cors" với text/plain (không đọc được phản hồi nhưng dữ liệu vẫn tới)
      await fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), signal: ctrl.signal });
    } else {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
    }
    markSent();
    return true;
  } finally { clearTimeout(timer); }
}
