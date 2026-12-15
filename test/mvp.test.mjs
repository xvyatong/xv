import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAdminServer } from '../apps/admin/server.mjs';
import { createLikesServer } from '../server/likes.mjs';
import { publishedEntries, readEntries } from '../shared/entries.mjs';
import { saveEntry, validateEntry, writeEntries } from '../shared/entries-write.mjs';
import { renderDetail, renderEmpty, templateIds } from '../templates/index.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-'));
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

const tool = {
  id: 'crossdesk',
  slug: 'crossdesk',
  vault: 'tools',
  status: 'published',
  kind: 'tool',
  name_zh: 'CrossDesk 远程桌面',
  name_en: 'CrossDesk',
  summary_zh: '远程操控另一台电脑。',
  tags: ['远程桌面', '开源'],
  body_md: '![标志](https://example.com/a.png)\n\n<script>alert(1)</script>\n\n见 [官网](https://example.com/docs)。',
  image_urls: ['https://example.com/a.png', 'javascript:alert(1)'],
  artifacts: [{ type: 'docs-only', status: 'ready', href: 'https://example.com/docs' }],
  updated: '2026-12-15',
  published_at: '2026-12-15',
};

test('六仓模板各自不同，两端调用同一函数', () => {
  assert.deepEqual(templateIds, ['tools', 'materials', 'ideas', 'experience', 'entertainment', 'demands']);
  const empties = templateIds.map((id) => renderEmpty(id));
  assert.equal(new Set(empties).size, 6);
  const html = renderDetail(tool, { peerIds: ['crossdesk'] });
  assert.match(html, /data-vault-template="tools"/);
  assert.match(html, /CrossDesk 远程桌面/);
  assert.match(html, /src="https:\/\/example\.com\/a\.png"/);
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /获取方式/);
  assert.match(renderEmpty('demands'), /不能在这里投稿/);
  assert.match(renderDetail({ ...tool, vault: 'entertainment', kind: 'game' }, {}), /不存视频/);
});

test('内容写入有门闩，赞不改内容 JSON', async () => {
  const dir = tempDir();
  const entriesPath = path.join(dir, 'entries.json');
  const likesPath = path.join(dir, 'likes.json');
  assert.throws(() => writeEntries([tool], { file: entriesPath }), /只读/);
  writeEntries([{ ...tool, heat: 9, image_urls: ['https://example.com/a.png'] }], {
    file: entriesPath,
    allowWrite: true,
  });
  const stored = JSON.parse(fs.readFileSync(entriesPath, 'utf8'));
  assert.equal(stored[0].heat, undefined);
  assert.deepEqual(publishedEntries(entriesPath).map((entry) => entry.id), ['crossdesk']);

  const rejected = validateEntry({
    ...tool,
    id: 'need-one',
    slug: 'need-one',
    vault: 'demands',
    kind: 'feature',
    title_zh: '想要一个开关',
    name_zh: '',
    origin: 'user',
    tags: ['需求', '开关'],
  });
  assert.equal(rejected.ok, false);

  const badImage = validateEntry({ ...tool, image_urls: ['javascript:alert(1)'] });
  assert.equal(badImage.ok, false);

  const before = fs.readFileSync(entriesPath, 'utf8');
  const server = createLikesServer({ file: likesPath, entriesFile: entriesPath });
  const port = await listen(server);
  try {
    const first = await fetch(`http://127.0.0.1:${port}/api/likes`);
    const seen = await first.json();
    assert.equal(seen.counts.crossdesk, 0);
    const voted = await fetch(`http://127.0.0.1:${port}/api/likes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'crossdesk' }),
    });
    const cookie = voted.headers.get('set-cookie') || '';
    const afterVote = await voted.json();
    assert.equal(afterVote.count, 1);
    const again = await fetch(`http://127.0.0.1:${port}/api/likes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookie.split(';')[0] },
      body: JSON.stringify({ id: 'crossdesk' }),
    });
    assert.equal((await again.json()).count, 1);
    const other = await fetch(`http://127.0.0.1:${port}/api/likes`);
    assert.equal((await other.json()).counts.crossdesk, 1);
    const missing = await fetch(`http://127.0.0.1:${port}/api/likes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'not-published' }),
    });
    assert.equal(missing.status, 404);
    assert.equal(fs.readFileSync(entriesPath, 'utf8'), before);
  } finally {
    await close(server);
  }
});

test('管理站登录后才能改 JSON，预览走同一模板', async () => {
  const dir = tempDir();
  const entriesPath = path.join(dir, 'entries.json');
  const auditPath = path.join(dir, 'audit.log');
  fs.writeFileSync(entriesPath, '[]\n');
  const password = 'test-password-1';
  const secret = crypto.randomBytes(24).toString('hex');
  const server = createAdminServer({
    password,
    secret,
    entriesFile: entriesPath,
    auditFile: auditPath,
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  try {
    const denied = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(denied.status, 303);
    const bad = await fetch(`${base}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password: 'nope-nope' }),
    });
    assert.equal(bad.status, 401);
    const good = await fetch(`${base}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }),
    });
    assert.equal(good.status, 303);
    const cookie = (good.headers.get('set-cookie') || '').split(';')[0];
    const edit = await fetch(`${base}/edit`, { headers: { cookie } });
    const html = await edit.text();
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1];
    assert.ok(csrf);
    const saved = await fetch(`${base}/save`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
      body: new URLSearchParams({
        csrf,
        slug: 'quiet-note',
        id: 'quiet-note',
        vault: 'ideas',
        kind: 'concept',
        status: 'draft',
        name_zh: '安静的笔记',
        summary_zh: '还没准备给访客看。',
        tags: '笔记,草稿',
        body_md: '只是草稿。',
      }),
    });
    assert.equal(saved.status, 303);
    const preview = await fetch(`${base}/preview?id=quiet-note`, { headers: { cookie } });
    const previewHtml = await preview.text();
    assert.match(previewHtml, /data-vault-template="ideas"/);
    assert.match(previewHtml, /安静的笔记/);
    assert.match(previewHtml, /访客站看不到这条/);
    const stored = readEntries(entriesPath);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].status, 'draft');
    assert.equal(publishedEntries(entriesPath).length, 0);
    const open = await fetch(`${base}/preview?id=quiet-note`, { redirect: 'manual' });
    assert.equal(open.status, 303);
  } finally {
    await close(server);
  }
});

test('备份可恢复；未确认、未配置或仓库内目标均拒绝写入', () => {
  const dir = tempDir();
  const entriesPath = path.join(dir, 'live', 'entries.json');
  const templatesPath = path.join(dir, 'live', 'templates');
  const likesPath = path.join(dir, 'live', 'likes.json');
  fs.mkdirSync(templatesPath, { recursive: true });
  fs.writeFileSync(entriesPath, '[{"id":"one"}]\n');
  fs.writeFileSync(path.join(templatesPath, 'marker.txt'), 'template-v1\n');
  fs.writeFileSync(likesPath, '{"counts":{"one":2}}\n');
  const snap = path.join(dir, 'snap');
  const env = {
    ...process.env,
    NLG_ENTRIES_PATH: entriesPath,
    NLG_TEMPLATES_DIR: templatesPath,
    NLG_LIKES_PATH: likesPath,
  };
  const backup = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'backup.mjs'), snap], { env, encoding: 'utf8' });
  assert.equal(backup.status, 0, backup.stderr);
  assert.equal(fs.existsSync(path.join(snap, 'entries.json')), true);
  assert.equal(fs.readFileSync(path.join(snap, 'templates', 'marker.txt'), 'utf8'), 'template-v1\n');
  assert.equal(fs.existsSync(path.join(snap, 'likes.json')), true);

  fs.writeFileSync(entriesPath, '[{"id":"changed"}]\n');
  fs.writeFileSync(path.join(templatesPath, 'marker.txt'), 'template-v2\n');
  const restoreWith = (overrides, ...flags) => spawnSync(process.execPath,
    [path.join(repoRoot, 'scripts', 'restore.mjs'), snap, ...flags],
    { env: { ...env, ...overrides }, encoding: 'utf8' });
  for (const [result, message] of [
    [restoreWith({}), /--confirm/],
    [restoreWith({ NLG_ENTRIES_PATH: '' }, '--confirm'), /NLG_ENTRIES_PATH/],
    [restoreWith({ NLG_ENTRIES_PATH: path.join(repoRoot, 'data', 'entries.json') }, '--confirm'), /仓库外/],
    [restoreWith({ NLG_LIKES_PATH: '' }, '--confirm'), /NLG_LIKES_PATH/],
  ]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
  }
  assert.equal(fs.readFileSync(entriesPath, 'utf8'), '[{"id":"changed"}]\n');
  const restore = restoreWith({ NODE_ENV: 'production' }, '--confirm', '--restore-templates');
  assert.equal(restore.status, 0, restore.stderr);
  assert.equal(fs.readFileSync(entriesPath, 'utf8'), '[{"id":"one"}]\n');
  assert.equal(fs.readFileSync(path.join(templatesPath, 'marker.txt'), 'utf8'), 'template-v1\n');
  assert.match(fs.readFileSync(likesPath, 'utf8'), /"one": 2|"one":2/);
});

test('访客点赞进程碰不到内容写入', () => {
  const likes = fs.readFileSync(path.join(repoRoot, 'server', 'likes.mjs'), 'utf8');
  assert.equal(likes.includes('entries-write'), false);
  assert.equal(likes.includes('writeEntries'), false);
  assert.equal(likes.includes('NLG_ALLOW_CONTENT_WRITE'), false);
  const publicPages = fs.readFileSync(path.join(repoRoot, 'src', 'pages', '[vault]', 'index.astro'), 'utf8');
  assert.equal(publicPages.includes('entries-write'), false);
  assert.throws(
    () =>
      saveEntry(
        { ...tool, id: 'nope', slug: 'nope', image_urls: ['https://example.com/a.png'] },
        { file: path.join(tempDir(), 'entries.json') },
      ),
    /只读/,
  );
});
