import { spawn } from 'node:child_process';
import net from 'node:net';
import { getConfig } from './config.js';

const cfg = getConfig();

function isPortOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });
}

const children = [];
const shutdown = () => {
  for (const c of children) {
    try { c.kill(); } catch { /* bỏ qua */ }
  }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (await isPortOpen(cfg.port)) {
  console.log(`[dev:all] Máy chủ thanh toán QR đã chạy sẵn tại cổng ${cfg.port}.`);
} else {
  const srv = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit' });
  children.push(srv);
}

const vite = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
children.push(vite);
vite.on('exit', (code) => {
  for (const c of children) {
    if (c !== vite) try { c.kill(); } catch { /* bỏ qua */ }
  }
  process.exit(code ?? 0);
});
