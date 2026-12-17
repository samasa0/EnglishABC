/* leads-import.js – nhập khách tư vấn từ Google Sheets (Tệp → Tải xuống → .xlsx hoặc .csv) vào mục Tư vấn.
 * Nhận diện cột theo tiêu đề (không phân biệt hoa thường, có dấu hay không). Bỏ qua khách đã có
 * (cùng học viên, số điện thoại, ngày gửi và cơ sở). */
import { R, U, validIso } from './rules.js';
import { excelDate } from './xlsx.js';

const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const COLS = {
  createdAt: ['thoi gian', 'ngay', 'ngay gui', 'timestamp', 'createdat', 'sentat'],
  name: ['ho ten', 'ho va ten', 'ten', 'name'],
  phone: ['dien thoai', 'so dien thoai', 'sdt', 'phone'],
  need: ['nhu cau', 'need'],
  course: ['khoa hoc', 'khoa', 'course'],
  branch: ['co so', 'chi nhanh', 'branch'],
  classCode: ['lop quan tam', 'lop', 'classcode'],
  note: ['ghi chu', 'muc tieu', 'note'],
  source: ['nguon', 'nguon khach', 'source'],
};
const toIso = (v) => {
  if (v instanceof Date && !isNaN(v)) return U.iso(v);
  const s = String(v ?? '').trim(); if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s)/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) return excelDate(Number(s)); // số ngày kiểu Excel (không phụ thuộc múi giờ)
  return '';
};
const normPhone = (s) => { let p = String(s ?? '').replace(/[^\d+]/g, ''); if (p.startsWith('+84')) p = '0' + p.slice(3); else if (/^84\d{9,10}$/.test(p)) p = '0' + p.slice(2); else if (/^[1-9]\d{8}$/.test(p)) p = '0' + p; return p; };

export function parseLeadRows(rows, db, branchId = '') {
  const hi = rows.findIndex((r) => r.some((c) => COLS.phone.includes(plain(c))));
  if (hi < 0) throw new Error('Không tìm thấy cột "Điện thoại" trong dòng tiêu đề.');
  const head = rows[hi].map(plain), idx = {};
  for (const [k, names] of Object.entries(COLS)) idx[k] = head.findIndex((h) => names.includes(h));
  if (idx.name < 0) throw new Error('Không tìm thấy cột "Họ tên" trong dòng tiêu đề.');
  const have = new Set(db.leads.map((l) => R.leadImportKey(db, l))), add = [], errors = [];
  let dup = 0;
  rows.slice(hi + 1).forEach((r, i) => {
    const get = (k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
    if (!r.some((c) => String(c ?? '').trim())) return;
    const name = get('name'), phone = normPhone(get('phone')), branch = get('branch');
    const dateCell = idx.createdAt >= 0 ? r[idx.createdAt] : '';
    const createdAt = String(dateCell ?? '').trim() ? toIso(dateCell) : U.today();
    if (!name || !/^\d{8,15}$/.test(phone)) { errors.push(`Dòng ${hi + i + 2}: thiếu họ tên hoặc số điện thoại không hợp lệ.`); return; }
    if (!validIso(createdAt)) { errors.push(`Dòng ${hi + i + 2}: ngày gửi không hợp lệ.`); return; }
    const contact = { name, phone, branch, branchId: branch ? '' : branchId, createdAt };
    const key = R.leadImportKey(db, contact); if (have.has(key)) { dup++; return; } have.add(key);
    const note = [get('classCode') && `Quan tâm lớp ${get('classCode')}`, get('note')].filter(Boolean).join(' · ');
    add.push({ ...contact, need: get('need'), course: get('course') || 'Chưa chọn – cần tư vấn', note, source: get('source') || 'Website', status: 'Mới' });
  });
  return { add, dup, errors };
}
