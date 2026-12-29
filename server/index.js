import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { getConfig, maskAccount } from './config.js';
import { QrOrderStore } from './qr-store.js';
import { PortalStore } from './portal-store.js';
import { advisorChat, analyzePlacement, analyzeStudentProgress, generateStudentRemark } from './ai-service.js';

function timingSafeEquals(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifySepayAuth(req, expectedKey) {
  if (!expectedKey) return true; // Chưa cấu hình SEPAY_API_KEY (chế độ dev)
  const raw = String(req.headers.authorization || '').trim();
  // SePay gửi header dạng: "Authorization: Apikey <API_KEY>"
  const m = raw.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
  if (!m) return false;
  return timingSafeEquals(m[1].trim(), expectedKey);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Dữ liệu gửi lên vượt quá giới hạn cho phép.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Định dạng JSON không hợp lệ.')); }
    });
    req.on('error', reject);
  });
}

function isLocalRequest(req) {
  // Chặn mọi request đi qua Cloudflare Tunnel hoặc reverse proxy công khai
  if (req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for']) {
    return false;
  }
  const addr = String(req.socket?.remoteAddress || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(body);
}

export function createPaymentServer(overrideConfig = {}) {
  const baseCfg = getConfig();
  const cfg = { ...baseCfg, ...overrideConfig };
  cfg.sepayConfigured = Boolean(cfg.apiKey && cfg.account && cfg.account !== '0123456789');
  const store = overrideConfig.store || new QrOrderStore(cfg);
  const portalDataFile = cfg.dataFile ? path.join(path.dirname(cfg.dataFile), 'portal-snapshot.json') : null;
  const portal = overrideConfig.portal || new PortalStore({ dataFile: portalDataFile });

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        });
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      const localOnly = () => {
        if (!isLocalRequest(req)) {
          sendJson(res, 403, { ok: false, error: 'Đường dẫn nội bộ chỉ cho phép truy cập cục bộ.' });
          return false;
        }
        return true;
      };

      // 1. Kiểm tra trạng thái máy chủ thanh toán (ẩn STK đầy đủ nếu gọi từ ngoài Internet qua tunnel)
      if (req.method === 'GET' && pathname === '/api/health') {
        const local = isLocalRequest(req);
        sendJson(res, 200, {
          ok: true,
          bank: cfg.bank,
          ...(local ? { account: cfg.account } : {}),
          accountMasked: maskAccount(cfg.account),
          accountName: cfg.accountName,
          ttlMinutes: cfg.ttlMinutes,
          sepayConfigured: cfg.sepayConfigured,
          aiConfigured: Boolean(cfg.geminiApiKey),
          aiModel: cfg.geminiApiKey ? cfg.geminiModel : 'local-engine',
          allowSimulate: local ? cfg.allowSimulate : false,
        });
        return;
      }

      // 2. Danh sách đơn QR gần đây + giao dịch không khớp (chỉ cho phép cục bộ)
      if (req.method === 'GET' && pathname === '/api/qr-payments') {
        if (!localOnly()) return;
        sendJson(res, 200, {
          ok: true,
          orders: store.listOrders(50),
          unmatched: store.state.unmatched.slice(0, 30),
        });
        return;
      }

      // 2b. Danh sách đơn QR đã nhận tiền chờ máy Kế toán tự động ghi phiếu PT (chỉ cho phép cục bộ)
      if (req.method === 'GET' && pathname === '/api/qr-payments/unsettled') {
        if (!localOnly()) return;
        const unsettled = store.listOrders(100).filter(
          (o) => ['PAID', 'UNDERPAID', 'OVERPAID'].includes(o.status) && !o.settled
        );
        sendJson(res, 200, { ok: true, orders: unsettled });
        return;
      }

      // 2c. Đồng bộ dữ liệu học phí công khai từ ứng dụng nội bộ (chỉ cho phép cục bộ)
      if (req.method === 'POST' && pathname === '/api/portal/sync') {
        if (!localOnly()) return;
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const result = portal.syncSnapshot(body);
        sendJson(res, 200, result);
        return;
      }

      // 2d. Phụ huynh / Học viên tra cứu học phí bằng Mã học viên + SĐT (hoặc 4 số cuối)
      if (req.method === 'POST' && pathname === '/api/portal/lookup') {
        const body = await readJsonBody(req);
        const data = portal.lookup(body, store.listOrders(100));
        sendJson(res, 200, { ok: true, ...data });
        return;
      }

      // 2e. AI Phân tích đầu vào, chấm Writing, gợi ý lớp theo giờ/ngân sách & lộ trình tuần/tháng
      if (req.method === 'POST' && pathname === '/api/ai/placement-analyze') {
        const body = await readJsonBody(req, 512 * 1024);
        const analysis = await analyzePlacement(body, cfg);
        sendJson(res, 200, { ok: true, ...analysis });
        return;
      }

      // 2f. Trợ lý AI Tư vấn Tuyển sinh 24/7 trên Website công khai
      if (req.method === 'POST' && pathname === '/api/ai/advisor-chat') {
        const body = await readJsonBody(req, 512 * 1024);
        const reply = await advisorChat(body, cfg);
        sendJson(res, 200, { ok: true, ...reply });
        return;
      }

      // 2g. AI Theo dõi tiến độ, điều chỉnh lộ trình & cảnh báo nguy cơ (cho Phụ huynh / Học sinh)
      if (req.method === 'POST' && pathname === '/api/ai/progress-coach') {
        const body = await readJsonBody(req, 256 * 1024);
        let portalData = body.portalData;
        if (!portalData && body.code && body.phone) {
          portalData = portal.lookup({ role: body.role || 'parent', code: body.code, phone: body.phone }, store.listOrders(100));
        }
        const coach = await analyzeStudentProgress(portalData || body, cfg);
        sendJson(res, 200, { ok: true, ...coach });
        return;
      }

      // 2h. AI Viết nhận xét học viên tự động cho Giáo viên (nội bộ cục bộ)
      if (req.method === 'POST' && pathname === '/api/ai/student-remark') {
        if (!localOnly()) return;
        const body = await readJsonBody(req, 128 * 1024);
        const resRemark = await generateStudentRemark(body, cfg);
        sendJson(res, 200, { ok: true, ...resRemark });
        return;
      }

      // 3. Tạo đơn thanh toán QR mới (chặn nếu đăng ký đã quá hạn giữ chỗ hoặc đang chờ duyệt hủy)
      if (req.method === 'POST' && pathname === '/api/qr-payments') {
        const body = await readJsonBody(req);
        if (body.enrollmentId && !body.allowPendingCancel) {
          const check = portal.checkEnrollmentPayable(body.enrollmentId);
          if (!check.ok) return sendJson(res, 400, { ok: false, error: check.reason });
        }
        const order = store.createOrder(body);
        sendJson(res, 201, { ok: true, order });
        return;
      }

      // 4. Webhook nhận biến động số dư thật từ SePay
      if (req.method === 'POST' && pathname === '/api/webhooks/sepay') {
        if (!verifySepayAuth(req, cfg.apiKey)) {
          sendJson(res, 401, { ok: false, error: 'Sai hoặc thiếu Authorization Apikey từ SePay.' });
          return;
        }
        const payload = await readJsonBody(req);
        const result = store.processSepayWebhook(payload);
        // SePay coi HTTP 200/201 kèm { success: true } là đã nhận webhook thành công
        sendJson(res, 200, { success: true, ...result });
        return;
      }

      // 5. Các route theo mã đơn: /api/qr-payments/:orderCode[/action]
      const m = pathname.match(/^\/api\/qr-payments\/([A-Za-z0-9_-]+)(?:\/(stream|cancel|settled|simulate))?$/);
      if (m) {
        const orderCode = m[1].toUpperCase();
        const action = m[2] || '';

        // GET /api/qr-payments/:orderCode
        if (req.method === 'GET' && !action) {
          const order = store.getOrder(orderCode);
          if (!order) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy đơn thanh toán.' });
          return sendJson(res, 200, { ok: true, order });
        }

        // GET /api/qr-payments/:orderCode/stream (Server-Sent Events real-time)
        if (req.method === 'GET' && action === 'stream') {
          const order = store.getOrder(orderCode);
          if (!order) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy đơn thanh toán.' });

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          });
          const writeEvent = (ev, data) => {
            res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
          };
          writeEvent('order', order);

          const unsubscribe = store.subscribe(orderCode, (updated) => {
            writeEvent('order', updated);
          });
          // Nhịp giữ kết nối + tự phát sự kiện EXPIRED khi hết 15 phút
          const heartbeat = setInterval(() => {
            const cur = store.getOrder(orderCode);
            if (!cur) return;
            res.write(': ping\n\n');
          }, 5000);

          req.on('close', () => {
            clearInterval(heartbeat);
            unsubscribe();
          });
          return;
        }

        // POST /api/qr-payments/:orderCode/cancel
        if (req.method === 'POST' && action === 'cancel') {
          const body = await readJsonBody(req);
          const order = store.cancelOrder(orderCode, body.reason);
          return sendJson(res, 200, { ok: true, order });
        }

        // POST /api/qr-payments/:orderCode/settled (chỉ cho phép cục bộ)
        if (req.method === 'POST' && action === 'settled') {
          if (!localOnly()) return;
          const body = await readJsonBody(req);
          const order = store.markSettled(orderCode, body);
          return sendJson(res, 200, { ok: true, order });
        }

        // POST /api/qr-payments/:orderCode/simulate (chỉ cho phép cục bộ ở chế độ phát triển)
        if (req.method === 'POST' && action === 'simulate') {
          if (!localOnly()) return;
          if (!cfg.allowSimulate) {
            return sendJson(res, 403, { ok: false, error: 'Chế độ giả lập thanh toán đang tắt ở môi trường production.' });
          }
          const order = store.getOrder(orderCode);
          if (!order) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy đơn thanh toán.' });
          const body = await readJsonBody(req);
          const mode = String(body.mode || 'exact');
          let transferAmount = order.amount;
          if (mode === 'underpaid') transferAmount = Math.max(1000, Math.round(order.amount * 0.5));
          else if (mode === 'overpaid') transferAmount = order.amount + 200000;
          else if (mode === 'custom' && Number(body.amount) > 0) transferAmount = Math.round(Number(body.amount));
          else if (mode === 'late') {
            // Đưa đơn sang trạng thái hết hạn rồi mới giả lập webhook đến muộn
            const raw = store.state.orders[orderCode];
            if (raw && raw.status === 'PENDING') {
              raw.status = 'EXPIRED';
              raw.expiredAt = store.now();
            }
          }
          const result = store.processSepayWebhook({
            id: `SIM_${Date.now()}_${crypto.randomInt(100, 999)}`,
            gateway: cfg.bank,
            transactionDate: new Date().toISOString().replace('T', ' ').slice(0, 19),
            accountNumber: cfg.account,
            code: orderCode,
            content: `CHUYEN KHOAN HOC PHI ${orderCode}`,
            transferType: 'in',
            transferAmount,
            referenceCode: `FT${Date.now().toString().slice(-8)}`,
          });
          return sendJson(res, 200, result);
        }
      }

      sendJson(res, 404, { ok: false, error: 'Không tìm thấy đường dẫn API.' });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || 'Lỗi xử lý yêu cầu.' });
    }
  });

  return { server, store, cfg };
}

/* Chạy trực tiếp khi gọi `node server/index.js` hoặc `npm run server` */
const isMain = process.argv[1] && (process.argv[1].endsWith('server\\index.js') || process.argv[1].endsWith('server/index.js'));
if (isMain) {
  const { server, cfg } = createPaymentServer();
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`[ABC English Payment Server] Đang chạy tại http://127.0.0.1:${cfg.port}`);
    console.log(`  Ngân hàng VietQR : ${cfg.bank} · STK ${maskAccount(cfg.account)} (${cfg.accountName})`);
    console.log(`  Hạn mã QR        : ${cfg.ttlMinutes} phút`);
    console.log(`  Webhook SePay    : POST http://127.0.0.1:${cfg.port}/api/webhooks/sepay (${cfg.sepayConfigured ? 'Đã cấu hình API Key' : 'Chế độ dev – chưa khóa API Key'})`);
    console.log(`  Giả lập DEV      : ${cfg.allowSimulate ? 'Bật' : 'Tắt'}`);
  });
}
