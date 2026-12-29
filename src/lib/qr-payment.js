const BASE = (import.meta?.env?.VITE_PAYMENT_API_BASE || '').replace(/\/$/, '');

async function request(path, opts = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
  } catch {
    throw new Error('Không kết nối được máy chủ thanh toán (chạy lệnh "npm run server" ở cổng 3001). Bạn vẫn có thể ghi nhận thu thủ công bình thường.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Lỗi máy chủ thanh toán (HTTP ${res.status}).`);
  }
  return data;
}

export const checkPaymentServer = () => request('/api/health', { method: 'GET' });

export const createQrOrder = (payload) => request('/api/qr-payments', {
  method: 'POST',
  body: JSON.stringify(payload),
}).then((d) => d.order);

export const getQrOrder = (orderCode) => request(`/api/qr-payments/${encodeURIComponent(orderCode)}`, {
  method: 'GET',
}).then((d) => d.order);

export const cancelQrOrder = (orderCode, reason) => request(`/api/qr-payments/${encodeURIComponent(orderCode)}/cancel`, {
  method: 'POST',
  body: JSON.stringify({ reason }),
}).then((d) => d.order);

export const markQrOrderSettled = (orderCode, payload) => request(`/api/qr-payments/${encodeURIComponent(orderCode)}/settled`, {
  method: 'POST',
  body: JSON.stringify(payload || {}),
}).then((d) => d.order);

export const simulateQrPayment = (orderCode, mode = 'exact') => request(`/api/qr-payments/${encodeURIComponent(orderCode)}/simulate`, {
  method: 'POST',
  body: JSON.stringify({ mode }),
});

export const getUnsettledQrOrders = () => request('/api/qr-payments/unsettled', {
  method: 'GET',
}).then((d) => d.orders || []);

export const syncParentPortal = (snapshot) => request('/api/portal/sync', {
  method: 'POST',
  body: JSON.stringify(snapshot),
});

export const lookupParentPortal = ({ role = 'parent', code, phone }) => request('/api/portal/lookup', {
  method: 'POST',
  body: JSON.stringify({ role, code, phone }),
});

/* Lắng nghe trạng thái đơn QR theo thời gian thực (ưu tiên SSE, kèm dự phòng polling 3 giây) */
export function subscribeQrOrder(orderCode, onOrder) {
  let closed = false;
  let es = null;
  let poll = null;
  const stop = () => {
    if (closed) return;
    closed = true;
    if (poll) clearInterval(poll);
    if (es) es.close();
  };
  const emit = (order) => {
    if (closed || !order) return;
    onOrder(order);
    // Tự ngắt kết nối khi đơn đã vào trạng thái kết thúc (tránh lặp và giảm tải)
    if (['PAID', 'UNDERPAID', 'OVERPAID', 'CANCELLED'].includes(order.status)) {
      stop();
    }
  };

  if (typeof EventSource !== 'undefined') {
    try {
      es = new EventSource(`${BASE}/api/qr-payments/${encodeURIComponent(orderCode)}/stream`);
      es.addEventListener('order', (ev) => {
        try { emit(JSON.parse(ev.data)); } catch { /* bỏ qua gói lỗi */ }
      });
    } catch { /* fallback sang polling */ }
  }

  poll = setInterval(async () => {
    if (closed) return;
    try {
      const order = await getQrOrder(orderCode);
      emit(order);
    } catch { /* bỏ qua lỗi mạng tạm thời */ }
  }, 3000);

  return stop;
}
