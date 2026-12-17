const groupBy = (rows, key) => {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
};
const debitKey = (enrollmentId, date, amount) => JSON.stringify([enrollmentId, date, amount]);
const total = (parts) => parts.reduce((sum, part) => sum + part.amount, 0);
const tracked = (row) => Array.isArray(row.allocations) && row.allocations.every((part) => typeof part.branchId === 'string')
  && total(row.allocations) === Math.abs(row.amount);
const refundBranches = (row, parts) => parts.map((part) => ({ ...part, branchId: part.branchId || row.branchId || '' }));

// Đọc theo thứ tự ghi sổ để cả giao dịch cũ và mới dùng cùng nguồn số dư.
export function balanceHistory(db) {
  const entries = groupBy(db.ledger || [], (row) => row.studentId);
  const payments = groupBy(db.payments.filter((p) => p.type === 'Trừ số dư'), (p) => p.studentId);
  const classes = new Map(db.classes.map((c) => [c.id, c]));
  const enrollments = new Map(db.enrollments.map((e) => [e.id, e]));
  const accounts = new Map();

  function account(studentId) {
    if (accounts.has(studentId)) return accounts.get(studentId);
    const buckets = [], usedByPayment = new Map(), refunded = new Map();
    let first = 0, available = 0;
    const receipts = payments.get(studentId) || [];
    const byId = new Map(receipts.map((p) => [p.id, p]));
    const byDebit = groupBy(receipts, (p) => debitKey(p.enrollmentId, p.date, p.amount));
    const byNumber = groupBy(receipts, (p) => p.no);
    const linkedDebits = new Set((entries.get(studentId) || []).filter((row) => row.type === 'Trừ số dư học phí' && row.paymentId).map((row) => row.paymentId));
    const unknown = { termId: '', branchId: '' };
    const credit = (source, amount) => {
      if (amount <= 0) return;
      buckets.push({ ...source, amount });
      available += amount;
    };
    const debit = (amount) => {
      const parts = new Map();
      const add = (source, value) => {
        const key = JSON.stringify([source.termId, source.branchId]);
        const prev = parts.get(key);
        if (prev) prev.amount += value;
        else parts.set(key, { termId: source.termId, branchId: source.branchId, amount: value });
      };
      while (amount > 0 && first < buckets.length) {
        const bucket = buckets[first], taken = Math.min(amount, bucket.amount);
        add(bucket, taken);
        amount -= taken; bucket.amount -= taken; available -= taken;
        if (!bucket.amount) first++;
      }
      if (amount > 0) add(unknown, amount);
      return [...parts.values()];
    };
    const reconcile = (balance) => {
      if (balance > available) credit(unknown, balance - available);
      else if (balance < available) debit(available - balance);
    };
    for (const row of entries.get(studentId) || []) {
      if (Number.isFinite(row.balanceAfter)) reconcile(row.balanceAfter - row.amount);
      if (row.amount > 0) {
        if (row.type === 'Hoàn lại do hủy phiếu thu') {
          // Phiếu cũ lưu số phiếu trong ghi chú, phiếu mới mang mã thanh toán.
          const candidates = (byNumber.get(row.note) || []).filter((p) => p.enrollmentId === row.ref && p.amount === row.amount);
          const payment = byId.get(row.paymentId) || (candidates.length === 1 ? candidates[0] : null);
          const source = tracked(row) ? row.allocations : usedByPayment.get(payment?.id);
          for (const part of source || [{ ...unknown, amount: row.amount }]) credit(part, part.amount);
        } else {
          const cls = classes.get(enrollments.get(row.ref)?.classId);
          credit({ termId: cls?.termId || '', branchId: row.branchId || cls?.branchId || '' }, row.amount);
        }
      } else {
        const parts = debit(-row.amount);
        if (row.type === 'Trừ số dư học phí') {
          const possible = byDebit.get(debitKey(row.ref, row.date, -row.amount)) || [];
          const payment = byId.get(row.paymentId) || possible.find((p) => !linkedDebits.has(p.id) && !usedByPayment.has(p.id));
          if (payment) usedByPayment.set(payment.id, tracked(row) ? row.allocations : parts);
        }
        if (row.type === 'Hoàn tiền') {
          const cls = classes.get(enrollments.get(row.ref)?.classId);
          const classification = tracked(row) ? row.allocations : Number.isFinite(row.balanceAfter) ? parts
            : row.allocations || [{ termId: cls?.termId || '', branchId: cls?.branchId || '', amount: -row.amount }];
          refunded.set(row.id, refundBranches(row, classification));
        }
      }
    }
    const result = { debit, reconcile, refunded, usedByPayment };
    accounts.set(studentId, result);
    return result;
  }
  return {
    draw(student, amount) {
      const history = account(student.id);
      history.reconcile(student.balance || 0);
      return history.debit(amount);
    },
    sourceForPayment(payment) {
      return account(payment.studentId).usedByPayment.get(payment.id)
        || [{ termId: '', branchId: '', amount: payment.amount }];
    },
    refundParts(row) {
      return account(row.studentId).refunded.get(row.id) || [];
    },
  };
}

export function refundLedger(db, branchId) {
  let history;
  return (db.ledger || []).filter((row) => row.type === 'Hoàn tiền').flatMap((row) => {
    const parts = tracked(row) ? refundBranches(row, row.allocations)
      : (history ||= balanceHistory(db)).refundParts(row);
    const allocations = parts.filter((part) => !branchId || part.branchId === branchId);
    if (branchId && !allocations.length) return [];
    return [{ ...row, amount: -total(allocations), allocations, ...(branchId ? { branchId } : {}) }];
  });
}
