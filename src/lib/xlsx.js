/* Đọc / ghi tệp Excel (.xlsx) không cần thư viện ngoài.
 * - writeXlsx(sheets) -> Uint8Array  (nén kiểu "stored", Excel/LibreOffice mở bình thường)
 * - readXlsx(bytes)   -> Promise<[{ name, rows: any[][] }]>  (dùng DecompressionStream có sẵn trong Chrome/Edge/Node 18+)
 * sheets = [{ name, rows: [[ô, ô, ...], ...], header?: số-dòng-tiêu-đề }]
 * Ô có thể là chuỗi / số / null, hoặc { v, s } với s = 'h' (tiêu đề), 'b' (đậm), 't' (tiêu đề lớn).
 */
const enc = new TextEncoder(), dec = new TextDecoder('utf-8');

/* ---------- CRC32 + ZIP (stored) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

function zip(files) { // files: [{ name, data: Uint8Array }]
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const local = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, f.data);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += local.length + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/* ---------- ghi xlsx ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const safeName = (n, i) => (String(n || `Sheet${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`);
const STYLE = { h: 1, b: 2, t: 3 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF132347"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF132347"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFC6D3EA"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(sh) {
  const rows = sh.rows || [], widths = [], hs = [].concat(sh.header == null ? [] : sh.header);
  const body = rows.map((r, ri) => {
    const cells = (r || []).map((raw, ci) => {
      const o = raw !== null && typeof raw === 'object' ? raw : { v: raw }, v = o.v, s = hs.includes(ri) ? 1 : STYLE[o.s] || 0;
      const len = v == null ? 0 : String(v).length; widths[ci] = Math.max(widths[ci] || 0, Math.min(60, len + 2));
      if (v === null || v === undefined || v === '') return s ? `<c r="${colName(ci)}${ri + 1}" s="${s}"/>` : '';
      const ref = `${colName(ci)}${ri + 1}`, st = s ? ` s="${s}"` : '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
      if (typeof v === 'boolean') return `<c r="${ref}"${st} t="b"><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}"${hs.includes(ri) ? ' ht="22" customHeight="1"' : ''}>${cells}</row>`;
  }).join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(8, w)}" customWidth="1"/>`).join('')}</cols>` : '';
  const pane = typeof sh.header === 'number' ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sh.header + 1}" topLeftCell="A${sh.header + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${body}</sheetData></worksheet>`;
}

export function writeXlsx(sheets) {
  const list = (sheets && sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }]).map((s, i) => ({ ...s, name: safeName(s.name, i) }));
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${list.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...list.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files.map(([name, xml]) => ({ name, data: enc.encode(xml) })));
}

/* ---------- đọc xlsx ---------- */
async function inflate(raw) {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(raw); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
async function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let e = bytes.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Tệp không phải định dạng Excel (.xlsx).');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {};
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Tệp Excel bị hỏng.');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true), start = lo + 30 + lnl + lel, raw = bytes.subarray(start, start + csize);
    out[name] = { method, raw }; p += 46 + nl + el + cl;
  }
  return async (name) => { const f = out[name]; if (!f) return null; if (f.method === 0) return dec.decode(f.raw); if (f.method === 8) return dec.decode(await inflate(f.raw)); throw new Error('Kiểu nén của tệp Excel không được hỗ trợ.'); };
}
const unesc = (s) => s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_, g) => g[0] === '#' ? String.fromCodePoint(g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[g]);
const colIndex = (ref) => { const m = /^([A-Z]+)/.exec(ref)[1]; let n = 0; for (const ch of m) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('');

export async function readXlsx(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input), get = await unzip(bytes);
  const wb = await get('xl/workbook.xml'); if (!wb) throw new Error('Không tìm thấy bảng tính trong tệp Excel.');
  const rels = (await get('xl/_rels/workbook.xml.rels')) || '', relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) { const id = /Id="([^"]+)"/.exec(m[0]), tg = /Target="([^"]+)"/.exec(m[0]); if (id && tg) relMap[id[1]] = tg[1].replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/'); }
  const sst = (await get('xl/sharedStrings.xml')), shared = sst ? [...sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unesc((/name="([^"]*)"/.exec(m[0]) || [, ''])[1]), rid = (/r:id="([^"]+)"/.exec(m[0]) || [])[1], xml = rid && relMap[rid] ? await get(relMap[rid]) : null; if (!xml) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rn = /\sr="(\d+)"/.exec(rm[0]), ri = rn ? +rn[1] - 1 : rows.length, row = []; if (!rm[1]) { rows[ri] = row; continue; }
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], body = cm[2] || '', ref = /\sr="([A-Z]+\d+)"/.exec(' ' + attrs), t = (/\st="([^"]+)"/.exec(' ' + attrs) || [])[1], ci = ref ? colIndex(ref[1]) : row.length;
        let v = null; const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (t === 'inlineStr') v = texts(body); else if (t === 's' && vm) v = shared[+vm[1]] ?? ''; else if (t === 'str' && vm) v = unesc(vm[1]);
        else if (t === 'b' && vm) v = vm[1] === '1'; else if (vm) { const num = Number(vm[1]); v = Number.isFinite(num) ? num : unesc(vm[1]); }
        row[ci] = v;
      }
      rows[ri] = row;
    }
    for (let i = 0; i < rows.length; i++) rows[i] = rows[i] ? Array.from(rows[i], (x) => (x === undefined ? null : x)) : [];
    sheets.push({ name, rows });
  }
  return sheets;
}

/* Số thứ tự ngày của Excel -> yyyy-mm-dd (dùng khi ô ngày sinh là kiểu ngày) */
export const excelDate = (n) => { const d = new Date(Math.round((n - 25569) * 86400000)); return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : ''; };
