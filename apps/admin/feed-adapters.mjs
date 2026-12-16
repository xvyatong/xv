import { SaxesParser } from 'saxes';
import { isPublicHostname, publicUrl } from '../../shared/public-url.mjs';
import { KINDS } from '../../shared/vaults.mjs';
import { FeedError, fetchFeed } from './feed-fetch.mjs';
import { cleanGithub } from './github-repo.mjs';

export const MAX_SOURCES = 6;
const MAX_ITEMS = 25;
const NONE = ['none', '不提供热度'];
const RANK = ['rank', '按来源榜单顺序'];
const METRIC_PATH = /^[a-zA-Z]\w{0,31}(?:\.[a-zA-Z]\w{0,31}){0,3}$/;

export const ADAPTERS = {
  github: {
    label: 'GitHub · 公开仓库搜索',
    example: 'https://api.github.com/search/repositories?q=topic%3Aproductivity+stars%3A%3E100+fork%3Afalse+archived%3Afalse&sort=stars&order=desc&per_page=10',
    vault: 'tools', kind: 'tool', popularity: [['stars', 'GitHub 星标数'], NONE],
    allows: (url) => url.hostname === 'api.github.com' && url.pathname === '/search/repositories' &&
      onlyParams(url, ['q', 'sort', 'order', 'per_page', 'page']) &&
      Boolean(url.searchParams.get('q')?.trim()) &&
      (!url.searchParams.has('sort') || url.searchParams.get('sort') === 'stars') &&
      (!url.searchParams.has('order') || ['asc', 'desc'].includes(url.searchParams.get('order'))) &&
      /^(?:[1-9]|1\d|2[0-5])$/.test(url.searchParams.get('per_page') || '') &&
      (!url.searchParams.has('page') || /^(?:[1-9]|10)$/.test(url.searchParams.get('page') || '')),
    parse: (text) => list(json(text)?.items).map((item) => ({
      title: item?.name, url: expectedLink(item?.html_url, 'github.com', /^\/[\w.-]+\/[\w.-]+\/?$/),
      context: item?.description, metric: item?.stargazers_count, github: cleanGithub(item),
    })),
  },
  itch: {
    label: 'itch.io · 网页游戏评分榜',
    example: 'https://itch.io/games/top-rated/platform-web.xml',
    vault: 'entertainment', kind: 'game', popularity: [RANK, NONE],
    allows: (url) => url.hostname === 'itch.io' && url.pathname === '/games/top-rated/platform-web.xml' && !url.search,
    parse: (text) => xml(text).map((item) => ({
      ...item, url: expectedLink(item.url, /^[a-z0-9][a-z0-9-]*\.itch\.io$/, /^\/[\w-]+\/?$/),
    })),
  },
  youtube: {
    label: 'YouTube · 频道视频 Atom',
    example: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ',
    vault: 'entertainment', kind: 'clip', popularity: [['views', 'YouTube 播放量（若上游提供）'], NONE],
    allows: (url) => url.hostname === 'www.youtube.com' && url.pathname === '/feeds/videos.xml' &&
      onlyParams(url, ['channel_id']) && /^UC[\w-]{22}$/.test(url.searchParams.get('channel_id') || ''),
    parse: (text) => xml(text).map((item) => {
      const url = expectedLink(item.url, 'www.youtube.com', /^\/watch$/);
      return { ...item, url: url && /^[\w-]{11}$/.test(new URL(url).searchParams.get('v') || '') ? url : null };
    }),
  },
  apple: {
    label: 'Apple Music · 地区歌曲榜',
    example: 'https://rss.marketingtools.apple.com/api/v2/us/music/most-played/25/songs.json',
    vault: 'entertainment', kind: 'music', popularity: [RANK, NONE],
    allows: (url) => url.hostname === 'rss.marketingtools.apple.com' &&
      /^\/api\/v2\/[a-z]{2}\/music\/most-played\/(?:10|25)\/songs\.json$/.test(url.pathname) && !url.search,
    parse: (text) => list(json(text)?.feed?.results).map((item) => ({
      title: item?.name, url: expectedLink(item?.url, 'music.apple.com', /^\/[a-z]{2}\/(?:song|album)\//),
      context: item?.artistName,
    })),
  },
  rss: {
    label: '自有或获许可 RSS / Atom',
    vault: 'materials', kind: 'reference', popularity: [NONE, RANK],
    parse: (text) => xml(text),
  },
  json: {
    label: '自有或获许可 JSON / JSON Feed',
    vault: 'materials', kind: 'reference', popularity: [NONE, RANK, ['field', 'JSON 数值字段']],
    parse: (text, source) => {
      const data = json(text);
      return list(Array.isArray(data) ? data : data?.items).map((item) => ({
        title: item?.title, url: item?.url || item?.external_url, context: item?.summary,
        metric: source.metricPath ? source.metricPath.split('.').reduce((value, key) =>
          value && Object.hasOwn(value, key) ? value[key] : undefined, item) : undefined,
      }));
    },
  },
};

function onlyParams(url, keys) {
  return [...url.searchParams.keys()].every((key) => keys.includes(key) && url.searchParams.getAll(key).length === 1);
}

function expectedLink(raw, host, pathname) {
  const url = publicUrl(raw);
  if (!url || (typeof host === 'string' ? url.hostname !== host : !host.test(url.hostname)) || !pathname.test(url.pathname)) {
    return null;
  }
  return url.href;
}

export function sourceAllows(url, adapter, hosts) {
  const definition = Object.hasOwn(ADAPTERS, adapter) ? ADAPTERS[adapter] : null;
  return Boolean(definition && !url.hash && (definition.allows ? definition.allows(url) : hosts.has(url.hostname)));
}

export function configuredFeedHosts(value = '') {
  return new Set(String(value).split(',').map((host) => host.trim().toLowerCase()).filter(isPublicHostname));
}

export function validateSource(form, hosts) {
  const { adapter, vault, kind, popularity } = form;
  const definition = Object.hasOwn(ADAPTERS, adapter) ? ADAPTERS[adapter] : null;
  if (!definition) throw new FeedError('请选择支持的来源格式。');
  const name = String(form.name || '').trim();
  if (!name || name.length > 60) throw new FeedError('请填写 1–60 字的来源名称。');
  const url = publicUrl(String(form.url || '').trim());
  if (!url || !sourceAllows(url, adapter, hosts)) {
    throw new FeedError('网址不符合该来源的示例格式，或主机不在运维允许清单中。');
  }
  if (!Object.hasOwn(KINDS, vault) || !KINDS[vault].some((item) => item.id === kind)) {
    throw new FeedError('所选仓和种类不匹配。');
  }
  if (!definition.popularity.some(([id]) => id === popularity)) throw new FeedError('所选来源不支持这种热度。');
  const metricPath = popularity === 'field' ? String(form.metricPath || '').trim() : '';
  if (popularity === 'field' && !METRIC_PATH.test(metricPath)) {
    throw new FeedError('请填 JSON 数值字段，例如 stats.views。');
  }
  return { name, url: url.href, adapter, vault, kind, popularity, metricPath };
}

export async function collectSource(source, hosts, transport = fetchFeed) {
  const { text, url } = await transport(source.url, { allows: (url) => sourceAllows(url, source.adapter, hosts) });
  const definition = ADAPTERS[source.adapter];
  const rows = definition.parse(text.replace(/^\uFEFF/, ''), source);
  const candidates = [];
  for (const [index, row] of rows.entries()) {
    const title = plain(row.title, 180);
    if (!title || typeof row.url !== 'string' || row.url.length > 2048) continue;
    let target;
    try { target = publicUrl(new URL(row.url, url).href); } catch { continue; }
    if (!target || (!definition.allows && !/^https:\/\//i.test(row.url))) continue;
    target.hash = '';
    const metric = nonnegative(row.metric);
    const rank = source.popularity === 'rank' ? index + 1 : null;
    const metricValue = ['stars', 'views', 'field'].includes(source.popularity) ? metric : null;
    const candidate = { title, url: target.href, context: plain(row.context, 240), rank, metric: metricValue };
    if (source.adapter === 'github' && row.github) candidate.github = row.github;
    candidates.push(candidate);
  }
  return { candidates, skipped: rows.length - candidates.length };
}

function nonnegative(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function plain(value, length) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, length);
}

function json(text) {
  try { return JSON.parse(text); } catch { throw new FeedError('来源 JSON 无法解析。'); }
}

function list(rows) {
  if (!Array.isArray(rows)) throw new FeedError('来源 JSON 缺少预期的列表。');
  return rows.slice(0, MAX_ITEMS);
}

function xml(text) {
  const rows = [];
  const stack = [];
  let root = '';
  let row;
  let field = '';
  let count = 0;
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new FeedError('不支持包含 DTD 的订阅。'); });
  parser.on('opentag', ({ name, attributes }) => {
    stack.push(name);
    if (++count > 50_000 || stack.length > 32) throw new FeedError('来源 XML 结构过大。');
    const path = stack.join('/');
    if (stack.length === 1) root = name;
    if (path === 'rss/channel/item' || path === 'feed/entry') {
      row = rows.length < MAX_ITEMS ? { path, title: '', url: '' } : null;
    }
    if (!row) return;
    if (path === `${row.path}/title`) field = 'title';
    if (path === 'rss/channel/item/link') field = 'url';
    if (path === 'feed/entry/link' && (!attributes.rel || attributes.rel === 'alternate') && !row.url) {
      row.url = attributes.href || '';
    }
    if (path === 'feed/entry/media:group/media:community/media:statistics') row.metric = attributes.views;
  });
  const append = (text) => {
    if (row && field && row[field].length < 2048) row[field] += text.slice(0, 2048 - row[field].length);
  };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    const path = stack.join('/');
    if (row?.path === path) {
      rows.push({ title: row.title, url: row.url.trim(), metric: row.metric });
      row = null;
    }
    if (path === `${row?.path}/title` || path === 'rss/channel/item/link') field = '';
    stack.pop();
  });
  try { parser.write(text).close(); } catch (error) {
    if (error instanceof FeedError) throw error;
    throw new FeedError('来源 RSS / Atom 无法解析。');
  }
  if (root !== 'rss' && root !== 'feed') throw new FeedError('只支持 RSS 2.0 或 Atom 订阅。');
  return rows;
}
