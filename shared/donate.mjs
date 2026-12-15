import fs from 'node:fs';
import { donateFile } from './paths.mjs';

export const DONATE_EMPTY = '收款方式待配置';

function httpUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (url.username || url.password) return '';
  return url.href;
}

export function readDonate(file = donateFile()) {
  let raw = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      raw = {};
    }
  }
  const payUrl = httpUrl(raw.pay_url);
  const qrUrl = httpUrl(raw.qr_url);
  return {
    payUrl,
    qrUrl,
    configured: Boolean(payUrl || qrUrl),
  };
}
