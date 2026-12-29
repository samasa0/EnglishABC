/* server/ai-service.js – Tầng AI Học tập & Tuyển sinh cho ABC English
 * Hỗ trợ Google Gemini API thật (khi cấu hình GEMINI_API_KEY trong .env)
 * và bộ phân tích thông minh dựa trên dữ liệu thật của trung tâm khi chạy offline/chưa có key. */

const SKILLS_META = [
  ['listening', 'Nghe (Listening)'],
  ['speaking', 'Nói (Speaking)'],
  ['reading', 'Đọc (Reading)'],
  ['writing', 'Viết (Writing)'],
];

const TOPIC_VN = {
  grammar: 'Ngữ pháp (Grammar)',
  vocabulary: 'Từ vựng (Vocabulary)',
  reading: 'Đọc hiểu (Reading)',
};

const GOAL_LABELS = {
  communication: 'Giao tiếp tự tin hằng ngày / công việc',
  foundation: 'Lấy lại nền tảng từ mất gốc',
  ielts: 'Luyện thi chứng chỉ IELTS 5.0+',
  kids: 'Tiếng Anh thiếu nhi phát triển toàn diện',
  work: 'Tiếng Anh công việc & phỏng vấn',
};

const TIME_SLOTS = {
  sang: { label: 'Buổi sáng (trước 12:00)', match: (s) => /\b(?:0?[6-9]|1[01]):\d{2}/.test(s || '') || /sáng/i.test(s || '') },
  chieu: { label: 'Buổi chiều (12:00–17:30)', match: (s) => /\b(?:1[2-6]:\d{2}|17:[0-2]\d)/.test(s || '') || /chiều/i.test(s || '') },
  toi: { label: 'Buổi tối (từ 17:30)', match: (s) => /\b(?:17:[3-5]\d|1[89]:\d{2}|2[0-2]:\d{2})/.test(s || '') || /tối/i.test(s || '') },
};

const fmtVnd = (n) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} đ`;

/* Gọi Google Gemini REST API (Node 24 fetch gốc, không cần cài SDK ngoài) */
async function callGemini({ apiKey, model, systemPrompt, userPrompt, expectJson = false, temperature = 0.4 }) {
  if (!apiKey) return null;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature,
      ...(expectJson ? { responseMimeType: 'application/json' } : {}),
    },
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    if (!text) return null;
    if (expectJson) {
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return JSON.parse(cleaned);
    }
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/* ---------------- 1. CHẤM BÀI VIẾT (WRITING) & PHÂN TÍCH ĐẦU VÀO + LỘ TRÌNH ---------------- */
function evaluateWritingLocally(writingText = '', levelHint = 'A1') {
  const text = String(writingText || '').trim();
  if (!text) {
    return {
      submitted: false,
      score: null,
      band: 'Chưa nộp bài viết',
      wordCount: 0,
      strengths: [],
      errors: [],
      improvedSample: '',
      summary: 'Bạn chưa nhập bài viết ngắn. Bạn có thể viết 3–6 câu tiếng Anh để AI chấm ngữ pháp, từ vựng và gợi ý cách diễn đạt tự nhiên hơn.',
    };
  }

  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const errors = [];
  const strengths = [];

  // Kiểm tra các lỗi ngữ pháp tiếng Anh phổ biến của người học Việt Nam
  const checks = [
    { rx: /\bi\b/g, orig: 'i (viết thường)', fix: 'I (luôn viết hoa)', exp: 'Đại từ nhân xưng ngôi thứ nhất "I" trong tiếng Anh luôn phải viết hoa.' },
    { rx: /\bi\s+is\b/gi, orig: 'I is', fix: 'I am', exp: 'Động từ to-be đi với "I" phải là "am".' },
    { rx: /\b(he|she|it)\s+are\b/gi, orig: 'he/she/it are', fix: 'he/she/it is', exp: 'Chủ ngữ số ít ngôi thứ ba dùng "is", không dùng "are".' },
    { rx: /\b(they|we|you)\s+is\b/gi, orig: 'they/we/you is', fix: 'they/we/you are', exp: 'Chủ ngữ số nhiều hoặc "you" đi với "are".' },
    { rx: /\bi\s+very\s+like\b/gi, orig: 'I very like', fix: 'I really like / I like ... very much', exp: 'Không đặt "very" ngay trước động từ "like"; dùng "really like" hoặc đặt "very much" ở cuối câu.' },
    { rx: /\bhave\s+\d+\s+years?\s+old\b/gi, orig: 'have ... years old', fix: 'am/is ... years old', exp: 'Nói tuổi trong tiếng Anh dùng động từ to-be ("I am 20 years old"), không dùng "have".' },
    { rx: /\bwant\s+(learn|study|improve|speak|get|go)\b/gi, orig: 'want + V', fix: 'want to + V', exp: 'Sau động từ "want" cần dùng "to + động từ nguyên thể" (VD: want to improve).' },
    { rx: /\bcan\s+to\s+\w+/gi, orig: 'can to + V', fix: 'can + V nguyên thể', exp: 'Sau động từ khuyết thiếu "can" dùng động từ nguyên thể không "to".' },
    { rx: /\b(in|on)\s+every\s+day\b/gi, orig: 'in/on every day', fix: 'every day', exp: 'Trước "every day" không dùng giới từ "in" hay "on".' },
  ];

  for (const ck of checks) {
    if (ck.rx.test(text)) {
      errors.push({ original: ck.orig, fix: ck.fix, explanation: ck.exp });
    }
  }
  if (sentences.length > 0 && !/[.!?]$/.test(text)) {
    errors.push({ original: 'Thiếu dấu câu kết thúc', fix: 'Thêm dấu chấm (.) cuối câu', explanation: 'Mỗi câu hoàn chỉnh nên kết thúc rõ ràng bằng dấu chấm hoặc chấm hỏi.' });
  }

  // Đánh giá từ nối, đa dạng từ vựng & cấu trúc
  const hasConnectors = /\b(because|although|however|moreover|therefore|firstly|secondly|in addition|while|since|so that)\b/i.test(text);
  const uniqueRatio = new Set(words.map((w) => w.toLowerCase().replace(/[^a-z']/g, '')).filter(Boolean)).size / Math.max(1, wordCount);
  if (wordCount >= 35) strengths.push(`Triển khai ý đủ độ dài (${wordCount} từ, ${sentences.length} câu).`);
  if (hasConnectors) strengths.push('Biết sử dụng từ nối logic giúp đoạn văn mạch lạc hơn.');
  if (uniqueRatio >= 0.65 && wordCount >= 20) strengths.push('Vốn từ vựng đa dạng, ít lặp từ.');
  if (errors.length === 0) strengths.push('Không phát hiện lỗi ngữ pháp cơ bản về thì/chủ ngữ-động từ.');
  if (strengths.length === 0) strengths.push('Đã bước đầu diễn đạt được ý chính bằng tiếng Anh.');

  // Tính điểm thang 10
  let score = 4.5;
  score += Math.min(2.5, wordCount / 22);
  if (sentences.length >= 3) score += 0.8;
  if (hasConnectors) score += 1.0;
  if (uniqueRatio >= 0.65 && wordCount >= 25) score += 0.7;
  score -= Math.min(3.0, errors.length * 0.75);
  score = Math.max(2.0, Math.min(9.5, Math.round(score * 2) / 2));

  const band = score >= 8 ? 'Khá – Tốt (B1+ / IELTS Foundation)' : score >= 6.5 ? 'Trung bình khá (A2–B1)' : score >= 5 ? 'Cơ bản (A1–A2)' : 'Cần xây nền tảng (A1)';
  const improvedSample = levelHint === 'IELTS' || levelHint === 'B2'
    ? 'My main goal in learning English is to communicate fluently at work and achieve an IELTS band of 6.0+. Although I can read academic materials fairly well, I still need structured practice to improve my speaking fluency and writing coherence.'
    : 'I am learning English because I want to communicate more confidently in daily life and at work. Currently, I can understand simple sentences, so I plan to practice listening and speaking regularly every week to reach my target.';

  return {
    submitted: true,
    score,
    band,
    wordCount,
    strengths,
    errors,
    improvedSample,
    summary: `Bài viết đạt ${score}/10 (${band}) với ${wordCount} từ. ${errors.length ? `Phát hiện ${errors.length} điểm ngữ pháp/diễn đạt cần chỉnh.` : 'Cấu trúc câu cơ bản tương đối ổn định, nên mở rộng thêm từ vựng chủ đề và câu ghép.'}`,
  };
}

function pickRecommendedCourse(courses = [], levelCode = 'A1', goal = '') {
  if (!courses.length) return null;
  if (goal === 'kids') {
    const kid = courses.find((c) => c.code === 'KID');
    if (kid) return kid;
  }
  if (goal === 'ielts' && ['B1', 'B2', 'IELTS'].includes(levelCode)) {
    const ielts = courses.find((c) => c.code === 'IELTS');
    if (ielts) return ielts;
  }
  return courses.find((c) => c.code === levelCode) || courses[0];
}

function filterRecommendedClasses({ classes = [], courses = [], branches = [], courseLevel, preferredTime, maxBudget, branchId }) {
  const byCourse = new Map(courses.map((c) => [c.id, c]));
  const byBranch = new Map(branches.map((b) => [b.id, b]));
  const budget = Number(maxBudget) > 0 ? Number(maxBudget) : Infinity;
  const timeSlot = TIME_SLOTS[preferredTime];

  const scored = classes
    .filter((cls) => Number(cls.seats ?? 1) > 0)
    .map((cls) => {
      const course = byCourse.get(cls.courseId) || {};
      const branch = byBranch.get(cls.branchId) || {};
      const fee = Number(course.fee || 0);
      const levelDiff = Math.abs(Number(course.level ?? 1) - Number(courseLevel ?? 1));
      const timeOk = !timeSlot || timeSlot.match(cls.schedule || cls.start || '');
      const budgetOk = fee <= budget;
      const branchOk = !branchId || cls.branchId === branchId;

      let score = 0;
      const matchReasons = [];
      if (levelDiff === 0) { score += 50; matchReasons.push('Đúng trình độ đầu vào'); }
      else if (levelDiff === 1) { score += 20; matchReasons.push('Trình độ kế cận'); }
      if (branchOk && branchId) { score += 20; matchReasons.push(`Đúng cơ sở ${branch.name}`); }
      if (timeOk && preferredTime) { score += 20; matchReasons.push(`Khớp khung ${timeSlot.label}`); }
      if (budgetOk && Number.isFinite(budget)) { score += 15; matchReasons.push(`Trong ngân sách ≤ ${fmtVnd(budget)}`); }
      if (!budgetOk) matchReasons.push(`Vượt ngân sách ${fmtVnd(fee - budget)} (có hỗ trợ chia đợt)`);

      return {
        classId: cls.id,
        classCode: cls.code,
        courseName: course.name || cls.code,
        courseCode: course.code || '',
        fee,
        branchId: cls.branchId,
        branchName: branch.name || '',
        startDate: cls.startDate || '',
        schedule: cls.schedule || 'Liên hệ trung tâm',
        seats: cls.seats ?? 0,
        score,
        levelDiff,
        budgetOk,
        timeOk,
        matchReasons,
      };
    })
    .filter((x) => x.levelDiff <= 1)
    .sort((a, b) => b.score - a.score || a.fee - b.fee);

  return scored.slice(0, 4);
}

function buildWeeklyMonthlyRoadmap({ level, course, weaknesses = [], goal = '' }) {
  const cName = course?.name || `Khóa ${level}`;
  const weakHint = weaknesses[0] || 'kỹ năng Nghe – Nói phản xạ';
  return {
    durationText: '3 tháng (12 tuần · 24 buổi · 2 buổi/tuần)',
    months: [
      {
        month: 1,
        title: 'Tháng 1 · Củng cố nền tảng & vá lỗ hổng kỹ năng yếu',
        target: `Khắc phục ${weakHint.toLowerCase()}, nắm chắc khung ngữ pháp – từ vựng cốt lõi của ${cName}.`,
        weeks: [
          { week: 'Tuần 1–2', tasks: `Ôn tập chuẩn hóa phát âm/ngữ pháp nền; tập trung luyện bổ trợ cho phần ${weakHint.toLowerCase()} (30 phút/ngày).` },
          { week: 'Tuần 3–4', tasks: 'Hoàn thành 100% bài tập về nhà sau 8 buổi đầu; luyện viết đoạn 60–80 từ và kiểm tra tiến độ tháng 1.' },
        ],
      },
      {
        month: 2,
        title: 'Tháng 2 · Tăng tốc thực hành 4 kỹ năng & phản xạ',
        target: 'Ứng dụng chủ động từ vựng vào hội thoại, đọc hiểu tốc độ và viết câu ghép tự nhiên.',
        weeks: [
          { week: 'Tuần 5–6', tasks: 'Luyện nghe chủ động kèm chép chính tả 15 phút/ngày; thực hành nói theo cặp trên lớp với giáo viên.' },
          { week: 'Tuần 7–8', tasks: 'Làm bài kiểm tra giữa khóa mô phỏng chuẩn đầu ra; rà soát điểm kỹ năng lệch thấp để điều chỉnh bài tập.' },
        ],
      },
      {
        month: 3,
        title: 'Tháng 3 · Tổng ôn, thi cuối khóa & chốt mục tiêu đầu ra',
        target: goal === 'ielts' ? 'Đạt chuẩn đầu ra IELTS Foundation 5.0+ và tự tin luyện đề 4 kỹ năng.' : `Hoàn thành ${cName} với chuyên cần ≥ 80% và đạt chứng nhận hoàn thành.`,
        weeks: [
          { week: 'Tuần 9–10', tasks: 'Luyện đề tổng hợp theo thời gian thật; giáo viên chữa chi tiết lỗi Writing và phát âm Speaking.' },
          { week: 'Tuần 11–12', tasks: 'Thi đánh giá cuối khóa 4 kỹ năng, nhận phiếu kết quả và lộ trình nâng bậc cho đợt tiếp theo.' },
        ],
      },
    ],
  };
}

export async function analyzePlacement(payload, cfg) {
  const {
    mcqResult = {},
    writingText = '',
    writingPrompt = '',
    goal = 'communication',
    preferredTime = '',
    maxBudget = 0,
    branchId = '',
    courses = [],
    branches = [],
    classes = [],
  } = payload || {};

  const level = mcqResult.level || 'A1';
  const courseLevel = mcqResult.courseLevel ?? 1;
  const byTopic = mcqResult.byTopic || {};

  // Phân tích điểm mạnh / yếu từng kỹ năng từ MCQ + Writing
  const writingLocal = evaluateWritingLocally(writingText, level);
  const bySkill = [];
  const strengths = [];
  const weaknesses = [];

  for (const [k, lbl] of Object.entries(TOPIC_VN)) {
    const t = byTopic[k];
    if (!t || !t.total) continue;
    const pct = Math.round((t.correct / t.total) * 100);
    const status = pct >= 75 ? 'strong' : pct >= 50 ? 'average' : 'weak';
    const note = status === 'strong'
      ? `Nắm khá chắc phần ${lbl.toLowerCase()} (${t.correct}/${t.total} câu đúng).`
      : status === 'average'
        ? `Mức trung bình (${t.correct}/${t.total}), cần luyện thêm bài tập ứng dụng.`
        : `Còn hổng kiến thức nền ở ${lbl.toLowerCase()} (${t.correct}/${t.total}), cần ưu tiên cải thiện ngay tháng 1.`;
    bySkill.push({ skill: lbl, scoreLabel: `${t.correct}/${t.total} (${pct}%)`, status, note });
    if (status === 'strong') strengths.push(`${lbl} (${pct}%)`);
    if (status === 'weak') weaknesses.push(`${lbl} (${pct}%)`);
  }

  if (writingLocal.submitted) {
    const wStatus = writingLocal.score >= 7.5 ? 'strong' : writingLocal.score >= 5.5 ? 'average' : 'weak';
    bySkill.push({ skill: 'Viết (Writing)', scoreLabel: `${writingLocal.score}/10`, status: wStatus, note: writingLocal.summary });
    if (wStatus === 'strong') strengths.push(`Viết (${writingLocal.score}/10)`);
    if (wStatus === 'weak') weaknesses.push(`Viết (${writingLocal.score}/10)`);
  }
  if (!strengths.length) strengths.push('Có tinh thần chủ động kiểm tra đánh giá năng lực đầu vào.');
  if (!weaknesses.length) weaknesses.push('Kỹ năng Nghe – Nói phản xạ (cần đánh giá thêm trực tiếp với giáo viên).');

  const recCourse = pickRecommendedCourse(courses, level, goal);
  const recClasses = filterRecommendedClasses({ classes, courses, branches, courseLevel, preferredTime, maxBudget, branchId });
  const localResult = {
    provider: 'local-engine',
    levelAssessment: {
      overallLevel: level,
      summary: `Kết quả trắc nghiệm ${mcqResult.correct ?? 0}/${mcqResult.total ?? 12} câu tương ứng trình độ đầu vào ${level}. ${writingLocal.submitted ? `Kỹ năng Viết đạt ${writingLocal.score}/10.` : ''} Phù hợp bắt đầu lộ trình chuẩn hóa 3 tháng theo mục tiêu "${GOAL_LABELS[goal] || goal}".`,
    },
    writingReview: writingLocal,
    skillAnalysis: { strengths, weaknesses, bySkill },
    recommendedCourse: recCourse ? {
      id: recCourse.id,
      code: recCourse.code,
      name: recCourse.name,
      fee: recCourse.fee,
      sessions: recCourse.sessions || 24,
      reason: `Khớp trình độ ${level} và mục tiêu "${GOAL_LABELS[goal] || goal}" (${recCourse.sessions || 24} buổi, học phí ${fmtVnd(recCourse.fee)}).`,
    } : null,
    recommendedClasses: recClasses,
    roadmap: buildWeeklyMonthlyRoadmap({ level, course: recCourse, weaknesses, goal }),
  };

  // Nếu có GEMINI_API_KEY -> nâng cấp chất lượng chấm Writing & cá nhân hóa phân tích bằng Gemini thật!
  if (cfg?.geminiApiKey) {
    const systemPrompt = `Bạn là chuyên gia học thuật tiếng Anh của Trung tâm ABC English (Hà Nội).
Trả về DUY NHẤT JSON hợp lệ (không markdown) theo đúng cấu trúc yêu cầu, tiếng Việt tự nhiên, ngắn gọn, chính xác theo số liệu được cung cấp. Tuyệt đối không bịa thêm khóa học hay học phí ngoài danh sách.`;
    const userPrompt = JSON.stringify({
      task: 'Phân tích trình độ đầu vào, chấm bài Writing (nếu có), nêu điểm mạnh/yếu từng kỹ năng và tinh chỉnh lộ trình 3 tháng theo tuần.',
      mcqResult,
      writingPrompt,
      writingText,
      goal: GOAL_LABELS[goal] || goal,
      recommendedCourse: localResult.recommendedCourse,
      availableClassesCount: recClasses.length,
      requiredJsonSchema: {
        levelSummary: 'string (2-3 câu phân tích trình độ đầu vào)',
        writingReview: {
          score: 'number (0-10, 0.5 step) hoặc null nếu không có bài viết',
          band: 'string',
          strengths: ['string'],
          errors: [{ original: 'string', fix: 'string', explanation: 'string' }],
          improvedSample: 'string (đoạn tiếng Anh mẫu cải thiện từ bài của học viên)',
          summary: 'string',
        },
        strengths: ['string'],
        weaknesses: ['string'],
        courseReason: 'string (1-2 câu giải thích vì sao khóa học đề xuất hợp mục tiêu)',
        months: [{ month: 1, title: 'string', target: 'string', weeks: [{ week: 'Tuần 1–2', tasks: 'string' }] }],
      },
    });
    const ai = await callGemini({ apiKey: cfg.geminiApiKey, model: cfg.geminiModel, systemPrompt, userPrompt, expectJson: true });
    if (ai && typeof ai === 'object') {
      localResult.provider = 'gemini';
      if (ai.levelSummary) localResult.levelAssessment.summary = String(ai.levelSummary);
      if (writingLocal.submitted && ai.writingReview && typeof ai.writingReview.score === 'number') {
        localResult.writingReview = {
          submitted: true,
          score: Math.max(0, Math.min(10, ai.writingReview.score)),
          band: String(ai.writingReview.band || writingLocal.band),
          wordCount: writingLocal.wordCount,
          strengths: Array.isArray(ai.writingReview.strengths) && ai.writingReview.strengths.length ? ai.writingReview.strengths : writingLocal.strengths,
          errors: Array.isArray(ai.writingReview.errors) ? ai.writingReview.errors : writingLocal.errors,
          improvedSample: String(ai.writingReview.improvedSample || writingLocal.improvedSample),
          summary: String(ai.writingReview.summary || writingLocal.summary),
        };
      }
      if (Array.isArray(ai.strengths) && ai.strengths.length) localResult.skillAnalysis.strengths = ai.strengths;
      if (Array.isArray(ai.weaknesses) && ai.weaknesses.length) localResult.skillAnalysis.weaknesses = ai.weaknesses;
      if (ai.courseReason && localResult.recommendedCourse) localResult.recommendedCourse.reason = String(ai.courseReason);
      if (Array.isArray(ai.months) && ai.months.length >= 2) localResult.roadmap.months = ai.months;
    }
  }

  return localResult;
}

/* ---------------- 2. TRỢ LÝ AI TƯ VẤN TUYỂN SINH 24/7 TRÊN WEBSITE CÔNG KHAI ---------------- */
export async function advisorChat(payload, cfg) {
  const message = String(payload?.message || '').trim();
  if (!message) throw new Error('Vui lòng nhập câu hỏi cần tư vấn.');
  const history = Array.isArray(payload?.history) ? payload.history.slice(-6) : [];
  const ctx = payload?.context || {};
  const courses = Array.isArray(ctx.courses) ? ctx.courses : [];
  const branches = Array.isArray(ctx.branches) ? ctx.branches : [];
  const classes = Array.isArray(ctx.classes) ? ctx.classes : [];

  // Nếu có Gemini Key -> dùng Gemini trả lời tự nhiên bám sát dữ liệu thật
  if (cfg?.geminiApiKey) {
    const systemPrompt = `Bạn là Trợ lý AI Tuyển sinh 24/7 của Trung tâm Tiếng Anh ABC English (Hà Nội).
Chỉ sử dụng ĐÚNG dữ liệu trung tâm dưới đây (không bịa giá, không bịa cơ sở, không bịa lớp):
- Khóa học: ${JSON.stringify(courses.map((c) => ({ code: c.code, name: c.name, fee: c.fee, sessions: c.sessions, desc: c.desc })))}
- Cơ sở: ${JSON.stringify(branches.map((b) => ({ name: b.name, address: b.address, phone: b.phone })))}
- Lớp đang mở tuyển sinh: ${JSON.stringify(classes.map((c) => ({ code: c.code, courseId: c.courseId, branchId: c.branchId, startDate: c.startDate, schedule: c.schedule, seats: c.seats })))}
- Quy định: sĩ số 10–20 học viên/lớp; đóng từ 50% học phí để xác nhận chỗ; giữ chỗ 7 ngày trước khai giảng; hỗ trợ chia đợt, bảo lưu 3 tháng, học bù tối đa 2 buổi.
Trả lời tiếng Việt thân thiện, súc tích (dưới 150 từ), rõ ràng theo gạch đầu dòng khi gợi ý lớp/giá, và khuyến khích làm bài Kiểm tra đầu vào online khi cần xác định trình độ.`;

    const convo = history.map((m) => `${m.role === 'user' ? 'Khách' : 'Trợ lý'}: ${m.text}`).join('\n');
    const prompt = convo ? `${convo}\nKhách: ${message}` : message;
    const reply = await callGemini({ apiKey: cfg.geminiApiKey, model: cfg.geminiModel, systemPrompt, userPrompt: prompt, expectJson: false, temperature: 0.5 });
    if (reply) {
      return { provider: 'gemini', reply };
    }
  }

  // Bộ tư vấn thông minh cục bộ dùng 100% dữ liệu thật của trung tâm
  const q = message.toLowerCase();
  const lines = [];
  const budgetMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(triệu|tr|m)\b/);
  const budgetVnd = budgetMatch ? Math.round(Number(budgetMatch[1].replace(',', '.')) * 1_000_000) : null;
  const wantTime = /sáng/.test(q) ? 'sang' : /chiều/.test(q) ? 'chieu' : /tối/.test(q) ? 'toi' : '';

  if (/cơ sở|địa chỉ|ở đâu|cầu giấy|hà đông|thanh xuân|long biên/.test(q)) {
    lines.push(`ABC English hiện có ${branches.length} cơ sở tại Hà Nội:`);
    for (const b of branches) lines.push(`• ${b.name}: ${b.address}${b.phone ? ` (ĐT: ${b.phone})` : ''}`);
  } else if (/mất gốc|bắt đầu từ đầu/.test(q)) {
    const a1 = courses.find((c) => c.code === 'A1');
    lines.push(`Với người mất gốc, bạn nên bắt đầu từ khóa **${a1?.name || 'Giao tiếp A1 – Mất gốc'}** (${a1 ? fmtVnd(a1.fee) : '3.600.000 đ'} · 24 buổi trong 3 tháng).`);
    lines.push('Lộ trình gợi ý: Tháng 1 chuẩn hóa phát âm & mẫu câu → Tháng 2 phản xạ giao tiếp hằng ngày → Tháng 3 tự tin hội thoại cơ bản và nâng lên A2.');
    lines.push('Trung tâm hỗ trợ đóng trước 50% để xác nhận chỗ và chia đợt linh hoạt.');
  } else if (/lịch|lớp|khai giảng|sáng|chiều|tối/.test(q) && (wantTime || /tìm lớp|lịch học|khai giảng|mở lớp/.test(q))) {
    const rec = filterRecommendedClasses({ classes, courses, branches, courseLevel: 1, preferredTime: wantTime, maxBudget: budgetVnd || 0 });
    const filteredRec = rec.filter((x) => (!wantTime || x.timeOk) && (!budgetVnd || x.budgetOk));
    const list = (filteredRec.length ? filteredRec : rec).length ? (filteredRec.length ? filteredRec : rec) : classes.slice(0, 3).map((cls) => ({
      classCode: cls.code,
      courseName: courses.find((c) => c.id === cls.courseId)?.name || cls.code,
      branchName: branches.find((b) => b.id === cls.branchId)?.name || '',
      schedule: cls.schedule || 'Liên hệ',
      seats: cls.seats,
      fee: courses.find((c) => c.id === cls.courseId)?.fee || 0,
    }));
    const criteria = [wantTime ? TIME_SLOTS[wantTime].label : '', budgetVnd ? `ngân sách ≤ ${fmtVnd(budgetVnd)}` : ''].filter(Boolean).join(' · ');
    lines.push(`Các lớp đang mở đăng ký phù hợp${criteria ? ` (${criteria})` : ''}:`);
    for (const c of list) {
      lines.push(`• ${c.courseName} (${c.classCode}) · ${c.branchName} · ${c.schedule} · ${fmtVnd(c.fee)} · còn ${c.seats} chỗ`);
    }
  } else if (/ngân sách|bao nhiêu|học phí|giá|rẻ|triệu|tr\b/.test(q) || budgetVnd) {
    const filtered = budgetVnd ? courses.filter((c) => Number(c.fee) <= budgetVnd) : courses;
    lines.push(budgetVnd
      ? `Với ngân sách dưới ${fmtVnd(budgetVnd)}, bạn có thể chọn các khóa sau (đều 24 buổi/đợt 3 tháng):`
      : 'Bảng học phí các khóa học hiện tại của ABC English (24 buổi/khóa):');
    for (const c of (filtered.length ? filtered : courses)) {
      lines.push(`• ${c.name} (${c.code}): ${fmtVnd(c.fee)}`);
    }
    lines.push('Trung tâm hỗ trợ đóng trước 50% để xác nhận chỗ và chia đợt thanh toán linh hoạt.');
  } else if (/ielts|chứng chỉ|5\.0|6\.0/.test(q)) {
    const ielts = courses.find((c) => c.code === 'IELTS');
    lines.push(`Khóa **${ielts?.name || 'IELTS Foundation 5.0'}** (${ielts ? fmtVnd(ielts.fee) : '6.200.000 đ'} · 24 buổi) phù hợp với học viên đã có nền tảng từ B1 trở lên.`);
    lines.push('Nếu hiện tại bạn đang ở mức A2, lộ trình tối ưu là 3 tháng B1 + 3 tháng IELTS Foundation (tổng 6 tháng). Bạn nên làm bài Kiểm tra đầu vào online để AI chấm cả phần Viết và xếp đúng lớp.');
  } else if (/thiếu nhi|trẻ em|con|bé|kid/.test(q)) {
    const kid = courses.find((c) => c.code === 'KID');
    lines.push(`Với học viên nhỏ tuổi (6–11 tuổi), trung tâm có khóa **${kid?.name || 'Tiếng Anh thiếu nhi'}** (${kid ? fmtVnd(kid.fee) : '3.000.000 đ'} · 24 buổi), học qua trò chơi, bài hát và dự án nhỏ.`);
  } else if (/bảo lưu|học bù|chuyển lớp|quy định/.test(q)) {
    lines.push('Chính sách học vụ tại ABC English rất linh hoạt:');
    lines.push('• Sĩ số chuẩn 10–20 học viên/lớp; đóng từ 50% học phí để xác nhận chỗ (giữ chỗ 7 ngày trước khai giảng).');
    lines.push('• Hỗ trợ bảo lưu trong 3 tháng (khi đã học ≤ 50% số buổi), chuyển lớp cùng trình độ và học bù tối đa 2 buổi/khóa.');
  } else {
    lines.push('Chào bạn! Mình là Trợ lý AI của ABC English. Bạn có thể hỏi mình về:');
    lines.push('• Gợi ý khóa học cho người mất gốc, giao tiếp A1–B2, Thiếu nhi hoặc IELTS Foundation 5.0');
    lines.push('• Tìm lớp theo khung giờ (Sáng/Chiều/Tối), cơ sở (Cầu Giấy, Hà Đông, Thanh Xuân, Long Biên) và ngân sách');
    lines.push('• Bấm "Kiểm tra đầu vào online" để AI chấm cả phần Viết và lập lộ trình 3 tháng chi tiết theo từng tuần!');
  }

  return { provider: 'local-engine', reply: lines.join('\n') };
}

/* ---------------- 3. AI VIẾT NHẬN XÉT GIÁO VIÊN & PHÂN TÍCH RỦI RO ---------------- */
function computeStudentRisk({ rate, absent = 0, absentStreak = 0, avgHw, entryScore, finalScore, entrySkills, finalSkills, examMax = 100 }) {
  const riskFactors = [];
  const strongSkills = [];
  const weakSkills = [];
  let riskScore = 0;

  if (rate !== null && rate !== undefined) {
    if (rate < 70) { riskScore += 3; riskFactors.push(`Chuyên cần rất thấp (${rate}% < mốc chứng nhận 80%).`); }
    else if (rate < 80) { riskScore += 2; riskFactors.push(`Chuyên cần đang dưới ngưỡng 80% (${rate}%), có nguy cơ không đủ điều kiện cấp chứng nhận.`); }
  }
  if (absentStreak >= 3) {
    riskScore += 3;
    riskFactors.push(`Vắng ${absentStreak} buổi liên tiếp – nguy cơ cao mất gốc bài học và bỏ lớp.`);
  } else if (absent >= 2) {
    riskScore += 1;
    riskFactors.push(`Đã vắng ${absent} buổi, cần sắp xếp học bù kịp thời (tối đa 2 buổi/khóa).`);
  }
  if (avgHw !== null && avgHw !== undefined) {
    if (avgHw < 5.5) { riskScore += 2; riskFactors.push(`Điểm BTVN trung bình thấp (${avgHw}/10), chưa nắm vững kiến thức sau buổi học.`); }
    else if (avgHw < 7.0) { riskScore += 1; riskFactors.push(`Điểm BTVN ở mức trung bình (${avgHw}/10), cần ôn tập đều hơn.`); }
  }

  const activeSkills = finalSkills || entrySkills || null;
  if (activeSkills && typeof activeSkills === 'object') {
    const highThr = examMax <= 10 ? examMax * 0.72 : 75;
    const lowThr = examMax <= 10 ? examMax * 0.55 : 60;
    for (const [k, lbl] of SKILLS_META) {
      const v = activeSkills[k];
      if (v === null || v === undefined || v === '') continue;
      const num = Number(v);
      if (num >= highThr) strongSkills.push(`${lbl} (${num}/${examMax})`);
      else if (num < lowThr) {
        weakSkills.push(`${lbl} (${num}/${examMax})`);
        riskScore += 1;
        riskFactors.push(`Kỹ năng ${lbl} còn yếu (${num}/${examMax}), dễ kéo điểm tổng cuối khóa.`);
      }
    }
  }
  if (entryScore != null && finalScore != null && Number(finalScore) < Number(entryScore)) {
    riskScore += 2;
    riskFactors.push(`Điểm cuối kỳ (${finalScore}) giảm so với đầu vào (${entryScore}).`);
  }

  const riskLevel = riskScore >= 4 ? 'high' : riskScore >= 2 ? 'warning' : 'safe';
  return { riskLevel, riskFactors, strongSkills, weakSkills };
}

const SKILL_SHORT = [['listening', 'Nghe'], ['speaking', 'Nói'], ['reading', 'Đọc'], ['writing', 'Viết']];

function buildEvidence({ rate, absent = 0, absentStreak = 0, avgHw, entryScore, finalScore, entrySkills, finalSkills, examMax = 100 }) {
  const fmt = (n) => String(n).replace('.', ',');
  const items = [];
  if (rate !== null && rate !== undefined) items.push(`Chuyên cần ${rate}%`);
  else items.push('Chuyên cần: chưa có buổi điểm danh');
  if (absent > 0) items.push(`Vắng ${absent} buổi${absentStreak >= 2 ? ` (${absentStreak} buổi liên tiếp)` : ''}`);
  else items.push('Vắng 0 buổi');
  if (avgHw !== null && avgHw !== undefined) items.push(`BTVN ${fmt(avgHw)}/10`);
  if (entryScore !== null && entryScore !== undefined && entryScore !== '') items.push(`Đầu vào ${fmt(entryScore)}/${examMax}`);
  if (finalScore !== null && finalScore !== undefined && finalScore !== '') items.push(`Cuối kỳ ${fmt(finalScore)}/${examMax}`);
  const activeSkills = finalSkills || entrySkills || null;
  if (activeSkills && typeof activeSkills === 'object') {
    const sk = SKILL_SHORT
      .filter(([k]) => activeSkills[k] !== null && activeSkills[k] !== undefined && activeSkills[k] !== '')
      .map(([k, lbl]) => `${lbl} ${fmt(activeSkills[k])}`);
    if (sk.length) items.push(`Kỹ năng (${finalSkills ? 'cuối kỳ' : 'đầu vào'}): ${sk.join(', ')}/${examMax}`);
  }
  return { items, summary: items.join(' · ') };
}

export async function generateStudentRemark(payload, cfg) {
  const {
    studentName = 'học viên',
    classCode = '',
    courseName = '',
    examMax = 100,
    rate = null,
    present = 0,
    absent = 0,
    absentStreak = 0,
    avgHw = null,
    entryScore = null,
    finalScore = null,
    entrySkills = null,
    finalSkills = null,
  } = payload || {};

  const { riskLevel, riskFactors, strongSkills, weakSkills } = computeStudentRisk({
    rate, absent, absentStreak, avgHw, entryScore, finalScore, entrySkills, finalSkills, examMax,
  });

  // Bản nhận xét cục bộ chuẩn ngắn gọn (<= 480 ký tự theo R.REMARK_MAX = 500)
  const parts = [];
  const hasAnyData = rate !== null || avgHw !== null || strongSkills.length > 0 || weakSkills.length > 0 || entryScore !== null || finalScore !== null;
  if (!hasAnyData) {
    parts.push(`Chưa có đủ dữ liệu điểm danh, BTVN hoặc điểm kiểm tra của ${studentName}; giáo viên có thể bổ sung nhận xét sau vài buổi học đầu.`);
  } else {
    if (rate !== null) {
      if (rate >= 85) parts.push(`${studentName} đi học đều đặn (chuyên cần ${rate}%).`);
      else if (rate >= 80) parts.push(`${studentName} duy trì chuyên cần đạt yêu cầu (${rate}%).`);
      else parts.push(`${studentName} cần cải thiện chuyên cần (hiện ${rate}%, vắng ${absent} buổi) để đảm bảo mốc ≥ 80%.`);
    }
    if (avgHw !== null) {
      if (avgHw >= 8) parts.push(`Hoàn thành bài tập về nhà rất tốt (TB ${avgHw}/10).`);
      else if (avgHw >= 6.5) parts.push(`Bài tập về nhà đạt mức khá (TB ${avgHw}/10).`);
      else parts.push(`Cần đầu tư thêm thời gian làm bài tập về nhà (TB ${avgHw}/10).`);
    }
    if (strongSkills.length) parts.push(`Điểm mạnh nổi bật ở ${strongSkills.join(', ')}.`);
    if (weakSkills.length) parts.push(`Cần tăng cường luyện thêm ${weakSkills.join(', ')} trong 2 tuần tới.`);
    else if (riskLevel === 'safe') parts.push('Tiến độ bám sát mục tiêu khóa học, tiếp tục phát huy phản xạ giao tiếp trên lớp.');
    else parts.push('Đề xuất liên hệ giáo viên xếp lịch học bù và ôn lại trọng tâm bài học.');
  }

  let remarkText = parts.join(' ').slice(0, 480);
  let provider = 'local-engine';

  if (cfg?.geminiApiKey) {
    const systemPrompt = 'Bạn là giáo viên tiếng Anh tận tâm tại ABC English. Hãy viết 1 đoạn nhận xét học tập tiếng Việt dài 2–3 câu (tối đa 420 ký tự, không xuống dòng, không gạch đầu dòng, không bịa số liệu) gửi cho phụ huynh và học viên, nêu rõ ưu điểm, kỹ năng cần cải thiện và lời khuyên cụ thể tuần tới.';
    const userPrompt = JSON.stringify({ studentName, classCode, courseName, rate, present, absent, absentStreak, avgHw, entryScore, finalScore, entrySkills, finalSkills, examMax, riskLevel, riskFactors });
    const aiText = await callGemini({ apiKey: cfg.geminiApiKey, model: cfg.geminiModel, systemPrompt, userPrompt, expectJson: false, temperature: 0.45 });
    if (aiText) {
      remarkText = aiText.replace(/\s+/g, ' ').trim().slice(0, 480);
      provider = 'gemini';
    }
  }

  return {
    provider,
    remarkText,
    riskLevel,
    riskFactors,
    strongSkills,
    weakSkills,
    evidence: buildEvidence({ rate, absent, absentStreak, avgHw, entryScore, finalScore, entrySkills, finalSkills, examMax }),
  };
}

/* ---------------- 4. AI THEO DÕI TIẾN ĐỘ, ĐIỀU CHỈNH LỘ TRÌNH & CẢNH BÁO NGUY CƠ ---------------- */
export async function analyzeStudentProgress(portalData, cfg) {
  const st = portalData?.student || {};
  const enrollments = Array.isArray(portalData?.enrollments) ? portalData.enrollments : [];
  const att = portalData?.attendance?.summary || {};
  const attRows = Array.isArray(portalData?.attendance?.rows) ? portalData.attendance.rows : [];
  const reminders = Array.isArray(portalData?.reminders) ? portalData.reminders : [];

  // Tính chuỗi vắng gần nhất từ attRows (đã sắp mới nhất -> cũ nhất)
  let absentStreak = 0;
  for (const row of attRows) {
    if (row.makeupReq) continue;
    if (row.status === 'Vắng' || row.status === 'Nghỉ có phép') absentStreak++;
    else break;
  }

  const primaryEn = enrollments.find((e) => e.status === 'Đã xác nhận') || enrollments[0] || {};
  const sc = primaryEn.scores || {};
  const { riskLevel, riskFactors, strongSkills, weakSkills } = computeStudentRisk({
    rate: att.ratePct,
    absent: att.absent || 0,
    absentStreak,
    avgHw: att.avgHw,
    entryScore: sc.entry ?? null,
    finalScore: sc.final ?? null,
    entrySkills: sc.entrySkills || null,
    finalSkills: sc.finalSkills || null,
    examMax: primaryEn.examMax || 100,
  });

  if (reminders.some((r) => r.type === 'fee') && primaryEn.status === 'Chờ đóng phí') {
    riskFactors.push('Đăng ký đang ở trạng thái Chờ đóng phí – cần hoàn tất tối thiểu 50% học phí trước hạn giữ chỗ để không bị hủy chỗ.');
  }

  const hasProgressData = att.ratePct != null || att.avgHw != null || strongSkills.length > 0 || weakSkills.length > 0;
  const riskHeadline = riskLevel === 'high'
    ? 'Cảnh báo nguy cơ CAO không đạt mục tiêu khóa học'
    : riskLevel === 'warning'
      ? 'Cần lưu ý điều chỉnh tiến độ học tập'
      : hasProgressData
        ? 'Tiến độ học tập AN TOÀN – đang bám sát mục tiêu'
        : 'Đang chờ dữ liệu điểm danh & đánh giá đầu tiên';

  const weakFocus = weakSkills[0] || 'kỹ năng Nghe & Nói phản xạ';
  const adjustedRoadmap = [
    {
      weekLabel: 'Tuần tới (Ưu tiên ngay)',
      focus: riskLevel === 'safe' ? `Duy trì đà tiến bộ & nâng cao ${weakFocus}` : `Xử lý ngay điểm rủi ro (${att.absent > 0 ? 'đăng ký học bù' : 'củng cố BTVN'})`,
      action: att.absent > 0
        ? `Liên hệ trung tâm xếp lịch học bù cho ${Math.min(2, att.absent)} buổi vắng và ôn lại từ vựng bài cũ.`
        : `Dành 20 phút/ngày luyện bổ trợ phần ${weakFocus} và hoàn thành BTVN trước buổi học.`,
    },
    {
      weekLabel: '2 tuần kế tiếp',
      focus: 'Tăng điểm BTVN & cân bằng 4 kỹ năng',
      action: att.avgHw != null && att.avgHw < 7.5
        ? `Đặt mục tiêu nâng điểm BTVN từ ${att.avgHw}/10 lên ≥ 8.0/10 bằng cách làm lại các câu sai ngay sau buổi chữa bài.`
        : `Giữ vững chuyên cần ≥ 85% và luyện thêm bài đọc/viết ngắn cuối tuần để chuẩn bị kiểm tra cuối khóa.`,
    },
    {
      weekLabel: 'Chặng nước rút cuối khóa',
      focus: 'Chốt điều kiện chứng nhận & mục tiêu đầu ra',
      action: `Đảm bảo tổng chuyên cần toàn khóa đạt ≥ 80% để đủ điều kiện cấp Giấy chứng nhận hoàn thành lớp ${primaryEn.classCode || ''}.`,
    },
  ];

  const parentActions = [];
  if (att.absent > 0) parentActions.push('Nhắc học viên đi học đúng giờ và đăng ký học bù sớm cho các buổi đã vắng.');
  if (att.avgHw != null && att.avgHw < 7) parentActions.push('Kiểm tra lịch làm bài tập về nhà 2 buổi/tuần cùng học viên trước ngày đến lớp.');
  if (weakSkills.length) parentActions.push(`Khuyến khích học viên dành thêm 15–20 phút/ngày cho kỹ năng yếu: ${weakSkills.join(', ')}.`);
  if (!parentActions.length) parentActions.push('Tiếp tục động viên học viên giữ vững nhịp độ hiện tại và trao đổi định kỳ với giáo viên.');

  const result = {
    provider: 'local-engine',
    riskLevel,
    riskHeadline,
    progressSummary: hasProgressData
      ? `${st.name || 'Học viên'} hiện đạt chuyên cần ${att.ratePct != null ? `${att.ratePct}%` : 'chưa có dữ liệu'}${att.avgHw != null ? `, điểm BTVN trung bình ${att.avgHw}/10` : ''} tại lớp ${primaryEn.classCode || 'hiện tại'}. ${riskFactors.length ? `Phát hiện ${riskFactors.length} yếu tố cần chú ý.` : 'Các chỉ số học tập đều ở mức tích cực.'}`
      : `${st.name || 'Học viên'} chưa có buổi điểm danh hoặc điểm BTVN nào được ghi nhận${primaryEn.classCode ? ` tại lớp ${primaryEn.classCode}` : ''}. AI sẽ tự động phân tích chi tiết tiến độ và rủi ro ngay sau các buổi học đầu tiên.`,
    riskFactors,
    skillProfile: {
      strengths: strongSkills.length ? strongSkills : (att.ratePct >= 85 ? [`Chuyên cần tốt (${att.ratePct}%)`] : ['Đang thu thập thêm dữ liệu đánh giá 4 kỹ năng']),
      weaknesses: weakSkills.length ? weakSkills : (att.absent > 0 ? [`Vắng ${att.absent} buổi cần học bù`] : ['Chưa ghi nhận kỹ năng lệch thấp']),
    },
    adjustedRoadmap,
    parentActions,
    evidence: buildEvidence({
      rate: att.ratePct,
      absent: att.absent || 0,
      absentStreak,
      avgHw: att.avgHw,
      entryScore: sc.entry ?? null,
      finalScore: sc.final ?? null,
      entrySkills: sc.entrySkills || null,
      finalSkills: sc.finalSkills || null,
      examMax: primaryEn.examMax || 100,
    }),
  };

  if (cfg?.geminiApiKey) {
    const systemPrompt = 'Bạn là Cố vấn học tập AI của Trung tâm Anh ngữ ABC English. Trả về DUY NHẤT JSON hợp lệ (không markdown) phân tích tiến độ, cảnh báo nguy cơ không đạt mục tiêu và đề xuất lộ trình điều chỉnh thực tế bằng tiếng Việt ngắn gọn.';
    const userPrompt = JSON.stringify({
      student: { name: st.name, level: st.level },
      classCode: primaryEn.classCode,
      courseName: primaryEn.courseName,
      attendanceSummary: att,
      absentStreak,
      scores: sc,
      examMax: primaryEn.examMax || 100,
      computedRiskLevel: riskLevel,
      computedRiskFactors: riskFactors,
      requiredJsonSchema: {
        progressSummary: 'string (2 câu tóm tắt tiến độ)',
        adjustedRoadmap: [{ weekLabel: 'string', focus: 'string', action: 'string' }],
        parentActions: ['string (2-3 việc phụ huynh/học viên nên làm ngay)'],
      },
    });
    const ai = await callGemini({ apiKey: cfg.geminiApiKey, model: cfg.geminiModel, systemPrompt, userPrompt, expectJson: true });
    if (ai && typeof ai === 'object') {
      result.provider = 'gemini';
      if (ai.progressSummary) result.progressSummary = String(ai.progressSummary);
      if (Array.isArray(ai.adjustedRoadmap) && ai.adjustedRoadmap.length) result.adjustedRoadmap = ai.adjustedRoadmap;
      if (Array.isArray(ai.parentActions) && ai.parentActions.length) result.parentActions = ai.parentActions;
    }
  }

  return result;
}
