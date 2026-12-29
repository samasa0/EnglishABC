import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync } from 'node:fs';
import { SITE } from './src/site.config.js';

/* Ghi thông tin SEO từ src/site.config.js vào index.html lúc đóng gói (Google, Facebook, Zalo đọc được khi chia sẻ link)
 * và tạo robots.txt + sitemap.xml cho website công khai. */
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function seo(mode) {
  return {
    name: 'abc-seo',
    transformIndexHtml(html) {
      if (mode !== 'web') {
        return html.replace(/<title>.*?<\/title>/, `<title>${esc(SITE.name)} – Quản lý đào tạo</title>`)
          .replace(/<meta name="description"[^>]*>/, '<meta name="robots" content="noindex">');
      }
      const title = `${SITE.fullName} – Tiếng Anh thiếu nhi, giao tiếp, IELTS tại ${SITE.city}`;
      const url = SITE.url ? SITE.url.replace(/\/$/, '') + '/' : '';
      const img = SITE.heroImage ? (url ? url + SITE.heroImage : SITE.heroImage) : '';
      let branches = [];
      try { if (existsSync('public/site-data.json')) branches = JSON.parse(readFileSync('public/site-data.json', 'utf8')).branches || []; } catch { /* bỏ qua */ }
      const noscript = `<noscript><h1>${esc(SITE.fullName)}</h1><p>${esc(SITE.description)}</p>${SITE.hotline ? `<p>Hotline: ${esc(SITE.hotline)}</p>` : ''}${branches.map((b) => `<p>${esc(b.name)}: ${esc(b.address)}</p>`).join('')}</noscript>`;
      const meta = [
        `<meta name="description" content="${esc(SITE.description)}">`,
        `<meta property="og:type" content="website">`, `<meta property="og:locale" content="vi_VN">`,
        `<meta property="og:site_name" content="${esc(SITE.name)}">`, `<meta property="og:title" content="${esc(title)}">`,
        `<meta property="og:description" content="${esc(SITE.description)}">`,
        url && `<meta property="og:url" content="${esc(url)}">`, url && `<link rel="canonical" href="${esc(url)}">`,
        img && `<meta property="og:image" content="${esc(img)}">`,
      ].filter(Boolean).join('\n');
      return html.replace(/<title>.*?<\/title>/, `<title>${esc(title)}</title>`).replace(/<meta name="description"[^>]*>/, meta).replace('<div id="root"></div>', `<div id="root"></div>\n${noscript}`);
    },
    generateBundle() {
      if (mode !== 'web') return;
      const url = SITE.url ? SITE.url.replace(/\/$/, '') + '/' : '';
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n${url ? `Sitemap: ${url}sitemap.xml\n` : ''}` });
      if (url) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(url)}</loc><changefreq>weekly</changefreq></url></urlset>\n` });
      if (!existsSync('public/site-data.json')) this.warn('Chưa có public/site-data.json: website sẽ không có khóa học / lớp / cơ sở. Vào phần mềm → Danh mục → "Xuất dữ liệu website" rồi chép tệp vào thư mục public/.');
      if (!SITE.lead?.endpoint) this.warn('Chưa cấu hình SITE.lead.endpoint trong src/site.config.js: form tư vấn trên website sẽ không gửi được (khách sẽ được hướng dẫn gọi/nhắn Zalo).');
    },
  };
}

// Cổng cố định 5173 cho cả chạy phát triển và chạy bản đóng gói: dữ liệu lưu trong trình duyệt gắn với địa chỉ
// (http://localhost:5173), đổi cổng thì trình duyệt coi là một nơi lưu khác và sẽ thấy dữ liệu trống.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), seo(mode)],
  base: './',
  define: { 'import.meta.env.VITE_PUBLIC_ONLY': JSON.stringify(mode === 'web' ? '1' : '') },
  // Bản website không chép site-data.json vào bản nội bộ và ngược lại: dùng chung thư mục public/
  build: {
    outDir: mode === 'web' ? 'dist-web' : 'dist',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/]react(-dom)?[\\/]/ },
            { name: 'vendor-icons', test: /node_modules[\\/]@phosphor-icons[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: mode === 'web' ? 5180 : 5173,
    strictPort: true,
    open: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true } },
  },
  preview: {
    port: mode === 'web' ? 5180 : 5173,
    strictPort: true,
    open: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true } },
  },
}));
