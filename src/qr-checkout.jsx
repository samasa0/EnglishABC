import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn } from './ui.jsx';
import { Icon } from './icons.jsx';
import { useStore } from './store.jsx';
import { R } from './lib/rules.js';
import { by, printReceipt, vnd } from './lib/util.js';
import { confetti } from './fx.jsx';
import {
  cancelQrOrder,
  checkPaymentServer,
  createQrOrder,
  markQrOrderSettled,
  simulateQrPayment,
  subscribeQrOrder,
} from './lib/qr-payment.js';

const fmtTimer = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

export function QrCheckoutModal({ eid, amount, note, onBack }) {
  const { db, user, commit, closeModal, toast } = useStore();
  const e = by(db, 'enrollments', eid);
  const st = by(db, 'students', e.studentId);
  const cls = by(db, 'classes', e.classId);
  const due = R.due(db, e);

  const [health, setHealth] = useState(null);
  const [order, setOrder] = useState(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [simBusy, setSimBusy] = useState(false);
  const [settledInfo, setSettledInfo] = useState(null); // { payment, applied, excess, toBalanceOnly }
  const settlingRef = useRef(false);

  const startOrder = useCallback(async () => {
    setLoading(true);
    setErr('');
    setSettledInfo(null);
    settlingRef.current = false;
    try {
      const h = await checkPaymentServer();
      setHealth(h);
      const created = await createQrOrder({
        enrollmentId: eid,
        studentId: st.id,
        studentCode: st.code,
        studentName: st.name,
        classCode: cls.code,
        amount: Math.min(Math.round(Number(amount) || due), due),
        dueAmount: due,
        note: note || '',
        allowPendingCancel: true,
      });
      setOrder(created);
      setRemainingSec(created.remainingSec || (h.ttlMinutes || 15) * 60);
    } catch (x) {
      setErr(x.message);
    } finally {
      setLoading(false);
    }
  }, [eid, st.id, st.code, st.name, cls.code, amount, due, note]);

  useEffect(() => { startOrder(); }, [startOrder]);

  // Ghi nhận tự động vào sổ học phí ABC English ngay khi Webhook SePay báo đã nhận tiền
  const settleIntoLedger = useCallback(async (ord) => {
    if (!ord || settlingRef.current) return;
    // Nếu bộ đồng bộ nền trong store.jsx vừa kịp ghi phiếu thu trước đó -> hiển thị thành công luôn, tránh báo lỗi trùng giả
    const existingPay = ord.bankTxnId && (db.payments || []).find((p) => !p.voided && p.bankTxnId === ord.bankTxnId);
    const existingLed = ord.bankTxnId && (db.ledger || []).find((l) => l.bankTxnId === ord.bankTxnId);
    if (existingPay || existingLed) {
      settlingRef.current = true;
      setSettledInfo({
        payment: existingPay || null,
        applied: existingPay?.amount || 0,
        excess: existingLed?.amount || 0,
        toBalanceOnly: !existingPay && Boolean(existingLed),
      });
      if (!ord.settled) {
        markQrOrderSettled(ord.orderCode, { receiptNo: existingPay?.no || null }).then(setOrder).catch(() => {});
      }
      return;
    }
    if (ord.settled) return;
    settlingRef.current = true;
    try {
      const res = R.addBankTransfer(db, user, eid, {
        amount: ord.paidAmount,
        orderCode: ord.orderCode,
        bankTxnId: ord.bankTxnId,
        referenceCode: ord.referenceCode,
        note: note || '',
      });
      const label = res.payment
        ? `Thu học phí QR ${ord.orderCode} (${res.payment.no})`
        : `Cộng số dư từ chuyển khoản QR ${ord.orderCode}`;
      if (commit(label)) {
        setSettledInfo(res);
        confetti();
        toast(
          res.payment
            ? `Đã nhận ${vnd(ord.paidAmount)} qua QR · Lập phiếu ${res.payment.no}`
            : `Đã nhận ${vnd(ord.paidAmount)} và cộng vào Số dư học viên`,
          'ok'
        );
        try {
          const updated = await markQrOrderSettled(ord.orderCode, {
            receiptNo: res.payment?.no || null,
            settledNote: label,
          });
          setOrder(updated);
        } catch { /* dữ liệu học phí đã được lưu an toàn ở máy kế toán */ }
      } else {
        settlingRef.current = false;
      }
    } catch (x) {
      settlingRef.current = false;
      setErr(x.message);
    }
  }, [db, user, eid, note, commit, toast]);

  const settleRef = useRef(settleIntoLedger);
  settleRef.current = settleIntoLedger;

  // Lắng nghe SSE + polling 3s cho đơn hiện tại (không mở lại kết nối khi state cha đổi)
  useEffect(() => {
    if (!order?.orderCode) return undefined;
    return subscribeQrOrder(order.orderCode, (next) => {
      setOrder(next);
      if (next.status === 'PENDING') {
        setRemainingSec(next.remainingSec);
      } else {
        setRemainingSec(0);
      }
      if (['PAID', 'UNDERPAID', 'OVERPAID'].includes(next.status) && !next.settled) {
        settleRef.current(next);
      }
    });
  }, [order?.orderCode]);

  // Đồng hồ đếm ngược 1 giây/nhịp trên UI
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

  const copyText = async (label, value) => {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(label);
      setTimeout(() => setCopied(''), 1800);
    } catch { /* bỏ qua nếu trình duyệt chặn clipboard */ }
  };

  const handleClose = async () => {
    if (order?.status === 'PENDING') {
      try { await cancelQrOrder(order.orderCode, 'Đóng cửa sổ QR'); } catch { /* bỏ qua */ }
    }
    closeModal();
  };

  const handleSimulate = async (mode) => {
    if (!order?.orderCode || simBusy) return;
    setSimBusy(true);
    setErr('');
    try {
      await simulateQrPayment(order.orderCode, mode);
    } catch (x) {
      setErr(x.message);
    } finally {
      setSimBusy(false);
    }
  };

  const isSuccess = order && ['PAID', 'UNDERPAID', 'OVERPAID'].includes(order.status);
  const isLate = order?.status === 'LATE_PAID';
  const isExpired = order?.status === 'EXPIRED';
  const urgent = order?.status === 'PENDING' && remainingSec <= 120;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#132347]/40 p-4" onMouseDown={(ev) => ev.target === ev.currentTarget && handleClose()}>
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-none border border-[#e2eaf6] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e8eef9] bg-[#f6f9ff] px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-[#132347]">Thanh toán VietQR · {st.name}</h3>
            <p className="text-xs text-slate-500">Lớp {cls.code} · Liên kết Webhook SePay tự động xác nhận</p>
          </div>
          <button type="button" aria-label="Đóng" onClick={handleClose} className="grid size-8 cursor-pointer place-items-center text-xl text-slate-400 hover:bg-[#e8f0ff] hover:text-[#132347]">×</button>
        </div>

        <div className="overflow-auto px-6 py-5">
          {loading && (
            <div className="py-10 text-center text-sm text-slate-500">
              Đang khởi tạo mã VietQR và phiên thanh toán…
            </div>
          )}

          {err && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <Icon name="triangle-exclamation" className="mt-0.5 text-rose-600" />
              <div>
                <p className="font-semibold">{err}</p>
                {!order && onBack && (
                  <button type="button" onClick={onBack} className="mt-2 cursor-pointer text-xs font-semibold text-blue-700 underline">
                    Quay lại thu thủ công
                  </button>
                )}
              </div>
            </div>
          )}

          {!loading && order && (
            <>
              {/* Thanh trạng thái & đồng hồ đếm ngược 15:00 */}
              {order.status === 'PENDING' && (
                <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 border px-4 py-3 text-sm ${urgent ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50/70 text-[#132347]'}`}>
                  <span className="flex items-center gap-2 font-semibold">
                    <Icon name="clock" className={urgent ? 'text-amber-600' : 'text-blue-600'} />
                    Đang chờ học viên/phụ huynh quét mã chuyển khoản…
                  </span>
                  <span className={`font-mono text-base font-bold ${urgent ? 'text-rose-600' : 'text-blue-700'}`}>
                    Còn lại {fmtTimer(remainingSec)}
                  </span>
                </div>
              )}

              {isExpired && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                  <span className="flex items-center gap-2 font-semibold">
                    <Icon name="triangle-exclamation" className="text-rose-600" />
                    Mã QR đã hết hiệu lực sau {health?.ttlMinutes || 15} phút. Vui lòng tạo mã mới.
                  </span>
                  <Btn sm onClick={startOrder}><Icon name="arrows-rotate" /> Tạo mã QR mới</Btn>
                </div>
              )}

              {isLate && (
                <div className="mb-4 border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-950">
                  <p className="flex items-center gap-2 font-bold text-amber-900">
                    <Icon name="triangle-exclamation" className="text-amber-600" />
                    Phát hiện chuyển khoản muộn sau hạn {health?.ttlMinutes || 15} phút: {vnd(order.paidAmount)}
                  </p>
                  <p className="mt-1 text-xs text-amber-900">
                    Mã giao dịch ngân hàng <b>{order.bankTxnId}</b> đã về tài khoản trung tâm. Kế toán xác nhận ghi nhận để không mất tiền của học viên.
                  </p>
                  {!order.settled ? (
                    <div className="mt-3">
                      <Btn sm onClick={() => settleIntoLedger(order)}>Ghi nhận khoản chuyển muộn ({vnd(order.paidAmount)})</Btn>
                    </div>
                  ) : (
                    <p className="mt-2 font-semibold text-emerald-700">Đã ghi nhận vào hệ thống ({order.receiptNo || 'Cộng số dư'}).</p>
                  )}
                </div>
              )}

              {isSuccess && (
                <div className="mb-4 border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-950">
                  <p className="flex items-center gap-2 text-base font-bold text-emerald-800">
                    <Icon name="circle-check" className="text-emerald-600" />
                    Thanh toán thành công qua ngân hàng!
                  </p>
                  <p className="mt-1.5">
                    Số tiền nhận được: <b>{vnd(order.paidAmount)}</b> · Mã GD: <span className="font-mono">{order.referenceCode || order.bankTxnId}</span>
                  </p>
                  {settledInfo?.payment && (
                    <p className="mt-1">
                      Đã tự động lập phiếu thu <b>{settledInfo.payment.no}</b> ({vnd(settledInfo.applied)}).
                      {' '}Trạng thái đăng ký hiện tại: <b>{by(db, 'enrollments', eid)?.status}</b>.
                    </p>
                  )}
                  {settledInfo?.excess > 0 && (
                    <p className="mt-1 font-semibold text-blue-800">
                      Khoản chuyển dư {vnd(settledInfo.excess)} đã tự động cộng vào Số dư học viên ({st.name}).
                    </p>
                  )}
                  {order.status === 'UNDERPAID' && (
                    <p className="mt-1 text-amber-900">
                      Lưu ý: Học viên chuyển thiếu {vnd(order.underpaidAmount)} so với yêu cầu ({vnd(order.amount)}). Hệ thống đã ghi nhận đúng số tiền thực nhận.
                    </p>
                  )}
                  {settledInfo?.payment && (
                    <div className="mt-3">
                      <Btn sm v="ghost" onClick={() => printReceipt(db, settledInfo.payment)}>
                        <Icon name="print" /> In biên lai A5 ({settledInfo.payment.no})
                      </Btn>
                    </div>
                  )}
                </div>
              )}

              {/* Khối hiển thị Mã VietQR + Thông tin chuyển khoản */}
              <div className="grid gap-5 sm:grid-cols-[230px_1fr]">
                <div className="flex flex-col items-center justify-center border border-[#dce6f7] bg-[#f8faff] p-3">
                  <img
                    src={order.qrUrl}
                    alt={`Mã VietQR ${order.orderCode}`}
                    className={`h-52 w-52 object-contain bg-white p-1.5 border border-slate-200 ${isExpired ? 'opacity-30 grayscale' : ''}`}
                  />
                  <span className="mt-2 text-[11px] text-slate-500">Quét bằng mọi ứng dụng ngân hàng (VietQR)</span>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Ngân hàng</span>
                    <span className="font-bold text-[#132347]">{order.bank}</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Số tài khoản</span>
                    <span className="flex items-center gap-2 font-mono font-bold text-[#132347]">
                      {order.account}
                      <button type="button" onClick={() => copyText('acc', order.account)} className="cursor-pointer text-xs font-sans font-semibold text-blue-700 hover:underline">
                        {copied === 'acc' ? 'Đã chép' : 'Sao chép'}
                      </button>
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Chủ tài khoản</span>
                    <span className="font-semibold text-[#132347] text-right">{order.accountName}</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500">Số tiền</span>
                    <span className="text-base font-bold text-blue-700">{vnd(order.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between bg-[#eef4ff] px-3 py-2 border border-blue-200">
                    <div>
                      <div className="text-[11px] text-slate-500">Nội dung chuyển khoản (bắt buộc giữ nguyên)</div>
                      <div className="font-mono text-base font-bold tracking-wider text-[#0f295c]">{order.orderCode}</div>
                    </div>
                    <button type="button" onClick={() => copyText('code', order.orderCode)} className="cursor-pointer bg-white border border-blue-300 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                      {copied === 'code' ? 'Đã chép' : 'Sao chép'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {health?.sepayConfigured
                      ? 'Đã kết nối Webhook SePay thật. Tiền về tài khoản sẽ tự lập phiếu thu trong 3–10 giây.'
                      : 'Chế độ thử nghiệm cục bộ (chưa cấu hình .env SePay). Có thể dùng thanh giả lập bên dưới để test.'}
                  </p>
                </div>
              </div>

              {/* Thanh giả lập chỉ hiện ở môi trường DEV (ALLOW_SIMULATE=1) */}
              {health?.allowSimulate && order.status === 'PENDING' && (
                <div className="mt-5 border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                    Mô phỏng Webhook SePay (chế độ phát triển / demo không cần chuyển tiền thật)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Btn sm v="pri" disabled={simBusy} onClick={() => handleSimulate('exact')}>Giả lập CK đủ ({vnd(order.amount)})</Btn>
                    <Btn sm v="ghost" disabled={simBusy} onClick={() => handleSimulate('underpaid')}>CK thiếu 50%</Btn>
                    <Btn sm v="ghost" disabled={simBusy} onClick={() => handleSimulate('overpaid')}>CK dư +200.000đ</Btn>
                    <Btn sm v="ghost" disabled={simBusy} onClick={() => handleSimulate('late')}>CK muộn sau 15p</Btn>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#e8eef9] bg-[#f8faff] px-6 py-3.5">
          {onBack && !isSuccess ? (
            <Btn v="ghost" onClick={async () => { if (order?.status === 'PENDING') { try { await cancelQrOrder(order.orderCode, 'Chuyển sang thu thủ công'); } catch {} } onBack(); }}>
              ← Quay lại thu thủ công
            </Btn>
          ) : <span />}
          <Btn v={isSuccess ? 'pri' : 'ghost'} onClick={handleClose}>{isSuccess ? 'Hoàn tất' : 'Đóng'}</Btn>
        </div>
      </div>
    </div>
  );
}
