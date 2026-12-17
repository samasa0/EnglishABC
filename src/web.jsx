/* web.jsx – WEBSITE TUYỂN SINH CÔNG KHAI (npm run build:web → thư mục dist-web).
 * Chỉ có trang chủ: không có đăng nhập, không có phần mềm quản lý, không ghi dữ liệu demo vào máy khách.
 * Dữ liệu khóa học / lớp mở / cơ sở / giáo viên đọc từ site-data.json (Quản lý xuất từ Danh mục → "Xuất dữ liệu website").
 * Form tư vấn gửi tới SITE.lead.endpoint (Google Sheets / dịch vụ form / backend). */
import { useEffect, useState } from 'react';
import { Landing } from './pages/landing.jsx';
import { EMPTY_DATA, validPublicData } from './lib/site-data.js';

export default function WebApp() {
  const [data, setData] = useState(null);
  useEffect(() => {
    fetch('./site-data.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(validPublicData(d) ? d : EMPTY_DATA))
      .catch(() => setData(EMPTY_DATA));
  }, []);
  if (!data) return <div className="grid min-h-screen place-items-center bg-[#fffdf8]"><span className="abc-logo">A</span></div>;
  return <Landing data={data} user={null} />;
}
