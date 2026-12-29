import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { aiAdvisorChat } from './lib/ai-client.js';

const QUICK_PROMPTS = [
  'Mất gốc nên học khóa nào, học phí bao nhiêu?',
  'Tìm lớp buổi tối ngân sách dưới 4 triệu',
  'Lộ trình từ A2 lên IELTS 5.0 mất mấy tháng?',
  'Địa chỉ 4 cơ sở Hà Nội ở đâu?',
];

export function AiAdvisorWidget({ data, onPlacementTest }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Xin chào! Mình là Trợ lý AI Tuyển sinh 24/7 của ABC English.\nBạn cần tư vấn khóa học, học phí, tìm lớp theo khung giờ/ngân sách hay lộ trình học?',
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages]);

  const sendMessage = async (text) => {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    const nextHistory = [...messages, { role: 'user', text: clean }];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);
    try {
      const res = await aiAdvisorChat({
        message: clean,
        history: nextHistory.slice(-6),
        context: {
          courses: data?.courses || [],
          branches: data?.branches || [],
          classes: data?.classes || [],
        },
      });
      setProvider(res.provider || '');
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: err.message || 'Không thể kết nối Trợ lý AI lúc này.' },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="abc-ai-advisor no-print fixed z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở Trợ lý AI Tư vấn Tuyển sinh"
          className="abc-ai-launch flex cursor-pointer items-center gap-2 rounded-full bg-[var(--abc-deep)] text-lg font-bold text-white shadow-lg transition hover:bg-[var(--abc-brand)] md:px-4 md:py-3 md:text-sm"
        >
          <Icon name="wand-magic-sparkles" className="text-blue-200" />
          <span>Trợ lý AI</span>
        </button>
      ) : (
        <section
          aria-label="Trợ lý AI Tư vấn Tuyển sinh"
          className="abc-ai-panel flex h-[520px] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between bg-[var(--abc-deep)] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg bg-white/15 text-amber-300">
                <Icon name="wand-magic-sparkles" weight="fill" />
              </span>
              <div className="leading-tight">
                <b className="block text-sm">Trợ lý AI · ABC English</b>
                <span className="text-[11px] text-blue-200">
                  {provider === 'gemini' ? 'Kết nối Google Gemini · Dữ liệu thật' : 'Tư vấn khóa học, lịch & ngân sách 24/7'}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Thu gọn hộp thoại AI"
              onClick={() => setOpen(false)}
              className="grid size-7 cursor-pointer place-items-center rounded-lg text-lg text-blue-100 hover:bg-white/15"
            >
              ×
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3.5 py-3 text-sm">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[86%] whitespace-pre-line rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#1d4ed8] font-medium text-white'
                      : 'border border-slate-200 bg-white text-slate-800 shadow-2xs'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex justify-start">
                <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500">
                  AI đang phân tích dữ liệu khóa học &amp; lớp mở…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="border-t border-slate-100 bg-white px-3 py-2">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={busy}
                  onClick={() => sendMessage(q)}
                  className="cursor-pointer rounded-full border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
            {onPlacementTest && (
              <button
                type="button"
                onClick={() => { setOpen(false); onPlacementTest(); }}
                className="mb-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <Icon name="exam" /> Làm bài test đầu vào + AI chấm Writing &amp; lập lộ trình →
              </button>
            )}
            <form
              onSubmit={(e) => { e.preventDefault(); sendMessage(input); }}
              className="flex gap-1.5"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Hỏi học phí, lớp tối, IELTS..."
                className="h-9 flex-1 rounded-lg border border-slate-300 px-3 text-xs text-[#0f2143] focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="h-9 cursor-pointer rounded-lg bg-[#1d4ed8] px-3.5 text-xs font-bold text-white hover:bg-[#1e40af] disabled:opacity-50"
              >
                Gửi
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}
