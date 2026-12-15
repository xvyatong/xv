import fs from 'node:fs';
import path from 'node:path';
import { entriesFile } from './paths.mjs';
import { VAULTS } from './vaults.mjs';

export function shanghaiToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function readEntries(file = entriesFile()) {
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`内容 JSON 必须是数组：${file}`);
  }
  return parsed.map(normalizeEntry);
}

export function normalizeEntry(raw) {
  const source = raw?.source && typeof raw.source === 'object' ? raw.source : {};
  return {
    id: String(raw?.id ?? ''),
    slug: String(raw?.slug ?? ''),
    vault: String(raw?.vault ?? ''),
    status: raw?.status || 'draft',
    kind: String(raw?.kind ?? ''),
    name_zh: String(raw?.name_zh ?? ''),
    title_zh: String(raw?.title_zh ?? ''),
    name_en: String(raw?.name_en ?? ''),
    summary_zh: String(raw?.summary_zh ?? ''),
    tags: Array.isArray(raw?.tags) ? raw.tags.map((tag) => String(tag)) : [],
    tag_source: raw?.tag_source || 'manual',
    body_md: String(raw?.body_md ?? ''),
    body_path: String(raw?.body_path ?? ''),
    image_urls: Array.isArray(raw?.image_urls) ? raw.image_urls.map((url) => String(url)) : [],
    artifacts: Array.isArray(raw?.artifacts) ? raw.artifacts : [],
    privacy: String(raw?.privacy ?? ''),
    source: {
      note: String(source.note ?? ''),
      url: String(source.url ?? ''),
    },
    related: Array.isArray(raw?.related) ? raw.related.map((item) => String(item)) : [],
    origin: String(raw?.origin ?? ''),
    origin_ref: String(raw?.origin_ref ?? ''),
    demand_status: String(raw?.demand_status ?? ''),
    links_to: Array.isArray(raw?.links_to) ? raw.links_to.map((item) => String(item)) : [],
    updated: String(raw?.updated ?? ''),
    published_at: String(raw?.published_at ?? ''),
  };
}

export function publishedEntries(file = entriesFile()) {
  return readEntries(file).filter((entry) => entry.status === 'published');
}

export function publishedByVault(vault, file = entriesFile()) {
  return publishedEntries(file)
    .filter((entry) => entry.vault === vault)
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

export function displayTitle(entry) {
  if (entry.vault === 'demands') return entry.title_zh || entry.name_zh || entry.slug;
  return entry.name_zh || entry.title_zh || entry.slug;
}

export function entryHref(entry) {
  return `/${entry.vault}/${entry.slug}/`;
}

export function vaultName(id) {
  return VAULTS.find((vault) => vault.id === id)?.nameZh || id;
}

export function entryMarkdown(entry) {
  if (String(entry?.body_md || '').trim()) return String(entry.body_md);
  const rel = String(entry?.body_path || '').replaceAll('\\', '/');
  if (!rel || rel.includes('..') || !rel.startsWith('bodies/')) return '';
  const dataDir = path.dirname(entriesFile());
  const full = path.resolve(dataDir, rel);
  const root = path.resolve(dataDir);
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) return '';
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return '';
  return fs.readFileSync(full, 'utf8');
}
