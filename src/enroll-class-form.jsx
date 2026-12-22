import { useRef, useState } from 'react';
import { Btn, Fld, Form, In, Sel, paginate } from './ui.jsx';
import { useStore } from './store.jsx';
import { R, CFG } from './lib/rules.js';
import { by, downloadXlsx, readTableFile, vnd } from './lib/util.js';
import { enrollmentIssue, enrollmentSeats, matchesStudent, planEnrollmentImport } from './lib/enrollment-tools.js';

export function EnrollForm({ cid }) {
  const { db, user } = useStore();
  const [query, setQuery] = useState('');
  const [termScope, setTermScope] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [upload, setUpload] = useState(null);
  const fileInput = useRef(null), fileVersion = useRef(0);
  const c = by(db, 'classes', cid), term = by(db, 'terms', c.termId);
  const course = by(db, 'courses', c.courseId);
  const inTerm = new Set(db.classes.filter((cls) => cls.termId === c.termId).map((cls) => cls.id));
  const termStudents = new Set(db.enrollments.filter((e) => inTerm.has(e.classId) && R.LIVE.includes(e.status)).map((e) => e.studentId));
  const inClass = new Set(R.live(db, cid).map((e) => e.studentId));
  const free = enrollmentSeats(db, c);
  const matching = db.students.filter((student) => {
    if (!query.trim() && (student.status !== 'Hoạt động' || inClass.has(student.id))) return false;
    if (termScope && termStudents.has(student.id) !== (termScope === 'with')) return false;
    return matchesStudent(student, query);
  }).sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code));
  const { rows, pager } = paginate(matching, page, setPage, 12);
  const eligibleOnPage = rows.filter((student) => !enrollmentIssue(db, student.id, cid) && !selected.includes(student.id));
  const plan = upload?.rows ? planEnrollmentImportSafely(db, cid, upload.rows) : null;
  const importIds = plan?.items?.filter((row) => !row.issue && !selected.includes(row.student.id)).map((row) => row.student.id) || [];
  const selection = selected.map((id) => ({ id, student: by(db, 'students', id), issue: enrollmentIssue(db, id, cid) }));
  const extra = Math.max(0, selected.length - free);

  const toggle = (id) => setSelected((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const version = ++fileVersion.current;
    setUpload({ name: file.name, loading: true });
    try {
      const rows = await readTableFile(file);
      if (version === fileVersion.current) setUpload({ name: file.name, rows });
    } catch (error) {
      if (version === fileVersion.current) setUpload({ name: file.name, error: error.message });
    }
  };
  const submit = () => {
    const enrolled = R.enrollMany(db, user, cid, selected);
    return `Đã đăng ký ${enrolled.length} học viên vào lớp ${c.code}`;
  };

  return (
    <Form title={`Đăng ký học viên vào lớp ${c.code}`} lg celebrate ok={selected.length ? `Đăng ký ${selected.length} học viên` : 'Đăng ký'}
      onSubmit={submit} submitDisabled={!selected.length || extra > 0 || selection.some((row) => row.issue) || upload?.loading}>
      <p className="mb-4 text-sm text-slate-600">{term.name} · Học phí {vnd(course.fee)} · Còn <b>{free} chỗ</b></p>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Fld label="Tìm học viên">
          <In type="search" autoFocus placeholder="Tên có hoặc không dấu, mã, điện thoại" value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />
        </Fld>
        <Fld label="Đăng ký trong đợt của lớp">
          <Sel value={termScope} onChange={(event) => { setTermScope(event.target.value); setPage(1); }}
            options={[['', 'Tất cả học viên'], ['with', 'Có đăng ký trong đợt này'], ['without', 'Chưa đăng ký trong đợt này']]} />
        </Fld>
      </div>
      <p className="mb-2 text-sm text-slate-600">Bộ lọc theo đợt xét các lớp mà học viên đã ghi danh trong {term.name}.</p>
      {matching.length ? <>
        {!!eligibleOnPage.length && <Btn sm v="ghost" className="mb-2" onClick={() => setSelected((ids) => [...new Set([...ids, ...eligibleOnPage.map((student) => student.id)])])}>Chọn {eligibleOnPage.length} học viên hợp lệ trên trang này</Btn>}
        <div className="max-h-56 overflow-auto border border-slate-200">
          {rows.map((student) => {
            const issue = enrollmentIssue(db, student.id, cid);
            return <label key={student.id} className="flex items-start gap-3 border-b border-slate-100 px-3 py-2.5 text-sm last:border-b-0 hover:bg-slate-50">
              <input type="checkbox" className="mt-1 size-4 accent-blue-700" checked={selected.includes(student.id)}
                disabled={!!issue && !selected.includes(student.id)} onChange={() => toggle(student.id)} />
              <span>
                <b>{student.name}</b> <span className="text-slate-600">({student.code}){student.phone ? ` · ${student.phone}` : ''}</span>
                {issue && <span className="block text-xs text-rose-700">{issue}</span>}
              </span>
            </label>;
          })}
        </div>
        {matching.length > 12 && <div className="mt-2">{pager}</div>}
      </> : <p role="status" className="rounded-none border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Không tìm thấy học viên phù hợp.</p>}

      <details className="my-4 border border-slate-200 bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Nhập danh sách từ Excel hoặc CSV</summary>
        <p className="my-2 text-sm text-slate-600">Dùng cột <b>Mã học viên</b> của các hồ sơ đã có trên trang Học viên.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" aria-label="Tệp danh sách đăng ký" accept=".xlsx,.csv" hidden onChange={pick} />
          <Btn v="ghost" sm onClick={() => fileInput.current.click()}>Chọn tệp</Btn>
          <Btn v="ghost" sm onClick={() => downloadXlsx('mau-dang-ky-vao-lop', [{ name: 'Đăng ký lớp', header: 0, rows: [['Mã học viên']] }])}>Tải mẫu Excel</Btn>
          {upload?.name && !upload.loading && <span className="break-all text-sm text-slate-600">{upload.name}</span>}
        </div>
        {upload?.loading && <p role="status" className="mt-2 text-sm text-slate-600">Đang đọc {upload.name}…</p>}
        {(upload?.error || plan?.error) && <p role="alert" className="mt-2 text-sm text-rose-700">{upload?.error || plan.error}</p>}
        {plan?.items && <>
          <div className="my-2 max-h-44 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-100 text-slate-700"><tr><th className="px-2 py-1">Dòng</th><th className="px-2 py-1">Mã học viên</th><th className="px-2 py-1">Kết quả</th></tr></thead>
              <tbody>{plan.items.map(({ line, code, student, issue }) => <tr key={line} className="border-b border-slate-200">
                <td className="px-2 py-1">{line}</td><td className="px-2 py-1">{code || '—'}</td>
                <td className={`px-2 py-1 ${issue ? 'text-rose-700' : 'text-slate-700'}`}>{issue || `${student.name}${selected.includes(student.id) ? ' · Đã chọn' : ''}`}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {importIds.length > 0 && <Btn v="ghost" sm onClick={() => setSelected((ids) => [...new Set([...ids, ...importIds])])}>Chọn {importIds.length} học viên từ tệp</Btn>}
        </>}
      </details>

      <div aria-live="polite" className="border-t border-slate-200 pt-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>Đã chọn {selected.length} học viên</b>
          {selected.length > 0 && <Btn sm v="ghost" onClick={() => setSelected([])}>Bỏ chọn tất cả</Btn>}
        </div>
        {!!extra && <p className="mt-2 font-semibold text-rose-700">Danh sách vượt {extra} chỗ. Bỏ chọn {extra} học viên để tiếp tục.</p>}
        {!!selection.length && <ul className="mt-2 max-h-36 divide-y divide-slate-100 overflow-auto">
          {selection.map(({ id, student, issue }) => <li key={id} className="flex items-center justify-between gap-2 py-1">
            <div>{student.name || id} {student.code && <span className="text-slate-500">({student.code})</span>}
              {issue && <p className="text-xs text-rose-700">{issue}</p>}</div>
            <Btn sm v="ghost" aria-label={`Bỏ chọn ${student.name || id}`} onClick={() => toggle(id)}>Bỏ chọn</Btn>
          </li>)}
        </ul>}
      </div>
      <p className="mt-3 text-sm text-slate-600">Đăng ký bắt đầu ở trạng thái Chờ đóng phí. Học viên đóng tối thiểu {CFG.minPaidPct * 100}% học phí để được xác nhận chỗ.</p>
    </Form>
  );
}

function planEnrollmentImportSafely(db, classId, rows) {
  try { return { items: planEnrollmentImport(db, classId, rows) }; }
  catch (error) { return { error: error.message }; }
}
