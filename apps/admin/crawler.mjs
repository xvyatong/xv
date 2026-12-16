import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { displayTitle, readEntries } from '../../shared/entries.mjs';
import { saveEntry, validateEntry } from '../../shared/entries-write.mjs';
import { atomicWrite } from '../../shared/atomic-write.mjs';
import { canonicalUrl, duplicateEntries } from '../../shared/entry-duplicates.mjs';
import { isHttpUrl } from '../../shared/html.mjs';
import { publicUrl } from '../../shared/public-url.mjs';
import { entryTitleField } from '../../shared/vaults.mjs';
import { collectSource, configuredFeedHosts, MAX_SOURCES, validateSource } from './feed-adapters.mjs';
import { candidateId, githubRepoKey, isBuiltinGithubSource, storedProjectImages, tagSuggestions } from './github-repo.mjs';
import { keptEnglish } from './github-daily.mjs';
import { FeedError } from './feed-fetch.mjs';
import { candidatePage, crawlerPage, settingsPage } from './crawler-html.mjs';
import { crawlerLockBusy, withCrawlerLock } from '../../shared/run-lock.mjs';

const COOLDOWN = 60_000;

export function createCrawler({ stateFile, entriesFile, backupDir, transport, allowedHosts, listModules = null }) {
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

  async function overview(state, session, search, message) {
    let modules = null;
    if (listModules) {
      try { modules = await listModules(); } catch (error) {
        modules = { rows: [], busy: false, error: error instanceof Error ? error.message : '无法读取采集模块。' };
      }
    }
    return crawlerPage({
      state, session, search, message, running, modules,
      items: unifiedRows(candidates(state), readEntries(entriesFile), state.linkChecks),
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
          const known = duplicateEntries([...readEntries(entriesFile), ...candidates(state).map(originalItem)]);
          const repoKeys = source.adapter === 'github' ? githubKeys(readEntries(entriesFile), candidates(state)) : null;
          const retained = new Map(previous.items.map((item) => [item.id, item]));
          let added = 0;
          let duplicates = 0;
          for (const item of result.candidates) {
            const key = candidateId(source.id, item.url);
            const old = retained.get(key);
            const repo = source.adapter === 'github' ? githubRepoKey(item.url) : '';
            if (old) {
              retained.set(key, { ...old, rank: item.rank, metric: item.metric, context: item.context || old.context, github: item.github || old.github });
            } else if (repo ? repoKeys.has(repo) : known.find(originalItem(item))) {
              duplicates++;
            } else {
              if (repo) repoKeys.add(repo);
              else known.add(originalItem(item));
              retained.set(key, { ...item, id: key });
              added++;
            }
          }
          state.batches[source.id] = {
            status: 'ok', message: `新增 ${added} 条${duplicates ? `，跳过 ${duplicates} 条重复` : ''}${result.skipped ? `，跳过 ${result.skipped} 条缺少有效标题或链接的记录` : ''}。`,
            items: [...retained.values()], at: Date.now(), retryAt: now + COOLDOWN,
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

  async function dispatch({ url, method, session, form, audit }) {
    const state = load();
    const source = state.sources.find((item) => item.id === (form?.id || url.searchParams.get('id')));
    const items = candidates(state);
    const candidate = items.find((item) => item.id === (form?.id || url.searchParams.get('id')));
    const isPost = method === 'POST';
    const route = url.pathname;
    if (isPost && running) return { status: 409, html: await overview(state, session, url.searchParams, '已有一轮在运行，请稍后重试。') };
    if (route === '/crawler' && method === 'GET') return { html: await overview(state, session, url.searchParams) };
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
      if (source && isBuiltinGithubSource(source)) {
        return { status: 400, html: await overview(state, session, url.searchParams, 'GitHub 内置搜索请在采集模块里勾选后点「开始」。') };
      }
      const manual = state.sources.filter((item) => !isBuiltinGithubSource(item));
      const selected = form.id === 'all' ? manual : source ? [source] : [];
      if (!selected.length) {
        const message = state.sources.some(isBuiltinGithubSource)
          ? 'GitHub 内置搜索请在采集模块里勾选后点「开始」。'
          : '没有选择可抓取的来源。';
        return { status: 400, html: await overview(state, session, url.searchParams, message) };
      }
      await run(state, selected);
      audit('crawler_run', selected.length);
      return { location: `/crawler${url.search}` };
    }
    if (route === '/crawler/candidate' && (method === 'GET' || isPost)) {
      if (!candidate) return { status: 404, html: await overview(state, session, url.searchParams, '这条候选已不存在。') };
      const draft = candidate.review?.entry || candidateDraft(candidate);
      const entries = readEntries(entriesFile);
      const collected = entries.find((entry) => matchesReviewedCandidate(entry, candidate));
      if (collected) {
        return isPost ? { status: 409, html: await overview(state, session, url.searchParams, '这条内容已收录，不会重复保存。') }
          : { location: `/edit?id=${encodeURIComponent(collected.id)}` };
      }
      const current = duplicateEntries(entries);
      const originalDuplicate = current.find(originalItem(candidate));
      if (!isPost) {
        const message = originalDuplicate || (candidate.review ? current.find(draft) : '');
        return { html: candidatePage({ candidate, session, draft, message, canApprove: !message }) };
      }
      const item = state.batches[candidate.source.id].items.find((item) => item.id === candidate.id);
      const reject = (message) => ({
        status: 400, html: candidatePage({ candidate, session, draft, message, canApprove: false }),
      });
      if (originalDuplicate) return reject(originalDuplicate);
      if (form.action === 'reject' || form.action === 'reopen') {
        item.rejected = form.action === 'reject';
        save(state);
        audit(item.rejected ? 'crawler_reject' : 'crawler_reopen', item.id);
        return { location: '/crawler' };
      }
      if (item.rejected) return reject('这条候选已驳回，请先恢复待审。');
      if (form.action === 'approve') {
        if (!item.review || item.review.rev !== form.rev) return reject('预览已变更，请刷新后再试。');
        const duplicate = current.find(item.review.entry);
        if (duplicate) return reject(duplicate);
        if (!publicUrl(item.url) || item.review.entry.source?.url !== item.url) return reject('来源网址无效，请更新预览。');
        const result = saveEntry(keptEnglish({ ...item.review.entry, status: 'published', updated: '' }, item), {
          file: entriesFile, allowWrite: true, createOnly: true, backupDir,
        });
        if (!result.ok) return reject(result.errors.join('；'));
        // The shared entry is the authority for approval; the private snapshot supplies source/rank only.
        item.publishedId = result.entry.id;
        try { save(state); } catch { audit('crawler_source_snapshot_not_updated', result.entry.id); }
        audit('crawler_approve', result.entry.id);
        return { location: '/crawler' };
      }
      const input = {
        ...candidateDraft(candidate), id: String(form.slug || '').trim(), slug: String(form.slug || '').trim(),
        vault: form.vault, kind: form.kind, name_zh: '', title_zh: '',
        [entryTitleField(form.vault)]: form.title, summary_zh: form.summary_zh, tags: form.tags,
      };
      if (Object.hasOwn(form, 'name_en')) input.name_en = form.name_en;
      if (Object.hasOwn(form, 'image_urls')) input.image_urls = form.image_urls;
      else if (Object.hasOwn(form, 'image_url')) input.image_urls = String(form.image_url || '').trim() ? [String(form.image_url).trim()] : [];
      if (Object.hasOwn(form, 'body_md')) input.body_md = form.body_md;
      const result = validateEntry(input);
      const duplicate = result.ok ? current.find(result.entry) : '';
      const message = duplicate || result.errors.join('；');
      if (input.slug.length > 100 || String(form.tags || '').length > 160) {
        return { status: 400, html: candidatePage({ candidate, session, draft: result.entry, message: '网址短名或标签过长。' }) };
      }
      if (message) return { status: 400, html: candidatePage({ candidate, session, draft: result.entry, message }) };
      item.review = { entry: result.entry, rev: id() };
      save(state);
      return { location: `/crawler/candidate?id=${item.id}` };
    }
    return { status: 404, html: await overview(state, session, url.searchParams, '没有这个爬虫页面。') };
  }

  return async function crawler(request) {
    const isPost = request.method === 'POST';
    if (isPost && (running || crawlerLockBusy(stateFile))) {
      return { status: 409, html: await overview(load(), request.session, request.url.searchParams, '已有一轮在运行，请稍后重试。') };
    }
    if (!isPost) return dispatch(request);
    try {
      return await withCrawlerLock(stateFile, () => dispatch(request));
    } catch (error) {
      if (error?.code !== 'CRAWLER_BUSY') throw error;
      return { status: 409, html: await overview(load(), request.session, request.url.searchParams, '已有一轮在运行，请稍后重试。') };
    }
  };
}

function candidateDraft(item) {
  const source = item.source;
  const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 56).replace(/-$/, '');
  const ref = crypto.createHash('sha256').update(canonicalUrl(item.url)).digest('hex').slice(0, 10);
  const vault = source.adapter === 'github' && source.vault === 'demands' ? 'tools' : source.vault;
  const kind = vault === source.vault ? source.kind : 'tool';
  const tags = tagSuggestions(item.github?.topics);
  return {
    id: `${slug || 'feed'}-${ref}`, slug: `${slug || 'feed'}-${ref}`, vault, kind,
    status: 'draft', [entryTitleField(vault)]: item.title.slice(0, 80),
    name_en: item.github?.name || '',
    summary_zh: String(item.explanation?.summaryZh || '').slice(0, 500),
    body_md: String(item.explanation?.bodyZh || ''),
    tags, tag_source: tags.length ? 'auto' : 'manual',
    image_urls: storedProjectImages(item),
    source: { note: '原始来源', url: item.url }, origin: 'crawler',
  };
}

function githubKeys(entries, items) {
  const keys = new Set();
  for (const entry of entries) {
    const key = githubRepoKey(entry?.source?.url);
    if (key) keys.add(key);
  }
  for (const item of items) {
    const key = githubRepoKey(item?.url);
    if (key) keys.add(key);
  }
  return keys;
}

function originalItem(item) {
  return { name_zh: item.title, source: { url: item.url } };
}

function matchesReviewedCandidate(entry, item) {
  return entry.id === item.publishedId ||
    (entry.id === item.review?.entry.id && canonicalUrl(entry.source.url) === canonicalUrl(item.url));
}

function unifiedRows(items, entries, linkChecks = {}) {
  const receipts = new Map(items.filter((item) => item.publishedId).map((item) => [item.publishedId, item]));
  const snapshots = new Map(items.filter((item) => item.review).map((item) => [canonicalUrl(item.url), item]));
  const known = duplicateEntries(entries);
  const taken = new Set();
  const rows = entries.map((entry) => {
    const snapshot = receipts.get(entry.id) || snapshots.get(canonicalUrl(entry.source.url));
    const matched = snapshot && matchesReviewedCandidate(entry, snapshot) ? snapshot : null;
    if (matched) taken.add(matched.id);
    const url = isHttpUrl(entry.source.url) ? entry.source.url : '';
    const host = url ? new URL(url).hostname : '';
    const source = matched?.source || { id: host ? `host:${host}` : 'manual', name: host || '手工条目' };
    const repo = githubRepoKey(entry.source?.url);
    return {
      ...matched, title: displayTitle(entry), url, source,
      vault: entry.vault, status: entry.status, editHref: `/edit?id=${encodeURIComponent(entry.id)}`,
      linkCheck: repo ? linkChecks?.[repo] : null,
    };
  });
  for (const item of items) {
    if (taken.has(item.id) || known.find(originalItem(item))) continue;
    known.add(originalItem(item));
    rows.push({
      ...item, title: item.review ? displayTitle(item.review.entry) : item.title,
      vault: item.review?.entry.vault || item.source.vault, status: item.rejected ? 'rejected' : 'pending',
      editHref: `/crawler/candidate?id=${item.id}`,
    });
  }
  return rows;
}
