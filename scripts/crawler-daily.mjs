import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FeedError, fetchFeed } from '../apps/admin/feed-fetch.mjs';
import { githubRequestHeaders } from '../apps/admin/github-headers.mjs';
import { settingsSchema as githubSettingsSchema } from '../apps/admin/crawler-modules/github.mjs';
import { githubDailyAllows, runGithubDaily, summarizeDaily } from '../apps/admin/github-daily.mjs';
import { createScheduleStore } from '../apps/admin/module-schedule.mjs';
import { atomicWrite } from '../shared/atomic-write.mjs';
import { readEntries } from '../shared/entries.mjs';
import {
  assertDistinctDataFiles, assertEntriesExist, crawlerFile, entriesFile, requiresExternalData,
} from '../shared/paths.mjs';
import { acquireLock } from '../shared/run-lock.mjs';

export { acquireLock, githubRequestHeaders };

function loadState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return { sources: [], batches: {}, limits: {}, linkChecks: {} };
    throw new Error('无法读取私有爬虫数据。');
  }
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  atomicWrite(file, `${JSON.stringify(state, null, 2)}\n`);
}

export async function main() {
  const entriesPath = entriesFile();
  const statePath = crawlerFile();
  if (requiresExternalData()) {
    assertDistinctDataFiles([entriesPath, statePath]);
    assertEntriesExist(entriesPath);
  } else if (!fs.existsSync(entriesPath)) {
    throw new Error('内容文件不存在。');
  }
  const lockPath = `${statePath}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  if (!acquireLock(lockPath)) {
    console.error('已有一轮每日任务在运行。');
    return 2;
  }
  try {
    const entries = readEntries(entriesPath);
    const headers = githubRequestHeaders(process.env.GITHUB_TOKEN);
    const transport = (raw) => {
      let url;
      try { url = new URL(raw); } catch { throw new FeedError('每日任务只读取 GitHub 官方接口，不下载仓库。'); }
      if (!githubDailyAllows(url)) throw new FeedError('每日任务只读取 GitHub 官方接口，不下载仓库。');
      return fetchFeed(raw, { allows: githubDailyAllows, headers });
    };
    const store = createScheduleStore(statePath);
    const saved = await store.ensure([{ manifest: { id: 'github' }, settingsSchema: githubSettingsSchema }]);
    const settings = saved.github?.settings || {};
    const next = await runGithubDaily({
      state: loadState(statePath), entries, transport,
      pendingTarget: settings.pendingTarget,
      activityDays: settings.activityDays,
      query: settings.query,
    });
    saveState(statePath, next);
    try {
      await store.update('github', {
        lastRun: {
          at: next.daily?.at || Date.now(),
          ok: !next.daily?.discover?.error,
          stopped: next.daily?.stopped === true,
          message: summarizeDaily(next.daily),
        },
      }, githubSettingsSchema);
    } catch (error) {
      console.error(error?.message || '没能记下这一轮的状态。');
    }
    const { link, discover } = next.daily;
    console.log(`检查 ${link.checked} 条，新增待审 ${discover.added} 条，待审共 ${discover.pending} 条。${discover.error || discover.message || ''}`);
    return 0;
  } finally {
    fs.rmSync(lockPath, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => {
    process.exit(code);
  }, (error) => {
    console.error(error?.message || '每日任务没有完成。');
    process.exit(1);
  });
}
