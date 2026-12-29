const levels = ['A1', 'A2', 'B1', 'B2'];

export const placementTopics = { grammar: 'Ngữ pháp', vocabulary: 'Từ vựng', reading: 'Đọc hiểu' };

const questionGroups = [
  [
    {
      topic: 'grammar', prompt: 'Mia ___ to school by bus every day.', options: ['go', 'goes', 'going', 'went'], answer: 1,
      explanation: '“Every day” diễn tả thói quen. Ở thì hiện tại đơn, chủ ngữ “Mia” là ngôi thứ ba số ít nên dùng “goes”.',
    },
    {
      topic: 'reading', text: 'The shop opens at 9:00 and closes at 6:00.',
      prompt: 'When does the shop open?', options: ['At 7:00', 'At 8:00', 'At 9:00', 'At 10:00'], answer: 2,
      explanation: 'Cụm “opens at 9:00” cho biết cửa hàng mở lúc 9 giờ. “Closes” nói về giờ đóng cửa.',
    },
    {
      topic: 'vocabulary', prompt: 'Can I have a glass of ___, please?', options: ['water', 'windows', 'chairs', 'music'], answer: 0,
      explanation: '“A glass of water” nghĩa là một ly nước. Câu này dùng để xin một ly nước một cách lịch sự.',
    },
  ],
  [
    {
      topic: 'grammar', prompt: 'We ___ dinner when the phone rang.', options: ['have', 'are having', 'will have', 'were having'], answer: 3,
      explanation: 'Dùng “were having” cho hành động đang diễn ra trong quá khứ khi điện thoại reo.',
    },
    {
      topic: 'reading', text: 'Friday’s picnic has been moved to Sunday. We will eat in the same picnic area.',
      prompt: 'What has changed?', options: ['The place', 'The day', 'The food', 'The price'], answer: 1,
      explanation: 'Buổi dã ngoại dời từ thứ Sáu sang Chủ nhật. “The same picnic area” cho biết địa điểm giữ nguyên.',
    },
    {
      topic: 'vocabulary', prompt: 'The library is ___ the bank and the post office.', options: ['under', 'above', 'between', 'through'], answer: 2,
      explanation: '“Between A and B” nghĩa là nằm giữa hai địa điểm A và B.',
    },
  ],
  [
    {
      topic: 'grammar', prompt: 'If it stops raining before noon, we ___ the match outside.',
      options: ['will play', 'played', 'would have played', 'have played'], answer: 0,
      explanation: 'Đây là điều kiện có thể xảy ra trong tương lai. Mệnh đề “if” dùng hiện tại đơn, còn kết quả dùng “will” và động từ nguyên mẫu.',
    },
    {
      topic: 'vocabulary', text: 'Nora booked a later train because the meeting would probably run over.',
      prompt: 'What does “run over” mean here?',
      options: ['Cost less than expected.', 'Miss the first train.', 'Continue beyond the planned time.', 'Finish before the planned time.'], answer: 2,
      explanation: 'Khi nói về cuộc họp, “run over” nghĩa là kéo dài quá giờ dự kiến. Vì thế Nora đặt chuyến tàu muộn hơn.',
    },
    {
      topic: 'reading', text: '“I can lend you my bike, provided that you bring it back by six,” said Max.', prompt: 'What did Max mean?',
      options: ['The bike is unavailable until six.', 'Max will pick up the bike at six.', 'The borrower can keep the bike overnight.', 'The borrower can use the bike if it is returned by six.'], answer: 3,
      explanation: '“Provided that” nêu điều kiện. Max đồng ý cho mượn xe với điều kiện xe được trả chậm nhất lúc 6 giờ.',
    },
  ],
  [
    {
      topic: 'vocabulary', prompt: 'The findings were ___: they pointed to a possible problem but did not prove its cause.',
      options: ['conclusive', 'preliminary', 'irrelevant', 'identical'], answer: 1,
      explanation: '“Preliminary” nghĩa là sơ bộ. Kết quả này mới gợi ra một vấn đề và cần thêm bằng chứng để xác định nguyên nhân.',
    },
    {
      topic: 'reading', text: 'The first trial looked promising, but the sample was too small to draw firm conclusions.',
      prompt: 'What does the writer suggest?',
      options: ['More evidence is needed to be confident in the findings.', 'The results prove that the method is ineffective.', 'The trial was cancelled before any results were collected.', 'The size of the sample makes the results more reliable.'], answer: 0,
      explanation: 'Từ “but” chuyển sang hạn chế của thử nghiệm. Mẫu quá nhỏ để kết luận chắc chắn nên cần thêm bằng chứng.',
    },
    {
      topic: 'grammar', prompt: 'Had we known the venue was smaller, we ___ fewer invitations.',
      options: ['send', 'will have sent', 'had sent', 'would have sent'], answer: 3,
      explanation: '“Had we known” là cách đảo ngữ của “If we had known”. Kết quả giả định trong quá khứ dùng “would have” và quá khứ phân từ.',
    },
  ],
];

export const placementQuestions = questionGroups.flat();

export function scorePlacementTest(answers) {
  if (!Array.isArray(answers) || placementQuestions.some((q, i) => !Number.isInteger(answers[i]) || answers[i] < 0 || answers[i] >= q.options.length)) return null;
  const byTopic = Object.fromEntries(Object.keys(placementTopics).map((topic) => [topic, { correct: 0, total: 0 }]));
  const mistakes = [];
  let index = 0;
  const scores = questionGroups.map((questions) => {
    let correct = 0;
    for (const question of questions) {
      const selected = answers[index], topic = byTopic[question.topic];
      topic.total++;
      if (selected === question.answer) {
        topic.correct++;
        correct++;
      } else mistakes.push({ index, selected });
      index++;
    }
    return correct;
  });
  // Gợi ý theo mức cao nhất mà học sinh đạt ít nhất hai câu ở từng nhóm từ đầu bài.
  const firstGap = scores.findIndex((score) => score < 2);
  const courseLevel = firstGap === -1 ? levels.length : Math.max(1, firstGap);
  return { correct: scores.reduce((sum, score) => sum + score, 0), courseLevel, level: levels[courseLevel - 1], byTopic, mistakes };
}

export function placementPublicClasses(data, { courseLevel, branchId, courseId, today }) {
  const courses = new Map(data.courses.filter((course) => course.level === courseLevel).map((course) => [course.id, course]));
  const branches = new Map(data.branches.map((branch) => [branch.id, branch]));
  const matches = data.classes.filter((cls) => cls.seats > 0 && typeof cls.startDate === 'string' && cls.startDate >= today
    && courses.has(cls.courseId) && branches.has(cls.branchId));
  matches.sort((a, b) => Number(b.branchId === branchId) - Number(a.branchId === branchId)
    || Number(b.courseId === courseId) - Number(a.courseId === courseId)
    || a.startDate.localeCompare(b.startDate));
  return matches.map((cls) => ({ cls, course: courses.get(cls.courseId), branch: branches.get(cls.branchId) }));
}
