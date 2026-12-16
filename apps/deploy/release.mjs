import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ALLOWED_BRANCH, ALLOWED_REMOTE } from './recipes.mjs';
import { assertChildRelease, assertReleaseName, assertSeparated, inside } from './guard.mjs';
import { runArgv, toolEnv } from './exec.mjs';

const UNIT = /^[a-zA-Z0-9][a-zA-Z0-9:@._-]{0,63}$/;
const SHA = /^[0-9a-f]{40}$/;

export function newReleaseName() {
  return `rel-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function assertTip(actual, expected) {
  const sha = String(actual || '').trim();
  if (!SHA.test(sha)) throw new Error('无法读取 Gitee 提交号。');
  if (expected && expected !== sha) throw new Error('指定的提交不是 Gitee master 的当前尖端。');
  return sha;
}

export async function fetchMaster({
  dest, remote, branch, expectSha, releasesDir, dataRoot, run = runArgv,
}) {
  assertChildRelease(releasesDir, dest, dataRoot);
  if (branch !== ALLOWED_BRANCH) throw new Error('只允许拉取 master。');
  if (remote !== ALLOWED_REMOTE) throw new Error('远程地址不在允许名单。');
  if (expectSha && !SHA.test(expectSha)) throw new Error('git_sha 必须是 40 位小写提交号。');
  if (fs.existsSync(dest)) throw new Error('发布目录已存在。');
  const env = toolEnv();
  await run('git', ['clone', '--branch', ALLOWED_BRANCH, '--single-branch', '--depth', '1', remote, dest], {
    env,
    timeoutMs: 180_000,
  });
  try {
    const result = await run('git', ['-C', dest, 'rev-parse', 'HEAD'], { env, timeoutMs: 30_000 });
    return assertTip(result.stdout, expectSha || '');
  } catch (error) {
    fs.rmSync(dest, { recursive: true, force: true });
    throw error;
  }
}

function skipCopied(source, dataRoot) {
  const base = path.basename(source);
  if (base === 'node_modules' || base === 'dist' || base === '.env' || base === 'admin.env' || base === 'deploy.env') {
    return true;
  }
  try {
    if (inside(dataRoot, fs.realpathSync(source))) return true;
  } catch {
    // A missing path is not copied as data.
  }
  return false;
}

export function copyReleaseTree(src, dest, { releasesDir, dataRoot }) {
  assertChildRelease(releasesDir, src, dataRoot);
  assertChildRelease(releasesDir, dest, dataRoot);
  assertSeparated(releasesDir, dataRoot);
  fs.cpSync(src, dest, {
    recursive: true,
    dereference: false,
    filter: (source) => !skipCopied(source, dataRoot),
  });
}

export function currentTarget(releasesDir) {
  const link = path.join(releasesDir, 'current');
  let rel;
  try {
    rel = fs.readlinkSync(link);
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
  if (path.isAbsolute(rel) || rel.includes('..') || rel.includes('/') || rel.includes('\\')) {
    throw new Error('current 链接无效。');
  }
  return assertReleaseName(rel);
}

export function swapCurrent(releasesDir, targetName, dataRoot) {
  const name = assertReleaseName(targetName);
  const target = path.join(releasesDir, name);
  assertChildRelease(releasesDir, target, dataRoot);
  const real = fs.realpathSync(target);
  if (!inside(fs.realpathSync(releasesDir), real)) throw new Error('拒绝把当前版本指到发布目录以外。');
  if (inside(dataRoot, real)) throw new Error('拒绝把当前版本指到生产数据。');
  const tmp = path.join(releasesDir, `.next-${crypto.randomBytes(6).toString('hex')}`);
  fs.symlinkSync(name, tmp);
  fs.renameSync(tmp, path.join(releasesDir, 'current'));
}

export function pruneReleases(releasesDir, dataRoot, keep = 3, alsoKeep = '') {
  assertSeparated(releasesDir, dataRoot);
  const current = (() => {
    try { return currentTarget(releasesDir); } catch { return ''; }
  })();
  const names = fs.readdirSync(releasesDir).filter((name) => /^rel-[a-z0-9-]+$/.test(name));
  const ranked = names
    .map((name) => ({ name, mtime: fs.statSync(path.join(releasesDir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  const keepNames = new Set(ranked.slice(0, keep).map((item) => item.name));
  if (current) keepNames.add(current);
  if (alsoKeep) keepNames.add(alsoKeep);
  for (const { name } of ranked) {
    if (keepNames.has(name)) continue;
    const dir = path.join(releasesDir, name);
    const real = fs.realpathSync(dir);
    if (!inside(fs.realpathSync(releasesDir), real) || inside(path.resolve(dataRoot), real)) {
      throw new Error('拒绝删除发布目录以外的路径。');
    }
    fs.rmSync(real, { recursive: true, force: true });
  }
}

export async function runNpm(cwd, args, { env, run = runArgv }) {
  const allowed = (args[0] === 'ci' && args.length === 1)
    || (args[0] === 'test' && args.length === 1)
    || (args[0] === 'run' && args[1] === 'build' && args.length === 2);
  if (!allowed) throw new Error('不允许的 npm 命令。');
  await run('npm', args, {
    cwd,
    env: toolEnv(env),
    timeoutMs: args[0] === 'ci' ? 600_000 : 300_000,
  });
}

export async function restartUnit(unit, { run = runArgv } = {}) {
  if (!UNIT.test(String(unit || ''))) throw new Error('服务名无效。');
  await run('systemctl', ['restart', unit], { env: toolEnv(), timeoutMs: 60_000 });
}
