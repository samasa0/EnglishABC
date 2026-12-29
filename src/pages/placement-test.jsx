import { useEffect, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { placementPublicClasses, placementQuestions, placementTopics, scorePlacementTest } from '../lib/placement-test.js';
import { aiAnalyzePlacement } from '../lib/ai-client.js';
import { U } from '../lib/rules.js';
import { LeadForm, useContact } from './landing.jsx';

const WRITING_PROMPT = 'Write 3–6 sentences in English introducing yourself, your current English level, and your learning goal for the next 3 months.';
const SAMPLE_WRITING = 'Hello, my name is Minh and I am a university student in Hanoi. I can read basic English documents, however i want learn speaking and writing better because I very like traveling and need IELTS 5.5 for graduation. My goal in the next 3 months is to speak more confidently in daily conversations.';

const SKILL_BADGE = {
  strong: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  average: 'border-amber-200 bg-amber-50 text-amber-900',
  weak: 'border-rose-200 bg-rose-50 text-rose-800',
};

function PlacementFeedback({ result }) {
  return (
    <div className="mt-6 border-t border-slate-200 pt-5">
      <h2 className="font-extrabold text-[var(--abc-ink)]">Kết quả từng nhóm trắc nghiệm</h2>
      <dl className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
        {Object.entries(placementTopics).map(([topic, label]) => <div key={topic} className="border border-slate-200 bg-slate-50 p-3">
          <dt className="text-sm text-slate-600">{label}</dt>
          <dd className="abc-num mt-1 text-xl text-[var(--abc-ink)]">{result.byTopic[topic].correct}/{result.byTopic[topic].total}</dd>
        </div>)}
      </dl>
      {result.mistakes.length > 0 && <details className="mt-4 border border-slate-200 p-4">
        <summary className="cursor-pointer font-semibold text-[var(--abc-ink)]">Xem giải thích {result.mistakes.length} câu sai</summary>
        <ol className="mt-4 list-decimal space-y-4 pl-5 text-sm">
          {result.mistakes.map(({ index, selected }) => {
            const question = placementQuestions[index];
            return <li key={index} value={index + 1}>
              {question.text && <p lang="en" className="text-slate-600">{question.text}</p>}
              <p lang="en" className="font-bold text-[var(--abc-ink)]">{question.prompt}</p>
              <p className="mt-1 text-slate-600">Bạn chọn <span lang="en">{question.options[selected]}</span></p>
              <p className="font-semibold text-blue-800">Đáp án đúng <span lang="en">{question.options[question.answer]}</span></p>
              <p className="mt-1 text-slate-700">{question.explanation}</p>
            </li>;
          })}
        </ol>
      </details>}
    </div>
  );
}

function AiPlacementReport({ aiReport, loading, error, onRetry, onSelectClass }) {
  if (loading) {
    return (
      <section className="abc-card mt-8 border-blue-200 bg-blue-50/40 p-6">
        <div className="flex items-center gap-3 text-sm font-bold text-[#0f295c]">
          <Icon name="wand-magic-sparkles" weight="fill" className="text-blue-600" />
          <span>AI đang chấm bài Viết (Writing), phân tích điểm mạnh/yếu và xây dựng lộ trình 3 tháng theo tuần…</span>
        </div>
      </section>
    );
  }
  if (error) {
    return (
      <section className="abc-card mt-8 border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-bold">Không thể tải phân tích AI lúc này: {error}</p>
        <button type="button" onClick={onRetry} className="abc-secondary mt-3">Thử phân tích AI lại</button>
      </section>
    );
  }
  if (!aiReport) return null;

  const wr = aiReport.writingReview;
  return (
    <div className="mt-8 space-y-6">
      {/* 1. Phân tích trình độ đầu vào & Điểm mạnh/yếu từng kỹ năng */}
      <section className="abc-card border-blue-200 bg-gradient-to-br from-[#f4f8ff] to-white p-6 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-[var(--abc-ink)]">
            <Icon name="wand-magic-sparkles" weight="fill" className="text-blue-600" />
            Phân tích năng lực đầu vào bằng AI
          </h2>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-0.5 text-xs font-bold text-blue-800">
            {aiReport.provider === 'gemini' ? 'Google Gemini AI' : 'ABC English AI Engine'}
          </span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-700">{aiReport.levelAssessment?.summary}</p>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <h3 className="text-sm font-extrabold text-emerald-900">Điểm mạnh nổi bật</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-emerald-950">
              {(aiReport.skillAnalysis?.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
            <h3 className="text-sm font-extrabold text-rose-900">Điểm yếu cần ưu tiên cải thiện</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-950">
              {(aiReport.skillAnalysis?.weaknesses || []).map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        </div>

        {(aiReport.skillAnalysis?.bySkill || []).length > 0 && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {aiReport.skillAnalysis.bySkill.map((sk) => (
              <div key={sk.skill} className={`rounded-xl border p-3.5 text-xs ${SKILL_BADGE[sk.status] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                <div className="font-bold">{sk.skill}</div>
                <div className="mt-1 text-base font-extrabold">{sk.scoreLabel}</div>
                <p className="mt-1 leading-relaxed opacity-90">{sk.note}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Kết quả AI chấm bài Viết (Writing) */}
      {wr?.submitted && (
        <section className="abc-card p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-[var(--abc-ink)]">AI chấm bài Viết (Writing)</h2>
              <p className="mt-0.5 text-xs text-slate-500">Độ dài {wr.wordCount} từ · Xếp mức: <b>{wr.band}</b></p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-center">
              <div className="text-[11px] font-bold uppercase text-blue-700">Điểm Writing</div>
              <div className="text-2xl font-extrabold text-[#0f295c]">{wr.score}/10</div>
            </div>
          </div>

          <p className="mt-3 text-sm text-slate-700">{wr.summary}</p>

          {wr.errors?.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-bold text-rose-800">Lỗi ngữ pháp &amp; diễn đạt cần sửa ({wr.errors.length})</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {wr.errors.map((er, i) => (
                  <li key={i} className="rounded-lg border border-rose-200 bg-rose-50/50 px-3.5 py-2.5">
                    <span className="font-semibold text-rose-700 line-through">{er.original}</span>
                    {' → '}
                    <span className="font-bold text-emerald-700">{er.fix}</span>
                    <p className="mt-0.5 text-xs text-slate-700">{er.explanation}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {wr.improvedSample && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">Đoạn tiếng Anh mẫu gợi ý cải thiện</h3>
              <p lang="en" className="mt-1.5 text-sm italic leading-relaxed text-[#0f2143]">{wr.improvedSample}</p>
            </div>
          )}
        </section>
      )}

      {/* 3. Đề xuất khóa học & Lớp học khớp thời gian + ngân sách */}
      {aiReport.recommendedCourse && (
        <section className="abc-card p-6 sm:p-7">
          <h2 className="text-xl font-extrabold text-[var(--abc-ink)]">Khóa học &amp; Lớp học AI đề xuất theo mục tiêu, giờ học và ngân sách</h2>
          <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-base text-[#0f295c]">{aiReport.recommendedCourse.name} ({aiReport.recommendedCourse.code})</b>
              <span className="text-base font-extrabold text-blue-700">{U.vnd(aiReport.recommendedCourse.fee)} · {aiReport.recommendedCourse.sessions} buổi</span>
            </div>
            <p className="mt-1.5 text-sm text-slate-700">{aiReport.recommendedCourse.reason}</p>
          </div>

          {aiReport.recommendedClasses?.length > 0 && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {aiReport.recommendedClasses.map((cls) => (
                <div key={cls.classId || cls.classCode} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <b className="text-[#0f295c]">{cls.courseName}</b>
                      <span className="font-mono text-xs font-bold text-slate-600">{cls.classCode}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{cls.branchName} · {cls.schedule} · Khai giảng {U.dmy(cls.startDate)}</p>
                    <p className="mt-1 text-sm font-bold text-blue-700">{U.vnd(cls.fee)} · Còn {cls.seats} chỗ</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(cls.matchReasons || []).map((r, i) => (
                        <span key={i} className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">{r}</span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="abc-secondary self-start"
                    onClick={() => onSelectClass(cls)}
                  >
                    Đăng ký tư vấn lớp này
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4. Lộ trình học chi tiết theo Tháng & Tuần */}
      {aiReport.roadmap?.months?.length > 0 && (
        <section className="abc-card p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-[var(--abc-ink)]">Lộ trình học cá nhân hóa theo tuần &amp; tháng</h2>
            <span className="text-xs font-bold text-blue-700">{aiReport.roadmap.durationText}</span>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {aiReport.roadmap.months.map((m) => (
              <div key={m.month} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="text-xs font-extrabold uppercase text-blue-700">Tháng {m.month}</div>
                <h3 className="mt-1 text-sm font-extrabold text-[#0f295c]">{m.title}</h3>
                <p className="mt-1.5 text-xs text-slate-600"><b>Mục tiêu:</b> {m.target}</p>
                <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-xs">
                  {(m.weeks || []).map((w, idx) => (
                    <div key={idx}>
                      <b className="text-[#0f295c]">{w.week}:</b> <span className="text-slate-700">{w.tasks}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function PlacementTest({ data, preferences }) {
  const [answers, setAnswers] = useState([]);
  const [position, setPosition] = useState(-1); // -1 intro, 0..total-1 MCQ, total = Writing & preferences
  const [writingText, setWritingText] = useState('');
  const [goal, setGoal] = useState('communication');
  const [preferredTime, setPreferredTime] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [result, setResult] = useState(null);
  const [aiReport, setAiReport] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [branchId, setBranchId] = useState(preferences.branchId || '');
  const [selection, setSelection] = useState(null);
  const heading = useRef(null), consultation = useRef(null);
  const contact = useContact(data);
  const total = placementQuestions.length;
  const question = placementQuestions[position];
  const lastQuestion = position === total - 1;
  const onWritingStep = position === total && !result;

  useEffect(() => { heading.current?.focus(); }, [position, result]);
  useEffect(() => { if (selection) consultation.current?.focus(); }, [selection]);

  const runAiAnalysis = async (scored) => {
    setAiLoading(true);
    setAiError('');
    try {
      const report = await aiAnalyzePlacement({
        mcqResult: { correct: scored.correct, total, level: scored.level, courseLevel: scored.courseLevel, byTopic: scored.byTopic },
        writingText,
        writingPrompt: WRITING_PROMPT,
        goal,
        preferredTime,
        maxBudget: Number(maxBudget) || 0,
        branchId,
        courses: data.courses || [],
        branches: data.branches || [],
        classes: data.classes || [],
      });
      setAiReport(report);
    } catch (err) {
      setAiError(err.message || 'Lỗi phân tích AI');
    } finally {
      setAiLoading(false);
    }
  };

  const advance = (event) => {
    event.preventDefault();
    if (answers[position] == null) return;
    setPosition(position + 1);
  };

  const finishTest = (event) => {
    event.preventDefault();
    const scored = scorePlacementTest(answers);
    setResult(scored);
    runAiAnalysis(scored);
  };

  const chooseAnswer = (index) => {
    const next = [...answers];
    next[position] = index;
    setAnswers(next);
  };

  const restart = () => {
    setAnswers([]);
    setPosition(-1);
    setWritingText('');
    setResult(null);
    setAiReport(null);
    setAiError('');
    setSelection(null);
  };

  const suggestions = result ? placementPublicClasses(data, {
    courseLevel: result.courseLevel, branchId, courseId: preferences.courseId, today: U.today(),
  }) : [];
  const coursesAtLevel = result ? data.courses.filter((course) => course.level === result.courseLevel) : [];
  const suggestedCourse = coursesAtLevel.find((course) => course.id === preferences.courseId)
    || coursesAtLevel.find((course) => course.code === result?.level) || coursesAtLevel[0];
  const preferredBranch = data.branches.find((branch) => branch.id === branchId)?.name;

  return (
    <main className="abc-public abc-route">
      <header className="abc-header">
        <div className="abc-wrap abc-header-row">
          <a href="#/" className="abc-lockup"><span className="abc-logo shrink-0" aria-hidden="true">A</span>ABC English</a>
          <a href="#/" className="abc-navlink"><Icon name="arrow-left" />Tuyển sinh</a>
        </div>
      </header>

      {position < 0 && (
        <section className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
          <div className="abc-card p-6 sm:p-9">
            <span className="abc-finder-icon mb-5"><Icon name="exam" size={24} /></span>
            <h1 ref={heading} tabIndex={-1} className="abc-heading focus:outline-none">Kiểm tra đầu vào</h1>
            <p className="mt-3 text-slate-600">Làm {total} câu trắc nghiệm và một bài viết ngắn tùy chọn. Kết quả gồm trình độ gợi ý, nhận xét của AI và các lớp phù hợp.</p>
            <button type="button" className="abc-primary mt-6" onClick={() => setPosition(0)}>Bắt đầu<Icon name="arrow-right" /></button>
          </div>
        </section>
      )}

      {onWritingStep && (
        <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
          <h1 ref={heading} tabIndex={-1} className="abc-heading focus:outline-none">Phần 2 · Bài viết và mục tiêu</h1>
          <form className="abc-card mt-6 space-y-5 p-6 sm:p-8" onSubmit={finishTest}>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="ai-writing-box" className="text-sm font-bold text-[var(--abc-ink)]">Bài viết ngắn (không bắt buộc)</label>
                <button type="button" onClick={() => setWritingText(SAMPLE_WRITING)} className="cursor-pointer text-xs font-bold text-blue-700 hover:underline">
                  Điền bài mẫu
                </button>
              </div>
              <p lang="en" className="mt-1.5 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-2.5 text-sm text-[#0f295c]">{WRITING_PROMPT}</p>
              <textarea
                id="ai-writing-box"
                rows={4}
                value={writingText}
                onChange={(e) => setWritingText(e.target.value)}
                placeholder="Nhập 3–6 câu tiếng Anh"
                className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0f2143] focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                Mục tiêu học tập
                <select className="abc-field" value={goal} onChange={(e) => setGoal(e.target.value)}>
                  <option value="communication">Giao tiếp tự tin hằng ngày / công việc</option>
                  <option value="foundation">Lấy lại nền tảng từ mất gốc</option>
                  <option value="ielts">Luyện thi chứng chỉ IELTS 5.0+</option>
                  <option value="work">Tiếng Anh công việc &amp; phỏng vấn</option>
                  <option value="kids">Tiếng Anh thiếu nhi (6–11 tuổi)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                Khung giờ học mong muốn
                <select className="abc-field" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)}>
                  <option value="">Bất kỳ khung giờ nào</option>
                  <option value="sang">Buổi sáng (trước 12:00)</option>
                  <option value="chieu">Buổi chiều (12:00 – 17:30)</option>
                  <option value="toi">Buổi tối (từ 17:30 trở đi)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                Ngân sách học phí / khóa (24 buổi)
                <select className="abc-field" value={maxBudget} onChange={(e) => setMaxBudget(e.target.value)}>
                  <option value="">Không giới hạn ngân sách</option>
                  <option value="3600000">Dưới 3.600.000 đ</option>
                  <option value="4000000">Dưới 4.000.000 đ</option>
                  <option value="5000000">Dưới 5.000.000 đ</option>
                  <option value="6500000">Dưới 6.500.000 đ</option>
                </select>
              </label>

              {data.branches.length > 0 && (
                <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                  Cơ sở ưu tiên
                  <select className="abc-field" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Tất cả cơ sở</option>
                    {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </label>
              )}
            </div>

            <div className="flex flex-wrap justify-between gap-3 pt-2">
              <button type="button" className="abc-secondary" onClick={() => setPosition(total - 1)}>Quay lại câu {total}</button>
              <button type="submit" className="abc-primary">
                Nộp bài <Icon name="arrow-right" />
              </button>
            </div>
          </form>
        </div>
      )}

      {result && (
        <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
          <section className="abc-card p-6 sm:p-8">
            <h1 ref={heading} tabIndex={-1} className="abc-heading focus:outline-none">Kết quả kiểm tra đầu vào</h1>
            <dl className="mt-6 grid grid-cols-2 gap-4 rounded-xl bg-[var(--abc-tint)] p-4 sm:max-w-xl sm:grid-cols-3 sm:p-5">
              <div><dt className="text-sm font-medium text-slate-600">Trắc nghiệm</dt><dd className="abc-num mt-1 text-3xl text-[var(--abc-ink)]">{result.correct}/{total}</dd></div>
              <div><dt className="text-sm font-medium text-slate-600">Trình độ gợi ý</dt><dd className="abc-num mt-1 text-3xl text-[var(--abc-ink)]">{result.level}</dd></div>
              <div><dt className="text-sm font-medium text-slate-600">Điểm Writing AI</dt><dd className="abc-num mt-1 text-3xl text-blue-700">{aiReport?.writingReview?.submitted ? `${aiReport.writingReview.score}/10` : '—'}</dd></div>
            </dl>
            <PlacementFeedback result={result} />
          </section>

          <AiPlacementReport
            aiReport={aiReport}
            loading={aiLoading}
            error={aiError}
            onRetry={() => runAiAnalysis(result)}
            onSelectClass={(cls) => setSelection({ need: 'advise', course: cls.courseName, branch: cls.branchName, classCode: cls.classCode })}
          />

          <section className="mt-8" aria-labelledby="placement-classes-title">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="placement-classes-title" className="text-2xl font-extrabold text-[var(--abc-ink)]">Tất cả lớp cùng trình độ {result.level}</h2>
              {data.branches.length > 0 && <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                Lọc cơ sở
                <select className="abc-field" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                  <option value="">Tất cả cơ sở</option>
                  {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </label>}
            </div>
            {suggestions.length ? <>
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {suggestions.map(({ cls, course, branch }) => <li key={cls.id} className="abc-card flex flex-col justify-between gap-4 p-5">
                  <div>
                    <h3 className="font-extrabold text-[var(--abc-ink)]">{course.name}</h3>
                    <p className="mt-1 text-sm text-slate-600">{cls.code} · {branch.name}</p>
                    <p className="mt-2 text-sm font-semibold text-blue-800">Cùng trình độ {result.level}{branch.id === branchId ? ' · Đúng cơ sở ưu tiên' : ''}</p>
                    <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-slate-600">Khai giảng</dt><dd>{U.dmy(cls.startDate)}</dd>
                      <dt className="text-slate-600">Lịch học</dt><dd>{cls.schedule || 'Liên hệ trung tâm'}</dd>
                      <dt className="text-slate-600">Học phí</dt><dd className="font-semibold">{U.vnd(course.fee)}</dd>
                      <dt className="text-slate-600">Chỗ trống</dt><dd>{cls.seats}</dd>
                    </dl>
                  </div>
                  <button type="button" className="abc-secondary self-start" aria-label={`Tư vấn lớp ${cls.code}`}
                    onClick={() => setSelection({ need: 'advise', course: course.name, branch: branch.name, classCode: cls.code })}>Tư vấn lớp này</button>
                </li>)}
              </ul>
            </> : <div className="abc-card mt-4 p-5">
              <p className="text-sm text-slate-700">Hiện chưa có lớp {result.level} phù hợp trong lịch công khai.</p>
              {suggestedCourse && <p className="mt-2 font-semibold">Khóa gợi ý: {suggestedCourse.name}</p>}
              <button type="button" className="abc-secondary mt-4" onClick={() => setSelection({ need: 'advise', course: suggestedCourse?.name, branch: preferredBranch })}>Hỏi lịch lớp {result.level}</button>
            </div>}
          </section>

          {selection && <section className="mt-8 max-w-2xl" aria-labelledby="placement-consult-title">
            <h2 id="placement-consult-title" tabIndex={-1} ref={consultation} className="mb-3 text-xl font-extrabold focus:outline-none">
              {selection.need === 'test' ? 'Đặt lịch với giáo viên' : selection.classCode ? `Tư vấn lớp ${selection.classCode}` : `Tư vấn trình độ ${result.level}`}
            </h2>
            <LeadForm key={[selection.need, selection.classCode, selection.branch].join(':')} data={data} selection={selection} contact={contact} />
          </section>}
          <button type="button" className="abc-secondary mt-7" onClick={restart}>Làm lại bài</button>
        </div>
      )}

      {position >= 0 && position < total && !result && (
        <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
          <h1 className="abc-heading">Kiểm tra đầu vào</h1>
          <form className="abc-card mt-6 p-5 sm:p-8" onSubmit={advance}>
            <div className="mb-5">
              <p className="mb-2 text-sm font-semibold text-slate-600">Câu {position + 1}/{total}</p>
              <progress className="block h-2 w-full accent-[var(--abc-brand)]" aria-label="Tiến độ bài kiểm tra" value={position + 1} max={total} />
            </div>
            <fieldset key={position} lang="en">
              <legend ref={heading} tabIndex={-1} className="text-lg font-bold text-[var(--abc-ink)] focus:outline-none">
                {question.text && <span className="mb-2 block font-medium text-slate-700">{question.text}</span>}{question.prompt}
              </legend>
              <div className="mt-4 grid gap-2.5">
                {question.options.map((option, index) => <label key={option} className="abc-choice">
                  <input type="radio" name={`answer-${position}`} className="mt-1 accent-[var(--abc-brand)]" checked={answers[position] === index} onChange={() => chooseAnswer(index)} />
                  {option}
                </label>)}
              </div>
            </fieldset>
            <div className="mt-6 flex flex-wrap justify-between gap-3">
              <button type="button" className="abc-secondary" disabled={position === 0} onClick={() => setPosition(position - 1)}>Câu trước</button>
              <button type="submit" className="abc-primary" disabled={answers[position] == null}>{lastQuestion ? 'Sang phần viết' : 'Câu tiếp theo'}<Icon name="arrow-right" /></button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
