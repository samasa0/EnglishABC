/* landing.jsx – Website tuyển sinh Trung tâm Anh ngữ thực tế (chuẩn học viện Việt Nam).
 * Dùng chung cho:
 *   - phần mềm nội bộ (public.jsx truyền dữ liệu từ CSDL + mở hộp thoại Đăng ký học thử & Cổng học viên);
 *   - website công khai (web.jsx đọc public/site-data.json, form gửi tới SITE.lead.endpoint). */
import { useEffect, useRef, useState } from 'react';
import { Reveal, useScrolled, confetti } from '../fx.jsx';
import { CFG, U } from '../lib/rules.js';
import { NEEDS } from '../lib/site-data.js';
import { leadEndpoint, sendLead, rateLimited } from '../lib/lead.js';
import { SITE, telHref, zaloHref, mapHref, mapEmbed } from '../site.config.js';
import { Icon } from '../icons.jsx';
import { AiAdvisorWidget } from '../ai-advisor.jsx';
import '../website.css';

const Ic = ({ name, className = '', weight }) => <Icon name={name} className={className} weight={weight} />;
const vnd = U.vnd, dmy = U.dmy;
const find = (list, id) => list.find((x) => x.id === id) || {};
const fullAddr = (addr) => (!addr ? SITE.city : addr.toLowerCase().includes(SITE.city.toLowerCase()) ? addr : `${addr}, ${SITE.city}`);
const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
const scrollTo = (id) => {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ behavior: scrollBehavior() });
};

const INP = 'abc-field';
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
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    }}
    className={`abc-lockup${light ? ' abc-lockup-light' : ''}`}
  >
    <span className="abc-logo shrink-0" aria-hidden="true">A</span>
    <b>{SITE.name}</b>
  </a>
);

const SectionHeader = ({ title, action }) => (
  <div className="abc-section-heading">
    <h2 className="abc-heading">{title}</h2>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export function useContact(data) {
  const hotline = SITE.hotline || data.branches[0]?.phone || '';
  const branchHotlines = data.branches
    .map(({ id, name, phone }) => ({ id, name, phone, href: telHref(phone) }))
    .filter(({ href }) => href);
  return { hotline, tel: telHref(hotline), zalo: zaloHref(SITE.zalo || hotline), branchHotlines };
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
            className="abc-dock-btn border border-[var(--abc-line)] bg-white !text-[var(--abc-brand)] transition hover:bg-[var(--abc-tint)]"
          >
            <span className="text-[0.76rem] font-black tracking-tight">Zalo</span>
          </a>
        )}
        {contact.tel && (
          <a
            href={contact.tel}
            aria-label={`Gọi hotline ${contact.hotline}`}
            title={`Hotline ${contact.hotline}`}
            className="abc-dock-btn bg-[var(--abc-brand)] transition-transform hover:scale-105"
          >
            <Ic name="phone" weight="fill" className="text-xl" />
          </a>
        )}
      </div>
      <nav
        aria-label="Liên hệ nhanh"
        className="abc-contact-mobile fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white/98 pb-[env(safe-area-inset-bottom)] text-xs font-extrabold shadow-[0_-8px_24px_-12px_rgba(11,31,71,0.2)] md:hidden"
      >
        {contact.tel ? (
          <a href={contact.tel} className="flex flex-col items-center gap-0.5 py-2.5 text-[var(--abc-brand)] no-underline">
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
            className="flex flex-col items-center gap-0.5 py-2.5 text-[var(--abc-brand)] no-underline"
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
          className="m-1.5 flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg bg-[var(--abc-brand)] text-white"
        >
          <Ic name="graduation-cap" weight="fill" className="text-lg" />
          Đăng ký học thử
        </button>
      </nav>
    </>
  );
}

export function LeadForm({ data, selection, saveLocal, contact }) {
  const [need, setNeed] = useState(selection.need || 'test');
  const [course, setCourse] = useState(selection.course || '');
  const [branch, setBranch] = useState(selection.branch || '');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  const canSubmit = !!saveLocal || !!leadEndpoint();
  const { branchHotlines } = contact;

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
      <div role="status" className="abc-card p-6 md:p-8">
        {done?.ok ? (
          <>
            <span className="grid size-12 place-items-center rounded-xl bg-brand text-2xl text-white">
              <Ic name="circle-check" weight="fill" />
            </span>
            <h3 className="mt-4 text-xl font-extrabold tracking-tight text-[var(--abc-ink)]">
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
            <div className="flex items-center gap-3">
              <span className="abc-finder-icon text-xl"><Ic name="phone" weight="fill" /></span>
              <h3 className="abc-panel-title">{canSubmit ? 'Chưa gửi được biểu mẫu trực tuyến' : need === 'test' ? 'Liên hệ để đặt lịch kiểm tra' : 'Liên hệ để đăng ký tư vấn hoặc học thử'}</h3>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {branchHotlines.length ? 'Gọi cơ sở bạn muốn học để được hỗ trợ đặt lịch.' : 'Gọi hoặc nhắn Zalo để được hỗ trợ đặt lịch.'}
            </p>
            {branchHotlines.length > 0 && (
              <ul aria-label="Hotline các cơ sở" className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm">
                {branchHotlines.map(({ id, name, phone, href }) => (
                  <li key={id}>
                    <a href={href} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-3 py-2 hover:bg-blue-50">
                      <span className="font-bold">{name}</span>
                      <span className="flex items-center gap-1.5 whitespace-nowrap font-extrabold tabular-nums text-blue-700">
                        <Ic name="phone" /> {phone}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {((!branchHotlines.length && contact.tel) || contact.zalo) && (
              <div className="mt-4 flex flex-wrap gap-2.5">
                {!branchHotlines.length && contact.tel && (
                  <a className="abc-primary" href={contact.tel}><Ic name="phone" weight="fill" /> {contact.hotline}</a>
                )}
                {contact.zalo && (
                  <a className="abc-secondary" href={contact.zalo} target="_blank" rel="noopener">Nhắn Zalo học vụ</a>
                )}
              </div>
            )}
          </>
        )}
        {canSubmit && <button
          type="button"
          className="mt-6 cursor-pointer text-xs font-extrabold text-[var(--abc-ink)] underline underline-offset-4"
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
      className="abc-card overflow-hidden"
    >
      <div className="border-b border-slate-200 px-6 py-5">
        <h3 className="abc-panel-title">Đăng ký tư vấn</h3>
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
                  ? 'border-[var(--abc-brand)] bg-[var(--abc-soft)] text-[var(--abc-brand-hover)]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-x-3 sm:grid-cols-2">
          <Fld label="Họ và tên *">
            <input className={INP} name="name" required maxLength={100} autoComplete="name" placeholder="Ví dụ: Nguyễn Minh Khôi" />
          </Fld>
          <Fld label="Số điện thoại *">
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
          <Fld label="Khóa học quan tâm">
            <select className={INP} value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">Chưa rõ – cần kiểm tra đầu vào</option>
              {data.courses.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({vnd(c.fee)})
                </option>
              ))}
            </select>
          </Fld>
          <Fld label="Cơ sở *">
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
          <p className="mb-3.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-[var(--abc-ink)]">
            Đang chọn tư vấn mã lớp: <b>{selection.classCode}</b>
          </p>
        )}

        <Fld label="Ghi chú">
          <input
            className={INP}
            name="note"
            maxLength={500}
            defaultValue={selection.note || ''}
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

        <button className="abc-primary w-full !py-3.5 text-sm" type="submit" disabled={busy}>
          {busy ? (
            'Đang gửi hồ sơ…'
          ) : (
            <>
              Gửi đăng ký <Ic name="arrow-right" />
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

export function Landing({ data, user, onRegister, saveLocal, internal, onPlacementTest }) {
  const [menu, setMenu] = useState(false);
  const menuToggle = useRef(null);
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

  const [selectedTeacherIdx, setSelectedTeacherIdx] = useState(0);
  const [zoomTeacher, setZoomTeacher] = useState(null);

  const scrolled = useScrolled(16);
  const contact = useContact(data);
  useJsonLd(data, contact);

  const open = data.classes;
  const featuredTeachers = data.teachers.filter((teacher) => typeof teacher.photo === 'string' && teacher.photo.trim());
  const teacherById = new Map(data.teachers.map((teacher) => [teacher.id, teacher]));

  useEffect(() => {
    if (!selectedCourseId && data.courses[0]?.id) {
      setSelectedCourseId(data.courses[0].id);
    }
  }, [data.courses, selectedCourseId]);

  useEffect(() => {
    const section = window.location.hash.slice(1);
    if (section && !section.startsWith('/')) document.getElementById(section)?.scrollIntoView();
  }, []);

  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setMenu(false);
      menuToggle.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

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
    scrollTo('dang-ky');
  };
  const openReg = (o = {}) => {
    if (onRegister) onRegister(o);
    else consult({ need: 'trial', ...o });
  };
  const jump = (id) => (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMenu(false);
    if (window.location.hash !== `#${id}`) window.history.pushState(null, '', `#${id}`);
    scrollTo(id);
  };

  const hasProof = SITE.testimonials.length > 0;
  const nav = [
    ['khoa-hoc', 'Khóa học'],
    ['lop-mo', 'Lịch khai giảng'],
    ['giang-vien', 'Giảng viên'],
    ['chi-nhanh', 'Cơ sở'],
  ].filter(([id]) => id !== 'giang-vien' || featuredTeachers.length > 0);
  const beginPlacementTest = (courseId = '', branchId = '') => {
    if (onPlacementTest) onPlacementTest({ courseId, branchId });
    else consult({ need: 'test', course: find(data.courses, courseId).name, branch: find(data.branches, branchId).name });
  };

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
      beginPlacementTest(finderCourseId, finderBranchId);
      return;
    }

    if (finderAction === 'schedule') {
      scrollTo('lop-mo');
      return;
    }

    scrollTo('khoa-hoc');
  };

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
  const activeLeadTeacher = featuredTeachers.find((teacher) => teacher.photo === activeProfile.teacherPhoto);

  // Dữ liệu Bảng lịch khai giảng đã lọc
  const filteredOpen = open.filter(
    (c) =>
      (!classBranchFilter || c.branchId === classBranchFilter) &&
      (!classCourseFilter || c.courseId === classCourseFilter),
  );
  const showScheduleTeachers = filteredOpen.some((cls) => teacherById.has(cls.teacherId));
  const scheduleColumns = showScheduleTeachers
    ? 'lg:grid-cols-[1.35fr_1.3fr_1.15fr_0.85fr_165px]'
    : 'lg:grid-cols-[1.35fr_1.6fr_1fr_165px]';

  // Dữ liệu Hồ sơ Giảng viên đang xem
  const safeTeacherIdx = selectedTeacherIdx % Math.max(1, featuredTeachers.length);
  const spotlightTeacher = featuredTeachers[safeTeacherIdx] || featuredTeachers[0];
  const spotlightMeta = (spotlightTeacher && TEACHER_DETAILS[spotlightTeacher.photo]) || {};

  const branchOnMap = find(data.branches, mapBranch).id ? find(data.branches, mapBranch) : data.branches[0];
  const { branchHotlines } = contact;
  const faqs = FAQ_LIST(CFG);

  return (
    <div className="abc-public abc-landing">

      <a className="abc-skip-link" href="#noi-dung">Đến nội dung chính</a>
      <header className={`abc-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="abc-wrap">
          <div className="abc-header-row">
            <Logo />
            <nav aria-label="Điều hướng chính" className="abc-desktop-nav">
              {nav.map(([id, label]) => <a key={id} href={`#${id}`} onClick={jump(id)} className="abc-navlink">{label}</a>)}
            </nav>
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <a href="#/nop-hoc-phi" className="abc-secondary abc-portal-link">
                <span className="hidden shrink-0 sm:inline-flex"><Ic name="user-graduate" /></span>
                <span><span className="whitespace-nowrap">Cổng học viên/</span><wbr /><span className="whitespace-nowrap">phụ huynh</span></span>
              </a>
              {internal && <a href={user ? '#/app/dashboard' : '#/login'} className="abc-secondary abc-internal-link">{user ? 'Quản trị' : 'Nội bộ / GV'}</a>}
              <button
                ref={menuToggle}
                type="button"
                className="abc-secondary abc-menu-toggle"
                aria-label={menu ? 'Đóng menu' : 'Mở menu'}
                aria-expanded={menu}
                aria-controls="abc-mobile-menu"
                onClick={() => setMenu(!menu)}
              ><Ic name={menu ? 'xmark' : 'bars'} className="text-xl" /></button>
            </div>
          </div>
          <nav id="abc-mobile-menu" className="abc-mobile-nav" aria-label="Điều hướng di động" hidden={!menu}>
            {nav.map(([id, label]) => <a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>)}
            {internal && <a href={user ? '#/app/dashboard' : '#/login'}>{user ? 'Vào hệ thống quản trị' : 'Đăng nhập nội bộ'}</a>}
          </nav>
        </div>
      </header>

      <main id="noi-dung" tabIndex={-1}>
      <section className="abc-hero-banner" id="ve-chung-toi">
        <div className="abc-wrap abc-hero-layout">
          <p className="abc-hero-location"><Ic name="location-dot" /> Trung tâm tiếng Anh tại {SITE.city}</p>
          <h1 className="abc-hero-title"><span>Học tiếng Anh</span> <span>đúng trình độ</span></h1>
          <p className="abc-hero-description">Tiếng Anh thiếu nhi, giao tiếp và luyện thi IELTS. Kiểm tra đầu vào miễn phí để tìm lớp phù hợp.</p>
          <div className="abc-hero-actions">
            <button type="button" className="abc-primary" onClick={() => beginPlacementTest()}>
              Kiểm tra đầu vào <Ic name="arrow-right" />
            </button>
            <a className="abc-secondary" href="#khoa-hoc" onClick={jump('khoa-hoc')}>Xem khóa học</a>
          </div>
          <ul className="abc-hero-facts" aria-label="Thông tin trung tâm">
            {data.branches.length > 0 && <li><Ic name="location-dot" /> {data.branches.length} cơ sở</li>}
            <li><Ic name="users" /> Tối đa {CFG.maxStudents} học viên/lớp</li>
          </ul>
        </div>
      </section>

      <div className="abc-wrap abc-finder-section">
          <form onSubmit={handleQuickFinder} className="abc-card abc-finder" aria-labelledby="abc-finder-title">
            <div className="abc-finder-heading">
              <span className="abc-finder-icon"><Ic name="sliders" className="text-xl" /></span>
              <h2 id="abc-finder-title">Tra cứu khóa học</h2>
            </div>
            <div className="abc-finder-fields">
              <label>
                <span>Chương trình học</span>
                <select value={finderCourseId} onChange={(e) => setFinderCourseId(e.target.value)} className={INP}>
                  <option value="">Tất cả chương trình</option>
                  {data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label>
                <span>Cơ sở</span>
                <select value={finderBranchId} onChange={(e) => setFinderBranchId(e.target.value)} className={INP}>
                  <option value="">Tất cả cơ sở</option>
                  {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <label>
                <span>Bạn muốn</span>
                <select value={finderAction} onChange={(e) => setFinderAction(e.target.value)} className={INP}>
                  <option value="syllabus">Xem khóa học và học phí</option>
                  <option value="schedule">Xem lịch khai giảng</option>
                  <option value="register">Đăng ký học thử</option>
                  <option value="test">{onPlacementTest ? 'Kiểm tra đầu vào online' : 'Đặt lịch kiểm tra đầu vào'}</option>
                </select>
              </label>
              <button type="submit" className="abc-primary">Tra cứu <Ic name="arrow-right" /></button>
            </div>
          </form>
      </div>

      <section id="khoa-hoc" className="abc-section" tabIndex={-1}>
        <div className="abc-wrap">
          <SectionHeader
            title="Chương trình học"
            action={
              <button
                type="button"
                onClick={() => setShowAllFeeTable((v) => !v)}
                aria-expanded={showAllFeeTable}
                className="abc-secondary !px-4 !py-2.5 text-xs"
              >
                <Ic name="list-check" />
                <span>{showAllFeeTable ? 'Ẩn bảng học phí' : 'So sánh học phí'}</span>
              </button>
            }
          />

          {/* Bảng so sánh tổng hợp nhanh 6 khóa khi phụ huynh/học viên bấm mở */}
          {showAllFeeTable && (
            <div className="abc-table-scroll mb-7">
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
                    const profile = COURSE_PROFILES[String(c.code || '').toUpperCase()] || COURSE_PROFILES.A1;
                    return (
                      <tr key={c.id}>
                        <td className="whitespace-nowrap font-bold">{c.code}</td>
                        <td className="font-bold">{c.name}</td>
                        <td className="text-slate-600">{profile.audience}</td>
                        <td className="whitespace-nowrap">{c.sessions} buổi</td>
                        <td className="abc-num whitespace-nowrap text-blue-700">{vnd(c.fee)}</td>
                        <td className="whitespace-nowrap text-slate-600">~{vnd(roundFee(c.fee, c.sessions || 24))}/buổi</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCourseId(c.id);
                              openReg({ courseId: c.id, course: c.name });
                            }}
                            className="abc-secondary whitespace-nowrap"
                          >
                            Học thử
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
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(15rem,0.38fr)_minmax(0,1fr)]">
            {data.courses.length > 0 && <label className="grid gap-1.5 text-sm font-bold lg:hidden">
              Chọn chương trình
              <select className={INP} value={activeCourse.id} onChange={(event) => setSelectedCourseId(event.target.value)}>
                {data.courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </select>
            </label>}
            {data.courses.length > 0 && <div className="hidden rounded-2xl border border-slate-200 bg-[var(--abc-soft)] p-3 lg:block">
              <p className="px-2.5 pb-2.5 pt-1 text-sm font-extrabold text-slate-700">Chọn chương trình</p>
              <div className="space-y-1.5" role="group" aria-label="Danh sách chương trình học">
                {data.courses.map((c) => {
                  const isSelected = c.id === activeCourse.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedCourseId(c.id)}
                      className="abc-course-option"
                    >
                      <span>{c.name}</span>
                      <Icon name="arrow-right" />
                    </button>
                  );
                })}
              </div>
            </div>}

            {/* Cột phải: Nội dung chi tiết giáo trình 24 buổi, chuẩn đầu ra & học phí của khóa đang chọn */}
            {activeCourse.id && (
              <div className="abc-card min-w-0 overflow-hidden">
                <div className="border-b border-slate-200 bg-[var(--abc-soft)] p-5 sm:p-8">
                  <p className="text-sm font-bold text-blue-700">{activeCourse.code} · {activeCourse.sessions} buổi</p>
                  <h3 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">{activeCourse.name}</h3>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{activeCourse.desc}</p>
                  <dl className="mt-5 grid gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="font-extrabold">Đầu vào</dt>
                      <dd className="mt-1 text-slate-600">{activeProfile.audience} · {activeProfile.entry}</dd>
                    </div>
                    <div>
                      <dt className="font-extrabold">Mục tiêu đầu ra</dt>
                      <dd className="mt-1 text-slate-600">{activeProfile.outcome}</dd>
                    </div>
                  </dl>
                </div>

                {/* Thân bản mô tả: Giáo trình 3 chặng 24 buổi — Dàn hàng ngang thoáng, chữ to rõ dễ đọc */}
                <div className="p-5 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-[16px] font-extrabold text-[var(--abc-ink)]">
                      <Ic name="book-open" weight="fill" className="text-[var(--abc-brand)]" />
                      <span>Giáo trình</span>
                    </h4>
                    <span className="text-xs font-semibold text-slate-700">
                      Học liệu: <strong className="font-extrabold text-[var(--abc-ink)]">{activeProfile.textbook}</strong>
                    </span>
                  </div>

                  <ol className="mt-4 divide-y divide-slate-200">
                    {activeProfile.stages.map(([stageLabel, stageTitle, stageDesc]) => (
                      <li key={stageLabel} className="grid gap-2 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
                        <span className="text-sm font-bold text-blue-700">{stageLabel}</span>
                        <div>
                          <h5 className="font-extrabold">{stageTitle}</h5>
                          <p className="mt-1 text-sm leading-relaxed text-slate-600">{stageDesc}</p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  {/* Giảng viên phụ trách + Học phí trọn khóa rõ ràng, cân đối */}
                  <div className={`mt-6 grid grid-cols-1 items-stretch gap-4 border-t border-slate-200 pt-6 ${activeLeadTeacher ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]' : ''}`}>
                    {activeLeadTeacher && (
                      <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-[var(--abc-tint)] p-4 sm:p-5">
                        <img
                          src={activeLeadTeacher.photo}
                          alt={activeLeadTeacher.name}
                          className="h-[92px] w-[80px] shrink-0 rounded-xl border border-white object-cover object-top shadow-xs"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="inline-block rounded bg-white px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-[var(--abc-brand)] border border-slate-200">
                            Phụ trách chuyên môn
                          </span>
                          <b className="mt-1.5 block text-lg font-extrabold text-[var(--abc-ink)]">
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
                            className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-extrabold text-[var(--abc-ink)] no-underline transition hover:border-[var(--abc-ink)] hover:bg-[var(--abc-ink)] hover:text-white"
                          >
                            <span>Xem hồ sơ giảng viên</span>
                            <Ic name="arrow-right" />
                          </a>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col justify-between rounded-xl border-2 border-[var(--abc-ink)]/15 bg-white p-5 shadow-2xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                            Học phí niêm yết trọn khóa
                          </span>
                          <b className="abc-num mt-0.5 block text-3xl font-black text-[var(--abc-brand)]">
                            {vnd(activeCourse.fee)}
                          </b>
                        </div>
                        <div className="text-left sm:text-right">
                          <span className="inline-block whitespace-nowrap rounded-md border border-slate-200 bg-[var(--abc-tint)] px-2.5 py-1 text-xs font-extrabold text-[var(--abc-ink)]">
                            ~{vnd(activePerSession)} / buổi
                          </span>
                          <span className="mt-1.5 block text-xs font-bold text-slate-700">
                            Nhập học từ {CFG.minPaidPct * 100}%: <b className="text-[var(--abc-ink)]">{vnd(activeMinDeposit)}</b>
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
                          className="abc-primary !py-3 text-[13px]"
                        >
                          <span>Đăng ký học thử</span>
                          <Ic name="arrow-right" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlacementTest ? onPlacementTest({ courseId: activeCourse.id }) : consult({ course: activeCourse.name, need: 'test' })}
                          className="abc-secondary !py-3 text-[13px]"
                        >
                          <span>{onPlacementTest ? 'Kiểm tra đầu vào' : 'Đặt lịch kiểm tra'}</span>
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
      <section id="lop-mo" className="abc-section abc-soft" tabIndex={-1}>
        <div className="abc-wrap">
          <SectionHeader title="Lịch khai giảng" />

          {/* Thanh lọc Cơ sở + Khóa học */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setClassBranchFilter('')}
                aria-pressed={!classBranchFilter}
                className="abc-filter-button"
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
                    aria-pressed={classBranchFilter === b.id}
                    className="abc-filter-button"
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
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-[13px] font-bold text-[var(--abc-ink)] focus:border-[var(--abc-ink)] focus:outline-none"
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
                  className="cursor-pointer text-xs font-extrabold text-[var(--abc-brand)] hover:underline"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          {filteredOpen.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {/* Thanh tiêu đề 5 cột thoáng, cân đối trên màn hình lớn */}
              <div className={`hidden border-b border-slate-200 bg-[var(--abc-tint)] px-6 py-3.5 text-sm font-extrabold text-[var(--abc-ink)] lg:grid lg:items-center lg:gap-5 ${scheduleColumns}`}>
                <span>Khóa học</span>
                <span>Cơ sở và lịch học</span>
                {showScheduleTeachers && <span>Giảng viên</span>}
                <span>Học phí và chỗ trống</span>
                <span className="text-right">Đăng ký</span>
              </div>

              {/* Danh sách từng lớp mở — chữ to rõ, mã lớp luôn nằm gọn trên 1 dòng */}
              <div className="divide-y divide-slate-200">
                {filteredOpen.map((c) => {
                  const course = find(data.courses, c.courseId);
                  const branch = find(data.branches, c.branchId);
                  const teacher = teacherById.get(c.teacherId);
                  const cap = c.maxStudents || CFG.maxStudents;
                  const minDeposit = Math.ceil((course.fee || 0) * CFG.minPaidPct);
                  const isUpcoming = c.startDate && c.startDate >= today;

                  return (
                    <article
                      key={c.id}
                      className={`grid gap-4 p-5 transition hover:bg-[var(--abc-soft)] sm:px-6 sm:py-5 lg:items-center lg:gap-5 ${scheduleColumns}`}
                    >
                      {/* Cột 1: Mã lớp (1 dòng duy nhất) + Tên khóa học lớn */}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center whitespace-nowrap rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-[var(--abc-ink)]">
                            Mã lớp: {c.code}
                          </span>
                          <span className="whitespace-nowrap rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-800">
                            {course.sessions} buổi
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-[17px] font-extrabold leading-snug text-[var(--abc-ink)]">
                          {course.name}
                        </h3>
                      </div>

                      {/* Cột 2: Cơ sở + Lịch học + Ngày khai giảng rõ nét */}
                      <div className={`space-y-1.5 ${showScheduleTeachers && !teacher ? 'lg:col-span-2' : ''}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--abc-ink)]">
                            <Ic name="location-dot" weight="fill" className="text-[var(--abc-brand)]" />
                            {branch.name}
                          </span>
                          {isUpcoming ? (
                            <span className="whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-extrabold text-blue-800">
                              Khai giảng {dmy(c.startDate)}
                            </span>
                          ) : (
                            <span className="whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-extrabold text-blue-800">
                              Đang mở · Xếp lớp ngay
                            </span>
                          )}
                        </div>
                        <p className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-700">
                          <Ic name="calendar-days" className="text-[var(--abc-ink)]" />
                          <span>{c.schedule}</span>
                        </p>
                      </div>

                      {/* Cột 3: Thông tin giảng viên */}
                      {teacher && (
                        <div className="grid min-w-0 justify-items-start gap-1">
                          <b className="text-[14.5px] font-extrabold leading-snug text-[var(--abc-ink)]">
                            Thầy {teacher.name}
                          </b>
                          {teacher.ielts && (
                            <span className="whitespace-nowrap rounded border border-blue-200 bg-blue-100 px-2 py-0.5 text-[11px] font-extrabold text-blue-900">
                              IELTS {teacher.ielts}
                            </span>
                          )}
                          {teacher.specialty && <span className="text-xs font-semibold text-slate-600">{teacher.specialty}</span>}
                        </div>
                      )}

                      {/* Cột 4: Học phí nổi bật & Số chỗ trống rõ ràng */}
                      <div>
                        <b className="abc-num block whitespace-nowrap text-lg font-black text-[var(--abc-brand)]">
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
                                ? 'border-blue-200 bg-blue-100 text-blue-800'
                                : 'border-blue-200 bg-blue-50 text-blue-800'
                          }`}
                        >
                          {c.seats === 0 ? 'Lớp đã đầy' : `Còn ${c.seats}/${cap} chỗ`}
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
                          className="abc-primary w-full !px-4 !py-2.5 text-[13px]"
                        >
                          {c.seats ? (
                            <>
                              <span>{onRegister ? 'Giữ chỗ' : 'Đăng ký học thử'}</span>
                              <Ic name="arrow-right" />
                            </>
                          ) : (
                            'Lớp đã đầy'
                          )}
                        </button>
                        {onRegister && c.seats > 0 && <span className="mt-1 text-center text-xs text-slate-600 lg:w-full">Giữ chỗ miễn phí {CFG.holdDays} ngày</span>}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="abc-card p-8 text-center">
              <p className="text-sm font-semibold text-slate-600">
                Chưa có lớp phù hợp.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setClassBranchFilter('');
                    setClassCourseFilter('');
                  }}
                  className="cursor-pointer font-extrabold text-[var(--abc-brand)] underline"
                >
                  Xóa bộ lọc
                </button>
              </p>
            </div>
          )}

        </div>
      </section>

      {/* PHẦN 3: HỒ SƠ ĐỘI NGŨ 5 GIẢNG VIÊN CƠ HỮU (KHUNG TIÊU ĐIỂM LỚN + HÀNG 5 THẦY CÂN ĐỐI TUYỆT ĐỐI) */}
      <section id="giang-vien" className="abc-section" tabIndex={-1} hidden={!spotlightTeacher}>
        <div className="abc-wrap">
          <SectionHeader
            title="Đội ngũ giảng viên"
            action={
              <button
                type="button"
                onClick={() => consult({ need: 'test' })}
                className="abc-secondary !px-4 !py-2.5 text-xs"
              >
                <span>Đặt lịch kiểm tra với giảng viên</span>
                <Ic name="arrow-right" />
              </button>
            }
          />

          {/* Hồ sơ tiêu điểm cỡ lớn của Giảng viên đang chọn */}
          {spotlightTeacher && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_40px_-20px_rgba(11,31,71,0.16)] lg:grid lg:grid-cols-[380px_1fr]">
              <div
                onClick={() => setZoomTeacher({ ...spotlightTeacher, meta: spotlightMeta })}
                className="group relative aspect-[4/4.4] w-full cursor-zoom-in overflow-hidden bg-slate-200 lg:aspect-auto lg:min-h-[430px]"
              >
                <img
                  src={spotlightTeacher.photo}
                  alt={`Thầy ${spotlightTeacher.name}`}
                  className="size-full object-cover object-top transition-transform duration-500 group-hover:scale-103"
                />

                <div className="absolute left-3.5 top-3.5 flex flex-wrap gap-1.5">
                  {spotlightTeacher.ielts && (
                    <span className="rounded-md bg-[var(--abc-ink)] px-3 py-1 text-xs font-extrabold text-blue-200 shadow-sm">
                      Chứng chỉ IELTS {spotlightTeacher.ielts}
                    </span>
                  )}
                </div>

                <span className="absolute bottom-3.5 right-3.5 inline-flex items-center gap-1.5 rounded-md bg-white/95 px-3 py-1.5 text-xs font-extrabold text-[var(--abc-ink)] shadow-sm">
                  <Ic name="images" /> Phóng to ảnh lớp học
                </span>
              </div>

              <div className="flex flex-col justify-between p-6 sm:p-8 lg:p-9">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[var(--abc-tint)] px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[var(--abc-brand)]">
                        {spotlightTeacher.specialty || 'Giảng viên Anh ngữ'}
                      </span>
                      {spotlightMeta.exp && (
                        <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700">
                          {spotlightMeta.exp}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="mr-1 text-xs font-bold text-slate-600">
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
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-[var(--abc-ink)] hover:bg-[var(--abc-ink)] hover:text-white"
                      >
                        <Ic name="arrow-left" />
                      </button>
                      <button
                        type="button"
                        aria-label="Hồ sơ thầy tiếp theo"
                        onClick={() => setSelectedTeacherIdx((safeTeacherIdx + 1) % featuredTeachers.length)}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-[var(--abc-ink)] hover:bg-[var(--abc-ink)] hover:text-white"
                      >
                        <Ic name="arrow-right" />
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--abc-ink)] sm:text-3xl">
                    Thầy {spotlightTeacher.name}
                  </h3>
                  {spotlightTeacher.degree && (
                    <p className="mt-1 text-sm font-bold text-slate-600">{spotlightTeacher.degree}</p>
                  )}

                  <p className="mt-4 text-[15px] leading-relaxed text-slate-700">
                    {spotlightMeta.extraBio || spotlightTeacher.bio}
                  </p>

                  <div className="mt-5 grid gap-3.5 rounded-xl border border-slate-200 bg-[var(--abc-soft)] p-4 sm:grid-cols-2">
                    <div>
                      <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Chuyên đề bài giảng thực tế trên bảng
                      </span>
                      <b className="mt-1 block text-sm font-extrabold text-[var(--abc-ink)]">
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
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-[var(--abc-ink)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
                  <button type="button" onClick={() => openReg()} className="abc-primary !px-5 !py-3 text-xs">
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
                      ? 'border-[var(--abc-brand)] bg-white ring-2 ring-[var(--abc-brand)]/20 shadow-md'
                      : 'border-slate-200 bg-white hover:border-[var(--abc-ink)]'
                  }`}
                >
                  <div className="relative aspect-[3/3.4] w-full overflow-hidden bg-slate-200">
                    <img
                      src={t.photo}
                      alt={`Thầy ${t.name}`}
                      loading="lazy"
                      className="size-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                    />
                    {t.ielts && (
                      <span className="absolute left-2 top-2 rounded bg-[var(--abc-ink)]/90 px-2 py-0.5 text-[10px] font-extrabold text-blue-200">
                        IELTS {t.ielts}
                      </span>
                    )}
                    {active && (
                      <span className="absolute bottom-2 left-2 rounded bg-[var(--abc-brand)] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        Đang xem
                      </span>
                    )}
                  </div>
                  <div className="p-3">
                    <span className="block truncate text-[10px] font-extrabold uppercase tracking-wider text-[var(--abc-brand)]">
                      {t.specialty}
                    </span>
                    <b className="mt-0.5 block text-sm font-extrabold text-[var(--abc-ink)]">Thầy {t.name}</b>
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
              className="absolute right-3 top-3 z-10 grid size-9 cursor-pointer place-items-center rounded-lg bg-white/95 text-[var(--abc-ink)] shadow-md hover:bg-white"
            >
              <Ic name="xmark" />
            </button>
            <div className="max-h-[68vh] bg-slate-100 md:max-h-[88vh]">
              <img src={zoomTeacher.photo} alt={zoomTeacher.name} className="size-full object-cover object-top" />
            </div>
            <div className="flex flex-col justify-between p-6 sm:p-7">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--abc-brand)]">
                  {zoomTeacher.specialty}
                </span>
                <h3 className="mt-1 text-2xl font-extrabold text-[var(--abc-ink)]">Thầy {zoomTeacher.name}</h3>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {[zoomTeacher.degree, zoomTeacher.ielts && `IELTS ${zoomTeacher.ielts}`].filter(Boolean).join(' · ')}
                </p>
                <p className="mt-4 text-sm leading-relaxed text-slate-600">
                  {zoomTeacher.meta?.extraBio || zoomTeacher.bio}
                </p>
                {zoomTeacher.meta?.topic && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                    Chuyên đề bài giảng trên bảng:
                    <b className="mt-0.5 block text-sm text-[var(--abc-ink)]">{zoomTeacher.meta.topic}</b>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setZoomTeacher(null);
                  openReg();
                }}
                className="abc-primary mt-6 w-full !py-3 text-xs"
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
            <SectionHeader title="Kết quả học viên" />

            {SITE.outcomeGuarantee && (
              <div className="abc-card mb-6 flex items-start gap-3 p-5">
                <span className="abc-finder-icon"><Icon name="seal-check" size={22} /></span>
                <div>
                  <h3 className="font-extrabold">Chính sách đầu ra</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{SITE.outcomeGuarantee}</p>
                </div>
              </div>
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
                        <div className="border-b border-slate-100 bg-[var(--abc-soft)] px-5 py-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--abc-ink)]">
                              {r.exam}
                            </span>
                            {r.delta && (
                              <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-extrabold text-blue-700 border border-blue-200">
                                ▲ {r.delta}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex-1 p-5">
                          <div className="flex items-end justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div>
                              <span className="block text-[10px] font-bold uppercase text-slate-600">Đầu vào</span>
                              <b className="abc-num text-lg font-extrabold text-slate-500">{r.before || '—'}</b>
                            </div>
                            <Ic name="arrow-right" className="mb-1 text-[var(--abc-brand)]" />
                            <div className="text-right">
                              <span className="block text-[10px] font-extrabold uppercase text-[var(--abc-brand)]">
                                Kết quả đạt
                              </span>
                              <b className="abc-num text-3xl leading-none font-black text-[var(--abc-ink)]">{r.after}</b>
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
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--abc-ink)] text-xs font-extrabold text-blue-200">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <b className="truncate text-xs font-extrabold text-[var(--abc-ink)]">{r.name}</b>
                              <Ic name="circle-check" weight="fill" className="text-xs text-brand" />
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
                <h3 className="abc-panel-title mb-4">Cảm nhận của học viên và phụ huynh</h3>

                <div className="grid gap-5 md:grid-cols-3">
                  {SITE.testimonials.map((t, i) => (
                    <figure key={i} className="abc-card flex h-full flex-col justify-between p-6">
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="flex gap-0.5 text-brand">
                            {Array.from({ length: Math.min(5, t.rating || 5) }, (_, k) => (
                              <Ic key={k} name="star" weight="fill" />
                            ))}
                          </span>
                          <Ic name="quote" weight="fill" className="text-xl text-slate-300" />
                        </div>
                        {t.highlight && (
                          <p className="mt-3 text-sm font-extrabold text-[var(--abc-ink)]">“{t.highlight}”</p>
                        )}
                        <blockquote className="mt-2 text-sm leading-relaxed text-slate-600">{t.text}</blockquote>
                      </div>
                      <figcaption className="mt-5 border-t border-slate-100 pt-3.5">
                        <b className="block text-sm font-extrabold text-[var(--abc-ink)]">{t.name}</b>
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
      <section id="tu-van" className="abc-section" tabIndex={-1}>
        <div className="abc-wrap grid grid-cols-1 items-start gap-x-10 gap-y-6 lg:grid-cols-2">
          <h2 className="abc-heading lg:col-span-2">Câu hỏi thường gặp</h2>
          <div>
            <div className="space-y-3">
              {faqs.map(([q, a], idx) => (
                <details
                  key={q}
                  open={idx === 0}
                  className="abc-faq group rounded-xl border border-slate-200 bg-white transition"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-3 px-5 py-4 text-sm font-extrabold text-[var(--abc-ink)]">
                    <span>{q}</span>
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-slate-100 text-xs font-black text-[var(--abc-ink)] transition group-open:bg-[var(--abc-ink)] group-open:text-white">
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
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[var(--abc-soft)] p-4">
                <div>
                  <b className="block text-sm font-extrabold text-[var(--abc-ink)]">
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

          <div id="dang-ky" className="min-w-0 scroll-mt-24" tabIndex={-1}>
            <LeadForm key={selection.key} data={data} selection={selection} saveLocal={saveLocal} contact={contact} />
          </div>
        </div>
      </section>

      {/* PHẦN 6: HỆ THỐNG 4 CƠ SỞ ĐÀO TẠO & BẢN ĐỒ CHỈ ĐƯỜNG */}
      <section id="chi-nhanh" className="abc-section abc-soft" tabIndex={-1}>
        <div className="abc-wrap">
          <SectionHeader title={`Cơ sở tại ${SITE.city}`} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="grid content-start gap-3">
              {data.branches.map((b) => {
                const on = branchOnMap?.id === b.id;
                const branchOpenCount = open.filter((cl) => cl.branchId === b.id && cl.seats > 0).length;
                return (
                  <div
                    key={b.id}
                    className={`abc-card p-5 transition ${
                      on ? '!border-[var(--abc-ink)] ring-2 ring-[var(--abc-ink)]/15' : ''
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
                          <b className="text-base font-extrabold tracking-tight text-[var(--abc-ink)]">{b.name}</b>
                          {branchOpenCount > 0 && (
                            <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-extrabold text-blue-700">
                              Đang mở {branchOpenCount} lớp
                            </span>
                          )}
                        </div>
                        <span className="mt-1 block text-sm text-slate-600">{b.address}</span>
                      </div>
                      <span
                        className={`mt-1 size-2.5 shrink-0 rounded-full ${on ? 'bg-[var(--abc-brand)]' : 'bg-slate-300'}`}
                      />
                    </button>
                    <div className="mt-3.5 flex flex-wrap gap-2">
                      {b.phone && (
                        <a
                          className="abc-secondary !px-3.5 !py-1.5 text-xs"
                          href={telHref(b.phone)}
                        >
                          <Ic name="phone" weight="fill" className="text-[var(--abc-brand)]" />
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
                            setClassCourseFilter('');
                          scrollTo('lop-mo');
                        }}
                      >
                        Xem lịch lớp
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

      </main>

      <footer className="bg-[var(--abc-deep)] py-10 text-slate-300">
        <div className="abc-wrap grid items-start gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo light />
            <p className="mt-3 text-sm">{SITE.fullName} · {SITE.city}</p>
            <p className="mt-1 text-sm">{SITE.hours}</p>
          </div>
          <nav aria-label="Liên kết cuối trang" className="grid justify-items-start gap-3.5 border-y border-white/15 py-5 text-sm sm:border-0 sm:py-0 lg:pt-2">
            <div className="grid w-full max-w-[18rem] grid-cols-2 gap-x-4 gap-y-2">
              {nav.map(([id, label]) => (
                <a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>
              ))}
            </div>
            {internal && <a href={user ? '#/app/dashboard' : '#/login'}>{user ? 'Quản trị' : 'Đăng nhập nội bộ'}</a>}
          </nav>
          <div className="text-sm lg:pt-2">
            {branchHotlines.length > 0 ? (
              <div>
                <h2 className="font-bold text-white">Hotline các cơ sở</h2>
                <ul className="mt-2 space-y-2 lg:max-w-xs">
                  {branchHotlines.map(({ id, name, phone, href }) => (
                    <li key={id}>
                      <a href={href} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <span>{name}</span>
                        <span className="whitespace-nowrap font-bold text-white tabular-nums">{phone}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : contact.tel && <a href={contact.tel}>Hotline {contact.hotline}</a>}
          </div>
        </div>
        <div className="abc-wrap mt-7 border-t border-white/15 pt-5 text-center text-xs">
          © {new Date().getFullYear()} {SITE.name}
        </div>
      </footer>

      <ContactDock contact={contact} onRegister={() => openReg()} />
      <AiAdvisorWidget data={data} onPlacementTest={onPlacementTest} />
    </div>
  );
}
