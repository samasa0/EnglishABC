/* landing.jsx – Website tuyển sinh Trung tâm Anh ngữ thực tế (chuẩn học viện Việt Nam).
 * Dùng chung cho:
 *   - phần mềm nội bộ (public.jsx truyền dữ liệu từ CSDL + mở hộp thoại Đăng ký học thử & Cổng học viên);
 *   - website công khai (web.jsx đọc public/site-data.json, form gửi tới SITE.lead.endpoint). */
import { useEffect, useState } from 'react';
import { Reveal, ScrollProgress, BackToTop, useScrolled, confetti } from '../fx.jsx';
import { CFG, U } from '../lib/rules.js';
import { NEEDS } from '../lib/site-data.js';
import { leadEndpoint, sendLead, rateLimited } from '../lib/lead.js';
import { SITE, telHref, zaloHref, mapHref, mapEmbed } from '../site.config.js';
import { Icon } from '../icons.jsx';

const Ic = ({ name, className = '', weight }) => <Icon name={name} className={className} weight={weight} />;
const vnd = U.vnd, dmy = U.dmy;
const find = (list, id) => list.find((x) => x.id === id) || {};
const fullAddr = (addr) => (!addr ? SITE.city : addr.toLowerCase().includes(SITE.city.toLowerCase()) ? addr : `${addr}, ${SITE.city}`);
const scrollTo = (id) =>
  document.getElementById(id)?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-[#0f2143] transition placeholder:text-slate-400 focus:border-[#0b1f47] focus:ring-3 focus:ring-blue-100 focus:outline-none';
const Fld = ({ label, children }) => (
  <label className="mb-3.5 flex flex-col gap-1.5 text-[13px] font-bold text-slate-700">
    <span>{label}</span>
    {children}
  </label>
);

const Logo = ({ light }) => (
  <a
    href="#/"
    onClick={(e) => {
      if (!location.hash || location.hash === '#/' || location.hash === '#/home') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }}
    className="flex shrink-0 items-center gap-3 whitespace-nowrap no-underline hover:no-underline"
  >
    <span className="abc-logo">A</span>
    <span className="leading-tight">
      <b className={`block text-[1.15rem] font-extrabold tracking-tight ${light ? 'text-white' : 'text-[#0b1f47]'}`}>
        ABC ENGLISH
      </b>
      <small
        className={`block text-[10px] font-bold uppercase tracking-[0.12em] ${
          light ? 'text-slate-300' : 'text-[#d92d20]'
        }`}
      >
        Anh ngữ Học thuật & Giao tiếp
      </small>
    </span>
  </a>
);

const SectionHeader = ({ eyebrow, title, desc, action, light }) => (
  <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-5">
    <div className="max-w-2xl">
      {eyebrow && <p className={`abc-eyebrow ${light ? '!text-amber-400' : ''}`}>{eyebrow}</p>}
      <h2 className={`abc-heading ${light ? '!text-white' : ''}`}>{title}</h2>
      {desc && (
        <p className={`mt-2.5 text-[15px] leading-relaxed ${light ? 'text-slate-300' : 'text-slate-600'}`}>{desc}</p>
      )}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export function useContact(data) {
  const hotline = SITE.hotline || data.branches[0]?.phone || '';
  return { hotline, tel: telHref(hotline), zalo: zaloHref(SITE.zalo || hotline) };
}

function ContactDock({ contact, onRegister }) {
  if (!contact.tel && !contact.zalo) return null;
  return (
    <>
      <div className="fixed bottom-20 right-5 z-40 hidden flex-col gap-2.5 md:flex">
        {contact.zalo && (
          <a
            href={contact.zalo}
            target="_blank"
            rel="noopener"
            aria-label="Nhắn Zalo cho trung tâm"
            title="Tư vấn qua Zalo"
            className="abc-dock-btn bg-[#0068ff] transition-transform hover:scale-105"
          >
            <span className="text-[0.76rem] font-black tracking-tight">Zalo</span>
          </a>
        )}
        {contact.tel && (
          <a
            href={contact.tel}
            aria-label={`Gọi hotline ${contact.hotline}`}
            title={`Hotline ${contact.hotline}`}
            className="abc-dock-btn bg-[#d92d20] transition-transform hover:scale-105"
          >
            <Ic name="phone" weight="fill" className="text-xl" />
          </a>
        )}
      </div>
      <nav
        aria-label="Liên hệ nhanh"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white/98 pb-[env(safe-area-inset-bottom)] text-xs font-extrabold shadow-[0_-8px_24px_-12px_rgba(11,31,71,0.2)] md:hidden"
      >
        {contact.tel ? (
          <a href={contact.tel} className="flex flex-col items-center gap-0.5 py-2.5 text-[#d92d20] no-underline">
            <Ic name="phone" weight="fill" className="text-xl" />
            Gọi hotline
          </a>
        ) : (
          <span />
        )}
        {contact.zalo ? (
          <a
            href={contact.zalo}
            target="_blank"
            rel="noopener"
            className="flex flex-col items-center gap-0.5 py-2.5 text-[#0068ff] no-underline"
          >
            <Ic name="chat" weight="fill" className="text-xl" />
            Chat Zalo
          </a>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onRegister}
          className="m-1.5 flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg bg-[#d92d20] text-white"
        >
          <Ic name="graduation-cap" weight="fill" className="text-lg" />
          Đăng ký học thử
        </button>
      </nav>
    </>
  );
}

function LeadForm({ data, selection, saveLocal, contact }) {
  const [need, setNeed] = useState(selection.need || 'test');
  const [course, setCourse] = useState(selection.course || '');
  const [branch, setBranch] = useState(selection.branch || '');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  const canSubmit = !!saveLocal || !!leadEndpoint();

  async function submit(e) {
    e.preventDefault();
    if (busy || !canSubmit) return;
    const form = e.currentTarget, fd = new FormData(form);
    if (fd.get('website')) {
      setDone({ ok: true, name: '' });
      return;
    }
    const name = String(fd.get('name') || '').trim();
    const phone = String(fd.get('phone') || '').replace(/[\s.\-]/g, '');
    if (name.length < 2) return setErr('Vui lòng nhập họ và tên học viên hoặc phụ huynh.');
    if (!/^(0|\+84)[0-9]{9,10}$/.test(phone)) return setErr('Số điện thoại chưa đúng định dạng (ví dụ: 0912345678).');
    if (!branch) return setErr('Vui lòng chọn cơ sở thuận tiện để trung tâm sắp xếp lịch.');
    const limit = rateLimited();
    if (limit) return setErr(limit);

    const needLabel = NEEDS.find(([k]) => k === need)?.[1] || '';
    const note = [selection.classCode ? `Quan tâm lớp ${selection.classCode}` : '', String(fd.get('note') || '').trim()]
      .filter(Boolean)
      .join(' · ');
    const lead = {
      name,
      phone,
      need: needLabel,
      course: course || 'Chưa chọn – nhờ tư vấn lộ trình',
      branch,
      classCode: selection.classCode || '',
      note,
      createdAt: U.today(),
    };
    setBusy(true);
    setErr('');
    let sent = false;
    try { sent = await sendLead(lead); }
    catch { /* Hiện cách liên hệ trực tiếp nếu không lưu được tại trung tâm. */ }
    const saved = saveLocal ? saveLocal({ ...lead, source: sent ? 'Website (đã gửi)' : 'Website' }) : false;
    setBusy(false);
    if (sent || saved) {
      form.reset();
      setDone({ ok: true, name, sent, saved });
      confetti();
    } else {
      setDone({ ok: false });
    }
  }

  if (done || !canSubmit) {
    return (
      <div role="status" className="rounded-2xl border border-slate-200 bg-white p-7 text-[#0f2143] shadow-lg md:p-8">
        {done?.ok ? (
          <>
            <span className="grid size-12 place-items-center rounded-xl bg-emerald-600 text-2xl text-white">
              <Ic name="circle-check" weight="fill" />
            </span>
            <h3 className="mt-4 text-xl font-extrabold tracking-tight text-[#0b1f47]">
              Đã tiếp nhận phiếu đăng ký của {done.name || 'bạn'}!
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {done.sent
                ? `Phòng Học vụ sẽ liên hệ xác nhận lịch hẹn trong khung giờ làm việc (${SITE.hours}).`
                : 'Thông tin của bạn đã được chuyển trực tiếp vào hệ thống Tư vấn tuyển sinh của trung tâm. Bộ phận học vụ sẽ gọi xác nhận lịch sớm nhất!'}
            </p>
          </>
        ) : (
          <>
            <span className="grid size-12 place-items-center rounded-xl bg-amber-400 text-2xl text-[#0b1f47]">
              <Ic name="phone" weight="fill" />
            </span>
            <h3 className="mt-4 text-xl font-extrabold tracking-tight text-[#0b1f47]">{canSubmit ? 'Chưa gửi được biểu mẫu trực tuyến' : 'Liên hệ để đăng ký tư vấn hoặc học thử'}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {canSubmit ? 'Chưa kết nối được cổng tiếp nhận. ' : ''}Bạn có thể gọi hotline hoặc nhắn Zalo để trung tâm xác nhận lịch.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              {contact.tel && (
                <a className="abc-primary crimson !px-5 !py-2.5" href={contact.tel}>
                  <Ic name="phone" weight="fill" /> {contact.hotline}
                </a>
              )}
              {contact.zalo && (
                <a className="abc-secondary !px-5 !py-2.5" href={contact.zalo} target="_blank" rel="noopener">
                  Nhắn Zalo học vụ
                </a>
              )}
            </div>
          </>
        )}
        {canSubmit && <button
          type="button"
          className="mt-6 cursor-pointer text-xs font-extrabold text-[#0b1f47] underline underline-offset-4"
          onClick={() => setDone(null)}
        >
          ← Điền phiếu đăng ký khác
        </button>}
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-[#0f2143] shadow-[0_18px_40px_-20px_rgba(11,31,71,0.2)]"
    >
      <div className="border-b border-slate-200 bg-[#0b1f47] px-6 py-5 text-white">
        <span className="inline-block rounded bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0b1f47]">
          Miễn phí 100%
        </span>
        <h3 className="mt-2 text-xl font-extrabold tracking-tight">
          Phiếu đăng ký Kiểm tra trình độ & Tư vấn lộ trình
        </h3>
        <p className="mt-1 text-xs text-slate-300">
          Nhận kết quả đánh giá 4 kỹ năng, lộ trình học chi tiết và bảng báo phí chính thức ngay trong ngày.
        </p>
      </div>

      <div className="p-6 md:p-7">
        <div role="radiogroup" aria-label="Nhu cầu đăng ký" className="mb-4 grid gap-2 sm:grid-cols-3">
          {NEEDS.map(([k, label]) => (
            <button
              type="button"
              role="radio"
              aria-checked={need === k}
              key={k}
              onClick={() => setNeed(k)}
              className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-extrabold leading-snug transition ${
                need === k
                  ? 'border-[#d92d20] bg-[#fff5f4] text-[#b91c1c]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-x-3 sm:grid-cols-2">
          <Fld label="Họ và tên học viên / phụ huynh *">
            <input className={INP} name="name" required maxLength={100} autoComplete="name" placeholder="Ví dụ: Nguyễn Minh Khôi" />
          </Fld>
          <Fld label="Số điện thoại liên hệ (Zalo) *">
            <input
              className={INP}
              name="phone"
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={15}
              placeholder="09xxxxxxxx"
            />
          </Fld>
        </div>

        <div className="grid gap-x-3 sm:grid-cols-2">
          <Fld label="Khóa học đang quan tâm">
            <select className={INP} value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">Chưa rõ – cần kiểm tra đầu vào</option>
              {data.courses.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({vnd(c.fee)})
                </option>
              ))}
            </select>
          </Fld>
          <Fld label="Cơ sở đăng ký kiểm tra / học thử *">
            <select className={INP} required value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">-- Chọn cơ sở gần bạn --</option>
              {data.branches.map((b) => (
                <option key={b.id} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>
          </Fld>
        </div>

        {selection.classCode && (
          <p className="mb-3.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-[#0b1f47]">
            Đang chọn tư vấn mã lớp: <b>{selection.classCode}</b>
          </p>
        )}

        <Fld label="Mục tiêu điểm số hoặc khung giờ thuận tiện nghe máy">
          <input
            className={INP}
            name="note"
            maxLength={500}
            placeholder="Ví dụ: Cần đạt IELTS 6.5 xét tuyển ĐH; gọi sau 17h30"
          />
        </Fld>

        <input
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="absolute left-[-9999px] h-0 w-0 opacity-0"
        />

        {err && (
          <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
            {err}
          </p>
        )}

        <button className="abc-primary crimson w-full !py-3.5 text-sm" type="submit" disabled={busy}>
          {busy ? (
            'Đang gửi hồ sơ…'
          ) : (
            <>
              Gửi đăng ký nhận lịch kiểm tra miễn phí <Ic name="arrow-right" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}

function useJsonLd(data, contact) {
  useEffect(() => {
    const ld = {
      '@context': 'https://schema.org',
      '@type': 'EducationalOrganization',
      name: SITE.fullName,
      alternateName: SITE.name,
      description: SITE.description,
      ...(SITE.url ? { url: SITE.url } : {}),
      ...(contact.hotline ? { telephone: contact.hotline } : {}),
      ...(SITE.email ? { email: SITE.email } : {}),
      sameAs: [SITE.facebook, SITE.youtube, SITE.tiktok].filter(Boolean),
      location: data.branches.map((b) => ({
        '@type': 'Place',
        name: b.name,
        address: {
          '@type': 'PostalAddress',
          streetAddress: b.address,
          addressLocality: SITE.city,
          addressCountry: 'VN',
        },
        telephone: b.phone,
      })),
    };
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.textContent = JSON.stringify(ld);
    el.dataset.abc = 'ld';
    document.head.querySelectorAll('script[data-abc="ld"]').forEach((x) => x.remove());
    document.head.appendChild(el);
    return () => el.remove();
  }, [JSON.stringify(data.branches), contact.hotline]); // eslint-disable-line react-hooks/exhaustive-deps
}

const TEACHER_DETAILS = {
  'images/gv-1.jpg': {
    shortRole: 'Trưởng nhóm Giao tiếp Phản xạ',
    topic: 'Idioms & Speaking Skills · Daily Conversation',
    exp: '6+ năm giảng dạy',
    tags: ['Phản xạ hội thoại', 'Chuẩn hóa phát âm IPA', 'Lớp mất gốc A1–A2'],
    extraBio:
      'Trực tiếp hướng dẫn học viên mất gốc vượt qua tâm lý ngại nói, chỉnh sửa khẩu hình IPA và ứng dụng thành ngữ (Idioms) tự nhiên ngay trong giờ học trên lớp.',
  },
  'images/gv-2.jpg': {
    shortRole: 'Chuyên gia Luyện thi IELTS',
    topic: 'IELTS Speaking & Writing · Expressing Opinions',
    exp: '7+ năm luyện thi IELTS',
    tags: ['IELTS Speaking 8.5', 'Chấm Writing chi tiết 1:1', 'Tư duy học thuật'],
    extraBio:
      'Xây dựng khung lập luận chặt chẽ cho IELTS Speaking Part 2–3 và Writing Task 2; trực tiếp chấm chữa từng bài luận giúp học viên tăng 1.5–2.0 band điểm thực chiến.',
  },
  'images/gv-3.jpg': {
    shortRole: 'Giảng viên Ngữ pháp & Học thuật',
    topic: 'Academic Grammar · Conditional Sentences',
    exp: '6+ năm sư phạm Anh',
    tags: ['Hệ thống ngữ pháp B1–B2', 'Đọc hiểu học thuật', 'Viết luận chuẩn xác'],
    extraBio:
      'Hệ thống hóa các chuyên đề ngữ pháp phức tạp thành sơ đồ tư duy trực quan, giúp học sinh – sinh viên viết câu chuẩn xác và vững nền tảng trước kỳ thi quốc tế.',
  },
  'images/gv-4.jpg': {
    shortRole: 'Giảng viên Cambridge & Giao tiếp',
    topic: 'Cambridge Practice · Essential Phrasal Verbs',
    exp: '5+ năm giảng dạy Cambridge',
    tags: ['Chứng chỉ Cambridge', 'Phrasal Verbs thực tế', 'Tương tác lớp học'],
    extraBio:
      'Kết hợp giáo trình chuẩn Cambridge với hoạt động thực hành theo nhóm, giúp học viên nhỏ tuổi và thiếu niên ghi nhớ sâu từ vựng, tự tin thuyết trình tiếng Anh.',
  },
  'images/gv-5.jpg': {
    shortRole: 'Giảng viên Từ vựng & Hội thoại ứng dụng',
    topic: 'Vocabulary & Speaking · Useful Idioms & Phrases',
    exp: '6+ năm giảng dạy TESOL',
    tags: ['Cụm từ giao tiếp công sở', 'Thành ngữ ứng dụng', 'Phản xạ nghe – nói'],
    extraBio:
      'Hướng dẫn học viên tích lũy hệ thống cụm từ và mẫu câu thực tế (Break the ice, Keep up the good work...), xóa bỏ thói quen dịch từng từ từ tiếng Việt sang tiếng Anh.',
  },
};

const COURSE_PROFILES = {
  KID: {
    audience: 'Học sinh Tiểu học (6–11 tuổi)',
    entry: 'Làm quen tiếng Anh hoặc đã biết từ vựng cơ bản',
    outcome: 'Phát âm chuẩn ngữ điệu bản xứ · Chinh phục 13–15 khiên Cambridge Starters / Movers / Flyers',
    teacherPhoto: 'images/gv-4.jpg',
    textbook: 'Giáo trình chuẩn Cambridge Young Learners & Bộ học liệu tương tác ABC',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Đánh vần Phonics & Từ vựng hình ảnh', 'Làm quen bảng âm Phonics, xây dựng vốn từ vựng theo 6 chủ đề gia đình, trường lớp, thiên nhiên qua trò chơi tương tác.'],
      ['Chặng 2 · Buổi 9–16', 'Mẫu câu giao tiếp & Nghe hiểu phản xạ', 'Tập đặt câu hỏi – trả lời trọn vẹn, nghe hiểu hội thoại ngắn và rèn sự tự tin khi đứng nói trước lớp.'],
      ['Chặng 3 · Buổi 17–24', 'Kể chuyện, Thuyết trình & Thi cuối khóa', 'Thực hành dự án kể chuyện bằng tiếng Anh, làm bài thi chuẩn định dạng Cambridge và nhận sổ đánh giá chi tiết gửi phụ huynh.'],
    ],
  },
  A1: {
    audience: 'Người mất gốc hoặc lâu ngày không sử dụng tiếng Anh',
    entry: 'Mất căn bản ngữ âm, từ vựng rời rạc, ngại mở lời giao tiếp',
    outcome: 'Chuẩn hóa toàn bộ 44 âm IPA · Tự tin hội thoại 12 chủ đề đời sống hằng ngày (Đầu ra CEFR A1+)',
    teacherPhoto: 'images/gv-1.jpg',
    textbook: 'Giáo trình Giao tiếp Phản xạ A1 & Sổ tay Ngữ âm IPA thực hành',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Chuẩn hóa 44 âm IPA & Khung câu cốt lõi', 'Chỉnh sửa trực tiếp khẩu hình từng nguyên âm – phụ âm, nối âm, trọng âm từ và xóa bỏ lỗi phát âm Việt hóa.'],
      ['Chặng 2 · Buổi 9–16', 'Phản xạ nghe – nói 8 tình huống thực tế', 'Luyện hội thoại giới thiệu bản thân, mua sắm, hỏi đường, đặt lịch hẹn với 70% thời lượng bật nói trực tiếp trên lớp.'],
      ['Chặng 3 · Buổi 17–24', 'Hội thoại mở rộng & Sát hạch đầu ra A1', 'Xử lý tình huống giao tiếp linh hoạt không cần kịch bản soạn sẵn; kiểm tra vấn đáp 1:1 và đánh giá chuẩn CEFR A1.'],
    ],
  },
  A2: {
    audience: 'Sinh viên & Người đi làm đã có nền tảng cơ bản',
    entry: 'Đã nắm phát âm cơ bản (A1), muốn nói trôi chảy và bỏ thói quen dịch ngầm',
    outcome: 'Giao tiếp trôi chảy trong công việc, du lịch & đời sống · Phản xạ tự nhiên đạt chuẩn CEFR A2',
    teacherPhoto: 'images/gv-5.jpg',
    textbook: 'Giáo trình English Communication A2 & Tuyển tập Idioms – Phrasal Verbs thông dụng',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Mở rộng cụm từ & Phrasal Verbs ứng dụng', 'Tích lũy 450+ cụm từ và thành ngữ thông dụng (Break the ice, Piece of cake...) thay thế cho cách diễn đạt đơn điệu.'],
      ['Chặng 2 · Buổi 9–16', 'Giao tiếp môi trường công sở & Du lịch', 'Thực hành trao đổi công việc, tiếp đón khách nước ngoài, gọi điện, xử lý tình huống sân bay – khách sạn.'],
      ['Chặng 3 · Buổi 17–24', 'Thảo luận nhóm & Thuyết trình ngắn', 'Trình bày quan điểm cá nhân mạch lạc trong 3–5 phút, giảng viên chỉnh chi tiết ngữ điệu và kiểm tra cuối khóa.'],
    ],
  },
  B1: {
    audience: 'Sinh viên cần chuẩn đầu ra ĐH & Nhân sự văn phòng',
    entry: 'Trình độ sơ cấp A2, cần hoàn thiện đồng đều cả 4 kỹ năng Nghe – Nói – Đọc – Viết',
    outcome: 'Làm chủ 4 kỹ năng chuẩn CEFR B1 · Viết email công việc, luận ngắn & sẵn sàng bước vào lộ trình IELTS',
    teacherPhoto: 'images/gv-3.jpg',
    textbook: 'Giáo trình Quốc tế CEFR B1 Integrated Skills & Hệ thống Ngữ pháp Học thuật',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Hệ thống ngữ pháp trung cấp & Nghe học thuật', 'Nắm chắc câu điều kiện, mệnh đề quan hệ, thể bị động ứng dụng trong văn viết và nghe bắt ý chính bản tin dài.'],
      ['Chặng 2 · Buổi 9–16', 'Viết Email chuyên nghiệp & Đoạn văn nghị luận', 'Cấu trúc email thương mại, báo cáo ngắn và bài luận 180–220 từ; giảng viên chấm sửa lỗi diễn đạt từng bài.'],
      ['Chặng 3 · Buổi 17–24', 'Thuyết trình chủ đề & Thi chuẩn hóa 4 kỹ năng', 'Thuyết trình theo nhóm, phản biện câu hỏi trực tiếp và thi đánh giá toàn diện 4 kỹ năng theo khung B1 quốc tế.'],
    ],
  },
  B2: {
    audience: 'Học viên mục tiêu học thuật cao & Môi trường quốc tế',
    entry: 'Đã đạt nền tảng B1 vững chắc ở cả 4 kỹ năng',
    outcome: 'Đạt chuẩn CEFR B2 · Tranh biện tiếng Anh chuyên sâu, đọc tài liệu chuyên ngành & viết luận học thuật',
    teacherPhoto: 'images/gv-3.jpg',
    textbook: 'Giáo trình Upper-Intermediate B2 Academic & Bộ đề Đọc – Viết chuyên sâu',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Đọc hiểu phân tích & Từ vựng học thuật C1', 'Phân tích bài báo kinh tế – xã hội – công nghệ quốc tế, mở rộng Collocations học thuật và cấu trúc câu phức.'],
      ['Chặng 2 · Buổi 9–16', 'Tranh biện (Debate) & Bảo vệ luận điểm', 'Rèn tư duy phản biện bằng tiếng Anh, trình bày lập luận đa chiều và dẫn chứng thuyết phục trong hội thảo.'],
      ['Chặng 3 · Buổi 17–24', 'Viết luận chuyên sâu & Đánh giá đầu ra B2', 'Hoàn thiện kỹ năng viết bài luận học thuật 250+ từ chuẩn mạch lạc (Coherence & Cohesion) và thi tổng kết khóa.'],
    ],
  },
  IELTS: {
    audience: 'Học sinh cấp 3 xét tuyển ĐH, Sinh viên & Người đi làm thi chứng chỉ',
    entry: 'Nền tảng tương đương B1 / IELTS 4.0–4.5 (được kiểm tra xếp lớp chính xác đầu vào)',
    outcome: 'Cam kết đạt chuẩn đầu ra IELTS 5.5–6.5+ (tăng 1.5–2.0 band điểm sau lộ trình tiêu chuẩn)',
    teacherPhoto: 'images/gv-2.jpg',
    flagship: true,
    textbook: 'Bộ đề IELTS Academic cập nhật mới nhất & Giáo trình Chiến thuật Writing – Speaking ABC',
    stages: [
      ['Chặng 1 · Buổi 1–8', 'Chiến thuật Reading & Listening theo dạng đề', 'Kỹ thuật Skimming, Scanning, Paraphrasing và nhận diện bẫy trong toàn bộ các dạng câu hỏi IELTS Reading & Listening.'],
      ['Chặng 2 · Buổi 9–16', 'Khung tư duy Writing Task 1–2 & Speaking Part 2', 'Phương pháp phân tích biểu đồ Task 1, triển khai luận điểm Task 2 và kéo dài bài nói Part 2 tự nhiên; chấm bài 1:1 hàng tuần.'],
      ['Chặng 3 · Buổi 17–24', 'Luyện đề áp lực phòng thi & Mock Test toàn diện', 'Thực chiến Speaking Part 3 chuyên sâu với giảng viên 8.5 IELTS, thi thử 4 kỹ năng bấm giờ chuẩn IDP/BC và tổng kết band điểm.'],
    ],
  },
};

const FAQ_LIST = (cfg) => [
  [
    'Đăng ký kiểm tra trình độ đầu vào và học thử có mất chi phí gì không?',
    'Hoàn toàn miễn phí (0đ). Học viên được làm bài đánh giá năng lực đủ 4 kỹ năng Nghe – Nói – Đọc – Viết, gặp trực tiếp giảng viên nhận phiếu phân tích điểm mạnh/yếu và trải nghiệm lớp học thực tế trước khi quyết định đăng ký chính thức.',
  ],
  [
    'Sau khi đăng ký giữ chỗ trực tuyến trên website, tôi xem lịch học và học phí ở đâu?',
    `Ngay khi hoàn tất biểu mẫu đăng ký (khoảng 30 giây), hệ thống cấp riêng cho bạn một Mã học viên (ví dụ HV1025). Bạn đăng nhập ngay vào mục "Cổng Học Viên" trên thanh menu để xem chi tiết lớp đã xếp, lịch học trọn 24 buổi, giảng viên đứng lớp và bảng tính học phí minh bạch.`,
  ],
  [
    'Trung tâm có hỗ trợ giữ chỗ trước và chia đợt đóng học phí không?',
    `Có. Học viên đăng ký online được giữ chỗ miễn phí trong ${cfg.holdDays} ngày. Để xác nhận chỗ chính thức, học viên chỉ cần hoàn tất từ ${cfg.minPaidPct * 100}% học phí; phần còn lại được hỗ trợ chia lộ trình đóng linh hoạt (tối đa ${cfg.maxInstallments} đợt) có biên lai điện tử rõ ràng.`,
  ],
  [
    'Nếu bận công việc hoặc lịch thi ở trường phải nghỉ học thì có bị mất bài không?',
    `Học viên báo nghỉ có phép trước giờ học sẽ được Phòng Học vụ gửi tài liệu bài giảng và sắp xếp học bù miễn phí sang lớp tương đương tại hệ thống 4 cơ sở (tối đa ${cfg.maxMakeup} buổi/khóa). Trường hợp bận dài ngày, học viên được quyền bảo lưu học phí lên tới ${cfg.reserveMonths} tháng.`,
  ],
  [
    'Cam kết chuẩn đầu ra của trung tâm được áp dụng cụ thể như thế nào?',
    'Mỗi học viên nhập học đều có lộ trình và mốc đầu ra rõ ràng dựa trên điểm kiểm tra đầu vào. Nếu học viên đảm bảo chuyên cần từ 80% số buổi học và hoàn thành bài tập theo hướng dẫn của thầy giáo nhưng chưa đạt chuẩn đầu ra cuối khóa, trung tâm hỗ trợ bồi dưỡng và học lại hoàn toàn miễn phí.',
  ],
];

export function Landing({ data, user, onRegister, saveLocal, internal }) {
  const [menu, setMenu] = useState(false);
  const [selection, setSelection] = useState({ key: 0 });
  const [mapBranch, setMapBranch] = useState('');

  // Bộ lọc thanh tra cứu nhanh ngay dưới Hero
  const [finderCourseId, setFinderCourseId] = useState('');
  const [finderBranchId, setFinderBranchId] = useState('');
  const [finderAction, setFinderAction] = useState('syllabus');

  // Khóa học đang xem trong khung Giáo trình chi tiết (Master-Detail)
  const defaultCourseId =
    data.courses.find((c) => String(c.code).toUpperCase() === 'IELTS')?.id ||
    data.courses.find((c) => String(c.code).toUpperCase() === 'A1')?.id ||
    data.courses[0]?.id ||
    '';
  const [selectedCourseId, setSelectedCourseId] = useState(defaultCourseId);
  const [showAllFeeTable, setShowAllFeeTable] = useState(false);

  // Bộ lọc bảng lịch khai giảng
  const [classBranchFilter, setClassBranchFilter] = useState('');
  const [classCourseFilter, setClassCourseFilter] = useState('');

  // Slide ảnh lớp học ở Hero & Hồ sơ giảng viên đang chọn
  const [activeSlide, setActiveSlide] = useState(1);
  const [pauseSlide, setPauseSlide] = useState(false);
  const [selectedTeacherIdx, setSelectedTeacherIdx] = useState(1);
  const [zoomTeacher, setZoomTeacher] = useState(null);

  const scrolled = useScrolled(16);
  const contact = useContact(data);
  useJsonLd(data, contact);

  const open = data.classes;
  const featuredTeachers = data.teachers.some((t) => t.photo)
    ? data.teachers.filter((t) => t.photo)
    : data.teachers;

  useEffect(() => {
    if (!selectedCourseId && data.courses[0]?.id) {
      setSelectedCourseId(data.courses[0].id);
    }
  }, [data.courses, selectedCourseId]);

  useEffect(() => {
    if (featuredTeachers.length <= 1 || pauseSlide) return undefined;
    const timer = setInterval(() => {
      setActiveSlide((i) => (i + 1) % featuredTeachers.length);
    }, 5200);
    return () => clearInterval(timer);
  }, [featuredTeachers.length, pauseSlide]);

  useEffect(() => {
    if (!zoomTeacher) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setZoomTeacher(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomTeacher]);

  const today = U.today();
  const consult = (o = {}) => {
    setSelection((s) => ({ key: s.key + 1, ...o }));
    scrollTo('tu-van');
  };
  const openReg = (o = {}) => {
    if (onRegister) onRegister(o);
    else consult(o);
  };
  const jump = (id) => (e) => {
    e.preventDefault();
    setMenu(false);
    scrollTo(id);
  };

  const hasProof = SITE.testimonials.length > 0;
  const nav = [
    ['khoa-hoc', 'Chương trình học'],
    ['lop-mo', 'Lịch khai giảng'],
    ['giang-vien', 'Giảng viên'],
    ...(SITE.results.length || hasProof ? [['ket-qua', 'Bảng vàng']] : []),
    ['chi-nhanh', 'Cơ sở'],
  ];

  // Xử lý thanh công cụ Tra cứu nhanh Lộ trình & Học phí
  const handleQuickFinder = (e) => {
    e.preventDefault();
    const chosenCourse = find(data.courses, finderCourseId);
    const chosenBranch = find(data.branches, finderBranchId);

    if (finderCourseId) setSelectedCourseId(finderCourseId);
    setClassBranchFilter(finderBranchId || '');
    setClassCourseFilter(finderCourseId || '');

    if (finderAction === 'register') {
      const matchingClass =
        open.find(
          (cl) =>
            cl.seats > 0 &&
            (!finderCourseId || cl.courseId === finderCourseId) &&
            (!finderBranchId || cl.branchId === finderBranchId),
        ) ||
        open.find((cl) => cl.seats > 0 && (!finderCourseId || cl.courseId === finderCourseId)) ||
        null;
      openReg({
        classId: matchingClass?.id || '',
        courseId: finderCourseId || matchingClass?.courseId || '',
        course: chosenCourse.name || '',
        branch: chosenBranch.name || '',
      });
      return;
    }

    if (finderAction === 'test') {
      consult({
        need: 'test',
        course: chosenCourse.name || '',
        branch: chosenBranch.name || '',
      });
      return;
    }

    if (finderAction === 'schedule') {
      scrollTo('lop-mo');
      return;
    }

    scrollTo('khoa-hoc');
  };

  // Dữ liệu Hero Teacher
  const slideIdx = activeSlide % Math.max(1, featuredTeachers.length);
  const heroTeacher = featuredTeachers[slideIdx] || featuredTeachers[0];
  const heroMeta = (heroTeacher && TEACHER_DETAILS[heroTeacher.photo]) || {};

  // Dữ liệu Khóa học đang chọn trong Master-Detail
  const activeCourse = find(data.courses, selectedCourseId).id
    ? find(data.courses, selectedCourseId)
    : data.courses[0] || {};
  const activeCode = String(activeCourse.code || 'A1').toUpperCase();
  const activeProfile = COURSE_PROFILES[activeCode] || COURSE_PROFILES.A1;
  const activeOpenClasses = open.filter((cl) => cl.courseId === activeCourse.id && cl.seats > 0);
  const roundFee = (fee, sessions = 24) => Math.round((fee || 0) / sessions / 1000) * 1000;
  const activePerSession = roundFee(activeCourse.fee, activeCourse.sessions || 24);
  const activeMinDeposit = Math.ceil((activeCourse.fee || 0) * CFG.minPaidPct);
  const activeLeadTeacher =
    featuredTeachers.find((t) => t.photo === activeProfile.teacherPhoto) || featuredTeachers[0];

  // Dữ liệu Bảng lịch khai giảng đã lọc
  const filteredOpen = open.filter(
    (c) =>
      (!classBranchFilter || c.branchId === classBranchFilter) &&
      (!classCourseFilter || c.courseId === classCourseFilter),
  );

  // Dữ liệu Hồ sơ Giảng viên đang xem
  const safeTeacherIdx = selectedTeacherIdx % Math.max(1, featuredTeachers.length);
  const spotlightTeacher = featuredTeachers[safeTeacherIdx] || featuredTeachers[0];
  const spotlightMeta = (spotlightTeacher && TEACHER_DETAILS[spotlightTeacher.photo]) || {};

  const branchOnMap = find(data.branches, mapBranch).id ? find(data.branches, mapBranch) : data.branches[0];
  const faqs = FAQ_LIST(CFG);

  return (
    <div className="abc-public overflow-x-clip pb-16 md:pb-0">
      <ScrollProgress />
      <div className="hidden md:block">
        <BackToTop />
      </div>

      {/* TẦNG 1: THANH TIỆN ÍCH HỌC VỤ TRÊN CÙNG (CHUẨN WEBSITE HỌC VIỆN THỰC TẾ) */}
      <div className="abc-topbar">
        <div className="abc-wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 py-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Ic name="location-dot" weight="fill" className="text-amber-400" />
              <span>
                Hệ thống {data.branches.length} cơ sở {SITE.city}:{' '}
                <strong className="font-bold text-white">
                  {data.branches.map((b) => b.name.replace(/^Cơ sở\s+/i, '')).join(' · ')}
                </strong>
              </span>
            </span>
            <span className="hidden items-center gap-1.5 text-slate-300 sm:inline-flex">
              <Ic name="clock" />
              <span>{SITE.hours}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-bold">
            {contact.tel && (
              <a href={contact.tel} className="inline-flex items-center gap-1.5 text-amber-300 no-underline hover:text-white">
                <Ic name="phone" weight="fill" />
                <span>Hotline: {contact.hotline}</span>
              </a>
            )}
            {internal && (
              <a
                href={user ? '#/app/dashboard' : '#/login'}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-extrabold text-[#0b1f47] no-underline shadow-xs transition hover:bg-amber-300"
              >
                <Ic name={user ? 'arrow-right' : 'users-gear'} weight="fill" />
                <span>{user ? 'Vào Quản trị' : 'Đăng nhập Nội bộ / GV'}</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* TẦNG 2: HEADER ĐIỀU HƯỚNG CHÍNH NỀN TRẮNG SẮC NÉT */}
      <header className={`abc-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="abc-wrap">
          <div className="flex min-h-[70px] items-center justify-between gap-3">
            <Logo />

            <nav aria-label="Điều hướng chính" className="hidden items-center lg:flex">
              {nav.map(([id, label]) => (
                <a key={id} href={`#${id}`} onClick={jump(id)} className="abc-navlink">
                  {label}
                </a>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              {internal && (
                <a
                  href={user ? '#/app/dashboard' : '#/login'}
                  className="hidden items-center gap-1.5 rounded-[0.65rem] border border-[#0b1f47]/25 bg-[#f1f5fb] px-3 py-2 text-xs font-extrabold text-[#0b1f47] no-underline transition hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white md:inline-flex"
                >
                  <Ic name="users-gear" weight="fill" />
                  <span>{user ? 'Quản trị' : 'Nội bộ / GV'}</span>
                </a>
              )}
              <button
                type="button"
                className="abc-primary crimson hidden !px-4 !py-2 text-xs sm:inline-flex"
                onClick={() => openReg()}
              >
                <span>Đăng ký học thử 0đ</span>
              </button>
              <button
                type="button"
                className="abc-secondary !px-3 !py-2 lg:hidden"
                aria-label="Mở danh mục"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Ic name={menu ? 'xmark' : 'bars'} />
              </button>
            </div>
          </div>

          {menu && (
            <nav
              className="mb-3 grid gap-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-lg lg:hidden"
              aria-label="Điều hướng di động"
            >
              {nav.map(([id, label]) => (
                <a
                  key={id}
                  className="rounded-lg px-3.5 py-2.5 text-sm font-bold text-[#0b1f47] no-underline hover:bg-slate-100"
                  href={`#${id}`}
                  onClick={jump(id)}
                >
                  {label}
                </a>
              ))}
              {internal && (
                <a
                  className="flex items-center gap-2 rounded-lg border border-[#0b1f47] bg-[#0b1f47] px-3.5 py-2.5 text-sm font-extrabold text-white no-underline"
                  href={user ? '#/app/dashboard' : '#/login'}
                  onClick={() => setMenu(false)}
                >
                  <Ic name="users-gear" weight="fill" className="text-amber-300" />
                  <span>{user ? 'Vào hệ thống quản trị' : 'Đăng nhập Nội bộ (Quản lý · NV · GV)'}</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  openReg();
                }}
                className="abc-primary crimson mt-1 !py-2.5 text-xs"
              >
                Đăng ký học thử & Xem học phí
              </button>
            </nav>
          )}
        </div>
      </header>

      {/* BANNER TUYỂN SINH CHÍNH (OXFORD NAVY CAMPAIGN HERO + ẢNH LỚP HỌC THẬT) */}
      <section className="abc-hero-banner relative overflow-hidden" id="ve-chung-toi">
        <div className="abc-hero-grid" aria-hidden="true" />
        <div className="abc-wrap relative z-10 grid items-center gap-10 pb-20 pt-10 md:pb-24 md:pt-14 lg:grid-cols-[1.12fr_0.88fr] lg:gap-12">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2 rounded-md border border-white/18 bg-white/10 px-3 py-1.5 text-xs font-bold text-amber-300">
              <span className="abc-live-dot size-2 rounded-full bg-emerald-400" />
              <span>TUYỂN SINH KHÓA MỚI · KIỂM TRA ĐẦU VÀO 4 KỸ NĂNG & HỌC THỬ 0Đ</span>
            </div>

            <h1 className="abc-hero-title mt-5">
              Hệ thống đào tạo Tiếng Anh Giao tiếp & Luyện thi IELTS chuẩn cam kết đầu ra
            </h1>

            <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-slate-200 sm:text-base">
              Lớp học tiêu chuẩn tối đa <strong className="font-extrabold text-white">{CFG.maxStudents} học viên</strong>, 100% giảng viên cơ hữu trình độ <strong className="font-extrabold text-amber-300">IELTS 8.0 – 8.5</strong> trực tiếp đứng lớp và sửa bài 1:1. Đăng ký trực tuyến trong 30 giây để nhận Mã học viên, xem lịch học 24 buổi và học phí niêm yết.
            </p>

            <ul className="mt-5 grid gap-2.5 text-sm font-semibold text-slate-100 sm:grid-cols-2">
              <li className="flex items-center gap-2">
                <Ic name="circle-check" weight="fill" className="text-emerald-400" />
                <span>Cam kết chuẩn đầu ra CEFR & IELTS bằng văn bản</span>
              </li>
              <li className="flex items-center gap-2">
                <Ic name="circle-check" weight="fill" className="text-emerald-400" />
                <span>Giữ chỗ online miễn phí {CFG.holdDays} ngày · Chia đợt học phí</span>
              </li>
              <li className="flex items-center gap-2">
                <Ic name="circle-check" weight="fill" className="text-emerald-400" />
                <span>Chấm chữa Writing & sửa phát âm 1:1 hàng tuần</span>
              </li>
              <li className="flex items-center gap-2">
                <Ic name="circle-check" weight="fill" className="text-emerald-400" />
                <span>Học bù linh hoạt {CFG.maxMakeup} buổi · Bảo lưu đến {CFG.reserveMonths} tháng</span>
              </li>
            </ul>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="abc-primary crimson !px-6 !py-3.5 !text-[15px]"
                onClick={() => openReg()}
              >
                <span>Đăng ký học thử & Xem học phí</span>
                <Ic name="arrow-right" />
              </button>
              <a
                href="#lop-mo"
                onClick={jump('lop-mo')}
                className="inline-flex items-center justify-center gap-2 rounded-[0.65rem] border border-white/30 bg-white/10 px-5 py-3.5 text-[15px] font-extrabold text-white no-underline transition hover:bg-white hover:text-[#0b1f47]"
              >
                <Ic name="calendar-days" />
                <span>Xem bảng lịch khai giảng</span>
              </a>
            </div>

            {/* Chỉ số kiểm chứng của hệ thống */}
            <div className="mt-8 grid grid-cols-2 gap-4 border-t border-white/15 pt-6 sm:grid-cols-4">
              <div>
                <b className="abc-num block text-2xl font-extrabold text-amber-300 sm:text-[1.7rem]">98%</b>
                <span className="mt-0.5 block text-xs text-slate-300">Đạt chuẩn đầu ra cam kết</span>
              </div>
              <div>
                <b className="abc-num block text-2xl font-extrabold text-white sm:text-[1.7rem]">8.0–8.5</b>
                <span className="mt-0.5 block text-xs text-slate-300">Chuẩn IELTS giảng viên</span>
              </div>
              <div>
                <b className="abc-num block text-2xl font-extrabold text-white sm:text-[1.7rem]">≤ {CFG.maxStudents} HV</b>
                <span className="mt-0.5 block text-xs text-slate-300">Sĩ số tiêu chuẩn mỗi lớp</span>
              </div>
              <div>
                <b className="abc-num block text-2xl font-extrabold text-white sm:text-[1.7rem]">
                  0{data.branches.length} cơ sở
                </b>
                <span className="mt-0.5 block text-xs text-slate-300">Trung tâm tại {SITE.city}</span>
              </div>
            </div>
          </div>

          {/* Cột phải: Khung ảnh thực tế giảng viên trên bục giảng */}
          <div
            className="mx-auto w-full max-w-[465px]"
            onMouseEnter={() => setPauseSlide(true)}
            onMouseLeave={() => setPauseSlide(false)}
          >
            <div className="overflow-hidden rounded-2xl border border-white/20 bg-white p-2.5 text-[#0f2143] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)]">
              <div
                onClick={() => heroTeacher?.photo && setZoomTeacher({ ...heroTeacher, meta: heroMeta })}
                className="group relative aspect-[4/4.15] w-full cursor-zoom-in overflow-hidden rounded-xl bg-slate-200"
              >
                {featuredTeachers.filter((t) => t.photo || SITE.heroImage).map((t, idx) => (
                  <img
                    key={t.id}
                    src={t.photo || SITE.heroImage}
                    alt={`Thầy ${t.name} trực tiếp giảng dạy tại ABC English`}
                    fetchPriority={idx === slideIdx ? 'high' : 'auto'}
                    className={`absolute inset-0 size-full object-cover object-top transition-opacity duration-500 ${
                      idx === slideIdx ? 'opacity-100' : 'pointer-events-none opacity-0'
                    }`}
                  />
                ))}

                <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#0b1f47]/88 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs">
                    <span className="size-1.5 rounded-full bg-emerald-400" /> Giờ học thực tế tại trung tâm
                  </span>
                  {heroTeacher?.ielts && (
                    <span className="rounded-md bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-[#0b1f47] shadow-xs">
                      IELTS {heroTeacher.ielts}
                    </span>
                  )}
                </div>
              </div>

              {heroTeacher && (
                <div className="px-2 pb-1 pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block truncate text-[11px] font-extrabold uppercase tracking-wider text-[#d92d20]">
                        {heroMeta.shortRole || heroTeacher.specialty}
                      </span>
                      <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-[#0b1f47]">
                        Thầy {heroTeacher.name}
                      </h2>
                      <p className="truncate text-xs font-semibold text-slate-600">
                        {heroTeacher.degree} · Chuyên đề: {heroMeta.topic || heroTeacher.specialty}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="Giảng viên trước"
                        onClick={() =>
                          setActiveSlide((slideIdx - 1 + featuredTeachers.length) % featuredTeachers.length)
                        }
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white"
                      >
                        <Ic name="arrow-left" />
                      </button>
                      <button
                        type="button"
                        aria-label="Giảng viên tiếp theo"
                        onClick={() => setActiveSlide((slideIdx + 1) % featuredTeachers.length)}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white"
                      >
                        <Ic name="arrow-right" />
                      </button>
                    </div>
                  </div>

                  {/* Thanh chọn nhanh 5 thầy giáo thật */}
                  <div className="mt-2.5 grid grid-cols-5 gap-1.5 border-t border-slate-100 pt-2.5">
                    {featuredTeachers.map((t, idx) => {
                      const givenName = t.name.trim().split(/\s+/).slice(-1)[0];
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setActiveSlide(idx)}
                          className={`cursor-pointer overflow-hidden rounded-lg border p-1 text-center transition ${
                            idx === slideIdx
                              ? 'border-[#d92d20] bg-[#fff5f4]'
                              : 'border-slate-200 bg-white opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={t.photo}
                            alt={t.name}
                            className="aspect-[4/3.6] w-full rounded object-cover object-top"
                          />
                          <span className="mt-1 block truncate text-[10px] font-extrabold text-[#0b1f47]">
                            Thầy {givenName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* THANH TRA CỨU NHANH LỘ TRÌNH, LỊCH KHAI GIẢNG & HỌC PHÍ (ĐẶT NỔI GIỮA BANNER VÀ THÂN TRANG) */}
      <section aria-label="Tra cứu nhanh khóa học và lịch khai giảng" className="relative z-20 -mt-11 mb-4">
        <div className="abc-wrap">
          <form
            onSubmit={handleQuickFinder}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_20px_45px_-22px_rgba(11,31,71,0.28)] md:p-6"
          >
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#0b1f47]">
                <span className="grid size-7 place-items-center rounded-md bg-[#fff1f0] text-[#d92d20]">
                  <Ic name="sliders" weight="bold" />
                </span>
                <span>Tra cứu nhanh Lộ trình học, Lịch khai giảng & Học phí niêm yết</span>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                Chọn mục tiêu học tập để xem ngay giáo trình 24 buổi hoặc đăng ký giữ chỗ 0đ
              </span>
            </div>

            <div className="grid items-end gap-3 md:grid-cols-[1.25fr_1fr_1.1fr_auto]">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">1. Chương trình / Mục tiêu học tập</span>
                <select
                  value={finderCourseId}
                  onChange={(e) => setFinderCourseId(e.target.value)}
                  className={INP}
                >
                  <option value="">Tất cả {data.courses.length} chương trình đào tạo</option>
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {vnd(c.fee)} / {c.sessions} buổi
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">2. Cơ sở theo học</span>
                <select
                  value={finderBranchId}
                  onChange={(e) => setFinderBranchId(e.target.value)}
                  className={INP}
                >
                  <option value="">Tất cả cơ sở tại {SITE.city}</option>
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">3. Thông tin bạn muốn xem ngay</span>
                <select
                  value={finderAction}
                  onChange={(e) => setFinderAction(e.target.value)}
                  className={INP}
                >
                  <option value="syllabus">Xem chi tiết giáo trình 24 buổi & Học phí</option>
                  <option value="schedule">Xem lịch khai giảng & Chỗ trống hiện tại</option>
                  <option value="register">Đăng ký học thử & Giữ chỗ online (30 giây)</option>
                  <option value="test">Đặt lịch kiểm tra trình độ đầu vào 0đ</option>
                </select>
              </label>

              <button type="submit" className="abc-primary crimson h-[42px] !px-6 text-sm">
                <span>Tra cứu ngay</span>
                <Ic name="arrow-right" />
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* PHẦN 1: CHƯƠNG TRÌNH ĐÀO TẠO & GIÁO TRÌNH CHI TIẾT 24 BUỔI (MASTER - DETAIL PROSPECTUS) */}
      <section id="khoa-hoc" className="abc-section">
        <div className="abc-wrap">
          <SectionHeader
            eyebrow="Chương trình đào tạo chuẩn hóa"
            title="Lộ trình 6 cấp độ từ Mất gốc đến IELTS — Công khai giáo trình & học phí"
            desc="Bấm chọn từng chương trình ở cột bên trái để xem đối tượng phù hợp, nội dung 3 chặng học tập (24 buổi), giảng viên phụ trách và mức học phí niêm yết."
            action={
              <button
                type="button"
                onClick={() => setShowAllFeeTable((v) => !v)}
                className="abc-secondary !px-4 !py-2.5 text-xs"
              >
                <Ic name="list-check" />
                <span>{showAllFeeTable ? 'Ẩn bảng so sánh tổng hợp' : 'Xem bảng tổng hợp học phí 6 khóa'}</span>
              </button>
            }
          />

          {/* Bảng so sánh tổng hợp nhanh 6 khóa khi phụ huynh/học viên bấm mở */}
          {showAllFeeTable && (
            <div className="mb-7 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/70">
              <table className="abc-schedule-table w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Mã khóa</th>
                    <th>Chương trình đào tạo</th>
                    <th>Đối tượng học viên</th>
                    <th>Thời lượng</th>
                    <th>Học phí trọn khóa</th>
                    <th>Đơn giá / buổi</th>
                    <th className="text-right">Đăng ký</th>
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {data.courses.map((c) => {
                    const p = COURSE_PROFILES[String(c.code || '').toUpperCase()] || COURSE_PROFILES.A1;
                    const per = roundFee(c.fee, c.sessions || 24);
                    return (
                      <tr key={c.id}>
                        <td>
                          <span className="whitespace-nowrap rounded bg-[#0b1f47] px-2.5 py-1 text-xs font-extrabold text-white">
                            {c.code}
                          </span>
                        </td>
                        <td className="font-extrabold text-[#0b1f47]">{c.name}</td>
                        <td className="text-xs font-medium text-slate-700">{p.audience}</td>
                        <td className="whitespace-nowrap text-xs font-bold text-slate-700">{c.sessions} buổi</td>
                        <td className="abc-num whitespace-nowrap font-extrabold text-[#d92d20]">{vnd(c.fee)}</td>
                        <td className="whitespace-nowrap text-xs font-semibold text-slate-600">~{vnd(per)}/buổi</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCourseId(c.id);
                              openReg({ courseId: c.id, course: c.name });
                            }}
                            className="abc-primary !px-3.5 !py-1.5 text-xs"
                          >
                            Học thử →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Khung Master–Detail: Cột trái chọn cấp độ · Cột phải Hồ sơ học thuật chi tiết của khóa */}
          <div className="grid items-start gap-6 lg:grid-cols-[350px_1fr]">
            {/* Cột trái: Danh mục 6 lộ trình đào tạo */}
            <div className="rounded-2xl border border-slate-200 bg-[#f8fafd] p-3">
              <p className="px-2.5 pb-2.5 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Chọn cấp độ đào tạo ({data.courses.length} khóa)
              </p>
              <div className="space-y-1.5" role="tablist" aria-label="Danh sách chương trình học">
                {data.courses.map((c, idx) => {
                  const isSelected = c.id === activeCourse.id;
                  const p = COURSE_PROFILES[String(c.code || '').toUpperCase()] || COURSE_PROFILES.A1;
                  const openCount = open.filter((cl) => cl.courseId === c.id && cl.seats > 0).length;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setSelectedCourseId(c.id)}
                      className={`relative flex w-full cursor-pointer flex-col rounded-xl border p-3.5 text-left transition ${
                        isSelected
                          ? 'border-[#0b1f47] bg-[#0b1f47] text-white shadow-md'
                          : 'border-slate-200/90 bg-white text-[#0f2143] hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {isSelected && (
                        <span className="absolute inset-y-2.5 left-0 w-1 rounded-r bg-[#d92d20]" aria-hidden="true" />
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-extrabold uppercase tracking-wider ${
                            isSelected ? 'text-amber-300' : 'text-[#d92d20]'
                          }`}
                        >
                          Lộ trình 0{idx + 1} · Mã {c.code}
                        </span>
                        {openCount > 0 ? (
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                              isSelected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            ● {openCount} lớp đang mở
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-semibold ${
                              isSelected ? 'text-slate-300' : 'text-slate-400'
                            }`}
                          >
                            Sắp mở lịch mới
                          </span>
                        )}
                      </div>
                      <b className="mt-1 text-[15px] font-extrabold leading-snug">{c.name}</b>
                      <div
                        className={`mt-1.5 flex items-center justify-between text-xs ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        <span className="truncate pr-2">{p.audience}</span>
                        <b className={`abc-num shrink-0 ${isSelected ? 'text-white' : 'text-[#0b1f47]'}`}>
                          {vnd(c.fee)}
                        </b>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cột phải: Nội dung chi tiết giáo trình 24 buổi, chuẩn đầu ra & học phí của khóa đang chọn */}
            {activeCourse.id && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_14px_36px_-18px_rgba(11,31,71,0.14)]">
                {/* Đầu bản mô tả khóa học */}
                <div className="border-b border-slate-200 bg-gradient-to-r from-[#0b1f47] to-[#132f69] p-6 text-white sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-400 px-2.5 py-1 text-xs font-extrabold text-[#0b1f47]">
                        MÃ KHÓA: {activeCourse.code}
                      </span>
                      <span className="rounded border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold text-white">
                        {activeCourse.sessions} buổi tiêu chuẩn (2–3 buổi/tuần)
                      </span>
                      <span className="rounded border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold text-white">
                        Sĩ số ≤ {CFG.maxStudents} học viên
                      </span>
                    </div>
                    {activeOpenClasses.length > 0 && (
                      <span className="rounded-full bg-emerald-400/20 px-3 py-1 text-xs font-extrabold text-emerald-300">
                        ● Đang mở ghi danh {activeOpenClasses.length} lớp
                      </span>
                    )}
                  </div>

                  <h3 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">{activeCourse.name}</h3>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-200">{activeCourse.desc}</p>

                  <div className="mt-5 grid gap-3 rounded-xl border border-white/15 bg-white/8 p-4 text-xs sm:grid-cols-2">
                    <div>
                      <span className="block font-bold uppercase tracking-wider text-slate-300">
                        Đối tượng & Trình độ đầu vào
                      </span>
                      <p className="mt-1 font-semibold leading-relaxed text-white">
                        {activeProfile.audience} — {activeProfile.entry}
                      </p>
                    </div>
                    <div className="border-t border-white/15 pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                      <span className="block font-bold uppercase tracking-wider text-amber-300">
                        Chuẩn đầu ra cam kết sau 24 buổi
                      </span>
                      <p className="mt-1 font-bold leading-relaxed text-white">{activeProfile.outcome}</p>
                    </div>
                  </div>
                </div>

                {/* Thân bản mô tả: Giáo trình 3 chặng 24 buổi — Dàn hàng ngang thoáng, chữ to rõ dễ đọc */}
                <div className="p-6 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#f4f7fc] px-4 py-3">
                    <h4 className="flex items-center gap-2 text-[16px] font-extrabold text-[#0b1f47]">
                      <Ic name="book-open" weight="fill" className="text-[#d92d20]" />
                      <span>Cấu trúc chương trình đào tạo chi tiết ({activeCourse.sessions} buổi)</span>
                    </h4>
                    <span className="text-xs font-semibold text-slate-700">
                      Học liệu: <strong className="font-extrabold text-[#0b1f47]">{activeProfile.textbook}</strong>
                    </span>
                  </div>

                  {/* 3 chặng lộ trình trải rộng toàn chiều ngang, chữ sắc nét 14–16px */}
                  <div className="mt-4 space-y-3">
                    {activeProfile.stages.map(([stageLabel, stageTitle, stageDesc], sIdx) => {
                      const stageTheme = [
                        {
                          border: 'border-l-[#2563eb]',
                          badge: 'bg-blue-600 text-white',
                          phase: 'Giai đoạn Nền tảng',
                        },
                        {
                          border: 'border-l-[#0b1f47]',
                          badge: 'bg-[#0b1f47] text-white',
                          phase: 'Giai đoạn Tăng tốc',
                        },
                        {
                          border: 'border-l-[#059669]',
                          badge: 'bg-emerald-700 text-white',
                          phase: 'Thực chiến & Đầu ra',
                        },
                      ][sIdx % 3];
                      return (
                        <div
                          key={stageLabel}
                          className={`grid gap-3 rounded-xl border border-slate-200 border-l-4 ${stageTheme.border} bg-white p-4 shadow-2xs transition hover:border-slate-300 sm:grid-cols-[165px_1fr] sm:items-start sm:gap-5 sm:p-5`}
                        >
                          <div>
                            <span
                              className={`inline-block whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide ${stageTheme.badge}`}
                            >
                              {stageLabel}
                            </span>
                            <span className="mt-1.5 block text-xs font-bold text-slate-500">{stageTheme.phase}</span>
                          </div>
                          <div>
                            <h5 className="text-[16px] font-extrabold leading-snug text-[#0b1f47]">{stageTitle}</h5>
                            <p className="mt-1.5 text-[14px] leading-relaxed text-slate-700">{stageDesc}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Giảng viên phụ trách + Học phí trọn khóa rõ ràng, cân đối */}
                  <div className="mt-6 grid items-stretch gap-4 border-t border-slate-200 pt-6 md:grid-cols-[1fr_1.08fr]">
                    {activeLeadTeacher && (
                      <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-[#f4f7fc] p-4 sm:p-5">
                        {activeLeadTeacher.photo && (
                          <img
                            src={activeLeadTeacher.photo}
                            alt={activeLeadTeacher.name}
                            className="h-[92px] w-[80px] shrink-0 rounded-xl border border-white object-cover object-top shadow-xs"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="inline-block rounded bg-white px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-[#d92d20] border border-slate-200">
                            Phụ trách chuyên môn
                          </span>
                          <b className="mt-1.5 block text-lg font-extrabold text-[#0b1f47]">
                            Thầy {activeLeadTeacher.name}
                          </b>
                          <p className="mt-0.5 text-[13px] font-semibold text-slate-700">
                            {activeLeadTeacher.degree}
                            {activeLeadTeacher.ielts ? ` · IELTS ${activeLeadTeacher.ielts}` : ''}
                          </p>
                          <a
                            href="#giang-vien"
                            onClick={(e) => {
                              e.preventDefault();
                              const idx = featuredTeachers.findIndex((x) => x.id === activeLeadTeacher.id);
                              if (idx >= 0) setSelectedTeacherIdx(idx);
                              scrollTo('giang-vien');
                            }}
                            className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-extrabold text-[#0b1f47] no-underline transition hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white"
                          >
                            <span>Xem hồ sơ giảng viên</span>
                            <Ic name="arrow-right" />
                          </a>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col justify-between rounded-xl border-2 border-[#0b1f47]/15 bg-white p-5 shadow-2xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                            Học phí niêm yết trọn khóa
                          </span>
                          <b className="abc-num mt-0.5 block text-3xl font-black text-[#d92d20]">
                            {vnd(activeCourse.fee)}
                          </b>
                        </div>
                        <div className="text-left sm:text-right">
                          <span className="inline-block whitespace-nowrap rounded-md border border-slate-200 bg-[#f4f7fc] px-2.5 py-1 text-xs font-extrabold text-[#0b1f47]">
                            ~{vnd(activePerSession)} / buổi
                          </span>
                          <span className="mt-1.5 block text-xs font-bold text-slate-700">
                            Nhập học từ {CFG.minPaidPct * 100}%: <b className="text-[#0b1f47]">{vnd(activeMinDeposit)}</b>
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() =>
                            openReg({
                              courseId: activeCourse.id,
                              classId: activeOpenClasses[0]?.id || '',
                              course: activeCourse.name,
                            })
                          }
                          className="abc-primary crimson !py-3 text-[13px]"
                        >
                          <span>Đăng ký học thử khóa này</span>
                          <Ic name="arrow-right" />
                        </button>
                        <button
                          type="button"
                          onClick={() => consult({ course: activeCourse.name, need: 'test' })}
                          className="abc-secondary !py-3 text-[13px]"
                        >
                          <span>Đặt lịch test đầu vào 0đ</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* PHẦN 2: BẢNG LỊCH KHAI GIẢNG HÀNG THÁNG & ĐĂNG KÝ GIỮ CHỖ TRỰC TUYẾN (CHUẨN BẢNG HỌC VỤ THỰC TẾ) */}
      <section id="lop-mo" className="abc-section abc-soft">
        <div className="abc-wrap">
          <SectionHeader
            eyebrow="Kế hoạch tuyển sinh & Lịch mở lớp"
            title="Bảng lịch khai giảng chính thức — Giữ chỗ trực tuyến miễn phí"
            desc={`Lịch học cập nhật trực tiếp từ hệ thống Quản lý Đào tạo. Học viên đăng ký giữ chỗ miễn phí ${CFG.holdDays} ngày, nhận ngay Mã học viên để theo dõi phòng học, thời khóa biểu 24 buổi và học phí trên Cổng Học Viên.`}
          />

          {/* Thanh lọc Cơ sở + Khóa học */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setClassBranchFilter('')}
                className={`cursor-pointer rounded-lg px-4 py-2 text-[13px] font-extrabold transition ${
                  !classBranchFilter
                    ? 'bg-[#0b1f47] text-white shadow-xs'
                    : 'border border-slate-300 bg-white text-slate-700 hover:border-[#0b1f47]'
                }`}
              >
                Tất cả cơ sở ({open.length})
              </button>
              {data.branches.map((b) => {
                const cnt = open.filter((cl) => cl.branchId === b.id).length;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setClassBranchFilter(b.id)}
                    className={`cursor-pointer rounded-lg px-4 py-2 text-[13px] font-extrabold transition ${
                      classBranchFilter === b.id
                        ? 'bg-[#0b1f47] text-white shadow-xs'
                        : cnt > 0
                          ? 'border border-slate-300 bg-white text-slate-800 hover:border-[#0b1f47]'
                          : 'border border-slate-200 bg-white/70 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                    }`}
                  >
                    {b.name} ({cnt})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Lọc theo khóa học"
                value={classCourseFilter}
                onChange={(e) => setClassCourseFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-[13px] font-bold text-[#0b1f47] focus:border-[#0b1f47] focus:outline-none"
              >
                <option value="">Tất cả khóa học</option>
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {(classBranchFilter || classCourseFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setClassBranchFilter('');
                    setClassCourseFilter('');
                  }}
                  className="cursor-pointer text-xs font-extrabold text-[#d92d20] hover:underline"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          {filteredOpen.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {/* Thanh tiêu đề 5 cột thoáng, cân đối trên màn hình lớn */}
              <div className="hidden border-b border-slate-200 bg-[#0b1f47] px-6 py-3.5 text-xs font-extrabold uppercase tracking-wider text-white lg:grid lg:grid-cols-[1.35fr_1.3fr_1.15fr_0.85fr_165px] lg:items-center lg:gap-5">
                <span>Khóa học & Mã lớp</span>
                <span>Cơ sở & Lịch học</span>
                <span>Giảng viên đứng lớp</span>
                <span>Học phí & Sĩ số</span>
                <span className="text-right">Đăng ký online</span>
              </div>

              {/* Danh sách từng lớp mở — chữ to rõ, mã lớp luôn nằm gọn trên 1 dòng */}
              <div className="divide-y divide-slate-200">
                {filteredOpen.map((c) => {
                  const course = find(data.courses, c.courseId);
                  const branch = find(data.branches, c.branchId);
                  const teacher = find(data.teachers, c.teacherId);
                  const cap = c.maxStudents || CFG.maxStudents;
                  const minDeposit = Math.ceil((course.fee || 0) * CFG.minPaidPct);
                  const isUpcoming = c.startDate && c.startDate >= today;

                  return (
                    <article
                      key={c.id}
                      className="grid gap-4 p-5 transition hover:bg-[#f7f9fe] sm:px-6 sm:py-5 lg:grid-cols-[1.35fr_1.3fr_1.15fr_0.85fr_165px] lg:items-center lg:gap-5"
                    >
                      {/* Cột 1: Mã lớp (1 dòng duy nhất) + Tên khóa học lớn */}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center whitespace-nowrap rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-[#0b1f47]">
                            Mã lớp: {c.code}
                          </span>
                          <span className="whitespace-nowrap rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-800">
                            {course.sessions} buổi
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-[17px] font-extrabold leading-snug text-[#0b1f47]">
                          {course.name}
                        </h3>
                      </div>

                      {/* Cột 2: Cơ sở + Lịch học + Ngày khai giảng rõ nét */}
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#0b1f47]">
                            <Ic name="location-dot" weight="fill" className="text-[#d92d20]" />
                            {branch.name}
                          </span>
                          {isUpcoming ? (
                            <span className="whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-extrabold text-emerald-800">
                              Khai giảng {dmy(c.startDate)}
                            </span>
                          ) : (
                            <span className="whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-extrabold text-blue-800">
                              Đang mở · Xếp lớp ngay
                            </span>
                          )}
                        </div>
                        <p className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-700">
                          <Ic name="calendar-days" className="text-[#0b1f47]" />
                          <span>{c.schedule}</span>
                        </p>
                      </div>

                      {/* Cột 3: Ảnh thật & Tên giảng viên đứng lớp */}
                      <div>
                        {teacher.name ? (
                          <div className="flex items-center gap-3">
                            {teacher.photo ? (
                              <img
                                src={teacher.photo}
                                alt={teacher.name}
                                className="size-12 shrink-0 rounded-xl border border-slate-200 object-cover object-top shadow-2xs"
                              />
                            ) : (
                              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#0b1f47] text-sm font-extrabold text-white">
                                {teacher.name.split(' ').at(-1)?.[0]}
                              </span>
                            )}
                            <div className="min-w-0">
                              <b className="block text-[14.5px] font-extrabold leading-snug text-[#0b1f47]">
                                Thầy {teacher.name}
                              </b>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {teacher.ielts && (
                                  <span className="whitespace-nowrap rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                                    IELTS {teacher.ielts}
                                  </span>
                                )}
                                <span className="truncate text-xs font-semibold text-slate-600">
                                  {teacher.specialty}
                                </span>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-sm font-semibold text-slate-600">Phòng Đào tạo phân công</span>
                        )}
                      </div>

                      {/* Cột 4: Học phí nổi bật & Số chỗ trống rõ ràng */}
                      <div>
                        <b className="abc-num block whitespace-nowrap text-lg font-black text-[#d92d20]">
                          {vnd(course.fee)}
                        </b>
                        <p className="mt-0.5 text-xs font-semibold text-slate-600">
                          Từ {CFG.minPaidPct * 100}%: <b className="text-slate-800">{vnd(minDeposit)}</b>
                        </p>
                        <span
                          className={`mt-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-extrabold ${
                            c.seats === 0
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : c.seats <= 5
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {c.seats === 0 ? 'Đã đủ sĩ số' : `● Còn ${c.seats}/${cap} chỗ trống`}
                        </span>
                      </div>

                      {/* Cột 5: Nút giữ chỗ online rõ nét */}
                      <div className="flex flex-col items-stretch lg:items-end">
                        <button
                          type="button"
                          disabled={!c.seats}
                          onClick={() =>
                            openReg({
                              classId: c.id,
                              courseId: course.id,
                              course: course.name,
                              branch: branch.name,
                              classCode: c.code,
                            })
                          }
                          className="abc-primary crimson w-full !px-4 !py-2.5 text-[13px]"
                        >
                          {c.seats ? (
                            <>
                              <span>Giữ chỗ 0đ</span>
                              <Ic name="arrow-right" />
                            </>
                          ) : (
                            'Lớp đã đầy'
                          )}
                        </button>
                        <span className="mt-1 text-center text-[11px] font-semibold text-slate-500 lg:w-full">
                          Giữ miễn phí {CFG.holdDays} ngày
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="abc-card p-8 text-center">
              <p className="text-sm font-semibold text-slate-600">
                Hiện chưa có lớp mở khớp bộ lọc này. Bạn hãy bấm{' '}
                <button
                  type="button"
                  onClick={() => {
                    setClassBranchFilter('');
                    setClassCourseFilter('');
                  }}
                  className="cursor-pointer font-extrabold text-[#d92d20] underline"
                >
                  Xem tất cả cơ sở
                </button>{' '}
                hoặc để lại thông tin bên dưới để Phòng Học vụ thông báo đợt khai giảng gần nhất.
              </p>
            </div>
          )}

          {/* Quy trình 3 bước nhập học minh bạch — Chữ rõ ràng, dễ theo dõi */}
          <div className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3">
            {[
              [
                '01',
                'Chọn lớp & Giữ chỗ 0đ',
                `Điền họ tên & SĐT trong 30 giây để giữ chỗ miễn phí ${CFG.holdDays} ngày tại lớp bạn chọn.`,
              ],
              [
                '02',
                'Nhận Mã HV & Xem lịch 24 buổi',
                'Đăng nhập ngay Cổng Học Viên để xem phòng học, lịch học chi tiết từng buổi và mức học phí.',
              ],
              [
                '03',
                'Học thử & Xác nhận nhập học',
                `Trải nghiệm buổi học thực tế, sau đó xác nhận chỗ từ ${CFG.minPaidPct * 100}% học phí tại quầy hoặc trực tuyến.`,
              ],
            ].map(([num, t, d]) => (
              <div key={num} className="flex items-start gap-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#0b1f47] text-xs font-extrabold text-amber-300">
                  {num}
                </span>
                <div>
                  <b className="block text-[13.5px] font-extrabold text-[#0b1f47]">{t}</b>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-700">{d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PHẦN 3: HỒ SƠ ĐỘI NGŨ 5 GIẢNG VIÊN CƠ HỮU (KHUNG TIÊU ĐIỂM LỚN + HÀNG 5 THẦY CÂN ĐỐI TUYỆT ĐỐI) */}
      <section id="giang-vien" className="abc-section">
        <div className="abc-wrap">
          <SectionHeader
            eyebrow="Hội đồng chuyên môn & Giảng viên"
            title="100% Giảng viên cơ hữu trực tiếp đứng lớp từ buổi đầu tiên"
            desc="Không sử dụng trợ giảng dạy thay. Mỗi giảng viên tại ABC English đều sở hữu chứng chỉ IELTS 8.0 – 8.5 cùng bằng cấp sư phạm / TESOL quốc tế. Bấm chọn từng thầy để xem hồ sơ chi tiết và hình ảnh giảng dạy thực tế."
            action={
              <button
                type="button"
                onClick={() => consult({ need: 'test' })}
                className="abc-secondary !px-4 !py-2.5 text-xs"
              >
                <span>Đặt lịch kiểm tra đầu vào cùng thầy</span>
                <Ic name="arrow-right" />
              </button>
            }
          />

          {/* Hồ sơ tiêu điểm cỡ lớn của Giảng viên đang chọn */}
          {spotlightTeacher && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_40px_-20px_rgba(11,31,71,0.16)] lg:grid lg:grid-cols-[380px_1fr]">
              <div
                onClick={() =>
                  spotlightTeacher.photo && setZoomTeacher({ ...spotlightTeacher, meta: spotlightMeta })
                }
                className={`group relative aspect-[4/4.4] w-full overflow-hidden bg-slate-200 lg:aspect-auto lg:min-h-[430px] ${
                  spotlightTeacher.photo ? 'cursor-zoom-in' : ''
                }`}
              >
                {spotlightTeacher.photo ? (
                  <img
                    src={spotlightTeacher.photo}
                    alt={`Thầy ${spotlightTeacher.name}`}
                    className="size-full object-cover object-top transition-transform duration-500 group-hover:scale-103"
                  />
                ) : (
                  <div className="grid size-full place-items-center bg-[#0b1f47] text-5xl font-extrabold text-white">
                    {spotlightTeacher.name.split(' ').at(-1)?.[0]}
                  </div>
                )}

                <div className="absolute left-3.5 top-3.5 flex flex-wrap gap-1.5">
                  {spotlightTeacher.ielts && (
                    <span className="rounded-md bg-[#0b1f47] px-3 py-1 text-xs font-extrabold text-amber-300 shadow-sm">
                      Chứng chỉ IELTS {spotlightTeacher.ielts}
                    </span>
                  )}
                </div>

                {spotlightTeacher.photo && (
                  <span className="absolute bottom-3.5 right-3.5 inline-flex items-center gap-1.5 rounded-md bg-white/95 px-3 py-1.5 text-xs font-extrabold text-[#0b1f47] shadow-sm">
                    <Ic name="images" /> Phóng to ảnh lớp học
                  </span>
                )}
              </div>

              <div className="flex flex-col justify-between p-6 sm:p-8 lg:p-9">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#fff1f0] px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#d92d20]">
                        {spotlightTeacher.specialty || 'Giảng viên Anh ngữ'}
                      </span>
                      {spotlightMeta.exp && (
                        <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700">
                          {spotlightMeta.exp}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="mr-1 text-xs font-bold text-slate-400">
                        {safeTeacherIdx + 1} / {featuredTeachers.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Hồ sơ thầy trước"
                        onClick={() =>
                          setSelectedTeacherIdx(
                            (safeTeacherIdx - 1 + featuredTeachers.length) % featuredTeachers.length,
                          )
                        }
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white"
                      >
                        <Ic name="arrow-left" />
                      </button>
                      <button
                        type="button"
                        aria-label="Hồ sơ thầy tiếp theo"
                        onClick={() => setSelectedTeacherIdx((safeTeacherIdx + 1) % featuredTeachers.length)}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-[#0b1f47] hover:bg-[#0b1f47] hover:text-white"
                      >
                        <Ic name="arrow-right" />
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0b1f47] sm:text-3xl">
                    Thầy {spotlightTeacher.name}
                  </h3>
                  {spotlightTeacher.degree && (
                    <p className="mt-1 text-sm font-bold text-slate-600">{spotlightTeacher.degree}</p>
                  )}

                  <p className="mt-4 text-[15px] leading-relaxed text-slate-700">
                    {spotlightMeta.extraBio || spotlightTeacher.bio}
                  </p>

                  <div className="mt-5 grid gap-3.5 rounded-xl border border-slate-200 bg-[#f8fafd] p-4 sm:grid-cols-2">
                    <div>
                      <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Chuyên đề bài giảng thực tế trên bảng
                      </span>
                      <b className="mt-1 block text-sm font-extrabold text-[#0b1f47]">
                        {spotlightMeta.topic || spotlightTeacher.specialty}
                      </b>
                    </div>
                    <div>
                      <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Thế mạnh đào tạo
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {(spotlightMeta.tags || [spotlightTeacher.specialty]).map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-[#0b1f47]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
                  <button type="button" onClick={() => openReg()} className="abc-primary crimson !px-5 !py-3 text-xs">
                    <span>
                      Đăng ký học thử cùng Thầy {spotlightTeacher.name.trim().split(/\s+/).slice(-1)[0]}
                    </span>
                    <Ic name="arrow-right" />
                  </button>
                  <button
                    type="button"
                    onClick={() => consult({ need: 'test' })}
                    className="abc-secondary !px-4 !py-3 text-xs"
                  >
                    Đặt lịch đánh giá trình độ 1:1
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Dải 5 giảng viên cân đối trên cùng 1 hàng ngang (5 cột đồng đều trên máy tính) */}
          <div className="mt-5 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
            {featuredTeachers.map((t, idx) => {
              const active = idx === safeTeacherIdx;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTeacherIdx(idx)}
                  className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition ${
                    active
                      ? 'border-[#d92d20] bg-white ring-2 ring-[#d92d20]/20 shadow-md'
                      : 'border-slate-200 bg-white hover:border-[#0b1f47]'
                  }`}
                >
                  <div className="relative aspect-[3/3.4] w-full overflow-hidden bg-slate-200">
                    {t.photo ? (
                      <img
                        src={t.photo}
                        alt={`Thầy ${t.name}`}
                        loading="lazy"
                        className="size-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : null}
                    {t.ielts && (
                      <span className="absolute left-2 top-2 rounded bg-[#0b1f47]/90 px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                        IELTS {t.ielts}
                      </span>
                    )}
                    {active && (
                      <span className="absolute bottom-2 left-2 rounded bg-[#d92d20] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        Đang xem
                      </span>
                    )}
                  </div>
                  <div className="p-3">
                    <span className="block truncate text-[10px] font-extrabold uppercase tracking-wider text-[#d92d20]">
                      {t.specialty}
                    </span>
                    <b className="mt-0.5 block text-sm font-extrabold text-[#0b1f47]">Thầy {t.name}</b>
                    <span className="mt-0.5 block truncate text-[11px] text-slate-500">{t.degree}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* HỘP THOẠI XEM ẢNH LỚP HỌC CỠ LỚN */}
      {zoomTeacher && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomTeacher(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl md:grid md:grid-cols-[1.12fr_0.88fr]"
          >
            <button
              type="button"
              aria-label="Đóng ảnh"
              onClick={() => setZoomTeacher(null)}
              className="absolute right-3 top-3 z-10 grid size-9 cursor-pointer place-items-center rounded-lg bg-white/95 text-[#0b1f47] shadow-md hover:bg-white"
            >
              <Ic name="xmark" />
            </button>
            <div className="max-h-[68vh] bg-slate-100 md:max-h-[88vh]">
              <img src={zoomTeacher.photo} alt={zoomTeacher.name} className="size-full object-cover object-top" />
            </div>
            <div className="flex flex-col justify-between p-6 sm:p-7">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#d92d20]">
                  {zoomTeacher.specialty}
                </span>
                <h3 className="mt-1 text-2xl font-extrabold text-[#0b1f47]">Thầy {zoomTeacher.name}</h3>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {[zoomTeacher.degree, zoomTeacher.ielts && `IELTS ${zoomTeacher.ielts}`].filter(Boolean).join(' · ')}
                </p>
                <p className="mt-4 text-sm leading-relaxed text-slate-600">
                  {zoomTeacher.meta?.extraBio || zoomTeacher.bio}
                </p>
                {zoomTeacher.meta?.topic && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                    Chuyên đề bài giảng trên bảng:
                    <b className="mt-0.5 block text-sm text-[#0b1f47]">{zoomTeacher.meta.topic}</b>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setZoomTeacher(null);
                  openReg();
                }}
                className="abc-primary crimson mt-6 w-full !py-3 text-xs"
              >
                Đăng ký học thử cùng Thầy {zoomTeacher.name.trim().split(/\s+/).slice(-1)[0]} <Ic name="arrow-right" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PHẦN 4: BẢNG VÀNG KẾT QUẢ HỌC VIÊN & ĐÁNH GIÁ PHỤ HUYNH */}
      {(SITE.results.length > 0 || hasProof) && (
        <section id="ket-qua" className="abc-section abc-soft">
          <div className="abc-wrap">
            <SectionHeader
              eyebrow="Hồ sơ chất lượng đào tạo"
              title="Phiếu đối chiếu kết quả học viên & Phản hồi từ phụ huynh"
              desc="Mọi học viên tại hệ thống đều được lưu trữ điểm kiểm tra đầu vào và bài thi đánh giá cuối khóa để theo dõi chính xác mức độ tiến bộ."
            />

            {/* Văn bản cam kết chuẩn đầu ra */}
            {SITE.outcomeGuarantee && (
              <Reveal className="mb-8">
                <div className="rounded-2xl border border-[#1d3b78] bg-[#0b1f47] p-6 text-white shadow-md sm:p-7">
                  <div className="grid items-center gap-6 lg:grid-cols-[1.4fr_1fr]">
                    <div className="flex items-start gap-4">
                      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-amber-400 text-2xl text-[#0b1f47]">
                        <Ic name="seal-check" weight="fill" />
                      </span>
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                          Chính sách bảo chứng chất lượng đào tạo
                        </span>
                        <p className="mt-1.5 text-[15.5px] font-bold leading-relaxed text-white">
                          {SITE.outcomeGuarantee}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3 border-t border-white/15 pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <div>
                        <b className="abc-num block text-2xl font-extrabold text-amber-300">+2.0</b>
                        <span className="text-[11px] text-slate-300">Band IELTS tăng tiêu biểu</span>
                      </div>
                      <div>
                        <b className="abc-num block text-2xl font-extrabold text-emerald-300">98%</b>
                        <span className="text-[11px] text-slate-300">Đạt & vượt mục tiêu</span>
                      </div>
                      <div>
                        <b className="abc-num block text-2xl font-extrabold text-white">100%</b>
                        <span className="text-[11px] text-slate-300">Lưu hồ sơ đầu – cuối</span>
                      </div>
                    </div>
                  </div>
                </div>
              </Reveal>
            )}

            {/* 4 Phiếu điểm học viên thực tế */}
            {SITE.results.length > 0 && (
              <div className="mb-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {SITE.results.map((r, i) => {
                  const initials = String(r.name || 'HV')
                    .trim()
                    .split(/\s+/)
                    .slice(-2)
                    .map((w) => w[0])
                    .join('');
                  return (
                    <Reveal key={i} delay={i * 70} className="h-full">
                      <article className="abc-card abc-hover flex h-full flex-col justify-between overflow-hidden">
                        <div className="border-b border-slate-100 bg-[#f8fafd] px-5 py-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0b1f47]">
                              {r.exam}
                            </span>
                            {r.delta && (
                              <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 border border-emerald-200">
                                ▲ {r.delta}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex-1 p-5">
                          <div className="flex items-end justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div>
                              <span className="block text-[10px] font-bold uppercase text-slate-400">Đầu vào</span>
                              <b className="abc-num text-lg font-extrabold text-slate-500">{r.before || '—'}</b>
                            </div>
                            <Ic name="arrow-right" className="mb-1 text-[#d92d20]" />
                            <div className="text-right">
                              <span className="block text-[10px] font-extrabold uppercase text-[#d92d20]">
                                Kết quả đạt
                              </span>
                              <b className="abc-num text-3xl leading-none font-black text-[#0b1f47]">{r.after}</b>
                            </div>
                          </div>

                          {r.skills?.length > 0 && (
                            <div className="mt-3.5 flex flex-wrap gap-1.5">
                              {r.skills.map((sk) => (
                                <span
                                  key={sk}
                                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700"
                                >
                                  {sk}
                                </span>
                              ))}
                            </div>
                          )}

                          {r.note && <p className="mt-3 text-xs leading-relaxed text-slate-600">{r.note}</p>}
                        </div>

                        <div className="flex items-center gap-3 border-t border-slate-100 bg-white px-5 py-3.5">
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#0b1f47] text-xs font-extrabold text-amber-300">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <b className="truncate text-xs font-extrabold text-[#0b1f47]">{r.name}</b>
                              <Ic name="circle-check" weight="fill" className="text-xs text-emerald-600" />
                            </div>
                            <span className="block truncate text-[11px] text-slate-500">
                              {[r.course, r.branch].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </div>
                      </article>
                    </Reveal>
                  );
                })}
              </div>
            )}

            {/* Cảm nhận thực tế từ phụ huynh & học viên */}
            {hasProof && (
              <div id="cam-nhan">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-[#0b1f47]">
                    Ý kiến đánh giá từ phụ huynh & học viên đang theo học
                  </h3>
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
                    <span className="flex text-amber-500">
                      {Array.from({ length: 5 }, (_, k) => (
                        <Ic key={k} name="star" weight="fill" />
                      ))}
                    </span>
                    4.9/5 mức độ hài lòng học vụ
                  </span>
                </div>

                <div className="grid gap-5 md:grid-cols-3">
                  {SITE.testimonials.map((t, i) => (
                    <figure key={i} className="abc-card flex h-full flex-col justify-between p-6">
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="flex gap-0.5 text-amber-500">
                            {Array.from({ length: Math.min(5, t.rating || 5) }, (_, k) => (
                              <Ic key={k} name="star" weight="fill" />
                            ))}
                          </span>
                          <Ic name="quote" weight="fill" className="text-xl text-slate-300" />
                        </div>
                        {t.highlight && (
                          <p className="mt-3 text-sm font-extrabold text-[#0b1f47]">“{t.highlight}”</p>
                        )}
                        <blockquote className="mt-2 text-sm leading-relaxed text-slate-600">{t.text}</blockquote>
                      </div>
                      <figcaption className="mt-5 border-t border-slate-100 pt-3.5">
                        <b className="block text-sm font-extrabold text-[#0b1f47]">{t.name}</b>
                        <span className="block text-xs text-slate-500">{t.role}</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* PHẦN 5: GIẢI ĐÁP HỌC VỤ (FAQ) + PHIẾU ĐĂNG KÝ KIỂM TRA TRÌNH ĐỘ MIỄN PHÍ */}
      <section id="tu-van" className="abc-section">
        <div className="abc-wrap grid items-start gap-10 lg:grid-cols-[1.02fr_0.98fr]">
          <div>
            <p className="abc-eyebrow">Thông tin học vụ & Giải đáp</p>
            <h2 className="abc-heading">Câu hỏi thường gặp trước khi đăng ký học</h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
              Minh bạch về quy trình kiểm tra xếp lớp, học phí, chính sách học bù và quyền lợi trên Cổng Học Viên.
            </p>

            <div className="mt-6 space-y-3">
              {faqs.map(([q, a], idx) => (
                <details
                  key={q}
                  open={idx === 0}
                  className="abc-faq group rounded-xl border border-slate-200 bg-white transition"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-3 px-5 py-4 text-sm font-extrabold text-[#0b1f47]">
                    <span>{q}</span>
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-slate-100 text-xs font-black text-[#0b1f47] transition group-open:bg-[#0b1f47] group-open:text-white">
                      +
                    </span>
                  </summary>
                  <div className="border-t border-slate-100 px-5 pb-4 pt-3 text-xs leading-relaxed text-slate-600 sm:text-[13.5px]">
                    {a}
                  </div>
                </details>
              ))}
            </div>

            {internal && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#f3f6fb] p-4">
                <div>
                  <b className="block text-sm font-extrabold text-[#0b1f47]">
                    Bạn muốn chọn thẳng lớp đang mở để xem lịch 24 buổi?
                  </b>
                  <span className="text-xs text-slate-600">
                    Tự tạo hồ sơ học viên trực tuyến chỉ trong 30 giây, không cần chờ gọi lại.
                  </span>
                </div>
                <button type="button" onClick={() => openReg()} className="abc-primary !px-4 !py-2.5 text-xs">
                  Chọn lớp & Xem học phí →
                </button>
              </div>
            )}
          </div>

          <LeadForm
            key={selection.key}
            data={data}
            selection={selection}
            saveLocal={saveLocal}
            contact={contact}
          />
        </div>
      </section>

      {/* PHẦN 6: HỆ THỐNG 4 CƠ SỞ ĐÀO TẠO & BẢN ĐỒ CHỈ ĐƯỜNG */}
      <section id="chi-nhanh" className="abc-section abc-soft">
        <div className="abc-wrap">
          <SectionHeader
            eyebrow="Mạng lưới cơ sở đào tạo"
            title={`Hệ thống ${data.branches.length} cơ sở ABC English tại ${SITE.city}`}
            desc="Phòng học tiêu chuẩn trang bị đầy đủ máy chiếu, âm thanh và khu vực tự học. Bấm chọn cơ sở để xem bản đồ chỉ đường hoặc lọc các lớp đang mở tại cơ sở đó."
          />

          <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
            <div className="grid content-start gap-3">
              {data.branches.map((b) => {
                const on = branchOnMap?.id === b.id;
                const branchOpenCount = open.filter((cl) => cl.branchId === b.id && cl.seats > 0).length;
                return (
                  <div
                    key={b.id}
                    className={`abc-card p-5 transition ${
                      on ? '!border-[#0b1f47] ring-2 ring-[#0b1f47]/15' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-start justify-between gap-4 text-left"
                      onClick={() => setMapBranch(b.id)}
                      aria-pressed={on}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="text-base font-extrabold tracking-tight text-[#0b1f47]">{b.name}</b>
                          {branchOpenCount > 0 && (
                            <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">
                              Đang mở {branchOpenCount} lớp
                            </span>
                          )}
                        </div>
                        <span className="mt-1 block text-sm text-slate-600">{b.address}</span>
                      </div>
                      <span
                        className={`mt-1 size-2.5 shrink-0 rounded-full ${on ? 'bg-[#d92d20]' : 'bg-slate-300'}`}
                      />
                    </button>
                    <div className="mt-3.5 flex flex-wrap gap-2">
                      {b.phone && (
                        <a
                          className="abc-secondary !px-3.5 !py-1.5 text-xs"
                          href={telHref(b.phone)}
                        >
                          <Ic name="phone" weight="fill" className="text-[#d92d20]" />
                          {b.phone}
                        </a>
                      )}
                      <a
                        className="abc-secondary !px-3.5 !py-1.5 text-xs"
                        href={mapHref(fullAddr(b.address))}
                        target="_blank"
                        rel="noopener"
                      >
                        <Ic name="directions" weight="fill" />
                        Chỉ đường Google Maps
                      </a>
                      <button
                        type="button"
                        className="abc-primary !px-3.5 !py-1.5 text-xs"
                        onClick={() => {
                          setClassBranchFilter(b.id);
                          scrollTo('lop-mo');
                        }}
                      >
                        Xem lịch lớp tại cơ sở
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {branchOnMap && (
              <div className="abc-card min-h-[360px] overflow-hidden p-0 lg:sticky lg:top-24 lg:h-[460px]">
                <iframe
                  key={branchOnMap.id}
                  title={`Bản đồ ${branchOnMap.name}`}
                  src={mapEmbed(fullAddr(branchOnMap.address))}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="size-full min-h-[360px] border-0"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* CHÂN TRANG HỌC VIỆN (DARK OXFORD INSTITUTIONAL FOOTER) */}
      <footer className="bg-[#071633] pb-10 pt-14 text-slate-300">
        <div className="abc-wrap grid gap-10 md:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1.15fr_0.85fr]">
          <div>
            <Logo light />
            <p className="mt-3.5 text-sm leading-relaxed text-slate-300">
              <strong className="font-bold text-white">{SITE.fullName}</strong> — Hệ thống đào tạo Tiếng Anh Thiếu nhi, Giao tiếp thực tế và Luyện thi IELTS cam kết chuẩn đầu ra tại {SITE.city}.
            </p>
            <div className="mt-4 space-y-1.5 text-xs text-slate-300">
              {contact.tel && (
                <p>
                  Hotline học vụ:{' '}
                  <a className="font-extrabold text-amber-300" href={contact.tel}>
                    {contact.hotline}
                  </a>
                </p>
              )}
              <p>Giờ làm việc: {SITE.hours}</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-white">Chương trình đào tạo</p>
            <ul className="mt-3 space-y-2 text-sm">
              {data.courses.map((c) => (
                <li key={c.id}>
                  <a
                    href="#khoa-hoc"
                    onClick={(e) => {
                      e.preventDefault();
                      setSelectedCourseId(c.id);
                      scrollTo('khoa-hoc');
                    }}
                    className="text-slate-300 no-underline hover:text-white hover:underline"
                  >
                    {c.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-white">
              Hệ thống cơ sở tại {SITE.city}
            </p>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed">
              {data.branches.map((b) => (
                <li key={b.id}>
                  <strong className="font-bold text-white">{b.name}:</strong> {b.address}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-white">Cổng trực tuyến</p>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li>
                <a href="#lop-mo" onClick={jump('lop-mo')} className="text-slate-300 no-underline hover:text-white">
                  Bảng lịch khai giảng
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openReg()}
                  className="cursor-pointer text-left font-bold text-amber-300 hover:underline"
                >
                  Đăng ký học thử & Giữ chỗ 0đ
                </button>
              </li>
              {internal && (
                <li className="pt-1">
                  <a
                    href={user ? '#/app/dashboard' : '#/login'}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-extrabold text-white no-underline transition hover:bg-amber-400 hover:text-[#0b1f47]"
                  >
                    <Ic name="users-gear" weight="fill" className="text-amber-300" />
                    <span>{user ? 'Hệ thống Quản trị trung tâm' : 'Đăng nhập Nội bộ / Giảng viên'}</span>
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="abc-wrap mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 pb-8 md:pr-20 text-xs text-slate-400">
          <p>
            © {new Date().getFullYear()} {SITE.fullName}. Học phí và lịch khai giảng được đồng bộ trực tiếp từ hệ thống quản lý đào tạo.
          </p>
          <nav className="flex flex-wrap gap-4 font-semibold">
            {nav.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={jump(id)} className="text-slate-300 hover:text-white">
                {label}
              </a>
            ))}
          </nav>
        </div>
      </footer>

      <ContactDock contact={contact} onRegister={() => openReg()} />
    </div>
  );
}
