import { useState } from 'react';
import { useStore } from './store.jsx';
import { cx } from './lib/util.js';
import { confetti } from './fx.jsx';
import { Icon } from './icons.jsx';

const V = {
  pri: 'bg-[#2557d6] border border-[#1d46b3] text-white hover:bg-[#1d46b3]',
  navy: 'fintora-btn',
  ghost: 'bg-white border border-[#cbd5e1] text-[#1e293b] hover:border-[#94a3b8] hover:bg-[#f8fafc]',
  ok: 'bg-[#047857] border border-[#065f46] text-white hover:bg-[#065f46]',
  bad: 'bg-[#be123c] border border-[#9f1239] text-white hover:bg-[#9f1239]',
  warn: 'bg-[#fffbeb] border border-[#f59e0b]/60 text-[#92400e] hover:bg-[#fef3c7]',
  line: 'bg-white border border-[#cbd5e1] text-[#1e293b] hover:border-[#94a3b8] hover:bg-[#f8fafc]',
};
const btnCls = (v, sm, extra) => cx('inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-none font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50', sm ? 'px-3 py-1.5 text-[13px]' : 'px-4 py-2 text-sm', V[v || 'pri'], extra);
export const Btn = ({ v, sm, className, type = 'button', ...p }) => <button type={type} {...p} className={btnCls(v, sm, className)} />;
export const LinkBtn = ({ v, sm, className, ...p }) => <a {...p} className={btnCls(v, sm, className)} />;

const BC = {
  'Mở đăng ký': 'blue', 'Đã hủy': 'red', 'Đang học': 'green', 'Chờ đóng phí': 'amber', 'Đã xác nhận': 'green', 'Bảo lưu': 'gray', 'Hoàn thành': 'green',
  'Chờ xác nhận': 'amber', 'Chờ duyệt': 'amber', 'Đã duyệt': 'green', 'Từ chối': 'red', 'Hoạt động': 'green', 'Ngừng': 'red', 'Đang dạy': 'green', 'Đang làm': 'green', 'Nghỉ': 'red', 'Đang bảo lưu': 'gray',
  'Đã học lại': 'gray', 'Hết hạn': 'red', 'Mới': 'amber', 'Đã liên hệ': 'gray', 'Đã tạo hồ sơ': 'gray', 'Đã ghi danh': 'green',
  'Đã hẹn': 'blue', 'Không đến': 'red', 'Hồ sơ liên cơ sở': 'gray',
  'Có mặt': 'green', 'Đi muộn': 'amber', 'Nghỉ có phép': 'gray', 'Vắng': 'red', 'Học bù': 'blue', 'Đã học': 'green', 'Đủ điều kiện mở': 'green', 'Hôm nay': 'blue',
};
const BCL = {
  gray: 'bg-[#f1f5f9] text-[#334155] border border-[#cbd5e1]',
  blue: 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]',
  green: 'bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0]',
  amber: 'bg-[#fffbeb] text-[#b45309] border border-[#fde68a]',
  red: 'bg-[#fff1f2] text-[#be123c] border border-[#fecdd3]',
  purple: 'bg-[#f1f5f9] text-[#334155] border border-[#cbd5e1]',
  teal: 'bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0]',
};
const PENDING = ['Chờ duyệt', 'Mới', 'Chờ đóng phí', 'Chờ xác nhận'];
export const Badge = ({ t, c }) => (
  <span className={cx('inline-flex items-center gap-1.5 rounded-none px-2.5 py-0.5 text-[12.5px] font-semibold whitespace-nowrap', BCL[c || BC[t] || 'gray'])}>
    {PENDING.includes(t) && <i className="size-1.5 rounded-none bg-current" />}
    {t}
  </span>
);

export const Card = ({ className, ...p }) => <div {...p} className={cx('rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft', className)} />;
export const Note = ({ children }) => (
  <div className="mb-4 rounded-none border border-[#d6dfec] border-l-[3px] border-l-[#2557d6] bg-white px-4 py-3.5 text-sm text-[#334155] flex items-start gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
    <Icon name="circle-info" size={18} className="text-[#2557d6] mt-0.5 flex-shrink-0" />
    <div className="flex-1 leading-relaxed">{children}</div>
  </div>
);
export const Empty = ({ children }) => <div className="p-8 text-center text-sm text-[#64748b] font-medium">{children}</div>;
export const H3 = ({ children }) => <h3 className="font-display mb-3 text-[17px] font-bold text-[#0f172a] flex items-center gap-2">{children}</h3>;
export const Bar = ({ v, max, c }) => (
  <div className="h-2 min-w-[90px] overflow-hidden rounded-none bg-[#e2e8f0]">
    <i className={cx('block h-full rounded-none', c || 'bg-[#2557d6]')} style={{ width: `${Math.min(100, max ? (v / max) * 100 : 0)}%` }} />
  </div>
);
export const Meter = ({ v, min }) => <Bar v={v} max={min} c={v >= min ? 'bg-[#047857]' : 'bg-[#d97706]'} />;

export function Table({ head, rows, right = [] }) {
  return (
    <div className="table-card mb-5 overflow-hidden rounded-none border border-[#d6dfec] bg-white shadow-soft">
      <div className="overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-[#f8fafc] border-b border-[#dfe6f0]">
              {head.map((h, i) => (
                <th key={i} className={cx('px-4 py-3.5 text-[12px] font-bold tracking-wider whitespace-nowrap text-[#475569] uppercase', right.includes(i) ? 'text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e8edf5] [&_td]:px-4 [&_td]:py-3.5 [&_td]:align-middle [&_td:first-child]:whitespace-nowrap [&_tr:hover]:bg-[#f8fafd]">
            {rows.length ? rows : <tr><td colSpan={head.length}><Empty>Chưa có dữ liệu.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const INP = 'w-full rounded-none border border-[#cbd5e1] bg-white px-3.5 py-2.5 text-sm font-medium text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#2557d6] focus:ring-3 focus:ring-[#dbeafe] focus:outline-none';
export const Fld = ({ label, children }) => <label className="mb-3 flex flex-col gap-1.5 text-sm font-semibold text-[#334155]"><span>{label}</span>{children}</label>;
export const In = ({ className, ...p }) => <input {...p} className={cx(INP, className)} />;
export const Area = ({ className, ...p }) => <textarea rows={3} {...p} className={cx(INP, className)} />;
export const Sel = ({ options, ph, className, ...p }) => (
  <select {...p} className={cx(INP, className)}>
    {ph !== undefined && <option value="">{ph}</option>}
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
);
export const Filter = ({ className, ...p }) => <Sel {...p} className={cx('!w-auto min-w-[160px]', className)} />;

/* Hộp thoại xác nhận */
export function Confirm({ title, message, ok = 'Xác nhận', danger, onConfirm }) {
  const { closeModal } = useStore();
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#132347]/35 p-4" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div role="alertdialog" className="w-full max-w-md rounded-none bg-white p-6 shadow-xl border border-[#e2eaf6]">
        <div className={cx('mb-3.5 grid size-12 place-items-center rounded-none text-xl shadow-inner', danger ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-blue-50 text-blue-600 border border-blue-100')}>
          {danger ? <Icon name="triangle-exclamation" /> : <Icon name="circle-question" />}
        </div>
        <h3 className="text-xl font-extrabold text-slate-900">{title}</h3>
        {message && <p className="mt-2 text-slate-600 leading-relaxed text-sm">{message}</p>}
        <div className="mt-6 flex justify-end gap-2.5">
          <Btn v="ghost" onClick={closeModal}>Hủy</Btn>
          <Btn autoFocus v={danger ? 'bad' : 'pri'} onClick={() => { closeModal(); onConfirm(); }}>{ok}</Btn>
        </div>
      </div>
    </div>
  );
}

export const useAsk = () => { const { openModal } = useStore(); return (o) => openModal(<Confirm {...o} />); };

/* Hộp thoại có biểu mẫu */
export function Form({ title, children, onSubmit, ok = 'Lưu', lg, confirm, celebrate, onDone, commitOpts, submitDisabled }) {
  const { closeModal, commit, toast } = useStore();
  const [err, setErr] = useState(''), [asking, setAsking] = useState(false);
  const submit = (e) => {
    e.preventDefault(); if (!onSubmit || submitDisabled) return;
    if (confirm && !asking) { setErr(''); setAsking(true); return; }
    try {
      const msg = onSubmit(new FormData(e.target));
      if (commit(msg || title, commitOpts)) {
        closeModal();
        toast(msg || 'Đã lưu', 'ok');
        if (celebrate) confetti();
        if (onDone) onDone();
      } else {
        setAsking(false);
      }
    } catch (x) {
      setErr(x.message);
      setAsking(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#132347]/35 p-4" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className={cx('flex max-h-[92vh] w-full flex-col rounded-none bg-white shadow-xl border border-[#e2eaf6] overflow-hidden', lg ? 'max-w-4xl' : 'max-w-xl')}>
        <div className="flex items-center justify-between border-b border-[#e8eef9] bg-[#f6f9ff] px-6 py-4">
          <h3 className="text-lg font-bold text-[#132347]">{title}</h3>
          <button type="button" aria-label="Đóng" onClick={closeModal} className="grid size-8 place-items-center rounded-none text-slate-400 hover:bg-[#e8f0ff] hover:text-[#132347] cursor-pointer text-xl">
            ×
          </button>
        </div>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <div className="overflow-auto px-6 py-5">{children}</div>
          {err && <div className="px-6 pb-3 font-semibold whitespace-pre-wrap text-rose-600 text-sm bg-rose-50/70 py-2 mx-6 mb-3 rounded-none border border-rose-200 flex items-center gap-2"><Icon name="triangle-exclamation" />{err}</div>}
          {asking ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-amber-200 bg-amber-50 px-6 py-4">
              <span className="mr-auto font-semibold text-amber-900 text-sm flex items-center gap-1.5"><Icon name="triangle-exclamation" className="text-amber-600" />{confirm}</span>
              <Btn v="ghost" onClick={() => setAsking(false)}>Quay lại</Btn>
              <Btn type="submit" autoFocus disabled={submitDisabled}>Xác nhận</Btn>
            </div>
          ) : (
            <div className="flex justify-end gap-2.5 border-t border-[#e8eef9] bg-[#f8faff] px-6 py-4">
              <Btn v="ghost" onClick={closeModal}>{onSubmit ? 'Hủy' : 'Đóng'}</Btn>
              {onSubmit && <Btn type="submit" disabled={submitDisabled}>{ok}</Btn>}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

export const Row2 = ({ children }) => <div className="grid gap-x-4 sm:grid-cols-2">{children}</div>;

export const PAGE_SIZE = 15;
export function paginate(list, page, setPage, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(list.length / size)), cur = Math.min(page, pages);
  const pager = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
      <span>{list.length} bản ghi · trang {cur}/{pages}</span>
      <div className="flex gap-1.5">
        <Btn v="ghost" sm disabled={cur <= 1} onClick={() => setPage(cur - 1)}>‹ Trước</Btn>
        <Btn v="ghost" sm disabled={cur >= pages} onClick={() => setPage(cur + 1)}>Sau ›</Btn>
      </div>
    </div>
  );
  return { rows: list.slice((cur - 1) * size, cur * size), pager };
}
