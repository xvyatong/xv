import { ADAPTERS, collectSource } from './feed-adapters.mjs';
import { FeedError } from './feed-fetch.mjs';
import {
  MAX_SEARCH_PAGES, PENDING_TARGET, candidateId, classifyGitHubError, cleanGithub, dailySearchUrl,
  githubReadmeApi, githubRepoApi, githubRepoKey, interpretRepo, isEnglishPrimary, nextLinkCheck,
  plainExcerpt,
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

async function readJson(transport, url) {
  const { text } = await transport(url, { allows: githubDailyAllows });
  return JSON.parse(text);
}

export function readmeText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (payload.encoding === 'base64' && typeof payload.content === 'string') {
    try {
      return plainExcerpt(Buffer.from(payload.content.replace(/\s/g, ''), 'base64').toString('utf8'));
    } catch {
      return '';
    }
  }
  if (typeof payload.content === 'string') return plainExcerpt(payload.content);
  return '';
}

async function loadReadme(item, transport) {
  const url = githubReadmeApi(item.url);
  if (!url) return '';
  try {
    return readmeText(await readJson(transport, url));
  } catch {
    return '';
  }
}

export async function describeCandidate(item, transport, explain) {
  const github = item.github || {};
  let basis = plainExcerpt(github.description || item.context || '');
  if (!basis) basis = await loadReadme(item, transport);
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
      description: github.description || '',
      topics: github.topics || [],
      language: github.language || '',
      original: basis,
    });
  } catch {
    result = { ok: false, reason: 'failed' };
  }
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

async function checkLinks(state, entries, transport, now) {
  const report = { checked: 0, ok: 0, renamed: 0, archived: 0, missing: 0, softFail: 0, needsReview: 0 };
  const seen = new Set();
  for (const entry of entries || []) {
    if (entry?.status !== 'published') continue;
    const key = githubRepoKey(entry.source?.url);
    const api = githubRepoApi(entry.source?.url);
    if (!key || !api || seen.has(key)) continue;
    seen.add(key);
    report.checked += 1;
    let outcome;
    try {
      outcome = interpretRepo(key, await readJson(transport, api));
    } catch (error) {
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

async function fillPending(state, entries, transport, now) {
  const report = { added: 0, pending: openCandidates(state, entries).length, pages: 0, error: '', message: '' };
  const sources = state.sources.filter((source) => source.adapter === 'github');
  if (!sources.length) {
    report.message = '还没有 GitHub 来源。在爬虫工作台保存一条公开仓库搜索后，每日任务才会补候选。';
    return report;
  }
  if (report.pending >= PENDING_TARGET) {
    report.message = '待审已有约 10 条，今天不添加。';
    return report;
  }
  const seen = seenRepoKeys(state, entries);
  for (const source of sources) {
    if (report.error || openCandidates(state, entries).length >= PENDING_TARGET) break;
    if (!state.batches[source.id] || typeof state.batches[source.id] !== 'object') state.batches[source.id] = { items: [] };
    const batch = state.batches[source.id];
    batch.items = Array.isArray(batch.items) ? batch.items : [];
    for (let page = 1; page <= MAX_SEARCH_PAGES && openCandidates(state, entries).length < PENDING_TARGET; page += 1) {
      const url = dailySearchUrl(source.url, now, page);
      if (!url) {
        report.error = 'GitHub 来源网址无效，待审保持原样。';
        break;
      }
      let result;
      try {
        result = await collectSource({ ...source, url }, new Set(), transport);
      } catch (error) {
        report.error = error instanceof FeedError ? error.message : '搜索失败，待审保持原样。';
        break;
      }
      report.pages += 1;
      const rows = [...result.candidates].sort((a, b) => (b.metric || 0) - (a.metric || 0));
      for (const row of rows) {
        if (openCandidates(state, entries).length >= PENDING_TARGET) break;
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
  if (!report.error && !report.message) report.message = `新增 ${report.added} 条待审。`;
  return report;
}

async function explainPending(state, entries, transport, explain) {
  const report = { written: 0, skipped: 0, unconfigured: 0, failed: 0 };
  for (const source of state.sources) {
    if (source.adapter !== 'github') continue;
    for (const item of state.batches[source.id]?.items || []) {
      if (!item || item.rejected || item.publishedId || inLibrary(item.url, entries)) continue;
      if (!needsExplanation(item)) continue;
      const outcome = await describeCandidate(item, transport, explain);
      report[outcome] = (report[outcome] || 0) + 1;
    }
  }
  return report;
}

export async function runGithubDaily({ state, entries, transport, explain = explainWithTencent, now = new Date() }) {
  const next = blankState(state);
  const link = await checkLinks(next, entries, transport, now);
  const discover = await fillPending(next, entries, transport, now);
  const explained = await explainPending(next, entries, transport, explain);
  next.daily = { at: now instanceof Date ? now.getTime() : Number(now) || Date.now(), link, discover, explain: explained };
  return next;
}

export function keptEnglish(entry, candidate) {
  const original = candidate?.english?.primary ? plainExcerpt(candidate.english.original) : '';
  if (!original) return entry;
  if (String(entry.body_md || '').includes(original)) return entry;
  const body = `${entry.body_md || ''}${entry.body_md ? '\n\n' : ''}## 英文原文\n\n${original}`;
  return { ...entry, body_md: body.slice(0, 100_000) };
}
