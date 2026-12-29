import assert from 'node:assert/strict';
import { QrOrderStore } from './qr-store.js';
import { createPaymentServer } from './index.js';
import { buildPortalSnapshotFromDb } from '../src/lib/portal-snapshot.js';
import { Seed } from '../src/lib/seed.js';
import { R } from '../src/lib/rules.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS QR-SERVER ${name}`);
}

// 1. Kiểm thử máy trạng thái QrOrderStore (hạn 15 phút, thay thế đơn cũ, đúng/thiếu/thừa/muộn/trùng)
await test('Tạo đơn QR 15 phút, tự hủy đơn cũ cùng đăng ký và hết hạn sau 15 phút', async () => {
  let fakeNow = 1_700_000_000_000;
  const store = new QrOrderStore({ bank: 'MB', account: '0999888777', ttlMs: 15 * 60 * 1000, now: () => fakeNow });
  const o1 = store.createOrder({ enrollmentId: 'en1', studentId: 'st1', studentName: 'Nguyễn A', classCode: 'A1-01', amount: 1800000, dueAmount: 3600000 });
  assert.equal(o1.status, 'PENDING');
  assert.equal(o1.remainingSec, 900);
  assert.match(o1.orderCode, /^ABC\d{6}$/);
  assert.ok(o1.qrUrl.includes(`des=${o1.orderCode}`));

  // Tạo đơn mới cho cùng đăng ký -> đơn cũ tự chuyển CANCELLED
  const o2 = store.createOrder({ enrollmentId: 'en1', studentId: 'st1', studentName: 'Nguyễn A', classCode: 'A1-01', amount: 3600000, dueAmount: 3600000 });
  assert.equal(store.getOrder(o1.orderCode).status, 'CANCELLED');
  assert.equal(o2.status, 'PENDING');

  // Tua đồng hồ qua 15 phút + 1 giây -> tự EXPIRED
  fakeNow += 15 * 60 * 1000 + 1000;
  const expired = store.getOrder(o2.orderCode);
  assert.equal(expired.status, 'EXPIRED');
  assert.equal(expired.remainingSec, 0);

  // Khách lỡ chuyển tiền SAU khi hết 15 phút -> LATE_PAID (không bỏ sót tiền khách!)
  const late = store.processSepayWebhook({ id: 'SP_LATE_1', transferType: 'in', transferAmount: 3600000, content: `HOC PHI ${o2.orderCode}` });
  assert.equal(late.matched, true);
  assert.equal(late.order.status, 'LATE_PAID');
  assert.equal(late.order.lateTransfer, true);
  assert.equal(late.order.paidAmount, 3600000);
});

await test('Webhook SePay xử lý đúng tiền, thiếu tiền, thừa tiền, bỏ qua tiền ra và chống gửi lặp (idempotency)', async () => {
  const store = new QrOrderStore({ bank: 'VCB', account: '1010101010', ttlMs: 15 * 60 * 1000 });
  const oExact = store.createOrder({ enrollmentId: 'enA', amount: 2000000, dueAmount: 2000000 });
  const oUnder = store.createOrder({ enrollmentId: 'enB', amount: 2000000, dueAmount: 2000000 });
  const oOver  = store.createOrder({ enrollmentId: 'enC', amount: 2000000, dueAmount: 2000000 });

  // Bỏ qua giao dịch tiền ra
  const outRes = store.processSepayWebhook({ id: 'SP_OUT', transferType: 'out', transferAmount: 2000000, content: oExact.orderCode });
  assert.equal(outRes.ignored, true);
  assert.equal(store.getOrder(oExact.orderCode).status, 'PENDING');

  // Đúng tiền
  const r1 = store.processSepayWebhook({ id: 'SP_1', transferType: 'in', transferAmount: 2000000, content: `CK ${oExact.orderCode}` });
  assert.equal(r1.order.status, 'PAID');
  assert.equal(r1.order.overpaidAmount, 0);

  // Gửi lặp cùng id 'SP_1' -> duplicate = true, không xử lý lại
  const r1Dup = store.processSepayWebhook({ id: 'SP_1', transferType: 'in', transferAmount: 2000000, content: `CK ${oExact.orderCode}` });
  assert.equal(r1Dup.duplicate, true);

  // Chuyển thiếu
  const r2 = store.processSepayWebhook({ id: 'SP_2', transferType: 'in', transferAmount: 1000000, content: `CK ${oUnder.orderCode}` });
  assert.equal(r2.order.status, 'UNDERPAID');
  assert.equal(r2.order.underpaidAmount, 1000000);

  // Chuyển thừa
  const r3 = store.processSepayWebhook({ id: 'SP_3', transferType: 'in', transferAmount: 2300000, content: `CK ${oOver.orderCode}` });
  assert.equal(r3.order.status, 'OVERPAID');
  assert.equal(r3.order.overpaidAmount, 300000);

  // Không khớp mã đơn nào -> lưu vào hàng đợi unmatched
  const rUnm = store.processSepayWebhook({ id: 'SP_4', transferType: 'in', transferAmount: 500000, content: 'CHUYEN KHOAN KHONG GHI MA' });
  assert.equal(rUnm.matched, false);
  assert.equal(store.state.unmatched.length, 1);
});

// 2. Kiểm thử HTTP Server thật + xác thực Apikey SePay + SSE + settled
await test('HTTP Server kiểm tra Apikey SePay (401 khi sai, 200 khi đúng) và cập nhật đơn end-to-end', async () => {
  const { server } = createPaymentServer({
    port: 0,
    bank: 'MB',
    account: '0888999000',
    accountName: 'ABC ENGLISH TEST',
    apiKey: 'secret_sepay_test_key',
    geminiApiKey: '',
    allowSimulate: false,
    dataFile: null,
  });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Health
    const h = await (await fetch(`${base}/api/health`)).json();
    assert.equal(h.ok, true);
    assert.equal(h.sepayConfigured, true);
    assert.equal(h.allowSimulate, false);

    // Tạo đơn
    const createRes = await fetch(`${base}/api/qr-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enrollmentId: 'en_http', studentName: 'Lê B', classCode: 'A1-01', amount: 1500000, dueAmount: 3000000 }),
    });
    assert.equal(createRes.status, 201);
    const { order } = await createRes.json();

    // Tắt simulate ở production -> 403
    const simRes = await fetch(`${base}/api/qr-payments/${order.orderCode}/simulate`, { method: 'POST', body: '{}' });
    assert.equal(simRes.status, 403);

    // Webhook thiếu/sai API Key -> 401
    const badWh = await fetch(`${base}/api/webhooks/sepay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Apikey wrong_key' },
      body: JSON.stringify({ id: 'WH_1', transferType: 'in', transferAmount: 1500000, content: order.orderCode }),
    });
    assert.equal(badWh.status, 401);

    // Webhook đúng API Key -> 200 & đơn chuyển PAID
    const okWh = await fetch(`${base}/api/webhooks/sepay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Apikey secret_sepay_test_key' },
      body: JSON.stringify({ id: 'WH_1', transferType: 'in', transferAmount: 1500000, content: `TT ${order.orderCode}`, referenceCode: 'FT999' }),
    });
    assert.equal(okWh.status, 200);
    const whData = await okWh.json();
    assert.equal(whData.success, true);
    assert.equal(whData.order.status, 'PAID');

    // Đánh dấu đã lập phiếu thu
    const setRes = await fetch(`${base}/api/qr-payments/${order.orderCode}/settled`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receiptNo: 'PT00099' }),
    });
    const setData = await setRes.json();
    assert.equal(setData.order.settled, true);
    assert.equal(setData.order.receiptNo, 'PT00099');

    // 3. Cổng Phụ huynh & Học viên: tra cứu bảo mật + tự gộp giao dịch QR đã nộp
    const badLookup = await fetch(`${base}/api/portal/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'HV0011', phone: '9999' }),
    });
    assert.equal(badLookup.status, 400);

    const okLookup = await fetch(`${base}/api/portal/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student', code: 'HV0011', phone: '0470' }),
    });
    assert.equal(okLookup.status, 200);
    const portalData = await okLookup.json();
    assert.equal(portalData.actorRole, 'student');
    assert.equal(portalData.student.code, 'HV0011');
    assert.equal(portalData.totalDue, 3600000);
    assert.ok(portalData.timetable.length > 0, 'Học sinh xem được thời khóa biểu');
    assert.ok(portalData.attendance.rows.length > 0, 'Xem được lịch sử điểm danh');
    assert.ok(portalData.reminders.some((r) => r.type === 'fee'), 'Có lời nhắc học phí');

    // Đăng nhập bằng tài khoản Phụ huynh (HV0002 · SĐT phụ huynh 0913100102)
    const parentLogin = await (await fetch(`${base}/api/portal/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'parent', code: 'HV0002', phone: '0913100102' }),
    })).json();
    assert.equal(parentLogin.actorRole, 'parent');
    assert.equal(parentLogin.actorName, 'Trần Thị Mai');
    assert.ok(parentLogin.timetable.length > 0, 'Phụ huynh xem được thời khóa biểu của con');
    assert.ok(parentLogin.attendance.rows.length >= 6, 'Phụ huynh xem được điểm danh của con');
    assert.ok(parentLogin.reminders.some((r) => r.type === 'missed'), 'Phụ huynh thấy lời nhắc vắng buổi học');
    const enWithData = parentLogin.enrollments.find((e) => e.scores || e.remark);
    assert.ok(enWithData?.scores?.entry != null, 'Đọc đúng điểm đầu vào entryScore & 4 kỹ năng');
    assert.equal(typeof enWithData?.remark?.text, 'string', 'Nhận xét giáo viên được chuẩn hóa dạng {text, by, at}');

    // Phụ huynh tự tạo đơn QR 1.800.000đ (50%) và chuyển khoản qua Webhook SePay
    const enId = portalData.enrollments.find((e) => e.due > 0).id;
    const pCreate = await fetch(`${base}/api/qr-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enrollmentId: enId, studentId: portalData.student.id, studentCode: 'HV0011', studentName: portalData.student.name, classCode: 'A1-CG-Q4-26-01', amount: 1800000, dueAmount: 3600000 }),
    });
    const { order: pOrder } = await pCreate.json();

    const pWh = await fetch(`${base}/api/webhooks/sepay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Apikey secret_sepay_test_key' },
      body: JSON.stringify({ id: 'WH_PARENT_1', transferType: 'in', transferAmount: 1800000, content: `PHU HUYNH ${pOrder.orderCode}` }),
    });
    assert.equal(pWh.status, 200);

    // Tra cứu lại ngay trên Cổng Phụ huynh -> công nợ lập tức giảm còn 1.800.000đ & chuyển Đã xác nhận!
    const afterLookup = await (await fetch(`${base}/api/portal/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'HV0011', phone: '0912300470' }),
    })).json();
    assert.equal(afterLookup.totalDue, 1800000);
    assert.equal(afterLookup.enrollments.find((e) => e.id === enId).status, 'Đã xác nhận');

    // Máy Kế toán kéo /api/qr-payments/unsettled thấy ngay đơn của phụ huynh chờ lập phiếu PT
    const unsettled = await (await fetch(`${base}/api/qr-payments/unsettled`)).json();
    assert.ok(unsettled.orders.some((o) => o.orderCode === pOrder.orderCode));

    // 4. Bảo mật Cloudflare Tunnel: chặn mọi API nội bộ khi có header từ Internet (cf-connecting-ip)
    const cfHeaders = { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.5' };
    const extHealth = await (await fetch(`${base}/api/health`, { headers: cfHeaders })).json();
    assert.equal(extHealth.ok, true);
    assert.equal(extHealth.account, undefined, 'Ẩn STK đầy đủ khi gọi từ Internet');
    assert.equal(extHealth.allowSimulate, false, 'Tắt allowSimulate khi gọi từ Internet');
    assert.equal((await fetch(`${base}/api/qr-payments`, { headers: cfHeaders })).status, 403);
    assert.equal((await fetch(`${base}/api/qr-payments/unsettled`, { headers: cfHeaders })).status, 403);
    assert.equal((await fetch(`${base}/api/portal/sync`, { method: 'POST', headers: cfHeaders, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/api/qr-payments/${pOrder.orderCode}/settled`, { method: 'POST', headers: cfHeaders, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/api/qr-payments/${pOrder.orderCode}/simulate`, { method: 'POST', headers: cfHeaders, body: '{}' })).status, 403);

    // 5. Kiểm thử 4 API AI (Placement Writing + Lộ trình, Chatbot 24/7, Cảnh báo tiến độ Phụ huynh, Nhận xét Giáo viên + khóa Tunnel)
    const aiPlace = await (await fetch(`${base}/api/ai/placement-analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mcqResult: {
          correct: 6, total: 12, level: 'A2', courseLevel: 2,
          byTopic: { grammar: { correct: 1, total: 4 }, vocabulary: { correct: 3, total: 4 }, reading: { correct: 2, total: 4 } },
        },
        writingText: 'i want learn English because I very like traveling and talking with foreign friends every day.',
        goal: 'communication',
        preferredTime: 'toi',
        maxBudget: 4000000,
        courses: [
          { id: 'c2', code: 'GT-A2', name: 'Giao tiếp A2 – Sơ cấp', level: 2, fee: 3800000, sessions: 24 },
          { id: 'c5', code: 'IELTS-5', name: 'IELTS Foundation 5.0', level: 5, fee: 6200000, sessions: 24 },
        ],
        branches: [{ id: 'b1', name: 'ABC Cầu Giấy' }],
        classes: [
          { id: 'k1', code: 'A2-CG-01', courseId: 'c2', branchId: 'b1', schedule: 'Thứ 2, Thứ 4 · 18:30-20:00', seats: 8 },
          { id: 'k2', code: 'IELTS-CG-01', courseId: 'c5', branchId: 'b1', schedule: 'Thứ 7 · 08:00-11:00', seats: 5 },
        ],
      }),
    })).json();
    assert.equal(aiPlace.ok, true);
    assert.equal(aiPlace.writingReview.submitted, true, 'AI đã chấm bài Writing');
    assert.ok(aiPlace.writingReview.errors.length >= 2, 'Phát hiện lỗi ngữ pháp tiếng Anh cơ bản');
    assert.ok(aiPlace.skillAnalysis.bySkill.length >= 4, 'Phân tích điểm mạnh/yếu từng kỹ năng');
    assert.equal(aiPlace.recommendedCourse.code, 'GT-A2', 'Đề xuất đúng khóa học theo trình độ & mục tiêu');
    assert.equal(aiPlace.recommendedClasses[0].classCode, 'A2-CG-01', 'Lọc lớp khớp khung giờ tối & ngân sách');
    assert.equal(aiPlace.recommendedClasses[0].timeOk, true, 'Khớp đúng regex khung giờ buổi tối trong chuỗi lịch học');
    assert.equal(aiPlace.recommendedClasses[0].budgetOk, true, 'Khớp đúng ngân sách ≤ 4 triệu');
    assert.equal(aiPlace.roadmap.months.length, 3, 'Xây dựng lộ trình đủ 3 tháng theo tuần');

    const aiChat = await (await fetch(`${base}/api/ai/advisor-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Học phí khóa Giao tiếp A2 là bao nhiêu và có cơ sở nào ở Hà Nội?',
        context: {
          courses: [{ code: 'GT-A2', name: 'Giao tiếp A2 – Sơ cấp', fee: 3800000, sessions: 24 }],
          branches: [{ name: 'ABC Cầu Giấy', address: 'Số 120 Xuân Thủy, Cầu Giấy' }],
          classes: [],
        },
      }),
    })).json();
    assert.equal(aiChat.ok, true);
    assert.ok(aiChat.reply.includes('3.800.000') || aiChat.reply.includes('Cầu Giấy'), 'Chatbot trả lời theo dữ liệu thật của trung tâm');

    const aiChatClass = await (await fetch(`${base}/api/ai/advisor-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Tìm lớp buổi tối ngân sách dưới 4 triệu',
        context: {
          courses: [
            { id: 'c2', code: 'A2', name: 'Giao tiếp A2 – Sơ cấp', level: 2, fee: 3900000, sessions: 24 },
            { id: 'c6', code: 'IELTS', name: 'IELTS Foundation 5.0', level: 4, fee: 6200000, sessions: 24 },
          ],
          branches: [{ id: 'b1', name: 'ABC Cầu Giấy', address: '88 Xuân Thủy' }],
          classes: [
            { id: 'k1', code: 'A2-CG-01', courseId: 'c2', branchId: 'b1', schedule: 'Thứ 2, Thứ 4 · 18:30-20:00', seats: 8 },
            { id: 'k2', code: 'IELTS-CG-01', courseId: 'c6', branchId: 'b1', schedule: 'Thứ 7 · 08:00-11:00', seats: 5 },
          ],
        },
      }),
    })).json();
    assert.equal(aiChatClass.ok, true);
    assert.ok(aiChatClass.reply.includes('A2-CG-01') && !aiChatClass.reply.includes('IELTS-CG-01'), 'Chatbot lọc đúng lớp buổi tối ≤ 4 triệu');

    const aiCoach = await (await fetch(`${base}/api/ai/progress-coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'parent', code: 'HV0002', phone: '0913100102' }),
    })).json();
    assert.equal(aiCoach.ok, true);
    assert.ok(['safe', 'warning', 'high'].includes(aiCoach.riskLevel), 'Trả về mức cảnh báo mục tiêu hợp lệ');
    assert.ok(Array.isArray(aiCoach.adjustedRoadmap) && aiCoach.adjustedRoadmap.length >= 2, 'Đề xuất lộ trình điều chỉnh');
    assert.ok(Array.isArray(aiCoach.parentActions) && aiCoach.parentActions.length >= 1, 'Có khuyến nghị cho phụ huynh');
    assert.ok(aiCoach.evidence?.summary?.includes('Chuyên cần'), 'Trả về dòng căn cứ đối chiếu dữ liệu thật');

    const aiRemark = await (await fetch(`${base}/api/ai/student-remark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentName: 'Nguyễn Minh An',
        classCode: 'A1-CG-Q4-26-01',
        courseName: 'Giao tiếp A1 – Cơ bản',
        examMax: 10,
        rate: 72,
        present: 8,
        absent: 3,
        absentStreak: 2,
        avgHw: 6.4,
        entryScore: 4.5,
        finalScore: 5.2,
        finalSkills: { listening: 4.5, speaking: 5.0, reading: 6.0, writing: 5.5 },
      }),
    })).json();
    assert.equal(aiRemark.ok, true);
    assert.ok(aiRemark.remarkText.length > 20 && aiRemark.remarkText.length <= 480, 'Nhận xét giáo viên tự động <= 480 ký tự');
    assert.ok(['warning', 'high'].includes(aiRemark.riskLevel), 'Phát hiện chuyên cần < 80% cần cảnh báo');
    assert.ok(aiRemark.evidence?.summary?.includes('Chuyên cần 72%') && aiRemark.evidence.summary.includes('Vắng 3 buổi'), 'Trả về căn cứ số liệu đối chiếu khớp đầu vào');

    // API viết nhận xét nội bộ phải bị chặn 403 khi gọi từ Internet qua Cloudflare Tunnel
    const extRemark = await fetch(`${base}/api/ai/student-remark`, {
      method: 'POST',
      headers: cfHeaders,
      body: JSON.stringify({ studentName: 'Hacker' }),
    });
    assert.equal(extRemark.status, 403, 'Chặn API AI viết nhận xét nội bộ khi đi qua Tunnel');

    // 6. Chặn tạo mã QR trực tuyến nếu đăng ký đã quá hạn giữ chỗ hoặc đang chờ duyệt hủy
    const syncSnap = await fetch(`${base}/api/portal/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        students: [{ id: 'st_guard', code: 'HV9999', name: 'HV Test', phone: '0900111222', balance: 0 }],
        enrollments: [
          { id: 'en_exp', studentId: 'st_guard', classCode: 'A1-EXP', status: 'Chờ đóng phí', due: 3000000, holdDeadline: '2020-01-01', holdExpired: true, pendingCancel: false },
          { id: 'en_can', studentId: 'st_guard', classCode: 'A1-CAN', status: 'Chờ đóng phí', due: 3000000, holdDeadline: '2099-01-01', holdExpired: false, pendingCancel: true },
        ],
        payments: [],
        reservations: [],
      }),
    });
    assert.equal(syncSnap.status, 200);
    const blockExp = await fetch(`${base}/api/qr-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enrollmentId: 'en_exp', amount: 1000000, dueAmount: 3000000 }),
    });
    assert.equal(blockExp.status, 400, 'Chặn tạo QR khi quá hạn giữ chỗ');
    const blockCan = await fetch(`${base}/api/qr-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enrollmentId: 'en_can', amount: 1000000, dueAmount: 3000000 }),
    });
    assert.equal(blockCan.status, 400, 'Chặn tạo QR khi đang chờ duyệt hủy');

    // 7. Đồng bộ trạng thái "Đã nhắc học phí" từ Kế toán sang Cổng Phụ huynh
    const demoDb = Seed.build();
    const acc = demoDb.users.find((u) => u.role === 'accountant');
    const feeRem = R.reminders(demoDb).find((x) => x.type === 'fee' && x.st?.code === 'HV0011');
    assert.ok(feeRem, 'HV0011 có lời nhắc học phí');
    R.markReminded(demoDb, acc, feeRem.key, 'Zalo');
    const syncRem = await fetch(`${base}/api/portal/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPortalSnapshotFromDb(demoDb)),
    });
    assert.equal(syncRem.status, 200);
    const afterRem = await (await fetch(`${base}/api/portal/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student', code: 'HV0011', phone: '0470' }),
    })).json();
    const syncedFeeRem = afterRem.reminders.find((r) => r.key === feeRem.key);
    assert.ok(syncedFeeRem, 'Cổng phụ huynh/học sinh nhận được lời nhắc học phí');
    assert.equal(syncedFeeRem.sent, true, 'Trạng thái đã nhắc đồng bộ sang Cổng phụ huynh');
    assert.equal(syncedFeeRem.sentChannel, 'Zalo', 'Đồng bộ đúng kênh Zalo');
    assert.equal(syncedFeeRem.sentBy, acc.name, 'Đồng bộ đúng tên Kế toán đã nhắc');
  } finally {
    await new Promise((res) => server.close(res));
  }
});

console.log(`\n${passed}/${passed} ca kiểm thử QR Backend SePay & AI đạt`);
