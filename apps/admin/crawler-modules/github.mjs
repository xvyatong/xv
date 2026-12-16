import { FeedError, fetchFeed } from '../feed-fetch.mjs';
import { exportGithubTemplate, importGithubTemplate } from '../github-template.mjs';
import { githubRequestHeaders } from '../github-headers.mjs';
import { githubDailyAllows, runGithubDaily, summarizeDaily } from '../github-daily.mjs';
import { DEFAULT_GITHUB_QUERY, GITHUB_QUERY_PATTERN } from '../github-repo.mjs';
import { explainWithTencent } from '../tencent-agent.mjs';

export const manifest = {
  id: 'github',
  name: 'GitHub 采集',
  version: '1.1.0',
  summary: '勾选后点开始即可。没有自建来源时，用内置热门公开仓库搜索补待审。不克隆仓库。图片只用 README 热链，没有就空着。英文项目有腾讯云密钥才写简短中文说明。',
  capabilities: ['start', 'pause', 'schedule', 'settings'],
};

export const settingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    query: {
      type: 'string', maxLength: 80, default: DEFAULT_GITHUB_QUERY, pattern: GITHUB_QUERY_PATTERN,
      title: '默认搜索词',
      help: '没有自建来源时用它。会自动排除 fork 和已归档，并要求最近有更新。',
    },
    pendingTarget: {
      type: 'integer', minimum: 1, maximum: 30, default: 10,
      title: '待审大约几条',
      help: '还没处理的待审少于此数时，才补充新的候选。',
    },
    activityDays: {
      type: 'integer', minimum: 7, maximum: 3650, default: 180,
      title: '只看最近多少天有更新',
      help: '搜索会加上「最近这些天有推送」。',
    },
  },
};

export function exportTemplate(record) {
  return exportGithubTemplate(record);
}

export function importTemplate(text) {
  return importGithubTemplate(text, settingsSchema);
}

export function createRuntime(env = process.env) {
  const headers = githubRequestHeaders(env.GITHUB_TOKEN);
  return {
    transport(raw, options = {}) {
      let url;
      try { url = new URL(raw); } catch { throw new FeedError('每日任务只读取 GitHub 官方接口，不下载仓库。'); }
      if (!githubDailyAllows(url)) throw new FeedError('每日任务只读取 GitHub 官方接口，不下载仓库。');
      return fetchFeed(raw, { allows: githubDailyAllows, headers, signal: options.signal });
    },
    explain(input) {
      return explainWithTencent(input, { env });
    },
  };
}

export async function run(ctx) {
  const next = await runGithubDaily({
    state: ctx.state,
    entries: ctx.entries,
    transport: ctx.transport,
    explain: ctx.explain,
    now: ctx.now,
    signal: ctx.signal,
    pendingTarget: ctx.settings?.pendingTarget,
    activityDays: ctx.settings?.activityDays,
    query: ctx.settings?.query,
  });
  next.daily = { ...next.daily, summary: summarizeDaily(next.daily) };
  return next;
}
