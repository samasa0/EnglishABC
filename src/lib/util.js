import { R, U } from './rules.js';

export const by = (db, col, id) => db[col].find((x) => x.id === id) || {};
export const vnd = U.vnd;
export const dmy = U.dmy;
export const ROLE = { manager: 'Quản lý đào tạo', enroll: 'Nhân viên ghi danh', accountant: 'Kế toán', teacher: 'Giáo viên', owner: 'Chủ trung tâm (chỉ xem)' };
export const TYPE = { reserve: 'Bảo lưu', transfer: 'Chuyển lớp', makeup: 'Học bù', cancel: 'Hủy đăng ký' };
export const canViewClass = (user) => !!user && ['manager', 'enroll', 'owner'].includes(user.role); // vai trò có trang Lớp học
export const cx = (...a) => a.filter(Boolean).join(' ');

export const reqDesc = (db, r) => {
  const d = r.data, e = by(db, 'enrollments', d.enrollmentId), c = by(db, 'classes', e.classId);
  if (r.type === 'reserve') return `Bảo lưu lớp ${c.code}`;
  if (r.type === 'transfer') return `${c.code || '—'} → ${by(db, 'classes', d.toClassId).code || '—'}`;
  if (r.type === 'cancel') return `Hủy đăng ký lớp ${c.code}`;
  const m = by(db, 'sessions', d.missedSessionId), t = by(db, 'sessions', d.targetSessionId);
  if (!t.id && d.done) return `Vắng buổi ${m.no} (${dmy(m.date)}) → đã học bù tại cơ sở khác`;
  if (!t.id) return `Vắng buổi ${m.no} (${dmy(m.date)}) → lịch học bù đã bị hủy`;
  return `Vắng buổi ${m.no} (${dmy(m.date)}) → học bù lớp ${by(db, 'classes', t.classId).code} ngày ${dmy(t.date)}`;
};
export const enLabel = (db, e) => `${by(db, 'students', e.studentId).name} – ${by(db, 'classes', e.classId).code}`;

/* Đọc số tiền thành chữ tiếng Việt: 3600000 -> "Ba triệu sáu trăm nghìn đồng" */
export const vnWords = (n) => {
  n = Math.round(Number(n) || 0);
  if (n === 0) return 'Không đồng';
  const neg = n < 0; n = Math.abs(n);
  const D = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'], SUB = ['', ' nghìn', ' triệu'];
  const three = (x, full) => {
    const h = Math.floor(x / 100), t = Math.floor((x % 100) / 10), u = x % 10, o = [];
    if (h > 0 || full) o.push(D[h] + ' trăm');
    if (t > 1) { o.push(D[t] + ' mươi'); o.push(u === 1 ? 'mốt' : u === 5 ? 'lăm' : u ? D[u] : ''); }
    else if (t === 1) { o.push('mười'); o.push(u === 5 ? 'lăm' : u ? D[u] : ''); }
    else if (u > 0) { if (h > 0 || full) o.push('lẻ'); o.push(D[u]); }
    return o.filter(Boolean).join(' ');
  };
  const g = []; for (let x = n; x > 0; x = Math.floor(x / 1000)) g.push(x % 1000);
  const parts = [];
  for (let i = g.length - 1; i >= 0; i--) {
    if (g[i]) parts.push(three(g[i], i < g.length - 1) + SUB[i % 3]);
    if (i > 0 && i % 3 === 0 && (g[i] || g[i + 1] || g[i + 2])) parts.push('tỷ'.repeat(1));
  }
  const t = (neg ? 'âm ' : '') + parts.join(' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + ' đồng';
};

/* Tải bảng dữ liệu thành tệp CSV (mở được bằng Excel, giữ tiếng Việt) */
import { writeXlsx, readXlsx } from './xlsx.js';
/* Tải bảng dữ liệu thành tệp Excel (.xlsx). sheets = [{ name, rows, header }] */
export const downloadXlsx = (name, sheets) => {
  const bytes = writeXlsx(sheets), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = name.endsWith('.xlsx') ? name : name + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
/* Tách CSV (hỗ trợ ngoặc kép, dấu , hoặc ; , BOM) */
export const parseCsv = (text) => {
  const t = text.replace(/^\ufeff/, ''), first = t.split(/\r?\n/)[0] || '', delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
};
/* Đọc tệp .xlsx / .csv người dùng chọn -> mảng các dòng của bảng tính đầu tiên */
export const readTableFile = async (file) => {
  if (!file) throw new Error('Chưa chọn tệp.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Tệp quá lớn (tối đa 5 MB).');
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) return parseCsv(await file.text());
  if (name.endsWith('.xlsx')) { const sheets = await readXlsx(await file.arrayBuffer()); if (!sheets.length) throw new Error('Tệp Excel không có bảng tính nào.'); return sheets[0].rows; }
  throw new Error('Chỉ hỗ trợ tệp Excel (.xlsx) hoặc CSV (.csv). Nếu là tệp .xls cũ, hãy mở bằng Excel rồi chọn Lưu thành .xlsx.');
};

export const downloadCsv = (name, rows) => {
  const csv = '\ufeff' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PRINT_FONT = "'Manrope Variable', 'Manrope', 'Segoe UI', system-ui, sans-serif";
const printFontHead = () => {
  const base = typeof location !== 'undefined' ? `<base href="${esc(location.href)}">` : '';
  let css = '';
  try {
    const out = [];
    for (const s of document.styleSheets) {
      let rules; try { rules = s.cssRules; } catch { continue; }
      for (const r of rules) if (r.type === CSSRule.FONT_FACE_RULE) out.push(r.cssText);
    }
    css = out.join('\n');
  } catch { /* bỏ qua nếu trình duyệt chặn đọc stylesheet */ }
  return `${base}${css ? `<style>${css}</style>` : ''}`;
};
/* Mở cửa sổ in biên lai thu học phí (khổ A5) */
export const printReceipt = (db, p) => {
  const st = by(db, 'students', p.studentId), en = by(db, 'enrollments', p.enrollmentId), cl = by(db, 'classes', en.classId), co = by(db, 'courses', cl.courseId);
  const w = window.open('', '_blank', 'width=720,height=900'); if (!w) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8">${printFontHead()}<title>Biên lai ${esc(p.no)}</title><style>
    @page{size:A5;margin:12mm} body{font-family:${PRINT_FONT};color:#132347;margin:0;padding:8px;font-variant-numeric:tabular-nums}
    h1{font-size:20px;margin:0;color:#132347}.c{text-align:center}.sub{color:#5c6f91;font-size:12px}
    h2{text-align:center;font-size:18px;margin:18px 0 2px;letter-spacing:.4px;color:#3458c4}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}
    td{padding:7px 4px;border-bottom:1px dashed #c6d3ea;vertical-align:top}td:first-child{color:#5c6f91;width:34%}
    .amt{font-size:20px;font-weight:700;color:#132347}.sig{display:flex;justify-content:space-between;margin-top:34px;text-align:center;font-size:13px}.sig div{width:44%}
    .void{color:#cf344a;text-align:center;font-weight:700;border:2px solid #cf344a;border-radius:0;padding:5px;margin-top:10px}
  </style></head><body>
    <div class="c"><h1>ABC English Center</h1><div class="sub">Trung tâm tiếng Anh ABC</div></div>
    <h2>BIÊN LAI THU HỌC PHÍ</h2><div class="c sub">Số: <b>${esc(p.no)}</b> · Ngày ${esc(dmy(p.date))}</div>
    ${p.voided ? `<div class="void">PHIẾU ĐÃ HỦY – ${esc(p.voidReason)}</div>` : ''}
    <table>
      <tr><td>Học viên</td><td><b>${esc(st.name)}</b> (${esc(st.code)})</td></tr>
      <tr><td>Lớp</td><td>${esc(cl.code)}${co.name ? ' – ' + esc(co.name) : ''}</td></tr>
      ${p.afterExit ? '<tr><td>Nội dung</td><td>Thu phí các buổi đã học ở lớp cũ</td></tr>' : ''}
      <tr><td>Hình thức</td><td>${esc(p.method)}</td></tr>
      <tr><td>Số tiền</td><td class="amt">${esc(vnd(p.amount))}</td></tr>
      <tr><td>Bằng chữ</td><td><i>${esc(vnWords(p.amount))}</i></td></tr>
      ${p.note ? `<tr><td>Ghi chú</td><td>${esc(p.note)}</td></tr>` : ''}
    </table>
    <div class="sig"><div>Người nộp tiền<br><span class="sub">(Ký, ghi rõ họ tên)</span></div><div>Người thu<br><b style="display:block;margin-top:44px">${esc(p.by)}</b></div></div>
    <script>addEventListener('load',()=>setTimeout(()=>print(),250))<\/script></body></html>`);
  w.document.close(); return true;
};

/* ---- In phiếu kết quả học tập (một hoặc cả lớp) và giấy chứng nhận ---- */
const STYLE_A4 = `@page{size:A4;margin:14mm} body{font-family:${PRINT_FONT};color:#132347;margin:0;font-variant-numeric:tabular-nums}
  .pg{page-break-after:always;padding:4px}.pg:last-child{page-break-after:auto}h1{font-size:22px;margin:0;color:#132347}.c{text-align:center}.sub{color:#5c6f91;font-size:12px}
  h2{text-align:center;font-size:19px;margin:14px 0 2px;letter-spacing:.4px;color:#3458c4}table{width:100%;border-collapse:collapse;margin-top:10px;font-size:13px}
  th,td{border:1px solid #d4dff2;padding:5px 7px;text-align:center}th{background:#eef4ff;color:#364769}td.l,th.l{text-align:left}.info td{border:0;border-bottom:1px dashed #c6d3ea;text-align:left;padding:5px 4px}.info td:first-child{color:#5c6f91;width:26%}
  .sum{display:flex;gap:12px;margin-top:12px}.sum div{flex:1;border:1px solid #d4dff2;border-radius:0;padding:9px;text-align:center;background:#f8faff}.sum b{display:block;font-size:22px;color:#3458c4}
  .rm{margin-top:12px;border:1px solid #d4dff2;border-radius:0;padding:10px;min-height:70px;font-size:14px;white-space:pre-wrap}.sig{display:flex;justify-content:space-between;margin-top:30px;text-align:center;font-size:13px}.sig div{width:44%}
  table.ss{table-layout:fixed;font-size:10px}.ss th,.ss td{padding:4px 1px;overflow:hidden}.ss th:first-child,.ss td:first-child{width:62px}
  .v{color:#cf344a;font-weight:700}.g{color:#238380;font-weight:700}`;
const slipHtml = (d) => {
  const rate = d.row.rate === null ? '—' : d.row.rate + '%', avg = d.row.avg === null ? '—' : String(d.row.avg).replace('.', ',');
  const e = d.row.e;
  const exam = [['Tổng', e.entryScore, e.finalScore, R.examGain(e)],
    ...R.SKILLS.map(([k, l]) => [l, e.entrySkills?.[k], e.finalSkills?.[k], R.examGain(e, k)])].filter(([, a, b]) => a != null || b != null);
  const score = (n) => n == null ? '—' : esc(String(n).replace('.', ','));
  return `<div class="pg"><div class="c"><h1>ABC English Center</h1><div class="sub">${esc(d.branch.name || 'Trung tâm tiếng Anh ABC')}</div></div>
  <h2>PHIẾU KẾT QUẢ HỌC TẬP</h2><div class="c sub">Ngày in: ${esc(dmy(U.today()))}</div>
  <table class="info"><tr><td>Học viên</td><td><b>${esc(d.student.name)}</b> (${esc(d.student.code)})</td></tr>
  <tr><td>Lớp</td><td>${esc(d.cls.code)}${d.course.name ? ' – ' + esc(d.course.name) : ''}</td></tr>
  <tr><td>Giáo viên</td><td>${esc(d.teacher.name || '')}</td></tr>
  <tr><td>Thời gian học</td><td>${esc(dmy(d.cls.startDate))} – ${esc(dmy(d.cls.endDate))}${d.term.name ? ' · ' + esc(d.term.name) : ''}</td></tr></table>
  <table class="ss"><tr><th>Buổi</th>${d.sessions.map((s) => `<th>${s.no}</th>`).join('')}</tr>
  <tr><td class="l">Ngày</td>${d.sessions.map((s) => `<td>${esc(dmy(s.date).slice(0, 5))}</td>`).join('')}</tr>
  <tr><td class="l">Điểm danh</td>${d.row.cells.map((c) => `<td class="${R.isAbsent(c.status) && !c.madeUp ? 'v' : 'g'}">${R.attendanceMark(c.status, c.madeUp)}</td>`).join('')}</tr>
  <tr><td class="l">BTVN</td>${d.row.cells.map((c) => `<td>${c.hw === null ? '·' : esc(String(c.hw).replace('.', ','))}</td>`).join('')}</tr></table>
  <div class="sub" style="margin-top:4px">✓ Có mặt · M Đi muộn · P Nghỉ có phép · <span class="v">${R.attendanceMark('Vắng')}</span> Vắng · B Đã học bù</div>
  ${exam.length ? `<table><tr><th>Kết quả thi (thang ${R.examMax(d.course)})</th><th>Đầu vào</th><th>Cuối kỳ</th><th>Tiến bộ</th></tr>${exam.map(([label, a, b, gain]) => `<tr><td>${label}</td><td>${score(a)}</td><td>${score(b)}</td><td>${score(gain)}</td></tr>`).join('')}</table>` : ''}
  <div class="sum"><div>Chuyên cần<b>${esc(rate)}</b><span class="sub">${d.row.present} tham dự · ${d.row.absent} nghỉ / ${d.row.myHeld ?? d.heldCount} buổi đã học</span></div>
  <div>Điểm BTVN trung bình<b>${esc(avg)}</b><span class="sub">${d.row.graded} bài có điểm · TB lớp ${d.classAvg === null ? '—' : esc(String(d.classAvg).replace('.', ','))}</span></div></div>
  <div class="rm"><b>Nhận xét của giáo viên:</b><br>${d.remark ? esc(d.remark.text) + `<div class="sub" style="margin-top:6px">— ${esc(d.remark.by)}, ${esc(dmy(d.remark.at))}</div>` : '<i class="sub">(Chưa có nhận xét)</i>'}</div>
  <div class="sig"><div>Phụ huynh / Học viên<br><span class="sub">(Ký, ghi rõ họ tên)</span></div><div>Giáo viên chủ nhiệm<br><b style="display:block;margin-top:44px">${esc(d.teacher.name || '')}</b></div></div></div>`;
};
export const printResultSlips = (list) => {
  const w = window.open('', '_blank', 'width=900,height=1000'); if (!w || !list.length) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8">${printFontHead()}<title>Phiếu kết quả học tập</title><style>${STYLE_A4}</style></head><body>${list.map(slipHtml).join('')}<script>addEventListener('load',()=>setTimeout(()=>print(),250))<\/script></body></html>`);
  w.document.close(); return true;
};
export const printCertificate = (d) => {
  const w = window.open('', '_blank', 'width=1100,height=800'); if (!w) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8">${printFontHead()}<title>Giấy chứng nhận ${esc(d.no)}</title><style>
  @page{size:A4 landscape;margin:0} body{margin:0;font-family:${PRINT_FONT};color:#132347;font-variant-numeric:tabular-nums}
  .f{box-sizing:border-box;width:297mm;height:209mm;padding:14mm;display:flex;background:#f8faff}.in{flex:1;border:6px double #3458c4;background:#ffffff;padding:12mm 16mm;text-align:center;display:flex;flex-direction:column;justify-content:space-between}
  h1{font-size:42px;letter-spacing:3px;color:#3458c4;margin:6px 0;font-weight:800}.org{font-size:20px;font-weight:800;letter-spacing:2px;color:#132347}.nm{font-size:38px;font-weight:800;margin:8px 0;border-bottom:2px solid #c6d8f8;display:inline-block;padding:0 32px 6px;color:#132347}
  p{font-size:17px;line-height:1.65;margin:4px 0;color:#364769}.sig{display:flex;justify-content:space-around;font-size:15px}.sig b{display:block;margin-top:56px;color:#132347}.no{font-size:12px;color:#5c6f91;text-align:left}
  </style></head><body><div class="f"><div class="in"><div><div class="org">ABC ENGLISH CENTER</div><div style="font-size:14px;color:#5c6f91">${esc(d.branch.name || '')}</div></div>
  <div><h1>GIẤY CHỨNG NHẬN</h1><p>Chứng nhận học viên</p><div class="nm">${esc(d.student.name)}</div>
  <p>đã hoàn thành khóa học <b>${esc(d.course.name || d.cls.code)}</b> (lớp ${esc(d.cls.code)})</p>
  <p>từ ngày ${esc(dmy(d.cls.startDate))} đến ngày ${esc(dmy(d.cls.endDate))} · Chuyên cần ${esc(String(d.row.rate))}%${d.row.avg !== null ? ` · Điểm BTVN trung bình ${esc(String(d.row.avg).replace('.', ','))}` : ''}</p></div>
  <div class="sig"><div>Giáo viên<br><b>${esc(d.teacher.name || '')}</b></div><div>Ngày ${esc(dmy(d.issuedAt))}<br>Giám đốc trung tâm<b>&nbsp;</b></div></div><div class="no">Số: ${esc(d.no)}</div></div></div>
  <script>addEventListener('load',()=>setTimeout(()=>print(),250))<\/script></body></html>`);
  w.document.close(); return true;
};
