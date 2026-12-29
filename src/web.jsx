/* web.jsx – WEBSITE TUYỂN SINH CÔNG KHAI (npm run build:web → thư mục dist-web).
 * Trang tuyển sinh và kiểm tra đầu vào công khai, không dùng dữ liệu nội bộ.
 * Dữ liệu khóa học / lớp mở / cơ sở / giáo viên đọc từ site-data.json (Quản lý xuất từ Danh mục → "Xuất dữ liệu website").
 * Form tư vấn gửi tới SITE.lead.endpoint (Google Sheets / dịch vụ form / backend). */
import { lazy, Suspense, useEffect, useState } from 'react';
import { Landing } from './pages/landing.jsx';
import { EMPTY_DATA, validPublicData } from './lib/site-data.js';

const placementHash = '#/kiem-tra-dau-vao';
const portalHash = '#/nop-hoc-phi';
const PlacementTest = lazy(() => import('./pages/placement-test.jsx'));
const ParentPortal = lazy(() => import('./pages/parent-portal.jsx').then((m) => ({ default: m.ParentPortal })));
const loading = <div className="abc-public abc-route grid place-items-center" role="status" aria-label="Đang tải"><span className="abc-logo" aria-hidden="true">A</span></div>;

export default function WebApp() {
  const [data, setData] = useState(null);
  const [hash, setHash] = useState(() => window.location.hash);
  const [preferences, setPreferences] = useState({});
  useEffect(() => {
    fetch('./site-data.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(validPublicData(d) ? d : EMPTY_DATA))
      .catch(() => setData(EMPTY_DATA));
  }, []);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const onTestPage = hash === placementHash;
  const onPortalPage = hash === portalHash || hash === '#/portal';
  useEffect(() => { if (onTestPage || onPortalPage) window.scrollTo(0, 0); }, [onTestPage, onPortalPage]);

  const openTest = (selection = {}) => {
    setPreferences(selection);
    window.location.hash = placementHash;
  };
  if (onPortalPage) return <Suspense fallback={loading}><ParentPortal backHref="#/" backLabel="Tuyển sinh" /></Suspense>;
  if (!data) return loading;
  if (onTestPage) return <Suspense fallback={loading}><PlacementTest data={data} preferences={preferences} /></Suspense>;
  return <Landing data={data} user={null} onPlacementTest={openTest} />;
}
