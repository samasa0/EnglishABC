import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

/* Đọc tệp .env cục bộ nếu tồn tại (không cần cài thêm thư viện ngoài) */
export function loadEnvFile(envPath = path.join(ROOT_DIR, '.env')) {
  if (!fs.existsSync(envPath)) return {};
  const parsed = {};
  const lines = fs.readFileSync(envPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
    if (process.env[key] === undefined) process.env[key] = val;
  }
  return parsed;
}

export function getConfig() {
  loadEnvFile();
  const port = Number(process.env.PAYMENT_PORT || 3001);
  const ttlMinutes = Math.max(1, Math.min(60, Number(process.env.QR_TTL_MINUTES || 15)));
  const bank = String(process.env.SEPAY_BANK || 'MB').trim().toUpperCase();
  const account = String(process.env.SEPAY_ACCOUNT || '0123456789').trim();
  const accountName = String(process.env.SEPAY_ACCOUNT_NAME || 'TRUNG TAM TIENG ANH ABC ENGLISH').trim();
  const apiKey = String(process.env.SEPAY_API_KEY || '').trim();
  const allowSimulate = process.env.ALLOW_SIMULATE !== undefined
    ? ['1', 'true', 'yes'].includes(String(process.env.ALLOW_SIMULATE).toLowerCase())
    : process.env.NODE_ENV !== 'production';
  const geminiApiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const geminiModel = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const dataFile = process.env.QR_DATA_FILE
    ? path.resolve(ROOT_DIR, process.env.QR_DATA_FILE)
    : path.join(ROOT_DIR, 'server', 'data', 'qr-orders.json');

  return {
    port,
    ttlMinutes,
    ttlMs: ttlMinutes * 60 * 1000,
    bank,
    account,
    accountName,
    apiKey,
    sepayConfigured: Boolean(apiKey && account && account !== '0123456789'),
    allowSimulate,
    geminiApiKey,
    geminiModel,
    aiConfigured: Boolean(geminiApiKey),
    dataFile,
  };
}

export function maskAccount(acc) {
  const s = String(acc || '');
  if (s.length <= 4) return s;
  return `${s.slice(0, 2)}${'*'.repeat(Math.max(2, s.length - 5))}${s.slice(-3)}`;
}
