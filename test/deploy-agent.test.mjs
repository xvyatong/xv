import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertFullClient } from '../apps/deploy/client-check.mjs';
import { loadDeployConfig } from '../apps/deploy/config.mjs';
import { runArgv } from '../apps/deploy/exec.mjs';
import { fetchMaster, runNpm } from '../apps/deploy/release.mjs';
import { loadRecipes } from '../apps/deploy/recipes.mjs';
import { runRecipe } from '../apps/deploy/runner.mjs';
import { createDeployServer, parseCommandBody } from '../apps/deploy/server.mjs';
import { signRequest } from '../apps/deploy/sign.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'deploy-test-secret-value';
const SHA = 'a'.repeat(40);

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-deploy-'));
}

function layout() {
  const root = tempDir();
  const releasesDir = path.join(root, 'releases');
  const dataRoot = path.join(root, 'data');
  const stateDir = path.join(releasesDir, '.agent');
  fs.mkdirSync(path.join(dataRoot, 'content'), { recursive: true });
  fs.mkdirSync(releasesDir, { recursive: true });
  fs.writeFileSync(path.join(dataRoot, 'content', 'entries.json'), 'KEEP');
  fs.writeFileSync(path.join(dataRoot, 'likes.json'), '{"counts":{}}');
  return { root, releasesDir, dataRoot, stateDir };
}

function configFor(dirs, overrides = {}) {
  return loadDeployConfig({
    DEPLOY_HMAC_SECRET: SECRET,
    DEPLOY_ALLOW_IPS: '127.0.0.1,::1',
    NLG_RELEASES_DIR: dirs.releasesDir,
    NLG_DATA_ROOT: dirs.dataRoot,
    NLG_DEPLOY_STATE_DIR: dirs.stateDir,
    NLG_ENTRIES_PATH: path.join(dirs.dataRoot, 'content', 'entries.json'),
    NLG_LIKES_PATH: path.join(dirs.dataRoot, 'likes.json'),
    PUBLIC_NLG_ADMIN_DEBUG: '0',
    ...overrides,
  }, { recipeFile: path.join(repoRoot, 'deploy', 'update.json') });
}

function writeClient(dir, { css = true } = {}) {
  fs.mkdirSync(path.join(dir, 'dist', 'client', '_astro'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'dist', 'server'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'client', 'index.html'), '<link rel="stylesheet" href="/_astro/app.css">');
  if (css) fs.writeFileSync(path.join(dir, 'dist', 'client', '_astro', 'app.css'), 'body{}');
  fs.writeFileSync(path.join(dir, 'dist', 'server', 'entry.mjs'), 'export {};\n');
}

function fakeOps({ failCss = false, onNpm } = {}) {
  const calls = [];
  return {
    calls,
    async fetchMaster({ dest, remote, expectSha }) {
      calls.push(['fetch', remote, expectSha || '']);
      if (remote !== 'https://gitee.com/xu-yatong/New-Living-Guide.git') throw new Error('远程地址不在允许名单。');
      writeClient(dest, { css: true });
      return expectSha || SHA;
    },
    async copyReleaseTree(src, dest) {
      calls.push(['copy']);
      fs.cpSync(src, dest, { recursive: true });
    },
    async npm(cwd, args, { env }) {
      calls.push(['npm', args.join(' '), env]);
      if (env && Object.keys(env).some((key) => /SECRET|PASSWORD|TOKEN/.test(key))) {
        throw new Error('密钥进了构建环境。');
      }
      onNpm?.(cwd, args, env);
      if (args[0] === 'run') writeClient(cwd, { css: true });
    },
    async restart(unit) {
      calls.push(['restart', unit]);
    },
    async request(url) {
      calls.push(['http', url]);
      if (String(url).includes('/_astro/')) {
        if (failCss) return { status: 404, headers: { 'content-type': 'text/plain' }, body: 'missing' };
        return { status: 200, headers: { 'content-type': 'text/css; charset=utf-8' }, body: 'body{}' };
      }
      if (String(url).includes('/api/likes')) return { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' };
      if (String(url).includes('/crawler')) return { status: 303, headers: { location: '/login' }, body: '' };
      return { status: 200, headers: { 'content-type': 'text/html' }, body: '<link rel="stylesheet" href="/_astro/app.css">' };
    },
  };
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function signed(port, { method = 'POST', pathname = '/deploy/jobs', body = { command: 'health' }, secret = SECRET, headers = {} } = {}) {
  const raw = method === 'GET' ? '' : JSON.stringify(body);
  const timestamp = headers['x-nlg-timestamp'] || String(Math.floor(Date.now() / 1000));
  const nonce = headers['x-nlg-nonce'] || crypto.randomBytes(16).toString('hex');
  const signature = headers['x-nlg-signature'] || `v1=${signRequest(secret, {
    timestamp, nonce, method, pathname, rawBody: Buffer.from(raw),
  })}`;
  return fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-nlg-timestamp': timestamp,
      'x-nlg-nonce': nonce,
      'x-nlg-signature': signature,
    },
    body: method === 'GET' ? undefined : raw,
  });
}

test('配方只允许四个命令，并且发布前必须校验整份客户端', () => {
  const recipe = loadRecipes(path.join(repoRoot, 'deploy', 'update.json'));
  assert.deepEqual(Object.keys(recipe.commands).sort(), ['health', 'rebuild-visitor', 'restart-admin', 'update-code']);
  const update = recipe.commands['update-code'];
  assert.ok(update.indexOf('verify-client') < update.indexOf('publish'));
  assert.ok(update.indexOf('publish') < update.indexOf('health'));
  assert.ok(update.includes('fetch'));
  assert.ok(update.includes('restart-visitor'));
  assert.ok(update.includes('restart-admin'));
  const file = path.join(tempDir(), 'bad.json');
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    remote: recipe.remote,
    branch: 'master',
    commands: { ...recipe.commands, 'update-code': ['fetch', 'publish'] },
  }));
  assert.throws(() => loadRecipes(file), /verify-client/);
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    remote: 'https://evil.example/repo.git',
    branch: 'master',
    commands: recipe.commands,
  }));
  assert.throws(() => loadRecipes(file), /远程地址/);
});

test('缺少 _astro CSS 时拒绝发布', () => {
  const dir = tempDir();
  writeClient(dir, { css: false });
  assert.throws(() => assertFullClient(path.join(dir, 'dist', 'client')), /缺少/);
});

test('请求不能带任意命令或额外字段', () => {
  assert.throws(() => parseCommandBody(Buffer.from(JSON.stringify({ command: 'bash' }))), /未知命令/);
  assert.throws(() => parseCommandBody(Buffer.from(JSON.stringify({ command: 'health', script: 'rm -rf /' }))), /不允许的字段/);
  assert.deepEqual(parseCommandBody(Buffer.from('{"command":"health"}')), { command: 'health', gitSha: '' });
});

test('拉取只接受固定的 Gitee master，提交号必须等于尖端', async () => {
  const dirs = layout();
  let called = false;
  await assert.rejects(() => fetchMaster({
    dest: path.join(dirs.releasesDir, 'rel-test'),
    remote: 'https://evil.example/repo.git',
    branch: 'master',
    releasesDir: dirs.releasesDir,
    dataRoot: dirs.dataRoot,
    run: () => { called = true; },
  }), /远程地址/);
  assert.equal(called, false);
  await assert.rejects(() => runNpm(dirs.releasesDir, ['run', 'deploy'], {
    env: {},
    run: () => { called = true; },
  }), /不允许的 npm/);
  assert.equal(called, false);
  await assert.rejects(() => runArgv('bash', ['-lc', 'echo hi']), /未登记的程序/);
});

test('发布目录不能放进生产数据目录', () => {
  const dirs = layout();
  assert.throws(() => configFor(dirs, { NLG_RELEASES_DIR: path.join(dirs.dataRoot, 'releases') }), /必须分开/);
});

test('update-code 校验整份客户端、重启两边，并且不改生产数据', async () => {
  const dirs = layout();
  const previous = 'rel-previous';
  fs.mkdirSync(path.join(dirs.releasesDir, previous));
  fs.writeFileSync(path.join(dirs.releasesDir, previous, 'release.json'), JSON.stringify({ sha: 'b'.repeat(40) }));
  fs.symlinkSync(previous, path.join(dirs.releasesDir, 'current'));
  const ops = fakeOps();
  const result = await runRecipe({
    command: 'update-code',
    gitSha: SHA,
    config: configFor(dirs),
    ops,
  });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.sha, SHA);
  assert.equal(fs.readlinkSync(path.join(dirs.releasesDir, 'current')).startsWith('rel-'), true);
  assert.notEqual(fs.readlinkSync(path.join(dirs.releasesDir, 'current')), previous);
  assert.equal(fs.readFileSync(path.join(dirs.dataRoot, 'content', 'entries.json'), 'utf8'), 'KEEP');
  const npmEnvs = ops.calls.filter((call) => call[0] === 'npm').map((call) => call[2]);
  assert.ok(npmEnvs.some((env) => env?.NLG_ENTRIES_PATH?.endsWith(`${path.sep}entries.json`) && env.PUBLIC_NLG_ADMIN_DEBUG === '0'));
  assert.ok(npmEnvs.every((env) => !('DEPLOY_HMAC_SECRET' in env)));
  assert.deepEqual(ops.calls.filter((call) => call[0] === 'restart').map((call) => call[1]), ['nlg-visitor', 'nlg-admin']);
  assert.ok(ops.calls.some((call) => call[0] === 'http' && String(call[1]).includes('/_astro/app.css')));
});

test('样式健康检查失败时切回上一版，不碰数据', async () => {
  const dirs = layout();
  const previous = 'rel-previous';
  fs.mkdirSync(path.join(dirs.releasesDir, previous));
  fs.writeFileSync(path.join(dirs.releasesDir, previous, 'marker'), 'old');
  fs.symlinkSync(previous, path.join(dirs.releasesDir, 'current'));
  const ops = fakeOps({ failCss: true });
  const result = await runRecipe({ command: 'update-code', config: configFor(dirs), ops });
  assert.equal(result.status, 'rolled-back');
  assert.match(result.error, /样式 HTTP 404/);
  assert.equal(fs.readlinkSync(path.join(dirs.releasesDir, 'current')), previous);
  assert.equal(fs.readFileSync(path.join(dirs.dataRoot, 'content', 'entries.json'), 'utf8'), 'KEEP');
  assert.ok(ops.calls.filter((call) => call[0] === 'restart').length >= 2);
});

test('不完整的客户端不会切换 current', async () => {
  const dirs = layout();
  const ops = fakeOps();
  ops.fetchMaster = async ({ dest }) => {
    writeClient(dest, { css: false });
    return SHA;
  };
  ops.npm = async () => {};
  const result = await runRecipe({ command: 'update-code', config: configFor(dirs), ops });
  assert.equal(result.status, 'failed');
  assert.equal(fs.existsSync(path.join(dirs.releasesDir, 'current')), false);
  assert.equal(fs.readFileSync(path.join(dirs.dataRoot, 'content', 'entries.json'), 'utf8'), 'KEEP');
});

test('签名命令接口拒绝无签名、重放、错误来源，并完成 health', async () => {
  const dirs = layout();
  const server = createDeployServer(configFor(dirs), fakeOps());
  const port = await listen(server);
  try {
    assert.equal((await signed(port, { headers: { 'x-nlg-signature': 'v1=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } })).status, 401);
    assert.equal((await signed(port, { headers: { 'x-nlg-timestamp': '1000000000' } })).status, 401);
    const nonce = crypto.randomBytes(16).toString('hex');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const first = await signed(port, { body: { command: 'health' }, headers: { 'x-nlg-nonce': nonce, 'x-nlg-timestamp': timestamp } });
    assert.equal(first.status, 202);
    const replay = await signed(port, { body: { command: 'health' }, headers: { 'x-nlg-nonce': nonce, 'x-nlg-timestamp': timestamp } });
    assert.equal(replay.status, 401);
    const blocked = createDeployServer(configFor(dirs, { DEPLOY_ALLOW_IPS: '203.0.113.10' }), fakeOps());
    const blockedPort = await listen(blocked);
    try {
      assert.equal((await signed(blockedPort, { body: { command: 'health' } })).status, 403);
    } finally {
      await close(blocked);
    }
    assert.equal((await signed(port, { body: { command: 'health', script: 'id' } })).status, 400);
    await server.whenIdle();
    const job = await first.json();
    const status = await signed(port, { method: 'GET', pathname: `/deploy/jobs/${job.id}` });
    assert.equal(status.status, 200);
    const body = await status.json();
    assert.equal(body.status, 'succeeded');
    assert.equal(body.command, 'health');
    assert.equal(JSON.stringify(body).includes(SECRET), false);
  } finally {
    await close(server);
  }
});
