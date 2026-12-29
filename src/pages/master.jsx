import { useMemo, useState } from 'react';
import { Btn, Badge, Table, Form, Fld, In, Sel, Row2, H3, Note, Filter, paginate, useAsk } from '../ui.jsx';
import { useStore } from '../store.jsx';
import { R, U, CFG, fail } from '../lib/rules.js';
import { by, vnd, dmy, ROLE, downloadXlsx, readTableFile } from '../lib/util.js';
import { matchesStudent } from '../lib/enrollment-tools.js';
import { Icon } from '../icons.jsx';
import { lookup } from '../lib/management.js';
import { ProfileView } from '../forms.jsx';
import { Head } from './pages.jsx';
import { publicData } from '../lib/site-data.js';
import { BRANCH_ROLES, branchOfManager, branchOfUser, isOwner } from '../lib/access.js';

const teachingStaff = ['teachers', 'assistants'];
/* Xuất dữ liệu công khai cho website tuyển sinh (chép tệp vào thư mục public/ rồi chạy npm run build:web) */
const exportSiteData = (db) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(publicData(db), null, 2)], { type: 'application/json' }));
  a.download = 'site-data.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

const lv = ['A1', 'A2', 'B1', 'B2', 'C1'].map((x) => [x, x]);
const stOpt = (a, b) => () => [[a, a], [b, b]];

/* Cấu hình CRUD chung: cols = cột hiển thị, fields = ô nhập */
export const MASTER = {
  students: { title: 'Học viên', perm: 'student', pre: 'hv', init: { balance: 0, status: 'Hoạt động', level: 'A1' },
    cols: [['code', 'Mã'], ['name', 'Họ tên'], ['dob', 'Ngày sinh', (r) => dmy(r.dob)], ['phone', 'Điện thoại'], ['level', 'Trình độ'], ['balance', 'Số dư', (r) => r.sharedAcrossBranches ? '—' : vnd(r.balance)], ['status', 'Trạng thái', (r) => <Badge t={r.status} />]],
    fields: [{ k: 'code', l: 'Mã học viên (để trống = tự sinh)', req: false }, { k: 'name', l: 'Họ và tên' }, { k: 'dob', l: 'Ngày sinh', t: 'date', maxToday: true }, { k: 'phone', l: 'Điện thoại', t: 'tel' }, { k: 'email', l: 'Email', t: 'email', req: false }, { k: 'level', l: 'Trình độ hiện tại', o: () => lv }, { k: 'status', l: 'Trạng thái', o: stOpt('Hoạt động', 'Ngừng') },
      { k: 'parentName', l: 'Tên phụ huynh (nếu học viên nhỏ tuổi)', req: false }, { k: 'parentPhone', l: 'Điện thoại / Zalo phụ huynh', t: 'tel', req: false }] },
  teachers: { title: 'Giáo viên', perm: 'master', pre: 'gv', init: { status: 'Đang dạy' },
    cols: [['code', 'Mã'], ['name', 'Họ tên'], ['phone', 'Điện thoại'], ['email', 'Email'], ['specialty', 'Chuyên môn'], ['status', 'Trạng thái', (r) => <Badge t={r.status} />]],
    fields: [{ k: 'code', l: 'Mã (để trống = tự sinh)', req: false }, { k: 'name', l: 'Họ và tên' }, { k: 'phone', l: 'Điện thoại' }, { k: 'email', l: 'Email', t: 'email' }, { k: 'specialty', l: 'Chuyên môn' }, { k: 'status', l: 'Trạng thái', o: stOpt('Đang dạy', 'Nghỉ') },
      { k: 'photo', l: 'Ảnh (vd images/gv-ha.jpg, hiện trên trang chủ)', req: false }, { k: 'degree', l: 'Bằng cấp (vd Thạc sĩ TESOL, CELTA)', req: false }, { k: 'ielts', l: 'Điểm IELTS (vd 8.0)', req: false }, { k: 'bio', l: 'Giới thiệu ngắn (1–2 câu)', req: false }] },
  assistants: { title: 'Trợ giảng', perm: 'master', init: { status: 'Đang dạy' },
    cols: [['code', 'Mã'], ['name', 'Họ tên'], ['phone', 'Điện thoại'], ['email', 'Email'], ['status', 'Trạng thái', (r) => <Badge t={r.status === 'Đang dạy' ? 'Đang làm' : 'Nghỉ'} />]],
    fields: [{ k: 'code', l: 'Mã (để trống = tự sinh)', req: false }, { k: 'name', l: 'Họ và tên' }, { k: 'phone', l: 'Điện thoại', t: 'tel' }, { k: 'email', l: 'Email', t: 'email', req: false }, { k: 'status', l: 'Trạng thái', o: () => [['Đang dạy', 'Đang làm'], ['Nghỉ', 'Nghỉ']] }] },
  branches: { title: 'Chi nhánh', perm: 'master', pre: 'br',
    cols: [['code', 'Mã'], ['name', 'Tên'], ['address', 'Địa chỉ'], ['phone', 'Điện thoại']],
    fields: [{ k: 'code', l: 'Mã viết tắt (2 chữ cái)' }, { k: 'name', l: 'Tên chi nhánh' }, { k: 'address', l: 'Địa chỉ' }, { k: 'phone', l: 'Điện thoại' }] },
  rooms: { title: 'Phòng học', perm: 'master', pre: 'rm',
    cols: [['name', 'Phòng'], ['branchId', 'Chi nhánh', (r, db) => by(db, 'branches', r.branchId).name], ['capacity', 'Sức chứa']],
    fields: [{ k: 'branchId', l: 'Chi nhánh', o: (db) => db.branches.map((b) => [b.id, b.name]) }, { k: 'name', l: 'Tên phòng' }, { k: 'capacity', l: 'Sức chứa', t: 'number', min: 1 }] },
  courses: { title: 'Khóa học', perm: 'master', pre: 'co',
    cols: [['code', 'Mã'], ['name', 'Tên khóa'], ['level', 'Cấp độ'], ['fee', 'Học phí', (r) => vnd(r.fee)], ['sessions', 'Số buổi']],
    fields: [{ k: 'code', l: 'Mã khóa' }, { k: 'name', l: 'Tên khóa học' }, { k: 'level', l: 'Cấp độ (chỉ chuyển lớp giữa các khóa cùng cấp độ)', t: 'number' }, { k: 'fee', l: 'Học phí (đ)', t: 'number' }, { k: 'sessions', l: 'Số buổi', t: 'number' }, { k: 'examMax', l: 'Thang điểm thi', o: () => [[100, '100'], [10, '10'], [9, '9 (IELTS)']] }, { k: 'desc', l: 'Mô tả', req: false }] },
  terms: { title: 'Đợt đào tạo', perm: 'master', pre: 'tm',
    cols: [['code', 'Mã'], ['name', 'Tên đợt'], ['start', 'Bắt đầu', (r) => dmy(r.start)], ['end', 'Kết thúc', (r) => dmy(r.end)]],
    fields: [{ k: 'code', l: 'Mã đợt (vd Q1-27)' }, { k: 'name', l: 'Tên đợt' }, { k: 'start', l: 'Bắt đầu', t: 'date' }, { k: 'end', l: 'Kết thúc', t: 'date' }] },
};

const TERM_PRESETS = [3, 6, 9, 12];

export function EditForm({ col, id }) {
  const { db, user } = useStore();
  const M = MASTER[col], r = id ? by(db, col, id) : { ...(M.init || {}) };
  const [termStart, setTermStart] = useState(col === 'terms' ? (r.start || '') : '');
  const [termEnd, setTermEnd] = useState(col === 'terms' ? (r.end || '') : '');
  const applyPreset = (months) => {
    const base = termStart || U.today();
    if (!termStart) setTermStart(base);
    setTermEnd(U.addDays(U.addMonths(base, months), -1));
  };
  return (
    <Form title={`${id ? 'Sửa' : 'Thêm'} – ${M.title}`} confirm={id ? 'Bạn có chắc chắn muốn lưu thay đổi này?' : null} onSubmit={(fd) => R.saveMaster(db, user, col, id, Object.fromEntries(fd))}>
      <Row2>{M.fields.map((f) => (
        <Fld key={f.k} label={f.l}>
          {f.o
            ? <Sel name={f.k} required={f.req !== false} defaultValue={r[f.k]} options={f.o(db)} />
            : col === 'terms' && f.k === 'start'
              ? <In name={f.k} type="date" required value={termStart} onChange={(e) => setTermStart(e.target.value)} />
              : col === 'terms' && f.k === 'end'
                ? <In name={f.k} type="date" required value={termEnd} min={termStart || undefined} onChange={(e) => setTermEnd(e.target.value)} />
                : <In name={f.k} type={f.t || 'text'} required={f.req !== false} defaultValue={r[f.k] ?? ''} min={f.min} max={f.maxToday ? U.today() : f.max} />}
        </Fld>
      ))}</Row2>
      {col === 'terms' && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-[#52627e]">Chọn nhanh thời lượng:</span>
          {TERM_PRESETS.map((m) => {
            const active = !!termStart && termEnd === U.addDays(U.addMonths(termStart, m), -1);
            return (
              <button
                key={m}
                type="button"
                onClick={() => applyPreset(m)}
                className={`cursor-pointer rounded-none border px-3 py-1 text-[13px] font-semibold ${
                  active
                    ? 'border-[#3458c4] bg-[#eef4ff] text-[#2c4eb3]'
                    : 'border-[#d6dfee] bg-white text-[#475569] hover:border-[#b4c5e4] hover:bg-[#f4f7fc] hover:text-[#132347]'
                }`}
              >
                {m} tháng
              </button>
            );
          })}
        </div>
      )}
      {col === 'students' && <Fld label="Cơ sở quản lý hồ sơ">
        <Sel name="branchId" defaultValue={branchOfUser(user) || r.branchId || ''} ph={branchOfUser(user) ? undefined : 'Chưa phân cơ sở'}
          options={db.branches.map((b) => [b.id, b.name])} />
      </Fld>}
    </Form>
  );
}

function StaffTermsForm({ col, id }) {
  const { db, user } = useStore(), person = by(db, col, id);
  const [unit, setUnit] = useState(person.compensation?.unit || 'session');
  const days = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Form title={`Lịch rảnh và mức lương · ${person.name}`} onSubmit={(fd) => {
      const availability = days.map((day) => ({ day, start: fd.get(`start-${day}`), end: fd.get(`end-${day}`) })).filter((a) => a.start || a.end);
      return R.saveStaffTerms(db, user, col, id, { availability, unit: fd.get('unit'), rate: fd.get('rate') });
    }}>
      <p className="mb-3 text-sm text-slate-600">Nếu có khung giờ rảnh, hệ thống chỉ xếp ca trong các khung đã nhập. Để trống cả tuần nếu không giới hạn.</p>
      {days.map((day) => {
        const a = person.availability?.find((x) => x.day === day);
        return <fieldset key={day} className="mb-2 grid grid-cols-[3.5rem_1fr_1fr] items-center gap-2">
          <p className="text-sm font-semibold">{U.DOW[day]}</p>
          <In type="time" name={`start-${day}`} aria-label={`${U.DOW[day]} từ`} defaultValue={a?.start} />
          <In type="time" name={`end-${day}`} aria-label={`${U.DOW[day]} đến`} defaultValue={a?.end} />
        </fieldset>;
      })}
      <div className="mt-4">
        <Row2>
          <Fld label="Cách tính"><Sel name="unit" value={unit} onChange={(e) => setUnit(e.target.value)} options={R.STAFF_RATE_UNITS} /></Fld>
          <Fld label={unit === 'hour' ? 'Mức lương (đ/giờ)' : 'Mức lương (đ/ca)'}><In name="rate" type="number" min="0" step="1" placeholder="Chưa đặt mức lương" defaultValue={person.compensation?.amount ?? ''} /></Fld>
        </Row2>
      </div>
    </Form>
  );
}

export function Crud({ col, rows, extraStudent }) {
  const { db, user, openModal, act } = useStore();
  const M = MASTER[col], can = R.can(user, M.perm), ask = useAsk();
  const del = (id) => {
    if (R.isUsed(db, col, id)) return act(() => R.deleteMaster(db, user, col, id)); // báo lý do không xóa được
    const r = by(db, col, id);
    ask({ title: 'Bạn có chắc chắn muốn xóa?', message: `“${r.name || r.code}” sẽ bị xóa vĩnh viễn và không thể khôi phục.`, ok: 'Xóa', danger: true, onConfirm: () => act(() => R.deleteMaster(db, user, col, id), 'Đã xóa') });
  };
  return (
    <Table head={[...M.cols.map((c) => c[1]), ...(extraStudent ? ['Lớp đang học'] : []), '']} rows={(rows || db[col] || []).map((r) => (
      <tr key={r.id}>
        {M.cols.map(([k, , f]) => <td key={k}>{f ? f(r, db) : r[k]}</td>)}
        {extraStudent && <td>{extraStudent(r) || '—'}</td>}
        <td><div className="flex gap-1.5">
          {col === 'students' && <Btn v="ghost" sm onClick={() => openModal(<ProfileView id={r.id} />)}>Hồ sơ</Btn>}
          {can && teachingStaff.includes(col) && <Btn v="ghost" sm onClick={() => openModal(<StaffTermsForm col={col} id={r.id} />)}>Lịch rảnh & mức lương</Btn>}
          {can && !r.sharedAcrossBranches && <><Btn v="ghost" sm onClick={() => openModal(<EditForm col={col} id={r.id} />)}>Sửa</Btn><Btn v="ghost" sm onClick={() => del(r.id)}>Xóa</Btn></>}
          {r.sharedAcrossBranches && <Badge t="Hồ sơ liên cơ sở" />}
        </div></td>
      </tr>
    ))} />
  );
}


/* ---------- Nhập học viên hàng loạt từ Excel / CSV ---------- */
function ImportStudents() {
  const { db, user, closeModal, act } = useStore();
  const [rows, setRows] = useState(null), [fname, setFname] = useState(''), [err, setErr] = useState('');
  let plan = null, planErr = '';
  if (rows) { try { plan = R.studentImportPlan(db, rows); } catch (e) { planErr = e.message; } }
  const pick = async (e) => {
    const f = e.target.files[0]; setErr(''); setRows(null); setFname(f ? f.name : '');
    if (!f) return;
    try { setRows(await readTableFile(f)); } catch (x) { setErr(x.message); }
  };
  const tpl = () => downloadXlsx('mau-nhap-hoc-vien', [{ name: 'Học viên', header: 0, rows: [R.IMPORT_HEADERS, ['', 'Nguyễn Văn An', '2012-05-17', '0912345678', 'an@example.com', 'A1', 'Hoạt động'], ['', 'Trần Thị Bình', '20/09/2011', '0987654321', '', 'A2', 'Hoạt động']] },
    { name: 'Hướng dẫn', rows: [['Cột', 'Cách điền'], ['Mã', 'Có thể để trống – hệ thống tự cấp (HV0001...).'], ['Họ tên', 'Bắt buộc.'], ['Ngày sinh', 'Bắt buộc. Dạng 2012-05-17 hoặc 17/05/2012.'], ['Điện thoại', 'Bắt buộc (8–16 chữ số). Trùng số với học viên khác chỉ bị cảnh báo.'], ['Email', 'Không bắt buộc.'], ['Trình độ', 'A1, A2, B1, B2 hoặc C1 (để trống = A1).'], ['Trạng thái', 'Hoạt động hoặc Ngừng (để trống = Hoạt động).'], [`Tối đa ${R.IMPORT_MAX} dòng mỗi lần. Dòng lỗi sẽ được bỏ qua, các dòng đúng vẫn được nhập.`]] }]);
  const ok = plan ? plan.filter((p) => p.state !== 'error').length : 0, bad = plan ? plan.length - ok : 0;
  const go = () => { if (act(() => R.importStudents(db, user, rows))) closeModal(); };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#132347]/35 p-4" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-none border border-[#e2eaf6] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-6 py-4"><h3 className="text-xl font-extrabold text-slate-900">Nhập học viên từ Excel</h3><button type="button" aria-label="Đóng" onClick={closeModal} className="grid size-8 cursor-pointer place-items-center rounded-none text-xl text-slate-400 hover:bg-slate-200/60">×</button></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <p className="mb-3 text-sm text-slate-600">Chọn tệp <b>.xlsx</b> hoặc <b>.csv</b> có các cột: Mã, Họ tên, Ngày sinh, Điện thoại, Email, Trình độ, Trạng thái. Chưa có tệp? <button type="button" onClick={tpl} className="cursor-pointer font-bold text-blue-700 underline">Tải file mẫu</button>.</p>
          <input data-testid="import-file" type="file" accept=".xlsx,.csv,.txt" onChange={pick} className="block w-full cursor-pointer rounded-none border border-dashed border-slate-300 bg-slate-50 p-3 text-sm" />
          {(err || planErr) && <div className="mt-3 rounded-none bg-rose-50 p-3 text-sm font-semibold text-rose-700">{err || planErr}</div>}
          {plan && <>
            <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold"><span className="rounded-none bg-emerald-50 px-3 py-1 text-emerald-700">{ok} dòng hợp lệ</span>{bad > 0 && <span className="rounded-none bg-rose-50 px-3 py-1 text-rose-700">{bad} dòng lỗi (sẽ bỏ qua)</span>}<span className="px-1 py-1 text-slate-500">{fname}</span></div>
            <div className="mt-3 max-h-80 overflow-auto rounded-none border border-slate-200"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Dòng</th><th className="px-3 py-2">Họ tên</th><th className="px-3 py-2">Ngày sinh</th><th className="px-3 py-2">Điện thoại</th><th className="px-3 py-2">Kết quả</th></tr></thead>
              <tbody>{plan.map((p) => <tr key={p.line} className="border-t border-slate-100"><td className="px-3 py-1.5 text-slate-400">{p.line}</td><td className="px-3 py-1.5 font-semibold">{p.raw.name}</td><td className="px-3 py-1.5">{p.raw.dob}</td><td className="px-3 py-1.5">{p.raw.phone}</td><td className={`px-3 py-1.5 font-semibold ${p.state === 'error' ? 'text-rose-600' : p.state === 'warn' ? 'text-amber-600' : 'text-emerald-600'}`}>{p.state === 'ok' ? 'Hợp lệ' : p.msg}</td></tr>)}</tbody></table></div>
          </>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4"><Btn v="ghost" onClick={closeModal}>Hủy</Btn><Btn disabled={!ok} onClick={go}>{ok ? `Nhập ${ok} học viên` : 'Nhập'}</Btn></div>
      </div>
    </div>
  );
}

export function Students({ params }) {
  const { db, user, openModal, ver } = useStore();
  const [q, setQ] = useState(params.get('student') || '');
  const [filters, setFilters] = useState({ branch: '', term: '', course: '', level: '', study: params.get('study') || '', status: '' });
  const [page, setPage] = useState(1), [size, setSize] = useState(20);
  const change = (key) => (e) => { setFilters((old) => ({ ...old, [key]: e.target.value })); setPage(1); };
  const { index, debts, reserved, classes } = useMemo(() => {
    const classes = lookup(db.classes), reserved = new Set(db.reservations.filter((r) => R.rvStatus(r) === 'Đang bảo lưu').map((r) => r.enrollmentId));
    const index = new Map(), debts = new Set(R.receivables(db).map(({ e }) => e.id));
    for (const e of db.enrollments) {
      const cls = classes.get(e.classId);
      if (!cls) continue;
      if (!index.has(e.studentId)) index.set(e.studentId, []);
      index.get(e.studentId).push({ e, cls });
    }
    return { index, debts, reserved, classes };
  }, [db, ver]);
  const scope = (row) => (!filters.branch || row.branchId === filters.branch) && (!filters.term || row.termId === filters.term) && (!filters.course || row.courseId === filters.course);
  const inBranch = Boolean(branchOfUser(user));
  const rows = db.students.filter((student) => {
    if (inBranch && student.sharedAcrossBranches) return false;
    if (!matchesStudent(student, q) || (filters.level && student.level !== filters.level) || (filters.status && student.status !== filters.status)) return false;
    const ens = (index.get(student.id) || []).filter(({ cls }) => scope(cls));
    if (filters.study === 'studying') return ens.some(({ e, cls }) => e.status === 'Đã xác nhận' && cls.status === 'Đang học');
    if (filters.study === 'reserved') return ens.some(({ e }) => reserved.has(e.id));
    if (filters.study === 'completed') return ens.some(({ e }) => e.status === 'Hoàn thành');
    if (filters.study === 'debt') return ens.some(({ e }) => debts.has(e.id));
    const inScope = ens.length > 0 || (!filters.term && !filters.course && (!filters.branch || student.branchId === filters.branch));
    if (filters.study === 'unassigned') return inScope && !ens.some(({ e }) => R.LIVE.includes(e.status));
    return inScope;
  }).sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }));
  const currentClasses = (student) => [...new Set((index.get(student.id) || [])
    .filter(({ e, cls }) => scope(cls) && e.status === 'Đã xác nhận' && cls.status === 'Đang học')
    .map(({ e }) => classes.get(e.classId).code))].join(', ');
  const paged = paginate(rows, page, setPage, size);
  return (
    <>
      <Head title="Học viên">
        <Btn v="ghost" className="no-print" onClick={() => downloadXlsx(`hoc-vien-${U.today()}`, [{ name: 'Học viên', header: 0, rows: [['Mã', 'Họ tên', 'Ngày sinh', 'Điện thoại', 'Email', 'Trình độ', 'Số dư', 'Trạng thái', 'Lớp đang học'], ...rows.map((s) => [s.code, s.name, s.dob, s.phone, s.email, s.level, s.sharedAcrossBranches ? '' : s.balance, s.status, currentClasses(s)])] }])}><Icon name="file-xls" className="mr-1.5" /> Xuất Excel</Btn>
        {R.can(user, 'student') && <Btn v="ghost" className="no-print" onClick={() => openModal(<ImportStudents />)}><Icon name="upload" className="mr-1.5" /> Nhập từ Excel</Btn>}
        {R.can(user, 'student') && <Btn onClick={() => openModal(<EditForm col="students" />)}>+ Thêm học viên</Btn>}
      </Head>
      <div className="mb-4 flex flex-wrap gap-2">
        <In type="search" className="max-w-sm" aria-label="Tìm học viên" placeholder="Tên, mã, số học viên hoặc phụ huynh…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Filter aria-label="Chi nhánh học viên" value={filters.branch} onChange={change('branch')} ph="Tất cả chi nhánh" options={db.branches.map((b) => [b.id, b.name])} />
        <Filter aria-label="Khóa học" value={filters.course} onChange={change('course')} ph="Tất cả khóa" options={db.courses.map((c) => [c.id, c.name])} />
        <Filter aria-label="Đợt đào tạo" value={filters.term} onChange={change('term')} ph="Tất cả đợt" options={db.terms.map((t) => [t.id, t.name])} />
        <Filter aria-label="Trình độ" value={filters.level} onChange={change('level')} ph="Mọi trình độ" options={lv} />
        <Filter aria-label="Trạng thái hồ sơ" value={filters.status} onChange={change('status')} ph="Mọi hồ sơ" options={stOpt('Hoạt động', 'Ngừng')()} />
        <Filter aria-label="Tình trạng học" value={filters.study} onChange={change('study')} ph="Mọi tình trạng học" options={ [['studying', 'Đang học'], ['reserved', 'Đang bảo lưu'], ['completed', 'Đã hoàn thành'], ['debt', 'Còn phải thu'], ['unassigned', 'Không có ghi danh hiệu lực trong phạm vi lọc']] } />
        <Filter aria-label="Hồ sơ mỗi trang" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }} options={[20, 50, 100].map((n) => [n, n + ' hồ sơ/trang'])} />
      </div>
      <Crud col="students" rows={paged.rows} extraStudent={currentClasses} />
      {paged.pager}
    </>
  );
}

export function Master() {
  const { db, user, openModal, toast } = useStore();
  const keys = ['teachers', 'assistants', 'branches', 'rooms', 'courses', 'terms'], [t, setT] = useState('teachers');
  return (
    <>
      <Head title="Danh mục" />
      <div className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-[#d6dfec] pb-2">
        {keys.map((k) => (
          <button
            key={k}
            onClick={() => setT(k)}
            className={`cursor-pointer px-4 py-2 text-sm rounded-none ${
              k === t
                ? 'bg-[#2557d6] text-white font-semibold'
                : 'border border-transparent font-medium text-[#475569] hover:bg-white hover:text-[#0f172a]'
            }`}
          >
            {MASTER[k].title}
          </button>
        ))}
        {R.can(user, 'master') && <Btn v="ghost" className="mb-0.5 ml-auto" title="Khóa học, lớp đang mở, cơ sở, giáo viên đang dạy (không có thông tin học viên)" onClick={() => { exportSiteData(db); toast('Đã tải site-data.json. Chép vào thư mục public/ rồi chạy npm run build:web (xem WEBSITE.md).', 'ok'); }}><Icon name="globe" className="mr-1.5" /> Xuất dữ liệu website</Btn>}
        {R.can(user, 'master') && <Btn className="mb-0.5" onClick={() => openModal(<EditForm col={t} />)}>+ Thêm mới</Btn>}
      </div>
      <Crud col={t} />
    </>
  );
}

/* ---------- Nhân viên (tài khoản đăng nhập) ---------- */
function StaffForm({ id, branchId, defaultRole }) {
  const { db, user } = useStore();
  const r = id ? by(db, 'users', id) : { role: defaultRole || (branchId ? 'manager' : 'enroll'), branchId };
  const [role, setRole] = useState(r.role);
  return (
    <Form title={id ? 'Sửa tài khoản nhân viên' : 'Thêm nhân viên'} confirm={id ? 'Bạn có chắc chắn muốn lưu thay đổi này?' : null} onSubmit={(fd) => R.saveUser(db, user, id, Object.fromEntries(fd))}>
      <Row2>
        <Fld label="Họ và tên"><In required name="name" defaultValue={r.name || ''} /></Fld>
        <Fld label="Tên đăng nhập"><In required name="username" defaultValue={r.username || ''} placeholder="vd: nguyenvana" /></Fld>
        <Fld label="Vai trò"><Sel required name="role" value={role} onChange={(e) => setRole(e.target.value)} options={Object.entries(ROLE)} /></Fld>
        <Fld label={id && !r.pendingSetup ? 'Mật khẩu mới (để trống = giữ nguyên)' : 'Mật khẩu (tối thiểu 6 ký tự)'}><In required={!id || r.pendingSetup} minLength={6} name="password" type="password" autoComplete="new-password" /></Fld>
      </Row2>
      {BRANCH_ROLES.includes(role) && <Fld label="Cơ sở phụ trách">
        <Sel key={role} name="branchId" required={role === 'manager'} defaultValue={r.branchId || ''} options={[['', role === 'manager' ? 'Chọn cơ sở' : 'Toàn hệ thống'], ...db.branches.map((b) => [
          b.id, b.name + (role === 'manager' && db.users.some((x) => x.id !== id && branchOfManager(x) === b.id) ? ' · Đã có quản lý' : ''),
        ])]} />
      </Fld>}
      {role === 'teacher' && <Fld label="Gắn với giáo viên (để giáo viên chỉ thấy lịch dạy của mình)"><Sel required name="teacherId" defaultValue={r.teacherId} ph="— Chọn giáo viên —" options={db.teachers.map((t) => [t.id, `${t.name} (${t.code})`])} /></Fld>}
    </Form>
  );
}

const managerSetupLabels = {
  create: 'Tạo tài khoản', activate: 'Đặt mật khẩu', rename: 'Đổi tên đăng nhập', ready: 'Đã dùng đúng tên',
  conflict: 'Tên đã được tài khoản khác sử dụng', missing: 'Không tìm thấy cơ sở',
};
const newManagerPassword = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');

function ManagerSetupResult({ created, renamed }) {
  const { toast } = useStore();
  const copy = async () => {
    const rows = created.map((x) => [x.branch, x.username, x.password].join('\t')).join('\n');
    try { await navigator.clipboard.writeText(rows); toast('Đã sao chép tên đăng nhập và mật khẩu khởi tạo.', 'ok'); }
    catch { toast('Không sao chép được. Hãy chọn và sao chép mật khẩu từ bảng.', 'err'); }
  };
  return <Form lg title="Thiết lập tài khoản quản lý">
    {created.length > 0 && <>
      <p className="mb-3 text-sm text-slate-600">Lưu mật khẩu khởi tạo trước khi đóng và gửi riêng cho từng quản lý. Họ có thể đổi mật khẩu sau khi đăng nhập.</p>
      <Table head={['Cơ sở', 'Tên đăng nhập', 'Mật khẩu khởi tạo']} rows={created.map((x) => <tr key={x.username}>
        <td>{x.branch}</td><td><code>{x.username}</code></td><td><code className="select-all">{x.password}</code></td>
      </tr>)} />
      <Btn sm v="ghost" className="mt-3" onClick={copy}>Sao chép tài khoản mới</Btn>
    </>}
    {renamed.length > 0 && <>
      <H3>Đã đổi tên đăng nhập</H3>
      <Table head={['Cơ sở', 'Tên đăng nhập mới']} rows={renamed.map((x) => <tr key={x.username}><td>{x.branch}</td><td><code>{x.username}</code></td></tr>)} />
      <p className="mt-2 text-sm text-slate-600">Các tài khoản đổi tên dùng mật khẩu hiện tại.</p>
    </>}
  </Form>;
}

function ManagerSetupForm() {
  const { db, user, openModal } = useStore();
  const plan = R.defaultBranchManagerPlan(db);
  const needsPassword = ({ action }) => action === 'create' || action === 'activate';
  const pending = plan.some((item) => needsPassword(item) || item.action === 'rename');
  let result;
  return <Form lg title="Tạo tài khoản quản lý cho 4 cơ sở" ok="Lưu tài khoản" onDone={() => openModal(<ManagerSetupResult {...result} />)}
    onSubmit={pending ? () => {
      const passwords = Object.fromEntries(plan.filter(needsPassword)
        .map(({ username }) => [username, newManagerPassword()]));
      result = R.setupDefaultBranchManagers(db, user, passwords);
      return `Đã đặt mật khẩu cho ${result.created.length} tài khoản và đổi tên ${result.renamed.length} tài khoản`;
    } : undefined}>
    <p className="mb-3 text-sm text-slate-600">Tài khoản mới có mật khẩu khởi tạo riêng. Nếu cơ sở đã có quản lý, chỉ đổi tên đăng nhập và giữ mật khẩu.</p>
    <Table head={['Cơ sở', 'Tên hiện tại', 'Tên đăng nhập đề xuất', 'Thao tác']} rows={plan.map(({ branch, id, username, current, action }) => <tr key={id}>
      <td>{branch?.name || id}</td><td>{current?.username || '—'}</td><td><code>{username}</code></td><td>{managerSetupLabels[action]}</td>
    </tr>)} />
  </Form>;
}

export function Staff() {
  const { db, user, act, openModal } = useStore(), ask = useAsk();
  if (!isOwner(user)) return <Note>Chủ trung tâm quản lý tài khoản nhân viên.</Note>;
  return (
    <>
      <Head title="Nhân viên">
        <Btn onClick={() => openModal(<StaffForm />)}>+ Thêm nhân viên</Btn>
      </Head>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <H3>Quản lý theo cơ sở</H3>
        <Btn onClick={() => openModal(<ManagerSetupForm />)}>Thiết lập 4 tài khoản quản lý</Btn>
      </div>
      <Table head={['Cơ sở', 'Quản lý phụ trách', '']} rows={db.branches.map((b) => {
        const manager = db.users.find((x) => branchOfManager(x) === b.id);
        return <tr key={b.id}><td className="font-semibold">{b.name}</td><td>
          {manager ? `${manager.name} · ${manager.username}` : 'Chưa có quản lý'}
          {manager?.pendingSetup && <span className="ml-2"><Badge t="Chờ đặt mật khẩu" c="amber" /></span>}
        </td>
          <td><Btn v="ghost" sm onClick={() => openModal(<StaffForm id={manager?.id} branchId={b.id} />)}>{manager?.pendingSetup ? 'Đặt mật khẩu' : manager ? 'Sửa tài khoản' : 'Tạo quản lý'}</Btn></td></tr>;
      })} />
      <H3>Tài khoản nhân viên</H3>
      <Table head={['Họ tên', 'Tên đăng nhập', 'Vai trò', 'Cơ sở phụ trách', 'Giáo viên liên kết', '']} rows={db.users.map((u) => (
        <tr key={u.id}><td className="font-semibold">{u.name}{u.id === user.id && <span className="ml-2"><Badge t="Bạn" c="blue" /></span>}</td><td>{u.username}</td><td><Badge t={ROLE[u.role]} c="gray" /></td><td>{branchOfUser(u) ? by(db, 'branches', u.branchId).name : u.role !== 'teacher' ? 'Toàn hệ thống' : '—'}</td><td>{u.teacherId ? by(db, 'teachers', u.teacherId).name : '—'}</td>
          <td><div className="flex gap-1.5"><Btn v="ghost" sm onClick={() => openModal(<StaffForm id={u.id} />)}>Sửa</Btn>
            <Btn v="ghost" sm onClick={() => ask({ title: 'Bạn có chắc chắn muốn xóa tài khoản?', message: `Tài khoản “${u.username}” (${u.name}) sẽ bị xóa và không thể đăng nhập nữa.`, ok: 'Xóa', danger: true, onConfirm: () => act(() => R.deleteUser(db, user, u.id)) })}>Xóa</Btn></div></td></tr>
      ))} />
    </>
  );
}
