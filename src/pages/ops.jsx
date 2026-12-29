/* ops.jsx – Thu chi & lãi lỗ, Nhắc phụ huynh qua Zalo/SMS */
import { useState } from 'react';
import { Btn, Badge, Card, Note, H3, Bar, Table, In, Sel, Filter, Form, Fld, Row2, Area, LinkBtn } from '../ui.jsx';
import { useStore } from '../store.jsx';
import { R, U } from '../lib/rules.js';
import { by, vnd, dmy, downloadXlsx } from '../lib/util.js';
import { Icon } from '../icons.jsx';
import { Head } from './pages.jsx';
import { SITE } from '../site.config.js';
import { FinanceTrendChart, DonutChart } from '../charts.jsx';
import { branchOfUser } from '../lib/access.js';

/* ---------------- Thu chi & lãi lỗ ---------------- */
function ExpenseForm() {
  const { db, user } = useStore();
  const scope = branchOfUser(user);
  return (
    <Form title="Ghi khoản chi" ok="Ghi khoản chi" onSubmit={(fd) => R.addExpense(db, user, Object.fromEntries(fd))}>
      <Row2>
        <Fld label="Ngày chi"><In required type="date" name="date" defaultValue={U.today()} max={U.today()} /></Fld>
        <Fld label="Số tiền (đ)"><In required type="number" name="amount" min="1" step="1" placeholder="vd 15000000" /></Fld>
        <Fld label="Hạng mục"><Sel required name="category" options={R.EXPENSE_CATS.map((c) => [c, c])} ph="Chọn hạng mục" /></Fld>
        <Fld label="Chi nhánh"><Sel name="branchId" defaultValue={scope} options={db.branches.map((b) => [b.id, b.name])} ph={scope ? undefined : 'Chi chung toàn trung tâm'} /></Fld>
      </Row2>
      <Fld label="Nội dung (vd: lương GV tháng 11, tiền nhà Q4)"><In name="note" maxLength={300} /></Fld>
    </Form>
  );
}

export function Finance({ id }) {
  const { db, user, openModal } = useStore();
  const today = U.today(), [from, setFrom] = useState(today.slice(0, 7) + '-01'), [to, setTo] = useState(today), [branchId, setBranchId] = useState('');
  if (!R.canView(user, 'finance')) return <Note>Không có quyền truy cập.</Note>;
  if (id === 'payroll') return R.canView(user, 'pay') ? <Payroll /> : <Note>Chỉ quản lý, kế toán và chủ trung tâm có quyền xem bảng thù lao.</Note>;
  const can = R.can(user, 'finance'), canViewPay = R.canView(user, 'pay'), r = R.pnl(db, { from, to, branchId }), maxCat = Math.max(1, ...r.byCat.map((x) => x.amount));
  const preset = (k) => {
    const d = U.parse(today);
    if (k === 'month') { setFrom(today.slice(0, 7) + '-01'); setTo(today); }
    if (k === 'last') { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1), b = new Date(d.getFullYear(), d.getMonth(), 0); setFrom(U.iso(a)); setTo(U.iso(b)); }
    if (k === 'quarter') { setFrom(U.iso(new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1))); setTo(today); }
    if (k === 'year') { setFrom(`${d.getFullYear()}-01-01`); setTo(today); }
  };
  const voidIt = (x) => openModal(<Form title="Hủy khoản chi" ok="Hủy khoản chi" onSubmit={(fd) => R.deleteExpense(db, user, x.id, fd.get('reason'))}><p className="mb-3 text-sm text-slate-600">{dmy(x.date)} · {x.category} · <b>{vnd(x.amount)}</b>. Khoản chi bị hủy vẫn được giữ trong lịch sử.</p><Fld label="Lý do hủy (bắt buộc)"><In required name="reason" placeholder="vd: ghi trùng" /></Fld></Form>);
  const exportXlsx = () => downloadXlsx(`thu-chi-${from}-${to}`, [
    { name: 'Lãi lỗ', header: 2, rows: [[`Báo cáo thu chi ${dmy(from)} – ${dmy(to)}${branchId ? ' · ' + by(db, 'branches', branchId).name : ''}`], [], ['Tháng', 'Tiền thu học phí', 'Hoàn tiền', 'Chi phí', 'Lãi / lỗ'], ...r.byMonth.map((m) => [m.month, m.revenue, m.refunded, m.spent, m.profit]), ['Tổng', r.revenue, r.refunded, r.spent, r.profit]] },
    { name: 'Khoản chi', header: 0, rows: [['Ngày', 'Hạng mục', 'Chi nhánh', 'Số tiền', 'Nội dung', 'Người ghi'], ...r.expenses.map((x) => [dmy(x.date), x.category, x.branchId ? by(db, 'branches', x.branchId).name : 'Chung', x.amount, x.note, x.by])] },
  ]);
  const Kpi = ({ label, v, tone = 'text-[#132347]', sub }) => <Card><span className="mb-1.5 block text-[13.5px] font-semibold text-[#52627e]">{label}</span><b className={`text-2xl font-extrabold ${tone}`}>{v}</b>{sub && <span className="mt-1.5 block text-[13px] text-[#64748b]">{sub}</span>}</Card>;
  return (
    <>
      <Head title="Thu chi & lãi lỗ">
        {canViewPay && <LinkBtn v="ghost" href="#/app/finance/payroll">Bảng thù lao</LinkBtn>}
        <Btn v="ghost" className="no-print" onClick={exportXlsx}><Icon name="file-xls" className="mr-1.5" /> Xuất Excel</Btn>
        {can && <Btn className="no-print" onClick={() => openModal(<ExpenseForm />)}>+ Ghi khoản chi</Btn>}
      </Head>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2.5">
        {[['month', 'Tháng này'], ['last', 'Tháng trước'], ['quarter', 'Quý này'], ['year', 'Năm nay']].map(([k, l]) => <Btn key={k} sm v="ghost" onClick={() => preset(k)}>{l}</Btn>)}
        <label className="flex items-center gap-1.5 text-sm text-[#475569]">Từ <In type="date" className="w-auto" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 text-sm text-[#475569]">đến <In type="date" className="w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        {!branchOfUser(user) && <Filter value={branchId} onChange={(e) => setBranchId(e.target.value)} ph="Toàn trung tâm" options={db.branches.map((b) => [b.id, b.name])} />}
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Tiền thu học phí" v={vnd(r.revenue)} sub="Phiếu thu chưa hủy (không gồm trừ số dư)" />
        <Kpi label="Hoàn tiền" v={vnd(r.refunded)} sub={branchId ? 'Hoàn tiền gắn chi nhánh này' : 'Hoàn số dư cho học viên'} />
        <Kpi label="Chi phí" v={vnd(r.spent)} sub={`${r.expenses.length} khoản chi`} />
        <Kpi label={r.profit >= 0 ? 'Lãi' : 'Lỗ'} v={vnd(r.profit)} tone={r.profit < 0 ? 'text-[#b42c43]' : 'text-[#132347]'} sub={r.margin == null ? 'Chưa có doanh thu' : `Biên lợi nhuận ${r.margin}%`} />
      </div>
      {branchId && <Note>Báo cáo chi nhánh tính tiền hoàn theo phần số dư phát sinh tại chi nhánh này.</Note>}
      {r.unassignedRefunds > 0 && <Note>Có {vnd(r.unassignedRefunds)} tiền hoàn chưa xác định được cơ sở. Số tiền này được tính vào báo cáo toàn trung tâm.</Note>}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <FinanceTrendChart
          title="Xu hướng Thu – Chi & Lãi/Lỗ theo tháng"
          sub="Cột so sánh tiền vào/ra, đường đậm thể hiện lãi/lỗ ròng"
          months={r.byMonth}
        />
        <DonutChart
          title="Cơ cấu chi phí theo hạng mục"
          sub="Tỷ trọng từng nhóm chi trong kỳ đã chọn"
          items={r.byCat.map((x) => ({ label: x.cat, value: x.amount }))}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div><H3>Theo tháng</H3><Table head={['Tháng', 'Thu', 'Hoàn', 'Chi', 'Lãi / lỗ']} right={[1, 2, 3, 4]} rows={r.byMonth.map((m) => <tr key={m.month}><td>{m.month.slice(5)}/{m.month.slice(0, 4)}</td><td className="text-right">{vnd(m.revenue)}</td><td className="text-right">{vnd(m.refunded)}</td><td className="text-right">{vnd(m.spent)}</td><td className={`text-right font-bold ${m.profit >= 0 ? 'text-[#132347]' : 'text-[#b42c43]'}`}>{vnd(m.profit)}</td></tr>)} /></div>
        <div><H3>Chi phí theo hạng mục</H3><Table head={['Hạng mục', 'Số tiền', '']} right={[1]} rows={r.byCat.map((x) => <tr key={x.cat}><td>{x.cat}</td><td className="text-right font-semibold">{vnd(x.amount)}</td><td className="w-40"><Bar v={x.amount} max={maxCat} c="bg-[#3458c4]" /></td></tr>)} /></div>
      </div>
      <H3>Các khoản chi</H3>
      <Table head={['Ngày', 'Hạng mục', 'Chi nhánh', 'Số tiền', 'Nội dung', 'Người ghi', '']} right={[3]} rows={r.expenses.map((x) => <tr key={x.id}><td>{dmy(x.date)}</td><td>{x.category}</td><td>{x.branchId ? by(db, 'branches', x.branchId).name : 'Chung'}</td><td className="text-right font-semibold">{vnd(x.amount)}</td><td>{x.note}</td><td>{x.by}</td><td>{can && <Btn sm v="ghost" onClick={() => voidIt(x)}>Hủy</Btn>}</td></tr>)} />
      <p className="mt-3 text-sm text-slate-500">Lãi lỗ tính theo dòng tiền thực thu và thực chi. Sau khi trả thù lao, ghi số tiền đã trả vào khoản chi tương ứng.</p>
    </>
  );
}

function Payroll() {
  const { db, user } = useStore();
  const thisMonth = U.today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { rows, details } = R.payroll(db, user, month);
  const units = Object.fromEntries(R.STAFF_RATE_UNITS);
  const exportXlsx = () => downloadXlsx(`thu-lao-${month}`, [
    { name: 'Tổng hợp', header: 0, rows: [
      ['Họ tên', 'Vai trò', 'Ca được duyệt', 'Phút', 'Ca thiếu mức lương', 'Thù lao đã tính'],
      ...rows.map((r) => [r.name, r.role, r.count, r.minutes, r.unpriced, r.amount]),
    ] },
    { name: 'Chi tiết', header: 0, rows: [
      ['Ngày', 'Lớp', 'Họ tên', 'Vai trò', 'Phút', 'Cách tính', 'Mức lương', 'Thù lao'],
      ...details.map((x) => [dmy(x.date), x.classCode, x.name, x.role, x.minutes, units[x.unit] || '', x.rate ?? '', x.amount ?? '']),
    ] },
  ]);
  return <>
    <Head title="Thù lao giảng dạy"><LinkBtn v="ghost" href="#/app/finance">Về thu chi</LinkBtn><Btn v="ghost" onClick={exportXlsx}>Xuất Excel</Btn></Head>
    <div className="mb-4 max-w-44"><Fld label="Tháng"><In type="month" value={month} max={thisMonth} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} /></Fld></div>
    <Note>Chỉ tính ca đã duyệt. Mức lương theo ca hoặc giờ được lưu khi xác nhận. Nếu ca cũ thiếu mức lương, quản lý có thể đặt mức lương trong Danh mục và xác nhận lại ca.</Note>
    <Table head={['Nhân sự', 'Vai trò', 'Ca được duyệt', 'Số phút', 'Ca thiếu mức lương', 'Thù lao đã tính']} right={[2, 3, 4, 5]} rows={rows.map((r) => <tr key={r.id}>
      <td><b>{r.name}</b></td><td>{r.role}</td><td className="text-right">{r.count}</td><td className="text-right">{r.minutes}</td>
      <td className="text-right">{r.unpriced ? <Badge t={String(r.unpriced)} c="amber" /> : '—'}</td>
      <td className="text-right font-bold">{r.unpriced === r.count ? '—' : vnd(r.amount)}</td>
    </tr>)} />
    <H3>Chi tiết ca</H3>
    <Table head={['Ngày', 'Lớp', 'Nhân sự', 'Số phút', 'Mức lương', 'Thù lao']} right={[3, 4, 5]} rows={details.map((d, i) => <tr key={i}>
      <td>{dmy(d.date)}</td><td>{d.classCode}</td><td>{d.name}</td><td className="text-right">{d.minutes}</td>
      <td className="text-right">{d.rate === null ? 'Chưa đặt' : `${vnd(d.rate)} · ${units[d.unit]}`}</td>
      <td className="text-right">{d.amount === null ? '—' : vnd(d.amount)}</td>
    </tr>)} />
  </>;
}

/* ---------------- Nhắc phụ huynh qua Zalo / SMS ---------------- */
const TYPES = { fee: ['Học phí', 'red'], missed: ['Vắng buổi học', 'amber'], absent: ['Vắng nhiều', 'amber'], start: ['Sắp khai giảng', 'blue'] };
const copy = async (text) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

function EditMsg({ item, onSend }) {
  const [text, setText] = useState(item.text);
  return (
    <Form title={`Tin nhắn cho ${item.st.name}`} ok="Đóng">
      <Fld label={`Gửi tới ${item.to}: ${item.phone || 'chưa có số điện thoại'}`}><Area rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <p className="mb-3 text-xs text-slate-500">{text.length} ký tự{text.length > 160 ? ' · SMS dài sẽ bị tính thành nhiều tin' : ''}</p>
      <div className="flex flex-wrap gap-2"><Btn onClick={() => onSend(item, 'zalo', text)} disabled={!item.phone}>Sao chép & mở Zalo</Btn><Btn v="ghost" onClick={() => onSend(item, 'sms', text)} disabled={!item.phone}>Gửi SMS</Btn><Btn v="ghost" onClick={() => onSend(item, 'copy', text)}>Chỉ sao chép</Btn></div>
    </Form>
  );
}

export function Remind() {
  const { db, user, act, toast, openModal, closeModal } = useStore();
  const [type, setType] = useState(''), [showDone, setShowDone] = useState(false), [review, setReview] = useState(false);
  if (!R.can(user, 'remind')) return <Note>Không có quyền truy cập.</Note>;
  const hotline = SITE.hotline || db.branches[0]?.phone || '';
  const all = R.reminders(db, { center: SITE.fullName, hotline }).filter((item) => R.canRemind(user, item.type));
  const pending = R.pendingExitRequests(db);
  const needsReview = (x) => ['fee', 'start'].includes(x.type) && pending.get(x.e.id)?.type === 'cancel';
  const list = all.filter((x) => (!type || x.type === type) && (showDone || !x.done) && needsReview(x) === review);
  const send = async (item, channel, text = item.text) => {
    if (['fee', 'start'].includes(item.type) && R.pendingExitRequests(db).get(item.e.id)?.type === 'cancel') {
      toast('Đăng ký đang chờ duyệt hủy.', 'err');
      return;
    }
    const phone = item.phone.replace(/\D/g, '');
    if (channel === 'sms') { location.href = `sms:${phone}?body=${encodeURIComponent(text)}`; closeModal(); return; }
    if (channel === 'zalo' && phone) open(`https://zalo.me/${phone}`, '_blank', 'noopener');
    const ok = await copy(text);
    toast(ok ? (channel === 'zalo' ? 'Đã sao chép. Dán tin nhắn vào Zalo và gửi.' : 'Đã sao chép tin nhắn.') : 'Không sao chép được. Hãy sao chép nội dung thủ công.', ok ? 'ok' : 'err');
    if (ok) closeModal();
  };
  const markSent = (item) => openModal(<Form title={`Xác nhận đã nhắc · ${item.st.name}`} ok="Đánh dấu đã gửi"
    onSubmit={(fd) => R.markReminded(db, user, item.key, fd.get('channel'))}>
    <Fld label="Kênh đã gửi"><Sel name="channel" options={ [['Zalo', 'Zalo'], ['SMS', 'SMS'], ['Điện thoại', 'Gọi điện'], ['Khác', 'Kênh khác']] } /></Fld>
  </Form>);
  const count = (t) => all.filter((x) => (!t || x.type === t) && !x.done && needsReview(x) === review).length;
  return (
    <>
      <Head title={user.role === 'accountant' ? 'Nhắc học phí' : 'Nhắc phụ huynh & học viên'} />
      <Note>Mở Zalo hoặc SMS để gửi tin nhắn. Sau khi gửi xong, bấm <b>Đánh dấu đã gửi</b>. Nếu hồ sơ chưa có số phụ huynh, hệ thống dùng số học viên.</Note>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[['', `Tất cả (${count('')})`], ...Object.entries(TYPES).filter(([k]) => R.canRemind(user, k)).map(([k, [l]]) => [k, `${l} (${count(k)})`])].map(([k, l]) => <Btn key={k || 'all'} sm v={type === k ? undefined : 'ghost'} onClick={() => setType(k)}>{l}</Btn>)}
        <Btn sm v={review ? 'warn' : 'ghost'} aria-pressed={review} onClick={() => { setReview(!review); setType(''); }}>Chờ duyệt hủy ({all.filter((x) => needsReview(x) && !x.done).length})</Btn>
        <label className="ml-auto flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Hiện cả tin đã nhắc</label>
      </div>
      <Table head={['Loại', 'Học viên', 'Gửi tới', 'Nội dung', 'Trạng thái', '']} rows={list.map((x) => <tr key={x.key} className={x.done ? 'opacity-60' : ''}>
        <td><Badge t={TYPES[x.type][0]} c={TYPES[x.type][1]} /></td>
        <td className="whitespace-nowrap font-semibold text-[#132347]">{x.st.name}<br /><span className="text-[13px] font-normal text-[#64748b]">{by(db, 'classes', x.e.classId).code}</span></td>
        <td className="whitespace-nowrap">{x.phone || <span className="text-[#b42c43]">Chưa có số</span>}<br /><span className="text-[13px] text-[#64748b]">{x.to}</span></td>
        <td className="max-w-md text-[13.5px] leading-relaxed text-[#475569]"><span className="line-clamp-3">{x.text}</span></td>
        <td className="whitespace-nowrap text-[13px]">{needsReview(x) && <Badge t="Tạm dừng nhắc · Chờ duyệt hủy" c="amber" />}{x.done ? <>Đã nhắc qua {x.done.channel}<br />{dmy(x.done.date)} · {x.done.by}</> : <span className="font-semibold text-[#92580e]">Chưa nhắc</span>}</td>
        <td className="whitespace-nowrap">{!needsReview(x) && <div className="flex gap-1.5"><Btn sm disabled={!x.phone} onClick={() => send(x, 'zalo')}>Zalo</Btn><Btn sm v="ghost" disabled={!x.phone} onClick={() => send(x, 'sms')}>SMS</Btn><Btn sm v="ghost" onClick={() => openModal(<EditMsg item={x} onSend={send} />)}>Sửa tin</Btn>{!x.done && <Btn sm v="ghost" onClick={() => markSent(x)}>Đánh dấu đã gửi</Btn>}</div>}</td>
      </tr>)} />
      {!list.length && <p className="mt-3 text-sm text-slate-500">Không có việc cần nhắc{type ? ' trong mục này' : ''}.</p>}
    </>
  );
}
