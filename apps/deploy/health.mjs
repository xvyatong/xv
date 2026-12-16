import http from 'node:http';
import https from 'node:https';
import { astroRefs } from './client-check.mjs';

export function httpRequest(url, { timeoutMs = 5000 } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('健康检查只接受 http 或 https。');
  if (parsed.username || parsed.password) throw new Error('健康检查地址不能带账号。');
  const lib = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.get(parsed, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > 1_000_000) {
          req.destroy();
          reject(new Error('健康检查响应太大。'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const headers = {};
        for (const [key, value] of Object.entries(res.headers)) {
          headers[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value ?? '');
        }
        resolve({ status: res.statusCode || 0, headers, body: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.on('error', () => reject(new Error('健康检查连不上本机服务。')));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('健康检查超时。'));
    });
  });
}

export async function checkVisitorHealth(homeUrl, request) {
  const home = await request(homeUrl);
  if (home.status !== 200) throw new Error(`访客首页 HTTP ${home.status}。`);
  const cssRefs = astroRefs(home.body || '').filter((ref) => ref.endsWith('.css'));
  if (cssRefs.length === 0) throw new Error('首页没有 _astro CSS。');
  const origin = new URL(homeUrl).origin;
  for (const ref of cssRefs) {
    const assetUrl = new URL(ref, homeUrl);
    if (assetUrl.origin !== origin) throw new Error('样式地址不在访客站。');
    const asset = await request(assetUrl.href);
    if (asset.status !== 200) throw new Error(`样式 HTTP ${asset.status}。整份 _astro 没有发布成功。`);
    if (!String(asset.headers?.['content-type'] || '').includes('text/css')) {
      throw new Error('样式响应不是 CSS。');
    }
  }
  let likes = await request(new URL('/api/likes', origin).href);
  if ([301, 302, 303, 307, 308].includes(likes.status)) {
    const loc = String(likes.headers?.location || '');
    if (loc.includes('/api/likes')) likes = await request(new URL(loc, origin).href);
  }
  if (likes.status !== 200) throw new Error(`点赞接口 HTTP ${likes.status}。`);
}

export async function checkAdminHealth(loginUrl, request) {
  const login = await request(loginUrl);
  if (login.status !== 200) throw new Error(`后台登录页 HTTP ${login.status}。`);
  const crawler = new URL('/crawler', loginUrl);
  const page = await request(crawler.href);
  const location = String(page.headers?.location || '');
  if (![301, 302, 303, 307, 308].includes(page.status) || !location.includes('/login')) {
    throw new Error('未登录访问 /crawler 没有转到登录页。');
  }
}
