const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5120/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Lỗi kết nối máy chủ (${res.status})`);
  }
  return data;
}

export const Api = {
  login: (username, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  fetchDb: () => request('/sync/db'),

  commitDb: (db) =>
    request('/sync/commit', {
      method: 'POST',
      body: JSON.stringify(db),
    }),
};