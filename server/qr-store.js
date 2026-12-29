import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ORDER_PREFIX = 'ABC';
const CODE_REGEX = /\b(ABC\d{6})\b/i;

/* Tạo URL ảnh VietQR chuẩn SePay (tự điền STK, ngân hàng, số tiền & nội dung CK) */
export function buildSepayQrUrl({ bank, account, amount, orderCode }) {
  const params = new URLSearchParams({
    acc: String(account),
    bank: String(bank),
    amount: String(Math.round(Number(amount))),
    des: String(orderCode),
    template: 'compact',
  });
  return `https://qr.sepay.vn/img?${params.toString()}`;
}

/* Kho lưu trữ và máy trạng thái đơn thanh toán QR 15 phút (tách thuần để kiểm thử tự động) */
export class QrOrderStore {
  constructor(opts = {}) {
    this.bank = opts.bank || 'MB';
    this.account = opts.account || '0123456789';
    this.accountName = opts.accountName || 'TRUNG TAM TIENG ANH ABC ENGLISH';
    this.ttlMs = Number(opts.ttlMs || 15 * 60 * 1000);
    this.dataFile = opts.dataFile || null;
    this.now = opts.now || (() => Date.now());
    this.listeners = new Map(); // orderCode -> Set<fn(order)>
    this.state = {
      orders: {},         // orderCode -> order
      processedTxns: {},  // bankTxnId -> { orderCode, at, amount, outcome }
      unmatched: [],      // giao dịch ngân hàng không khớp mã đơn ABCxxxxxx
    };
    this._load();
  }

  _load() {
    if (!this.dataFile || !fs.existsSync(this.dataFile)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
      if (raw && typeof raw === 'object') {
        this.state.orders = raw.orders || {};
        this.state.processedTxns = raw.processedTxns || {};
        this.state.unmatched = Array.isArray(raw.unmatched) ? raw.unmatched : [];
      }
    } catch { /* bỏ qua tệp hỏng, giữ trạng thái rỗng */ }
  }

  _save() {
    if (!this.dataFile) return;
    const dir = path.dirname(this.dataFile);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.dataFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  _emit(order) {
    const subs = this.listeners.get(order.orderCode);
    if (!subs) return;
    const snap = this.serializeOrder(order);
    for (const fn of subs) {
      try { fn(snap); } catch { /* bỏ qua lỗi client ngắt kết nối */ }
    }
  }

  subscribe(orderCode, fn) {
    const code = String(orderCode || '').toUpperCase();
    if (!this.listeners.has(code)) this.listeners.set(code, new Set());
    this.listeners.get(code).add(fn);
    return () => {
      const set = this.listeners.get(code);
      if (set) {
        set.delete(fn);
        if (set.size === 0) this.listeners.delete(code);
      }
    };
  }

  _generateCode() {
    for (let i = 0; i < 40; i++) {
      const n = crypto.randomInt(100000, 1000000);
      const code = `${ORDER_PREFIX}${n}`;
      if (!this.state.orders[code]) return code;
    }
    throw new Error('Không thể tạo mã giao dịch QR duy nhất.');
  }

  _syncExpiry(order) {
    if (order && order.status === 'PENDING' && this.now() >= order.expiresAt) {
      order.status = 'EXPIRED';
      order.expiredAt = this.now();
      this._save();
      this._emit(order);
    }
    return order;
  }

  serializeOrder(order) {
    if (!order) return null;
    const remainingMs = order.status === 'PENDING' ? Math.max(0, order.expiresAt - this.now()) : 0;
    return {
      ...order,
      remainingSec: Math.ceil(remainingMs / 1000),
      serverNow: this.now(),
    };
  }

  createOrder({ enrollmentId, studentId, studentCode, studentName, classCode, amount, dueAmount, note }) {
    if (!enrollmentId) throw new Error('Thiếu mã đăng ký học (enrollmentId).');
    const amt = Math.round(Number(amount));
    const due = dueAmount !== undefined ? Math.round(Number(dueAmount)) : amt;
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Số tiền thanh toán phải lớn hơn 0.');
    if (Number.isFinite(due) && amt > due) throw new Error('Số tiền vượt quá công nợ còn phải đóng.');

    // Hủy các phiên QR PENDING cũ của cùng đăng ký để tránh học viên quét nhầm mã cũ
    const now = this.now();
    for (const existing of Object.values(this.state.orders)) {
      if (existing.enrollmentId === enrollmentId && existing.status === 'PENDING') {
        existing.status = 'CANCELLED';
        existing.cancelledAt = now;
        existing.cancelReason = 'Thay thế bằng phiên QR mới';
        this._emit(existing);
      }
    }

    const orderCode = this._generateCode();
    const order = {
      orderCode,
      enrollmentId: String(enrollmentId),
      studentId: String(studentId || ''),
      studentCode: String(studentCode || ''),
      studentName: String(studentName || ''),
      classCode: String(classCode || ''),
      amount: amt,
      dueAmount: due,
      note: String(note || ''),
      bank: this.bank,
      account: this.account,
      accountName: this.accountName,
      qrUrl: buildSepayQrUrl({ bank: this.bank, account: this.account, amount: amt, orderCode }),
      status: 'PENDING',
      createdAt: now,
      expiresAt: now + this.ttlMs,
      paidAmount: 0,
      overpaidAmount: 0,
      underpaidAmount: 0,
      bankTxnId: null,
      referenceCode: null,
      gateway: null,
      paidAt: null,
      lateTransfer: false,
      settled: false,
      receiptNo: null,
      settledAt: null,
    };

    this.state.orders[orderCode] = order;
    this._save();
    return this.serializeOrder(order);
  }

  getOrder(orderCode) {
    const order = this.state.orders[String(orderCode || '').toUpperCase()];
    if (!order) return null;
    this._syncExpiry(order);
    return this.serializeOrder(order);
  }

  listOrders(limit = 50) {
    const all = Object.values(this.state.orders);
    for (const o of all) this._syncExpiry(o);
    return all
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((o) => this.serializeOrder(o));
  }

  cancelOrder(orderCode, reason = 'Người dùng hủy phiên thanh toán') {
    const order = this.state.orders[String(orderCode || '').toUpperCase()];
    if (!order) throw new Error('Không tìm thấy mã đơn thanh toán.');
    this._syncExpiry(order);
    if (order.status !== 'PENDING') return this.serializeOrder(order);
    order.status = 'CANCELLED';
    order.cancelledAt = this.now();
    order.cancelReason = reason;
    this._save();
    this._emit(order);
    return this.serializeOrder(order);
  }

  markSettled(orderCode, { receiptNo, settledNote }) {
    const order = this.state.orders[String(orderCode || '').toUpperCase()];
    if (!order) throw new Error('Không tìm thấy mã đơn thanh toán.');
    if (!['PAID', 'UNDERPAID', 'OVERPAID', 'LATE_PAID'].includes(order.status)) {
      throw new Error('Đơn thanh toán chưa nhận được tiền từ ngân hàng.');
    }
    if (!order.settled) {
      order.settled = true;
      order.receiptNo = receiptNo || null;
      order.settledNote = settledNote || '';
      order.settledAt = this.now();
      this._save();
      this._emit(order);
    }
    return this.serializeOrder(order);
  }

  /* Xử lý Webhook chuẩn SePay (xem https://docs.sepay.vn/tich-hop-webhooks.html)
   * Xử lý đủ 5 tình huống: đúng tiền, chuyển thiếu, chuyển thừa, chuyển muộn quá 15p và gửi lặp (idempotency). */
  processSepayWebhook(payload) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Dữ liệu webhook không hợp lệ.');
    }
    const transferType = String(payload.transferType || 'in').toLowerCase();
    if (transferType !== 'in') {
      return { ok: true, ignored: true, reason: 'Bỏ qua giao dịch tiền ra (out).' };
    }

    const paidAmount = Math.round(Number(payload.transferAmount || 0));
    if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
      return { ok: true, ignored: true, reason: 'Số tiền giao dịch không hợp lệ.' };
    }

    // 1. Chống xử lý trùng giao dịch (idempotency key)
    const bankTxnId = String(
      payload.id
      || payload.referenceCode
      || `tx_${payload.transactionDate || this.now()}_${paidAmount}_${String(payload.content || '').slice(0, 24)}`
    );
    if (this.state.processedTxns[bankTxnId]) {
      const prev = this.state.processedTxns[bankTxnId];
      return {
        ok: true,
        duplicate: true,
        bankTxnId,
        order: prev.orderCode ? this.getOrder(prev.orderCode) : null,
      };
    }

    // 2. Tìm mã đơn ABCxxxxxx từ payload.code hoặc nội dung chuyển khoản
    const rawText = [payload.code, payload.content, payload.description].filter(Boolean).join(' ');
    const match = rawText.match(CODE_REGEX);
    const orderCode = match ? match[1].toUpperCase() : null;
    const order = orderCode ? this.state.orders[orderCode] : null;

    const now = this.now();
    if (!order) {
      const item = {
        bankTxnId,
        amount: paidAmount,
        gateway: String(payload.gateway || this.bank),
        referenceCode: String(payload.referenceCode || ''),
        content: rawText.slice(0, 200),
        transactionDate: String(payload.transactionDate || new Date(now).toISOString()),
        receivedAt: now,
      };
      this.state.unmatched.unshift(item);
      if (this.state.unmatched.length > 200) this.state.unmatched.length = 200;
      this.state.processedTxns[bankTxnId] = { orderCode: null, at: now, amount: paidAmount, outcome: 'UNMATCHED' };
      this._save();
      return { ok: true, matched: false, bankTxnId, unmatched: item };
    }

    // Kiểm tra hết hạn 15 phút trước khi cập nhật
    this._syncExpiry(order);

    // Nếu đơn đã thanh toán xong trước đó rồi mà khách lại chuyển nhầm lần 2 với cùng mã đơn
    if (['PAID', 'UNDERPAID', 'OVERPAID', 'LATE_PAID'].includes(order.status)) {
      const item = {
        bankTxnId,
        orderCode,
        amount: paidAmount,
        gateway: String(payload.gateway || this.bank),
        referenceCode: String(payload.referenceCode || ''),
        content: rawText.slice(0, 200),
        reason: 'Trùng mã đơn đã thanh toán trước đó – cần kế toán đối soát',
        receivedAt: now,
      };
      this.state.unmatched.unshift(item);
      this.state.processedTxns[bankTxnId] = { orderCode, at: now, amount: paidAmount, outcome: 'DUPLICATE_ORDER_PAYMENT' };
      this._save();
      return { ok: true, matched: true, duplicateOrderPayment: true, bankTxnId, order: this.serializeOrder(order) };
    }

    const wasLate = order.status === 'EXPIRED' || order.status === 'CANCELLED';
    order.paidAmount = paidAmount;
    order.bankTxnId = bankTxnId;
    order.referenceCode = String(payload.referenceCode || '');
    order.gateway = String(payload.gateway || this.bank);
    order.rawContent = rawText.slice(0, 200);
    order.paidAt = now;
    order.lateTransfer = wasLate;
    order.overpaidAmount = Math.max(0, paidAmount - order.amount);
    order.underpaidAmount = Math.max(0, order.amount - paidAmount);

    if (wasLate) {
      order.status = 'LATE_PAID';
    } else if (paidAmount < order.amount) {
      order.status = 'UNDERPAID';
    } else if (paidAmount > order.amount) {
      order.status = 'OVERPAID';
    } else {
      order.status = 'PAID';
    }

    this.state.processedTxns[bankTxnId] = { orderCode, at: now, amount: paidAmount, outcome: order.status };
    this._save();
    this._emit(order);

    return { ok: true, matched: true, bankTxnId, order: this.serializeOrder(order) };
  }
}
