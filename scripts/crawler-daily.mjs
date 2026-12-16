import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FeedError, fetchFeed } from '../apps/admin/feed-fetch.mjs';
import { githubDailyAllows, runGithubDaily } from '../apps/admin/github-daily.mjs';
import { atomicWrite } from '../shared/atomic-write.mjs';
import { readEntries } from '../shared/entries.mjs';
import {
  assertDistinctDataFiles, assertEntriesExist, crawlerFile, entriesFile, requiresExternalData,
} from '../shared/paths.mjs';

export function githubRequestHeaders(token) {
  const headers = { accept: 'application/vnd.github+json' };
  const value = String(token || '').trim();
  if (!value) return headers;
  if (/^[A-Za-z0-9._-]{8,255}$/.test(value)) {
    headers.authorization = `Bearer ${value}`;
    return headers;
  }
  console.error('GITHUB_TOKEN 格式不对，已忽略。');
  return headers;
}

export function acquireLock(lockPath) {
  const tryOnce = () => {
    const fd = fs.openSync(lockPath, 'wx', 0o600);
    fs.writeFileSync(fd, `${process.pid}\n`);
    fs.closeSync(fd);
  };
  try {
    tryOnce();
    return true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let stale = false;
    try { stale = Date.now() - fs.statSync(lockPath).mtimeMs > 2 * 60 * 60 * 1000; } catch { stale = false; }
    if (!stale) return false;
    fs.rmSync(lockPath, { force: true });
    tryOnce();
    return true;
  }
}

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
    const next = await runGithubDaily({ state: loadState(statePath), entries, transport });
    saveState(statePath, next);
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
