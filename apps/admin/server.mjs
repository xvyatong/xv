import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCrawler } from './crawler.mjs';
import { createModuleHost } from './module-host.mjs';
import { editPage, loginPage, page, previewPage } from './html.mjs';
import { readEntries } from '../../shared/entries.mjs';
import { saveEntry } from '../../shared/entries-write.mjs';
import {
  assertDistinctDataFiles, assertEntriesExist, auditFile, backupsDir, crawlerFile,
  entriesFile, likesFile, repoRoot, requiresExternalData, templatesDir,
} from '../../shared/paths.mjs';
import { escapeHtml } from '../../shared/html.mjs';

const COOKIE = 'nlg_admin_session';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const fails = new Map();

export function createAdminServer(opts = {}) {
  const password = opts.password ?? process.env.ADMIN_PASSWORD ?? '';
  const secret = opts.secret ?? process.env.ADMIN_SESSION_SECRET ?? '';
  const file = entriesFile({ value: opts.entriesFile });
  const auditPath = auditFile({ value: opts.auditFile });
  const stateFile = crawlerFile({ value: opts.crawlerFile });
  const backupDir = backupsDir({ value: opts.crawlerBackupDir });
  const strict = requiresExternalData();
  // The backend need not have access to visitor likes on a separate server.
  const likesPath = !strict || process.env.NLG_LIKES_PATH ? likesFile() : null;
  const secure = (opts.secure ?? process.env.ADMIN_COOKIE_SECURE) === '1';
  if (password.length < 8 || secret.length < 16) {
    throw new Error('需要 ADMIN_PASSWORD（至少 8 位）和 ADMIN_SESSION_SECRET（至少 16 位）');
  }
  if ([file, auditPath, likesPath].includes(stateFile) ||
      ['public', 'dist', 'src'].some((dir) => stateFile.startsWith(`${path.join(repoRoot, dir)}${path.sep}`))) {
    throw new Error('爬虫数据必须与内容、点赞、审计和公开站目录分开。');
  }
  if (strict) {
    assertDistinctDataFiles([file, auditPath, stateFile, ...(likesPath ? [likesPath] : [])]);
    assertEntriesExist(file);
  }
  const moduleHost = createModuleHost({
    stateFile, entriesFile: file, transport: opts.moduleTransport, explain: opts.moduleExplain,
    modulesDir: opts.modulesDir, env: opts.env,
  });
  const stopScheduler = moduleHost.startScheduler();
  const crawler = createCrawler({
    stateFile, entriesFile: file, backupDir, transport: opts.crawlerTransport,
    allowedHosts: opts.crawlerAllowedHosts ?? process.env.NLG_CRAWLER_ALLOWED_HOSTS,
    listModules: () => moduleHost.list(),
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/assets/vault.css' && req.method === 'GET') {
        const css = fs.readFileSync(path.join(templatesDir(), 'vault.css'));
        res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-store' });
        res.end(css);
        return;
      }

      const session = readSession(req.headers.cookie || '', secret);
      if (url.pathname === '/login' && req.method === 'GET') {
        sendHtml(res, 200, loginPage(''));
        return;
      }
      if (url.pathname === '/login' && req.method === 'POST') {
        await handleLogin(req, res, { password, secret, secure, auditPath });
        return;
      }
      if (!session) {
        redirect(res, '/login');
        return;
      }
      if (url.pathname === '/crawler' || url.pathname.startsWith('/crawler/')) {
        const form = req.method === 'POST' ? await readForm(req) : null;
        if (form && !safeEqual(form.csrf || '', session.csrf)) {
          sendHtml(res, 403, page({ title: '拒绝', session, body: '<p>会话已失效，请重新登录。</p>' }));
          return;
        }
        if (url.pathname === '/crawler/modules' || /^\/crawler\/modules\/[a-z][a-z0-9-]{0,40}(?:\/template)?$/.test(url.pathname)) {
          const result = await moduleHost.handle({
            url, method: req.method, session, form,
            audit: (event, detail = '') => audit(auditPath, event, `${clientIp(req)} ${detail}`),
          });
          if (result.download) sendDownload(res, result.download);
          else if (result.location) redirect(res, result.location);
          else sendHtml(res, result.status || 200, result.html);
          return;
        }
        const result = await crawler({
          url, method: req.method, session, form,
          audit: (event, detail = '') => audit(auditPath, event, `${clientIp(req)} ${detail}`),
        });
        if (result.location) redirect(res, result.location);
        else sendHtml(res, result.status || 200, result.html);
        return;
      }
      if (url.pathname === '/logout' && req.method === 'POST') {
        const form = await readForm(req);
        if (!safeEqual(form.csrf || '', session.csrf)) {
          sendHtml(res, 403, page({ title: '拒绝', session, body: '<p>会话已失效，请重新登录。</p>' }));
          return;
        }
        audit(auditPath, 'logout', clientIp(req));
        redirect(res, '/login', clearCookie(secure));
        return;
      }
      if (url.pathname === '/' && req.method === 'GET') {
        redirect(res, `/crawler${url.search}`);
        return;
      }
      if (url.pathname === '/edit' && req.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        if (id && !SLUG.test(id)) {
          sendHtml(res, 400, page({ title: '无效', session, body: '<p>id 无效。</p>' }));
          return;
        }
        const entry = id ? readEntries(file).find((item) => item.id === id) : blankEntry();
        if (id && !entry) {
          sendHtml(res, 404, page({ title: '没有这条', session, body: '<p>没有这条。</p>' }));
          return;
        }
        sendHtml(res, 200, editPage(entry, session, ''));
        return;
      }
      if (url.pathname === '/save' && req.method === 'POST') {
        const form = await readForm(req);
        if (!safeEqual(form.csrf || '', session.csrf)) {
          sendHtml(res, 403, page({ title: '拒绝', session, body: '<p>会话已失效，请重新登录。</p>' }));
          return;
        }
        const original = String(form.original_id || '');
        if (original && !SLUG.test(original)) {
          sendHtml(res, 400, page({ title: '无效', session, body: '<p>id 无效。</p>' }));
          return;
        }
        const id = original || String(form.id || form.slug || '').trim();
        const input = formToEntry(form, id);
        const result = saveEntry(input, { file, allowWrite: true });
        if (!result.ok) {
          audit(auditPath, 'save_reject', `${clientIp(req)} ${id}`);
          sendHtml(res, 400, editPage(formAsEntry(form, id), session, result.errors.join('；')));
          return;
        }
        audit(auditPath, 'save', `${clientIp(req)} ${result.entry.id} ${result.entry.status}`);
        redirect(res, `/preview?id=${encodeURIComponent(result.entry.id)}`);
        return;
      }
      if (url.pathname === '/preview' && req.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        if (!SLUG.test(id)) {
          sendHtml(res, 400, page({ title: '无效', session, body: '<p>id 无效。</p>' }));
          return;
        }
        const entries = readEntries(file);
        const entry = entries.find((item) => item.id === id);
        if (!entry) {
          sendHtml(res, 404, page({ title: '没有这条', session, body: '<p>没有这条。</p>' }));
          return;
        }
        const peers = entries.filter((item) => item.vault === entry.vault && item.status !== 'archived').map((item) => item.id);
        sendHtml(res, 200, previewPage(entry, session, peers));
        return;
      }
      sendHtml(res, 404, page({ title: '没有这个页面', session, body: '<p>没有这个页面。</p>' }));
    } catch (error) {
      const message = error instanceof Error ? error.message : '出错了';
      sendHtml(res, error.status || 500, page({ title: '出错', body: `<p>${escapeHtml(message)}</p>` }));
    }
  });
  server.on('close', stopScheduler);
  return server;
}

async function handleLogin(req, res, ctx) {
  const ip = clientIp(req);
  const state = fails.get(ip) || { n: 0, until: 0 };
  if (state.until > Date.now()) {
    sendHtml(res, 429, loginPage('试太多次了，请稍后再来。'));
    return;
  }
  const form = await readForm(req);
  const ok = matchSecret(form.password || '', ctx.password);
  if (!ok) {
    state.n += 1;
    if (state.n >= 8) state.until = Date.now() + 15 * 60 * 1000;
    fails.set(ip, state);
    audit(ctx.auditPath, 'login_fail', ip);
    sendHtml(res, 401, loginPage('口令不对。'));
    return;
  }
  fails.delete(ip);
  const token = signSession({ csrf: crypto.randomBytes(18).toString('base64url'), exp: Date.now() + 12 * 60 * 60 * 1000 }, ctx.secret);
  audit(ctx.auditPath, 'login_ok', ip);
  redirect(res, '/', cookieHeader(token, ctx.secure));
}

function splitList(value) {
  return String(value || '')
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formAsEntry(form, id) {
  const input = formToEntry(form, id);
  return {
    ...input,
    tags: splitList(form.tags),
    image_urls: String(form.image_urls || '')
      .split(/\n/)
      .map((item) => item.trim())
      .filter(Boolean),
    artifacts: String(form.artifacts || '')
      .split(/\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [type = '', status = '', ...rest] = line.split('|');
        return { type: type.trim(), status: status.trim(), href: rest.join('|').trim() };
      }),
    source: { note: form.source_note || '', url: form.source_url || '' },
    related: splitList(form.related),
    links_to: splitList(form.links_to),
  };
}

function formToEntry(form, id) {
  return {
    id,
    slug: form.slug,
    vault: form.vault,
    status: form.status,
    kind: form.kind,
    name_zh: form.name_zh,
    title_zh: form.title_zh,
    name_en: form.name_en,
    summary_zh: form.summary_zh,
    tags: form.tags,
    tag_source: form.tag_source,
    body_md: form.body_md,
    image_urls: form.image_urls,
    privacy: form.privacy,
    artifacts: form.artifacts,
    source_note: form.source_note,
    source_url: form.source_url,
    related: form.related,
    origin: form.origin,
    origin_ref: form.origin_ref,
    demand_status: form.demand_status,
    links_to: form.links_to,
    published_at: form.published_at,
  };
}

function blankEntry() {
  return {
    id: '',
    slug: '',
    vault: 'tools',
    status: 'draft',
    kind: 'tool',
    name_zh: '',
    title_zh: '',
    name_en: '',
    summary_zh: '',
    tags: [],
    tag_source: 'manual',
    body_md: '',
    image_urls: [],
    artifacts: [],
    privacy: '',
    source: { note: '', url: '' },
    related: [],
    origin: '',
    origin_ref: '',
    demand_status: '',
    links_to: [],
    published_at: '',
  };
}

function signSession(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function readSession(cookieHeader, secret) {
  const raw = cookieValue(cookieHeader, COOKIE);
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.csrf || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function cookieValue(header, name) {
  const parts = String(header)
    .split(';')
    .map((part) => part.trim());
  const hit = parts.find((part) => part.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
}

function cookieHeader(token, secure) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${secure ? '; Secure' : ''}`;
}

function clearCookie(secure) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

function matchSecret(input, expected) {
  const a = crypto.createHash('sha256').update(String(input)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

function audit(file, event, detail) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${new Date().toISOString()}\t${event}\t${String(detail).replaceAll(/[\r\n]/g, ' ')}\n`);
  } catch {
    // 审计写失败不挡保存。
  }
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 300_000) {
        const error = new Error('提交的内容太大');
        error.status = 413;
        reject(error);
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const form = {};
      for (const [key, value] of params) {
        if (!Object.hasOwn(form, key)) form[key] = value;
        else if (Array.isArray(form[key])) form[key].push(value);
        else form[key] = [form[key], value];
      }
      resolve(form);
    });
    req.on('error', reject);
  });
}

function sendDownload(res, file) {
  const filename = /^[a-z0-9.-]{1,80}$/.test(file?.filename || '') ? file.filename : 'template.json';
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'content-disposition': `attachment; filename="${filename}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(file.body || '');
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src https: http:; base-uri 'none'; form-action 'self'",
  });
  res.end(html);
}

function redirect(res, location, cookie) {
  const headers = { location, 'cache-control': 'no-store' };
  if (cookie) headers['set-cookie'] = cookie;
  res.writeHead(303, headers);
  res.end();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.ADMIN_PORT || 8787);
    const host = process.env.ADMIN_HOST || '127.0.0.1';
    createAdminServer().listen(port, host, () => {
      console.log(`管理站 http://${host}:${port}/`);
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
