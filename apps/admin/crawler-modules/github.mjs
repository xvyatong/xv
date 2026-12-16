import { FeedError, fetchFeed } from '../feed-fetch.mjs';
import { githubRequestHeaders } from '../github-headers.mjs';
import { githubDailyAllows, runGithubDaily, summarizeDaily } from '../github-daily.mjs';
import { explainWithTencent } from '../tencent-agent.mjs';

export const manifest = {
  id: 'github',
  name: 'GitHub 采集',
  version: '1.0.0',
  summary: '检查已收录的 GitHub 链接，并补充待审。英文项目会写成中文说明。不克隆仓库，图片只用外链。',
  capabilities: ['start', 'pause', 'schedule', 'settings'],
};

export const settingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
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
  });
  next.daily = { ...next.daily, summary: summarizeDaily(next.daily) };
  return next;
}
