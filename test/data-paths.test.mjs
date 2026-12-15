import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { repoRoot } from '../shared/paths.mjs';

const seed = path.join(repoRoot, 'data', 'entries.json');
const cleanEnv = { ...process.env };
for (const key of ['NODE_ENV', ...Object.keys(cleanEnv).filter((key) => key.startsWith('NLG_'))]) {
  delete cleanEnv[key];
}

function run(args, env = {}) {
  return spawnSync(process.execPath, args, {
    cwd: repoRoot, encoding: 'utf8', env: { ...cleanEnv, ASTRO_TELEMETRY_DISABLED: '1', ...env },
  });
}

function refused(result, reason) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, reason);
}

test('开发默认读种子；生产后台要求外置内容、审计、候选、备份', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-prod-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = {
    NODE_ENV: 'production',
    NLG_ENTRIES_PATH: path.join(dir, 'entries.json'),
    NLG_AUDIT_PATH: path.join(dir, 'audit.log'),
    NLG_CRAWLER_PATH: path.join(dir, 'crawler.json'),
    NLG_BACKUPS_PATH: path.join(dir, 'backups'),
  };
  fs.copyFileSync(seed, env.NLG_ENTRIES_PATH);
  const admin = ['--input-type=module', '-e', `
    import {createAdminServer} from './apps/admin/server.mjs';
    createAdminServer({password:'fixture-only', secret:'fixture-only-long-secret'});
  `];
  assert.equal(run(admin).status, 0);
  refused(run(admin, { NODE_ENV: 'production' }), /NLG_ENTRIES_PATH/);
  refused(run(admin, { NLG_REQUIRE_EXTERNAL_DATA: '1' }), /NLG_ENTRIES_PATH/);
  refused(run(admin, { ...env, NLG_ENTRIES_PATH: 'data/entries.json' }), /NLG_ENTRIES_PATH.*绝对路径/);
  for (const [key, relative] of [
    ['NLG_ENTRIES_PATH', 'data/entries.json'], ['NLG_AUDIT_PATH', 'data/audit.log'],
    ['NLG_CRAWLER_PATH', '.admin-private/crawler.json'], ['NLG_BACKUPS_PATH', 'backups'],
  ]) {
    refused(run(admin, { ...env, [key]: '' }), new RegExp(key));
    refused(run(admin, { ...env, [key]: path.join(repoRoot, relative) }), new RegExp(key + '.*仓库外'));
  }
  const alias = path.join(dir, 'alias');
  fs.symlinkSync(path.dirname(seed), alias, 'dir');
  refused(run(admin, { ...env, NLG_CRAWLER_PATH: path.join(alias, 'missing', 'crawler.json') }), /NLG_CRAWLER_PATH.*仓库外/);
  refused(run(admin, { ...env, NLG_ENTRIES_PATH: path.join(dir, 'missing.json') }), /内容文件不存在/);
  const accepted = run(admin, env);
  assert.equal(accepted.status, 0, accepted.stderr);
});

test('Astro 生产构建拒绝缺省内容或仓库内点赞路径', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'entries.json');
  fs.copyFileSync(seed, file);
  const astro = ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', path.join(dir, 'dist')];
  refused(run(astro), /NLG_ENTRIES_PATH/);
  refused(run(astro, {
    NODE_ENV: 'production', NLG_ENTRIES_PATH: file, NLG_LIKES_PATH: path.join(repoRoot, 'data', 'likes.json'),
  }), /NLG_LIKES_PATH.*仓库外/);
});
