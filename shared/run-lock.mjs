import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const local = new AsyncLocalStorage();
const queues = new Map();

export function lockFile(stateFile) {
  return `${stateFile}.lock`;
}

// Same-process re-entry is the caller that already holds the lock. A second process,
// or another request, still sees the lock file and waits or gets "already running".
export function crawlerLockBusy(stateFile) {
  const lockPath = lockFile(stateFile);
  if (local.getStore()?.has(lockPath)) return false;
  try {
    fs.statSync(lockPath);
    return true;
  } catch {
    return false;
  }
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

export function withCrawlerLock(stateFile, fn) {
  const lockPath = lockFile(stateFile);
  if (local.getStore()?.has(lockPath)) return Promise.resolve().then(fn);

  const prev = queues.get(lockPath) || Promise.resolve();
  const job = prev.then(async () => {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
    if (!acquireLock(lockPath)) {
      const error = new Error('已有一轮在运行。');
      error.code = 'CRAWLER_BUSY';
      throw error;
    }
    try {
      return await local.run(new Set([lockPath]), fn);
    } finally {
      fs.rmSync(lockPath, { force: true });
    }
  });
  queues.set(lockPath, job.then(() => {}, () => {}));
  return job;
}
