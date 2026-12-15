import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { displayTitle, normalizeEntry } from './entries.mjs';
import { validateEntry } from './entries-write.mjs';
import { publicUrl } from './public-url.mjs';

export const EXPORT_FORMAT = 'nlg-crawler-additions-v1';
export const MAX_EXPORT = 50;

export function canonicalUrl(raw) {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be' || (host === 'youtube.com' && url.pathname === '/watch')) {
      const video = host === 'youtu.be' ? url.pathname.slice(1).replace(/\/$/, '') : url.searchParams.get('v');
      if (video) return `youtube.com/watch?v=${video}`;
    }
    let pathname = url.pathname.replace(/\/+$/, '');
    if (host === 'github.com') pathname = pathname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return `${host}${url.port ? `:${url.port}` : ''}${pathname}${url.search}`;
  } catch {
    return '';
  }
}

const titleKey = (value) => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export function duplicateEntries(entries) {
  const keys = new Map();
  const slugKey = (item) => item.vault && item.slug ? `${item.vault}/${item.slug}` : '';
  const names = (item) => [
    ['id', item.id], ['slug', slugKey(item)], ['网址', canonicalUrl(item.source?.url)],
    ['标题', titleKey(displayTitle(item))], ['标题', titleKey(item.name_en)],
  ];
  function add(item) {
    for (const [label, value] of names(item)) if (value) keys.set(`${label}:${value}`, item);
  }
  for (const item of entries) add(item);
  return {
    add,
    find(item) {
      for (const [label, value] of names(item)) {
        const hit = value && keys.get(`${label}:${value}`);
        if (hit) return `重复${label}：${displayTitle(hit)}`;
      }
      return '';
    },
  };
}

export function mergeCrawlerExport(current, payload) {
  if (!Array.isArray(current) || !current.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error('已有 entries.json 不是有效的条目数组。');
  }
  if (payload?.format !== EXPORT_FORMAT || !Array.isArray(payload.entries) ||
      !payload.entries.length || payload.entries.length > MAX_EXPORT) {
    throw new Error(`无效的爬虫导出（须有 1–${MAX_EXPORT} 条已审阅条目）。`);
  }
  const duplicates = duplicateEntries(current.map(normalizeEntry));
  const added = [];
  for (const input of payload.entries) {
    if (!input || input.status !== 'published' || !publicUrl(input.source?.url) || input.body_md || input.body_path ||
        input.image_urls?.length || input.artifacts?.length || input.links_to?.length ||
        input.related?.length || input.privacy || (input.vault === 'demands' && input.origin !== 'crawler')) {
      throw new Error('导出只能含已审阅的公开链接条目，不能包含正文、附件或配图。');
    }
    const validated = validateEntry(input);
    if (!validated.ok) throw new Error(`${input.id || '条目'}：${validated.errors.join('；')}`);
    const duplicate = duplicates.find(validated.entry);
    if (duplicate) throw new Error(duplicate);
    duplicates.add(validated.entry);
    added.push(validated.entry);
  }
  return [...current, ...added];
}

export function atomicWrite(file, content, mode = 0o600) {
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', mode);
    try {
      fs.writeFileSync(fd, content);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

export function applyCrawlerExport(file, payload, backupDir) {
  const lock = `${file}.crawler.tmp`;
  const fd = fs.openSync(lock, 'wx', 0o600);
  try {
    const before = fs.readFileSync(file, 'utf8');
    const next = mergeCrawlerExport(JSON.parse(before), payload);
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const snapshot = fs.mkdtempSync(path.join(backupDir, 'crawler-'));
    const backup = path.join(snapshot, 'entries.json');
    atomicWrite(backup, before);
    if (fs.readFileSync(file, 'utf8') !== before) throw new Error('内容已改变。请检查工作区并重新导入。');
    atomicWrite(file, `${JSON.stringify(next, null, 2)}\n`, fs.statSync(file).mode & 0o777);
    return { backup, count: payload.entries.length };
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}
