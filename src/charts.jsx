/* charts.jsx – Bộ biểu đồ SVG tĩnh theo phong cách Fintora Ice Blue (không phụ thuộc thư viện ngoài, không hiệu ứng động) */
import { vnd } from './lib/util.js';

const PALETTE = ['#2557d6', '#5c82e5', '#93aff0', '#047857', '#475569', '#94a3b8', '#d97706', '#be123c'];

export const shortMoney = (n) => {
  const a = Math.abs(n || 0), s = n < 0 ? '-' : '';
  if (a >= 1e9) return `${s}${Math.round(a / 1e8) / 10} tỷ`;
  if (a >= 1e6) return `${s}${Math.round(a / 1e5) / 10} tr`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}k`;
  return `${s}${Math.round(a)}`;
};

function ChartBox({ title, sub, legend, children, className = '' }) {
  return (
    <div className={`rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-[15.5px] font-bold text-[#0f172a]">{title}</h4>
          {sub && <p className="mt-0.5 text-[13px] text-[#475569]">{sub}</p>}
        </div>
        {legend && (
          <div className="flex flex-wrap items-center gap-3 text-[13px] font-medium text-[#475569]">
            {legend.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5">
                <i className={`inline-block ${l.line ? 'h-0.5 w-3.5 rounded-none' : 'size-2.5 rounded-none'}`} style={{ backgroundColor: l.color }} />
                {l.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

const EmptyChart = ({ text = 'Chưa có dữ liệu trong khoảng đã chọn.' }) => (
  <div className="grid h-44 place-items-center rounded-none border border-dashed border-[#dce5f5] bg-[#f8faff] text-sm font-medium text-[#8594b2]">
    {text}
  </div>
);

/* 1. Biểu đồ cột nhóm (VD: Doanh thu đã thu vs Còn phải thu theo chi nhánh) */
export function GroupedBarChart({ title, sub, items, series, format = shortMoney, fullFormat = vnd }) {
  const hasData = items.some((it) => series.some((s) => (it[s.key] || 0) > 0));
  const max = Math.max(1, ...items.flatMap((it) => series.map((s) => it[s.key] || 0)));
  const niceMax = (() => {
    const p = 10 ** Math.floor(Math.log10(max)), m = max / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  })();
  const W = 560, H = 236, padL = 54, padR = 16, padT = 24, padB = 36;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const groupW = items.length ? plotW / items.length : plotW;
  const barW = Math.min(32, Math.max(12, (groupW * 0.56) / Math.max(1, series.length)));
  const gap = 6;

  return (
    <ChartBox title={title} sub={sub} legend={series}>
      {!items.length || !hasData ? <EmptyChart /> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-[280px]" role="img" aria-label={title}>
          {ticks.map((t) => {
            const y = padT + plotH * (1 - t);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#edf2fa" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748b" fontSize="11" fontWeight="600">
                  {format(niceMax * t)}
                </text>
              </g>
            );
          })}
          {items.map((it, i) => {
            const cx = padL + groupW * i + groupW / 2;
            const totalW = series.length * barW + (series.length - 1) * gap;
            const startX = cx - totalW / 2;
            const label = it.label.length > 16 ? it.label.slice(0, 15) + '…' : it.label;
            return (
              <g key={it.id || it.label}>
                {series.map((s, j) => {
                  const val = Math.max(0, it[s.key] || 0);
                  const h = val > 0 ? Math.max(3, (val / niceMax) * plotH) : 0;
                  const x = startX + j * (barW + gap);
                  const y = padT + plotH - h;
                  return (
                    <g key={s.key}>
                      {val > 0 && (
                        <>
                          <rect x={x} y={y} width={barW} height={h} rx="0" fill={s.color}>
                            <title>{`${it.label} · ${s.label}: ${fullFormat(val)}`}</title>
                          </rect>
                          <text x={x + barW / 2} y={Math.max(12, y - 5)} textAnchor="middle" fill="#364769" fontSize="11" fontWeight="700">
                            {format(val)}
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}
                <text x={cx} y={H - 10} textAnchor="middle" fill="#475569" fontSize="12" fontWeight="600">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartBox>
  );
}

/* 2. Biểu đồ kết hợp Thu – Chi (cột) + Lãi/Lỗ (đường) theo tháng */
export function FinanceTrendChart({ title, sub, months }) {
  const legend = [
    { label: 'Tiền thu', color: '#3458c4' },
    { label: 'Chi & hoàn', color: '#c8707f' },
    { label: 'Lãi / lỗ', color: '#132347', line: true },
  ];
  const vals = months.flatMap((m) => [m.revenue, m.spent + m.refunded, m.profit]);
  const maxVal = Math.max(1, ...vals, 0);
  const minVal = Math.min(0, ...vals);
  const span = Math.max(1, maxVal - minVal);
  const W = 540, H = 230, padL = 56, padR = 16, padT = 18, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const yOf = (v) => padT + ((maxVal - v) / span) * plotH;
  const yZero = yOf(0);
  const stepX = months.length ? plotW / months.length : plotW;
  const barW = Math.min(20, Math.max(8, stepX * 0.28));
  const ticks = [maxVal, maxVal - span * 0.33, maxVal - span * 0.66, minVal];
  const pts = months.map((m, i) => ({ x: padL + stepX * i + stepX / 2, y: yOf(m.profit), m }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <ChartBox title={title} sub={sub} legend={legend}>
      {!months.length ? <EmptyChart /> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
          {ticks.map((v, idx) => {
            const y = yOf(v);
            return (
              <g key={idx}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#edf2fa" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748b" fontSize="11" fontWeight="600">
                  {shortMoney(v)}
                </text>
              </g>
            );
          })}
          {minVal < 0 && <line x1={padL} y1={yZero} x2={W - padR} y2={yZero} stroke="#c2d4f5" strokeWidth="1.2" />}
          {months.map((m, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const out = m.spent + m.refunded;
            const hIn = Math.max(m.revenue > 0 ? 2 : 0, yZero - yOf(m.revenue));
            const hOut = Math.max(out > 0 ? 2 : 0, yZero - yOf(out));
            return (
              <g key={m.month}>
                <rect x={cx - barW - 2} y={yZero - hIn} width={barW} height={hIn} rx="0" fill="#3458c4" opacity="0.88">
                  <title>{`Tháng ${m.month.slice(5)}/${m.month.slice(0, 4)} · Thu: ${vnd(m.revenue)}`}</title>
                </rect>
                <rect x={cx + 2} y={yZero - hOut} width={barW} height={hOut} rx="0" fill="#c8707f" opacity="0.88">
                  <title>{`Tháng ${m.month.slice(5)}/${m.month.slice(0, 4)} · Chi & hoàn: ${vnd(out)}`}</title>
                </rect>
                <text x={cx} y={H - 10} textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="600">
                  {m.month.slice(5)}/{m.month.slice(2, 4)}
                </text>
              </g>
            );
          })}
          {pts.length > 1 && <path d={linePath} fill="none" stroke="#132347" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />}
          {pts.map((p) => (
            <circle key={p.m.month} cx={p.x} cy={p.y} r="4" fill="#132347" stroke="#ffffff" strokeWidth="2">
              <title>{`Tháng ${p.m.month.slice(5)}/${p.m.month.slice(0, 4)} · Lãi/lỗ: ${vnd(p.m.profit)}`}</title>
            </circle>
          ))}
        </svg>
      )}
    </ChartBox>
  );
}

/* 3. Biểu đồ thanh ngang (tối ưu cho tên khóa học dài & mức lấp đầy lớp có mốc tối thiểu) */
export function HorizontalBarChart({ title, sub, items, max, threshold, thresholdNote, color = '#3458c4', formatValue = (v) => String(v) }) {
  const defaultTop = max || Math.max(1, ...items.map((x) => x.value));

  return (
    <ChartBox title={title} sub={sub}>
      {!items.length ? <EmptyChart /> : (
        <div className="space-y-3">
          {items.map((it) => {
            const fill = it.color || color;
            const itemMax = it.max || defaultTop;
            const widthPct = it.value > 0 ? Math.min(100, Math.max(2, Math.round((it.value / itemMax) * 100))) : 0;
            const thVal = it.threshold ?? threshold;
            const thPct = thVal != null ? Math.min(100, (thVal / itemMax) * 100) : null;
            const zero = !(it.value > 0);
            return (
              <div key={it.id || it.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13.5px]">
                  <span className={`truncate font-semibold ${zero ? 'text-[#7b8aa6]' : 'text-[#132347]'}`} title={it.label}>{it.label}</span>
                  <span className={`shrink-0 font-semibold ${zero ? 'text-[#7b8aa6]' : 'text-[#364769]'}`}>{it.display || formatValue(it.value)}</span>
                </div>
                <div className="relative h-2.5 w-full overflow-hidden rounded-none bg-[#edf2fa]">
                  {widthPct > 0 && <div className="h-full rounded-none" style={{ width: `${widthPct}%`, backgroundColor: fill }} />}
                  {thPct !== null && (
                    <span
                      title={`Mốc tối thiểu: ${thVal}`}
                      className="absolute inset-y-0 w-0.5 bg-[#132347]/40"
                      style={{ left: `${thPct}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
          {(thresholdNote || threshold != null) && (
            <p className="pt-1 text-[13px] font-medium text-[#64748b]">
              {thresholdNote || `Vạch dọc: mốc tối thiểu ${threshold} học viên để mở lớp.`}
            </p>
          )}
        </div>
      )}
    </ChartBox>
  );
}

/* 4. Biểu đồ vòng Donut (cơ cấu chi phí theo hạng mục) */
export function DonutChart({ title, sub, items, totalLabel = 'Tổng chi', formatValue = vnd }) {
  const total = items.reduce((s, x) => s + x.value, 0);
  const R = 64, C = 2 * Math.PI * R;
  let offset = 0;

  return (
    <ChartBox title={title} sub={sub}>
      {!items.length || total <= 0 ? <EmptyChart /> : (
        <div className="grid items-center gap-5 sm:grid-cols-[176px_1fr]">
          <div className="relative mx-auto size-[168px]">
            <svg viewBox="0 0 168 168" className="size-full -rotate-90" role="img" aria-label={title}>
              <circle cx="84" cy="84" r={R} fill="none" stroke="#edf3ff" strokeWidth="22" />
              {items.map((it, i) => {
                const len = (it.value / total) * C;
                const seg = (
                  <circle
                    key={it.label}
                    cx="84"
                    cy="84"
                    r={R}
                    fill="none"
                    stroke={PALETTE[i % PALETTE.length]}
                    strokeWidth="22"
                    strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`}
                    strokeDashoffset={-offset}
                  >
                    <title>{`${it.label}: ${formatValue(it.value)} (${Math.round((it.value / total) * 100)}%)`}</title>
                  </circle>
                );
                offset += len;
                return seg;
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
              <span className="text-xs font-medium text-[#64748b]">{totalLabel}</span>
              <b className="text-sm font-extrabold text-[#132347]">{shortMoney(total)}</b>
            </div>
          </div>
          <div className="space-y-2.5">
            {items.map((it, i) => {
              const p = Math.round((it.value / total) * 1000) / 10;
              return (
                <div key={it.label} className="flex items-center justify-between gap-2 text-[13.5px]">
                  <span className="flex min-w-0 items-center gap-2 text-[#364769]">
                    <i className="size-2.5 shrink-0 rounded-none" style={{ backgroundColor: PALETTE[i % PALETTE.length] }} />
                    <span className="truncate font-semibold">{it.label}</span>
                  </span>
                  <span className="shrink-0 font-bold text-[#132347]">
                    {p}% <span className="font-medium text-[#64748b]">({shortMoney(it.value)})</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ChartBox>
  );
}

/* 5. Biểu đồ Phễu chuyển đổi tuyển sinh (Tiếp nhận → Liên hệ → Học thử → Ghi danh) */
export function FunnelChart({ title, sub, steps }) {
  const top = Math.max(1, steps[0]?.value || 0);
  const hasData = steps.some((s) => s.value > 0);
  const colors = ['#9ab3eb', '#6e90df', '#3458c4', '#26736c'];

  return (
    <ChartBox title={title} sub={sub}>
      {!hasData ? <EmptyChart /> : (
        <div className="space-y-3">
          {steps.map((st, i) => {
            const width = st.value > 0 ? Math.max(4, Math.round((st.value / top) * 100)) : 0;
            const conv = i === 0 ? 100 : Math.round((st.value / top) * 1000) / 10;
            const zero = !(st.value > 0);
            return (
              <div key={st.label} className="grid grid-cols-[120px_1fr_98px] items-center gap-3 text-[13.5px]">
                <span className={`font-semibold ${zero ? 'text-[#7b8aa6]' : 'text-[#364769]'}`}>{st.label}</span>
                <div className="h-6 overflow-hidden rounded-none bg-[#f2f5fb] p-0.5">
                  {width > 0 && (
                    <div
                      className="h-full rounded-none"
                      style={{ width: `${width}%`, backgroundColor: colors[i % colors.length] }}
                    />
                  )}
                </div>
                <span className={`text-right font-bold ${zero ? 'text-[#7b8aa6]' : 'text-[#132347]'}`}>
                  {st.value} <span className="font-medium text-[#64748b]">({conv}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </ChartBox>
  );
}

/* 6. Vòng tỷ lệ nhỏ gọn (Chuyên cần / Tái đăng ký) */
export function RingGauge({ label, value, sub, color = '#2557d6' }) {
  const R = 34, C = 2 * Math.PI * R;
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-4 rounded-none border border-[#d6dfec] bg-white p-5 shadow-soft">
      <div className="relative size-[84px] shrink-0">
        <svg viewBox="0 0 84 84" className="size-full -rotate-90" role="img" aria-label={label}>
          <circle cx="42" cy="42" r={R} fill="none" stroke="#edf2fa" strokeWidth="9" />
          {value != null && pct > 0 && (
            <circle cx="42" cy="42" r={R} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(pct / 100) * C} ${C}`} />
          )}
        </svg>
        <span className="absolute inset-0 grid place-items-center text-base font-extrabold text-[#132347]">
          {value == null ? '—' : `${pct}%`}
        </span>
      </div>
      <div className="min-w-0">
        <span className="block text-[13.5px] font-semibold text-[#52627e]">{label}</span>
        <p className="mt-1 text-[13px] leading-relaxed text-[#64748b]">{sub}</p>
      </div>
    </div>
  );
}
