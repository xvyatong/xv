import crypto from 'node:crypto';
import { canonicalUrl } from '../../shared/entry-duplicates.mjs';
import { publicUrl } from '../../shared/public-url.mjs';

export const MAX_PROJECT_IMAGES = 100;

export const PENDING_TARGET = 10;
export const MAX_SEARCH_PAGES = 3;
export const ACTIVITY_DAYS = 180;
export const MISSING_FLAG_AFTER = 3;
export const BUILTIN_SOURCE_ID = 'github-builtin';
export const DEFAULT_GITHUB_QUERY = 'stars:>100';
export const GITHUB_QUERY_PATTERN = '[A-Za-z0-9][A-Za-z0-9:><.+_*= -]{0,79}';
const TEXT_LIMIT = 1500;
const QUERY_PATTERN = new RegExp(`^(?:${GITHUB_QUERY_PATTERN})$`);

export function isBuiltinGithubSource(source) {
  return source?.id === BUILTIN_SOURCE_ID || source?.builtin === true;
}

export function githubQuery(value) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return QUERY_PATTERN.test(text) ? text : DEFAULT_GITHUB_QUERY;
}

export function githubSearchSource(query = DEFAULT_GITHUB_QUERY) {
  const url = new URL('https://api.github.com/search/repositories');
  url.searchParams.set('q', githubQuery(query));
  url.searchParams.set('sort', 'stars');
  url.searchParams.set('order', 'desc');
  url.searchParams.set('per_page', '10');
  return {
    id: BUILTIN_SOURCE_ID,
    adapter: 'github',
    name: '内置热门公开仓库',
    url: url.href,
    vault: 'tools',
    kind: 'tool',
    popularity: 'stars',
    builtin: true,
  };
}

export function githubRepoKey(raw) {
  const canonical = canonicalUrl(raw);
  const match = /^github\.com\/([\w.-]+)\/([\w.-]+)$/.exec(canonical);
  return match ? `github.com/${match[1]}/${match[2]}` : '';
}

export function githubRepoApi(raw) {
  const key = githubRepoKey(raw);
  if (!key) return '';
  const [, owner, repo] = key.split('/');
  return `https://api.github.com/repos/${owner}/${repo}`;
}

export function githubReadmeApi(raw) {
  const repo = githubRepoApi(raw);
  return repo ? `${repo}/readme` : '';
}

export function candidateId(sourceId, rawUrl) {
  return crypto.createHash('sha256').update(`${sourceId}\n${canonicalUrl(rawUrl)}`).digest('hex').slice(0, 24);
}

export function httpsUrl(raw) {
  const url = publicUrl(typeof raw === 'string' ? raw.trim() : '');
  return url ? url.href : '';
}

function clip(value, length) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';
}

export function cleanGithub(item) {
  if (!item || typeof item !== 'object') return null;
  const topics = Array.isArray(item.topics)
    ? item.topics.filter((topic) => typeof topic === 'string').map((topic) => clip(topic, 40)).filter(Boolean).slice(0, 20)
    : [];
  return {
    fullName: clip(item.full_name, 200),
    name: clip(item.name, 120),
    description: clip(item.description, 500),
    topics,
    ownerLogin: clip(item.owner?.login, 100),
    ownerUrl: httpsUrl(item.owner?.html_url),
    avatarUrl: httpsUrl(item.owner?.avatar_url),
    language: clip(item.language, 50),
    license: clip(item.license?.spdx_id, 40),
    pushedAt: clip(item.pushed_at, 40),
    archived: item.archived === true,
    fork: item.fork === true,
    homepage: httpsUrl(item.homepage),
  };
}

export function pushedSince(now = new Date(), days = ACTIVITY_DAYS) {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function upsertQualifier(parts, name, value) {
  return [...parts.filter((part) => !part.toLowerCase().startsWith(`${name}:`)), `${name}:${value}`];
}

export function dailySearchUrl(raw, now = new Date(), page = 1, days = ACTIVITY_DAYS) {
  const url = publicUrl(raw);
  if (!url) return '';
  const windowDays = Number.isInteger(days) && days >= 1 && days <= 3650 ? days : ACTIVITY_DAYS;
  let parts = (url.searchParams.get('q') || '').split(/\s+/).filter(Boolean);
  parts = upsertQualifier(parts, 'fork', 'false');
  parts = upsertQualifier(parts, 'archived', 'false');
  if (!parts.some((part) => part.toLowerCase().startsWith('pushed:'))) parts.push(`pushed:>=${pushedSince(now, windowDays)}`);
  url.searchParams.set('q', parts.join(' '));
  url.searchParams.set('sort', 'stars');
  url.searchParams.set('order', 'desc');
  url.searchParams.set('per_page', '10');
  url.searchParams.set('page', String(page));
  url.hash = '';
  return url.href;
}

const NON_ENGLISH = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/gu;

export function isEnglishPrimary(text) {
  const sample = clip(text, TEXT_LIMIT);
  if (!sample) return false;
  const other = sample.match(NON_ENGLISH)?.length || 0;
  const latin = sample.match(/[A-Za-z]/g)?.length || 0;
  const words = sample.split(/\s+/).filter((word) => /[A-Za-z]{2,}/.test(word));
  return other <= latin && words.length >= 4 && latin >= 20;
}

export function readmeMarkdown(payload) {
  if (!payload || typeof payload !== 'object') return '';
  let text = '';
  if (payload.encoding === 'base64' && typeof payload.content === 'string') {
    try {
      text = Buffer.from(payload.content.replace(/\s/g, ''), 'base64').toString('utf8');
    } catch {
      return '';
    }
  } else if (typeof payload.content === 'string') {
    text = payload.content;
  }
  return text.slice(0, 500_000);
}

export function readmeImageBase(payload) {
  const download = httpsUrl(payload?.download_url);
  if (download) return download;
  return httpsUrl(payload?.html_url);
}

function githubRawUrl(url) {
  if (url.hostname !== 'github.com') return url;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 5 || (parts[2] !== 'blob' && parts[2] !== 'raw')) return url;
  const [owner, repo, , ref] = parts;
  const rest = parts.slice(4).map((part) => encodeURIComponent(part)).join('/');
  return new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${rest}`);
}

export function resolveProjectImage(raw, base = '') {
  let value = String(raw || '').trim().replace(/^<|>$/g, '');
  if (!value || /^(?:data|javascript|vbscript):/i.test(value)) return '';
  if (value.startsWith('//')) value = `https:${value}`;
  if (value.startsWith('/') && !value.startsWith('//')) {
    try {
      const root = new URL(base);
      if (root.hostname === 'raw.githubusercontent.com') {
        const marker = `${root.pathname.split('/').slice(0, 4).join('/')}/`;
        value = `${root.origin}${marker}${value.replace(/^\/+/, '')}`;
      }
    } catch {
      return '';
    }
  }
  let url;
  try {
    url = value.includes('://') || !base ? new URL(value) : new URL(value, base);
  } catch {
    return '';
  }
  url = githubRawUrl(url);
  url.hash = '';
  return httpsUrl(url.href);
}

export function projectImageUrls(markdown, base = '') {
  const text = String(markdown || '');
  const list = [];
  const seen = new Set();
  const take = (raw) => {
    if (list.length >= MAX_PROJECT_IMAGES) return;
    const href = resolveProjectImage(raw, base);
    if (!href || seen.has(href)) return;
    seen.add(href);
    list.push(href);
  };
  const refs = new Map();
  for (const match of text.matchAll(/^\s*\[([^\]]+)]:\s*<?([^\s>]+)>?/gm)) refs.set(match[1].toLowerCase(), match[2]);
  for (const match of text.matchAll(/!\[[^\]]*]\(\s*<?([^)\s>]+)>?/g)) take(match[1]);
  for (const match of text.matchAll(/!\[[^\]]*]\s*\[([^\]]*)]/g)) take(refs.get(match[1].toLowerCase()) || '');
  for (const match of text.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (src) take(src[1] || src[2] || src[3]);
    const set = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (set) {
      for (const part of (set[1] || set[2]).split(',')) take(part.trim().split(/\s+/)[0]);
    }
  }
  return list;
}

export function storedProjectImages(item) {
  const list = Array.isArray(item?.images) ? item.images : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const href = httpsUrl(raw);
    if (!href || seen.has(href)) continue;
    seen.add(href);
    out.push(href);
    if (out.length >= MAX_PROJECT_IMAGES) break;
  }
  return out;
}

export function plainExcerpt(text) {
  return clip(String(text || '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' '), TEXT_LIMIT);
}

export function tagSuggestions(topics) {
  const tags = (Array.isArray(topics) ? topics : [])
    .map((topic) => clip(topic, 24))
    .filter((topic) => topic && !/[,，]/.test(topic));
  return tags.length >= 2 ? tags.slice(0, 5) : [];
}

export function interpretRepo(requestedKey, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 'soft_fail', message: '仓库接口没有返回记录。' };
  }
  const key = githubRepoKey(payload.html_url);
  if (!key) return { status: 'soft_fail', message: '仓库接口没有给出有效地址。' };
  const archived = payload.archived === true;
  if (key !== requestedKey) {
    return {
      status: 'renamed',
      suggestedUrl: `https://${key}`,
      message: archived ? '仓库已改名，且已归档。' : '仓库已改名。',
    };
  }
  if (archived) return { status: 'archived', message: '仓库已归档，链接仍在。' };
  return { status: 'ok', message: '链接正常。' };
}

export function classifyGitHubError(error) {
  const message = String(error?.message || '');
  if (/HTTP (?:404|410)/.test(message)) return 'missing';
  return 'soft_fail';
}

export function nextLinkCheck(previous, outcome, now) {
  const prior = previous && typeof previous === 'object' ? previous : {};
  const checkedAt = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  if (outcome.status === 'soft_fail') {
    return {
      status: 'soft_fail',
      checkedAt,
      missingStreak: Number(prior.missingStreak) || 0,
      needsReview: Boolean(prior.needsReview),
      suggestedUrl: httpsUrl(prior.suggestedUrl),
      message: outcome.message || '这次没有连上 GitHub，不当成死链。',
    };
  }
  if (outcome.status === 'missing') {
    const carried = prior.status === 'missing' || prior.status === 'soft_fail' ? Number(prior.missingStreak) || 0 : 0;
    const streak = carried + 1;
    return {
      status: 'missing',
      checkedAt,
      missingStreak: streak,
      needsReview: streak >= MISSING_FLAG_AFTER,
      suggestedUrl: '',
      message: streak >= MISSING_FLAG_AFTER ? '连续多次找不到这个仓库。' : '这次没有找到仓库。',
    };
  }
  return {
    status: outcome.status,
    checkedAt,
    missingStreak: 0,
    needsReview: false,
    suggestedUrl: httpsUrl(outcome.suggestedUrl),
    message: outcome.message || '',
  };
}
