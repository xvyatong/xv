import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readEntries } from '../../shared/entries.mjs';
import { validateEntry } from '../../shared/entries-write.mjs';
import { atomicWrite, canonicalUrl, duplicateEntries, EXPORT_FORMAT, MAX_EXPORT, mergeCrawlerExport } from '../../shared/crawler-import.mjs';
import { entryTitleField } from '../../shared/vaults.mjs';
import { collectSource, configuredFeedHosts, MAX_SOURCES, validateSource } from './feed-adapters.mjs';
import { FeedError } from './feed-fetch.mjs';
import { candidatePage, crawlerPage, settingsPage } from './crawler-html.mjs';

const COOLDOWN = 60_000;

export function createCrawler({ stateFile, entriesFile, transport, allowedHosts }) {
  const hosts = configuredFeedHosts(allowedHosts);
  let running = false;
  const id = () => crypto.randomUUID();

  function load() {
    try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (error) {
      if (error.code === 'ENOENT') return { sources: [], batches: {}, limits: {} };
      throw new Error('无法读取私有爬虫数据，请检查管理站配置。');
    }
  }

  function save(state) {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true, mode: 0o700 });
    atomicWrite(stateFile, `${JSON.stringify(state, null, 2)}\n`);
  }

  function candidates(state) {
    return state.sources.flatMap((source) => (state.batches[source.id]?.items || []).map((item) => ({ ...item, source })));
  }

  function overview(state, session, search, message) {
    return crawlerPage({
      state, session, search, message, running,
      items: decorate(candidates(state), readEntries(entriesFile)),
    });
  }

  async function run(state, sources) {
    if (!sources.length) throw new FeedError('请先添加有效来源。');
    running = true;
    try {
      for (const source of sources) {
        const now = Date.now();
        const host = new URL(source.url).hostname;
        const previous = state.batches[source.id] || { items: [] };
        const nextRun = Math.max(state.limits[host] || 0, state.limits[source.url] || 0);
        if (nextRun > now) {
          state.batches[source.id] = { status: 'wait', ...previous, retryAt: nextRun };
          save(state);
          continue;
        }
        state.limits = Object.fromEntries(Object.entries(state.limits).filter(([, until]) => until > now));
        state.limits[source.url] = now + COOLDOWN;
        state.batches[source.id] = { ...previous, status: 'wait', retryAt: now + COOLDOWN };
        save(state);
        try {
          validateSource(source, hosts); // Deployment allowlist may have changed.
          const result = await collectSource(source, hosts, transport);
          const fresh = new Map();
          for (const item of result.candidates) {
            const key = crypto.createHash('sha256').update(`${source.id}\n${canonicalUrl(item.url)}`).digest('hex').slice(0, 24);
            if (fresh.has(key)) continue;
            const old = previous.items.find((candidate) => candidate.id === key);
            fresh.set(key, { ...item, url: old?.url || item.url, id: key, review: old?.review });
          }
          // Keep the latest page plus any already reviewed items, up to 25 saved reviews per source.
          for (const old of previous.items) {
            if (old.review && !fresh.has(old.id)) fresh.set(old.id, { ...old, stale: true });
          }
          state.batches[source.id] = {
            status: 'ok', message: `本次找到 ${result.candidates.length} 条${result.skipped ? `，跳过 ${result.skipped} 条缺少有效标题或链接的记录` : ''}。`,
            items: [...fresh.values()], at: Date.now(), retryAt: now + COOLDOWN,
          };
        } catch (error) {
          if (error.retryAt) state.limits[host] = Math.max(state.limits[host] || 0, error.retryAt);
          state.batches[source.id] = {
            ...previous, status: 'error', at: Date.now(), retryAt: Math.max(now + COOLDOWN, error.retryAt || 0),
            message: error instanceof FeedError ? error.message : '来源处理失败，请检查配置并稍后重试。',
          };
        }
        save(state);
      }
    } finally { running = false; }
  }

  return async function crawler({ url, method, session, form, audit }) {
    const state = load();
    const source = state.sources.find((source) => source.id === (form?.id || url.searchParams.get('id')));
    const items = candidates(state);
    const candidate = items.find((item) => item.id === (form?.id || url.searchParams.get('id')));
    const isPost = method === 'POST';
    const route = url.pathname;
    if (isPost && running) return { status: 409, html: overview(state, session, url.searchParams, '已有一轮在运行，请稍后重试。') };
    if (route === '/crawler' && method === 'GET') return { html: overview(state, session, url.searchParams) };
    if (route === '/crawler/sources') {
      if (method === 'GET') return { html: settingsPage({ state, session, source }) };
      if (isPost) {
        try {
          if (form.id && !source) throw new FeedError('来源已不存在。');
          if (form.action === 'remove' && source) {
            state.sources = state.sources.filter((item) => item.id !== source.id);
            delete state.batches[source.id];
          } else {
            if (!source && state.sources.length >= MAX_SOURCES) throw new FeedError(`最多配置 ${MAX_SOURCES} 个来源。`);
            const next = { ...validateSource(form, hosts), id: source?.id || id() };
            if (state.sources.some((item) => item.id !== next.id && item.url === next.url)) {
              throw new FeedError('这个来源网址已配置。');
            }
            if (source) {
              if (['adapter', 'url', 'vault', 'kind', 'popularity', 'metricPath'].some((key) => source[key] !== next[key])) {
                delete state.batches[source.id];
              }
              state.sources = state.sources.map((item) => item.id === next.id ? next : item);
            } else state.sources.push(next);
          }
          save(state);
          audit('crawler_config');
          return { location: '/crawler/sources' };
        } catch (error) {
          if (!(error instanceof FeedError)) throw error;
          return { status: 400, html: settingsPage({ state, session, source: form, message: error.message }) };
        }
      }
    }
    if (route === '/crawler/run' && isPost) {
      const selected = form.id === 'all' ? state.sources : source ? [source] : [];
      if (!selected.length) return { status: 400, html: overview(state, session, url.searchParams, '没有选择可抓取的来源。') };
      await run(state, selected);
      audit('crawler_run', selected.length);
      return { location: '/crawler' };
    }
    if (route === '/crawler/candidate' && (method === 'GET' || isPost)) {
      if (!candidate) return { status: 404, html: overview(state, session, url.searchParams, '这条候选已不存在。') };
      const draft = candidate.review?.entry || candidateDraft(candidate);
      const current = duplicateEntries(readEntries(entriesFile));
      const originalDuplicate = current.find({ name_zh: candidate.title, source: { url: candidate.url } });
      if (!isPost) {
        const message = originalDuplicate || (candidate.review ? current.find(draft) : '');
        return { html: candidatePage({ candidate, session, draft, message, canApprove: !message }) };
      }
      const item = state.batches[candidate.source.id].items.find((item) => item.id === candidate.id);
      const reject = (message) => ({
        status: 400, html: candidatePage({ candidate, session, draft, message, canApprove: false }),
      });
      if (originalDuplicate) return reject(originalDuplicate);
      if (form.action === 'approve' || form.action === 'revoke') {
        if (!item.review || item.review.rev !== form.rev) return reject('预览已变更，请刷新后再试。');
        const duplicate = current.find(item.review.entry);
        if (duplicate && form.action === 'approve') return reject(duplicate);
        item.review.approved = form.action === 'approve';
        if (form.action === 'revoke') delete item.review;
        save(state);
        audit('crawler_review', item.id);
        return { location: '/crawler' };
      }
      const input = {
        ...candidateDraft(candidate), id: String(form.slug || '').trim(), slug: String(form.slug || '').trim(),
        vault: form.vault, kind: form.kind, name_zh: '', title_zh: '',
        [entryTitleField(form.vault)]: form.title, summary_zh: form.summary_zh, tags: form.tags,
      };
      const result = validateEntry(input);
      const duplicate = result.ok ? current.find(result.entry) : '';
      const message = duplicate || result.errors.join('；') ||
        (!item.review && state.batches[candidate.source.id].items.filter((other) => other.review).length >= 25 ?
          '此来源最多保留 25 个预览，请先清除一个预览。' : '');
      if (input.slug.length > 100 || String(form.tags || '').length > 160) {
        return { status: 400, html: candidatePage({ candidate, session, draft: result.entry, message: '网址短名或标签过长。' }) };
      }
      if (message) return { status: 400, html: candidatePage({ candidate, session, draft: result.entry, message }) };
      item.review = { entry: result.entry, rev: id(), approved: false };
      save(state);
      return { location: `/crawler/candidate?id=${item.id}` };
    }
    if (route === '/crawler/export' && isPost) {
      const ids = form.selection || [];
      try {
        const picked = new Set(ids);
        const entries = items.filter((item) => picked.has(item.id));
        if (!entries.length || entries.length > MAX_EXPORT || picked.size !== entries.length ||
            entries.some((item) => !item.review?.approved)) {
          throw new FeedError(`请选择 1–${MAX_EXPORT} 条已确认的预览。`);
        }
        const before = readEntries(entriesFile);
        const existing = duplicateEntries(before);
        for (const item of entries) {
          const duplicate = existing.find({ name_zh: item.title, source: { url: item.url } });
          if (duplicate) throw new FeedError(duplicate);
        }
        const payload = {
          format: EXPORT_FORMAT, entries: entries.map((item) => ({ ...item.review.entry, status: 'published' })),
        };
        const merged = mergeCrawlerExport(before, payload);
        payload.entries = merged.slice(before.length);
        audit('crawler_export', entries.length);
        return { download: `${JSON.stringify(payload, null, 2)}\n` };
      } catch (error) {
        return { status: 400, html: overview(state, session, url.searchParams, error.message) };
      }
    }
    return { status: 404, html: overview(state, session, url.searchParams, '没有这个爬虫页面。') };
  };
}

function candidateDraft(item) {
  const source = item.source;
  const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 56).replace(/-$/, '');
  const ref = crypto.createHash('sha256').update(canonicalUrl(item.url)).digest('hex').slice(0, 10);
  return {
    id: `${slug || 'feed'}-${ref}`, slug: `${slug || 'feed'}-${ref}`, vault: source.vault, kind: source.kind,
    status: 'draft', [entryTitleField(source.vault)]: item.title.slice(0, 80), summary_zh: '', tags: [],
    source: { note: '原始来源', url: item.url }, origin: 'crawler',
  };
}

function decorate(items, entries) {
  const current = duplicateEntries(entries);
  const earlier = duplicateEntries([]);
  return items.map((item) => {
    const original = { name_zh: item.title, source: { url: item.url } };
    const duplicate = current.find(original) || (item.review ? current.find(item.review.entry) : '');
    const sibling = earlier.find(original);
    earlier.add(original);
    return { ...item, duplicate, sibling };
  });
}
