const BASE = (import.meta?.env?.VITE_PAYMENT_API_BASE || '').replace(/\/$/, '');

async function postAi(path, payload) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
  } catch {
    throw new Error('Chưa kết nối được máy chủ AI (hãy đảm bảo đang chạy "npm run dev:all" hoặc "npm run server" ở cổng 3001).');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Lỗi xử lý AI (HTTP ${res.status}).`);
  }
  return data;
}

export const aiAnalyzePlacement = (payload) => postAi('/api/ai/placement-analyze', payload);
export const aiAdvisorChat = (payload) => postAi('/api/ai/advisor-chat', payload);
export const aiStudentRemark = (payload) => postAi('/api/ai/student-remark', payload);
export const aiProgressCoach = (payload) => postAi('/api/ai/progress-coach', payload);
