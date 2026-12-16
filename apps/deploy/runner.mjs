import fs from 'node:fs';
import path from 'node:path';
import { assertReleaseBuild } from './client-check.mjs';
import { checkAdminHealth, checkVisitorHealth, httpRequest } from './health.mjs';
import {
  copyReleaseTree, currentTarget, fetchMaster, newReleaseName, pruneReleases, restartUnit, runNpm, swapCurrent,
} from './release.mjs';

function buildEnv(config) {
  const env = {
    NODE_ENV: 'production',
    NLG_ENTRIES_PATH: config.entriesPath,
    NLG_LIKES_PATH: config.likesPath,
    PUBLIC_NLG_ADMIN_DEBUG: config.publicDebug,
  };
  if (config.publicDebug === '1') env.PUBLIC_NLG_ADMIN_URL = config.publicAdminUrl;
  return env;
}

function writeMeta(dir, fields) {
  fs.writeFileSync(path.join(dir, 'release.json'), `${JSON.stringify(fields)}\n`, { mode: 0o644 });
}

async function rollback(ctx, config, ops) {
  if (!ctx.previous) throw new Error('没有上一版可回退。');
  swapCurrent(config.releasesDir, ctx.previous, config.dataRoot);
  if (ctx.restarted.has('visitor')) await ops.restart(config.visitorUnit);
  if (ctx.restarted.has('admin')) await ops.restart(config.adminUnit);
}

export function createDefaultOps() {
  return { fetchMaster, copyReleaseTree, npm: runNpm, restart: restartUnit, request: httpRequest };
}

export async function runRecipe({ command, gitSha = '', config, ops, onStep }) {
  const steps = config.recipe.commands[command];
  if (!steps) throw new Error('未知命令。');
  const ctx = {
    command,
    requestedSha: gitSha,
    sha: '',
    releaseDir: '',
    releaseName: '',
    previous: '',
    published: false,
    restarted: new Set(),
  };
  const actions = {
    async fetch() {
      const name = newReleaseName();
      const dest = path.join(config.releasesDir, name);
      ctx.sha = await ops.fetchMaster({
        dest,
        remote: config.recipe.remote,
        branch: config.recipe.branch,
        expectSha: ctx.requestedSha,
        releasesDir: config.releasesDir,
        dataRoot: config.dataRoot,
      });
      ctx.releaseName = name;
      ctx.releaseDir = dest;
      writeMeta(dest, { sha: ctx.sha, command, created: new Date().toISOString() });
    },
    async 'copy-current'() {
      const current = currentTarget(config.releasesDir);
      if (!current) throw new Error('还没有已发布的版本，不能只重建访客站。');
      const src = path.join(config.releasesDir, current);
      const metaPath = path.join(src, 'release.json');
      if (!fs.existsSync(metaPath)) throw new Error('当前版本没有提交号记录。');
      const previous = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (!/^[0-9a-f]{40}$/.test(previous.sha || '')) throw new Error('当前版本的提交号无效。');
      const name = newReleaseName();
      const dest = path.join(config.releasesDir, name);
      await ops.copyReleaseTree(src, dest, { releasesDir: config.releasesDir, dataRoot: config.dataRoot });
      ctx.sha = previous.sha;
      ctx.releaseName = name;
      ctx.releaseDir = dest;
      writeMeta(dest, { sha: ctx.sha, command, created: new Date().toISOString() });
    },
    async 'npm-ci'() {
      await ops.npm(ctx.releaseDir, ['ci'], { env: {} });
    },
    async test() {
      await ops.npm(ctx.releaseDir, ['test'], { env: { NODE_ENV: 'test' } });
    },
    async 'build-visitor'() {
      await ops.npm(ctx.releaseDir, ['run', 'build'], { env: buildEnv(config) });
    },
    async 'verify-client'() {
      assertReleaseBuild(ctx.releaseDir);
    },
    async publish() {
      ctx.previous = currentTarget(config.releasesDir);
      swapCurrent(config.releasesDir, ctx.releaseName, config.dataRoot);
      ctx.published = true;
    },
    async 'restart-visitor'() {
      await ops.restart(config.visitorUnit);
      ctx.restarted.add('visitor');
    },
    async 'restart-admin'() {
      await ops.restart(config.adminUnit);
      ctx.restarted.add('admin');
    },
    async health() {
      await checkVisitorHealth(config.visitorHealthUrl, ops.request);
      await checkAdminHealth(config.adminHealthUrl, ops.request);
    },
    async 'health-visitor'() {
      await checkVisitorHealth(config.visitorHealthUrl, ops.request);
    },
    async 'health-admin'() {
      await checkAdminHealth(config.adminHealthUrl, ops.request);
    },
  };

  try {
    for (const step of steps) {
      const action = actions[step];
      if (!action) throw new Error('配方含有未实现的步骤。');
      await onStep?.(step);
      await action();
    }
    if (ctx.published) pruneReleases(config.releasesDir, config.dataRoot, 3, ctx.previous);
    return { status: 'succeeded', sha: ctx.sha, error: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : '部署失败。';
    if (!ctx.published) return { status: 'failed', sha: ctx.sha, error: message };
    try {
      await rollback(ctx, config, ops);
      return { status: 'rolled-back', sha: ctx.sha, error: message };
    } catch (rollbackError) {
      const why = rollbackError instanceof Error ? rollbackError.message : '回退失败。';
      return { status: 'failed', sha: ctx.sha, error: `${message} 回退也失败：${why}` };
    }
  }
}
