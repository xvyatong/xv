import { ADAPTERS, collectSource } from './feed-adapters.mjs';
import { FeedError } from './feed-fetch.mjs';
import {
  ACTIVITY_DAYS, BUILTIN_SOURCE_ID, MAX_SEARCH_PAGES, PENDING_TARGET, candidateId, classifyGitHubError,
  cleanGithub, dailySearchUrl, githubReadmeApi, githubRepoApi, githubRepoKey, githubSearchSource,
  interpretRepo, isBuiltinGithubSource, isEnglishPrimary, nextLinkCheck, plainExcerpt, projectImageUrls,
  readmeImageBase, readmeMarkdown,
} from './github-repo.mjs';
import { explainWithTencent } from './tencent-agent.mjs';
import { canonicalUrl } from '../../shared/entry-duplicates.mjs';

export function githubDailyAllows(url) {
  if (!url || url.protocol !== 'https:' || url.hostname !== 'api.github.com' || url.username || url.password || url.port) {
    return false;
  }
  if (/zipball|tarball|\/archive\/|\.git$/i.test(url.pathname)) return false;
  if (url.pathname === '/search/repositories') return ADAPTERS.github.allows(url);
  if (/^\/repos\/[\w.-]+\/[\w.-]+$/.test(url.pathname)) return !url.search && !url.hash;
  if (/^\/repos\/[\w.-]+\/[\w.-]+\/readme$/.test(url.pathname)) return !url.search && !url.hash;
  return false;
}

function blankState(state) {
  const next = state && typeof state === 'object' ? structuredClone(state) : {};
  next.sources = Array.isArray(next.sources) ? next.sources : [];
  next.batches = next.batches && typeof next.batches === 'object' ? next.batches : {};
  next.linkChecks = next.linkChecks && typeof next.linkChecks === 'object' ? next.linkChecks : {};
  return next;
}

export function openCandidates(state, entries) {
  const list = [];
  for (const source of state?.sources || []) {
    for (const item of state.batches?.[source.id]?.items || []) {
      if (!item || item.rejected || item.publishedId) continue;
      if (inLibrary(item.url, entries)) continue;
      list.push(item);
    }
  }
  return list;
}

function inLibrary(raw, entries) {
  const repo = githubRepoKey(raw);
  const url = canonicalUrl(raw);
  return (entries || []).some((entry) => {
    const entryRepo = githubRepoKey(entry?.source?.url);
    if (repo && entryRepo) return repo === entryRepo;
    return Boolean(url) && url === canonicalUrl(entry?.source?.url);
  });
}

function seenRepoKeys(state, entries) {
  const keys = new Set();
  for (const entry of entries || []) {
    const key = githubRepoKey(entry?.source?.url);
    if (key) keys.add(key);
  }
  for (const source of state.sources || []) {
    for (const item of state.batches?.[source.id]?.items || []) {
      const key = githubRepoKey(item?.url);
      if (key) keys.add(key);
    }
  }
  return keys;
}

function pausedError() {
  const error = new Error('已暂停');
  error.code = 'MODULE_PAUSED';
  return error;
}

function throwIfPaused(signal) {
  if (signal?.aborted) throw pausedError();
}

async function readJson(transport, url, signal) {
  throwIfPaused(signal);
  try {
    const { text } = await transport(url, { allows: githubDailyAllows, signal });
    throwIfPaused(signal);
    return JSON.parse(text);
  } catch (error) {
    if (signal?.aborted || error?.code === 'MODULE_PAUSED' || error?.code === 'ABORT_ERR') throw pausedError();
    throw error;
  }
}

export function readmeText(payload) {
  return plainExcerpt(readmeMarkdown(payload));
}

async function loadReadme(item, transport, signal) {
  const url = githubReadmeApi(item.url);
  if (!url) return { markdown: '', base: '' };
  try {
    const payload = await readJson(transport, url, signal);
    return { markdown: readmeMarkdown(payload), base: readmeImageBase(payload) };
  } catch (error) {
    if (error?.code === 'MODULE_PAUSED') throw error;
    return { markdown: '', base: '' };
  }
}

export async function describeCandidate(item, transport, explain, signal) {
  throwIfPaused(signal);
  const github = item.github || {};
  const readme = await loadReadme(item, transport, signal);
  if (!Array.isArray(item.images)) item.images = projectImageUrls(readme.markdown, readme.base);
  let basis = plainExcerpt(github.description || item.context || '');
  if (!basis) basis = plainExcerpt(readme.markdown);
  const primary = isEnglishPrimary(basis);
  item.english = { primary, original: basis };
  if (!primary) {
    item.explanation = { reason: 'skipped', summaryZh: '', bodyZh: '' };
    return 'skipped';
  }
  let result;
  try {
    result = await explain({
      name: github.fullName || github.name || item.title,
      url: item.url,
      homepage: github.homepage || '',
      description: github.description || '',
      topics: github.topics || [],
      language: github.language || '',
      original: basis,
    });
  } catch (error) {
    if (error?.code === 'MODULE_PAUSED' || signal?.aborted) throw pausedError();
    result = { ok: false, reason: 'failed' };
  }
  throwIfPaused(signal);
  if (result?.ok) {
    item.explanation = { summaryZh: result.summaryZh, bodyZh: result.bodyZh || '', reason: '' };
    return 'written';
  }
  item.explanation = { summaryZh: '', bodyZh: '', reason: result?.reason || 'failed' };
  return item.explanation.reason === 'unconfigured' ? 'unconfigured' : 'failed';
}

function needsExplanation(item) {
  if (item.explanation?.summaryZh) return false;
  if (item.english?.primary === false) return false;
  return true;
}

async function checkLinks(state, entries, transport, now, signal) {
  const report = { checked: 0, ok: 0, renamed: 0, archived: 0, missing: 0, softFail: 0, needsReview: 0 };
  const seen = new Set();
  for (const entry of entries || []) {
    throwIfPaused(signal);
    if (entry?.status !== 'published') continue;
    const key = githubRepoKey(entry.source?.url);
    const api = githubRepoApi(entry.source?.url);
    if (!key || !api || seen.has(key)) continue;
    seen.add(key);
    report.checked += 1;
    let outcome;
    try {
      outcome = interpretRepo(key, await readJson(transport, api, signal));
    } catch (error) {
      if (error?.code === 'MODULE_PAUSED') throw error;
      const status = classifyGitHubError(error);
      outcome = {
        status,
        message: status === 'missing' ? '仓库不存在。' : '这次没有连上 GitHub，不当成死链。',
      };
    }
    const next = nextLinkCheck(state.linkChecks[key], outcome, now);
    state.linkChecks[key] = next;
    if (next.status === 'ok') report.ok += 1;
    else if (next.status === 'renamed') report.renamed += 1;
    else if (next.status === 'archived') report.archived += 1;
    else if (next.status === 'missing') report.missing += 1;
    else report.softFail += 1;
    if (next.needsReview) report.needsReview += 1;
  }
  return report;
}

function clampInt(value, min, max, fallback) {
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function discoverFailure(error) {
  const message = error instanceof FeedError ? error.message : '';
  if (/HTTP 401/.test(message) || /未授权或禁止访问/.test(message)) {
    return 'GitHub 拒绝了这次搜索（未授权）。请在服务器环境变量里配置只读 GITHUB_TOKEN。待审保持原样。';
  }
  if (/限流|HTTP 429/.test(message)) {
    return 'GitHub 搜索被限流。请稍后重试，或配置只读 GITHUB_TOKEN 提高额度。待审保持原样。';
  }
  if (message.includes('待审')) return message;
  if (message) return `${message.replace(/。$/, '')}，待审保持原样。`;
  return '搜索失败，待审保持原样。';
}

function sourcesForDiscover(state, query) {
  const custom = state.sources.filter((source) => source?.adapter === 'github' && !isBuiltinGithubSource(source));
  if (custom.length) return { sources: custom, builtin: false };
  const builtin = githubSearchSource(query);
  const index = state.sources.findIndex((source) => source?.id === BUILTIN_SOURCE_ID);
  if (index >= 0) state.sources[index] = builtin;
  else state.sources.push(builtin);
  return { sources: [builtin], builtin: true };
}

async function fillPending(state, entries, transport, now, options = {}) {
  const target = clampInt(options.pendingTarget, 1, 30, PENDING_TARGET);
  const days = clampInt(options.activityDays, 7, 3650, ACTIVITY_DAYS);
  const signal = options.signal;
  const report = { added: 0, pending: openCandidates(state, entries).length, pages: 0, error: '', message: '' };
  if (report.pending >= target) {
    report.message = `待审已有约 ${target} 条，今天不添加。`;
    return report;
  }
  const { sources, builtin } = sourcesForDiscover(state, options.query);
  if (openCandidates(state, entries).length >= target) {
    report.pending = openCandidates(state, entries).length;
    report.message = `待审已有约 ${target} 条，今天不添加。`;
    return report;
  }
  const seen = seenRepoKeys(state, entries);
  const tracked = (raw, transportOptions = {}) => {
    throwIfPaused(signal);
    return transport(raw, { ...transportOptions, signal });
  };
  for (const source of sources) {
    throwIfPaused(signal);
    if (report.error || openCandidates(state, entries).length >= target) break;
    if (!state.batches[source.id] || typeof state.batches[source.id] !== 'object') state.batches[source.id] = { items: [] };
    const batch = state.batches[source.id];
    batch.items = Array.isArray(batch.items) ? batch.items : [];
    for (let page = 1; page <= MAX_SEARCH_PAGES && openCandidates(state, entries).length < target; page += 1) {
      throwIfPaused(signal);
      const url = dailySearchUrl(source.url, now, page, days);
      if (!url) {
        report.error = 'GitHub 来源网址无效，待审保持原样。';
        break;
      }
      let result;
      try {
        result = await collectSource({ ...source, url }, new Set(), tracked);
      } catch (error) {
        if (error?.code === 'MODULE_PAUSED' || error?.code === 'ABORT_ERR' || signal?.aborted) throw pausedError();
        report.error = discoverFailure(error);
        break;
      }
      report.pages += 1;
      const rows = [...result.candidates].sort((a, b) => (b.metric || 0) - (a.metric || 0));
      for (const row of rows) {
        if (openCandidates(state, entries).length >= target) break;
        if (row.github?.fork || row.github?.archived) continue;
        const repo = githubRepoKey(row.url);
        if (!repo || seen.has(repo)) continue;
        seen.add(repo);
        batch.items.push({
          id: candidateId(source.id, row.url),
          title: row.title,
          url: row.url,
          context: row.context,
          rank: null,
          metric: row.metric,
          github: row.github || cleanGithub({}),
          rejected: false,
        });
        report.added += 1;
      }
      state.batches[source.id] = batch;
      if (result.candidates.length + result.skipped < 10) break;
    }
  }
  report.pending = openCandidates(state, entries).length;
  if (!report.error && !report.message) {
    report.message = builtin
      ? `使用内置热门搜索，新增 ${report.added} 条待审。`
      : `新增 ${report.added} 条待审。`;
  }
  return report;
}

async function explainPending(state, entries, transport, explain, signal) {
  const report = { written: 0, skipped: 0, unconfigured: 0, failed: 0 };
  for (const source of state.sources) {
    if (source.adapter !== 'github') continue;
    for (const item of state.batches[source.id]?.items || []) {
      throwIfPaused(signal);
      if (!item || item.rejected || item.publishedId || inLibrary(item.url, entries)) continue;
      if (!needsExplanation(item)) {
        if (!Array.isArray(item.images)) {
          const readme = await loadReadme(item, transport, signal);
          item.images = projectImageUrls(readme.markdown, readme.base);
        }
        continue;
      }
      const outcome = await describeCandidate(item, transport, explain, signal);
      report[outcome] = (report[outcome] || 0) + 1;
    }
  }
  return report;
}

export function summarizeDaily(daily) {
  if (!daily || typeof daily !== 'object') return '';
  const link = daily.link || {};
  const discover = daily.discover || {};
  const explain = daily.explain || {};
  const detail = discover.error || discover.message || '';
  const written = Number(explain.written) || 0;
  const head = daily.stopped ? '已暂停。' : '';
  return `${head}检查 ${Number(link.checked) || 0} 条，新增待审 ${Number(discover.added) || 0} 条${written ? `，中文说明 ${written} 条` : ''}。${detail}`
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}

export async function runGithubDaily({
  state, entries, transport, explain = explainWithTencent, now = new Date(), signal,
  pendingTarget = PENDING_TARGET, activityDays = ACTIVITY_DAYS, query,
}) {
  const next = blankState(state);
  const at = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  next.daily = {
    at, stopped: false,
    link: { checked: 0, ok: 0, renamed: 0, archived: 0, missing: 0, softFail: 0, needsReview: 0 },
    discover: { added: 0, pending: openCandidates(next, entries).length, pages: 0, error: '', message: '' },
    explain: { written: 0, skipped: 0, unconfigured: 0, failed: 0 },
  };
  try {
    throwIfPaused(signal);
    next.daily.link = await checkLinks(next, entries, transport, now, signal);
    next.daily.discover = await fillPending(next, entries, transport, now, {
      pendingTarget, activityDays, query, signal,
    });
    next.daily.explain = await explainPending(next, entries, transport, explain, signal);
    return next;
  } catch (error) {
    if (error?.code !== 'MODULE_PAUSED') throw error;
    next.daily.stopped = true;
    next.daily.discover = {
      ...next.daily.discover,
      pending: openCandidates(next, entries).length,
      message: next.daily.discover?.message || '已暂停，这一轮停在这里。',
    };
    return next;
  }
}

export function keptEnglish(entry, candidate) {
  const original = candidate?.english?.primary ? plainExcerpt(candidate.english.original) : '';
  if (!original) return entry;
  if (String(entry.body_md || '').includes(original)) return entry;
  const body = `${entry.body_md || ''}${entry.body_md ? '\n\n' : ''}## 英文原文\n\n${original}`;
  return { ...entry, body_md: body.slice(0, 100_000) };
}
