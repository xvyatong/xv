import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ADAPTERS, collectSource, configuredFeedHosts, validateSource } from '../apps/admin/feed-adapters.mjs';
import { fetchFeed, isPublicAddress } from '../apps/admin/feed-fetch.mjs';
import { createAdminServer } from '../apps/admin/server.mjs';
import { applyCrawlerExport, canonicalUrl } from '../shared/crawler-import.mjs';
import { mockedFeed } from './fixtures/crawler-feeds.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = 'feeds.example.org';
const hosts = configuredFeedHosts(host);
const source = (adapter, overrides = {}) => ({
  name: `${adapter} 测试`,
  adapter,
  url: ADAPTERS[adapter].example || `https://${host}/${adapter === 'rss' ? 'rss.xml' : 'list.json'}`,
  vault: ADAPTERS[adapter].vault,
  kind: ADAPTERS[adapter].kind,
  popularity: ADAPTERS[adapter].popularity[0][0],
  ...overrides,
});

test('公开适配器使用真实数值/榜单，不把缺失值或频道时间顺序当成热度', async () => {
  const expected = {
    github: [[null, 1842], [null, 437], [null, 180]],
    itch: [[1, null], [2, null]],
    youtube: [[null, 8400], [null, null]],
    apple: [[1, null]],
    rss: [[null, null]],
    json: [[null, 51]],
  };
  for (const [adapter, metrics] of Object.entries(expected)) {
    const config = source(adapter, adapter === 'json' ? { popularity: 'field', metricPath: 'stats.views' } : {});
    const result = await collectSource(validateSource(config, hosts), hosts, mockedFeed);
    assert.deepEqual(result.candidates.map((item) => [item.rank, item.metric]), metrics);
    assert.equal(result.skipped, adapter === 'github' ? 1 : 0);
  }
  assert.throws(() => validateSource(source('youtube', { popularity: 'rank' }), hosts), /不支持这种热度/);
  assert.throws(() => validateSource(source('rss'), new Set()), /允许清单/);
  await assert.rejects(() => collectSource(source('rss'), hosts, async () => ({
    text: '<!DOCTYPE rss><rss><channel/></rss>', url: new URL(source('rss').url),
  })), /不支持包含 DTD/);
  await assert.rejects(() => collectSource(source('github'), hosts, async () => ({
    text: '{"message":"unexpected"}', url: new URL(source('github').url),
  })), /缺少预期的列表/);
});

function response(statusCode, headers, body = []) {
  return Object.assign(Readable.from(body), { statusCode, headers });
}

test('抓取仅连接核验过的公网 DNS；拒绝跨主机跳转、私网、非订阅、过大响应', async () => {
  const target = `https://${host}/feed`;
  const dns = async () => [{ address: '93.184.215.14', family: 4 }];
  const allows = (url) => url.hostname === host;
  for (const address of ['127.0.0.1', '10.20.30.40', '100.64.0.1', '192.0.2.1', '198.18.0.1',
    '169.254.1.1', '::1', 'fc00::1', '::ffff:8.8.8.8', '2001:db8::1', '3fff::1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('2001:4860:4860::8888'), true);
  let visits = 0;
  const good = await fetchFeed(target, { allows, resolve: dns, connect: async (url, address) => {
    visits++;
    assert.equal(address.address, '93.184.215.14');
    return url.pathname === '/feed' ? response(302, { location: '/new-feed' }) :
      response(200, { 'content-type': 'application/json' }, [Buffer.from('[]')]);
  } });
  assert.equal(good.text, '[]');
  assert.equal(visits, 2);
  const mustNotConnect = () => { assert.fail('须在建立连接前拒绝'); };
  await assert.rejects(() => fetchFeed(target, {
    allows, resolve: async () => [...await dns(), { address: '10.0.0.2', family: 4 }], connect: mustNotConnect,
  }), /DNS 没有安全/);
  await assert.rejects(() => fetchFeed('https://localhost/feed', {
    allows: () => true, resolve: mustNotConnect, connect: mustNotConnect,
  }), /允许范围/);
  await assert.rejects(() => fetchFeed(target, {
    allows: () => true, resolve: dns, connect: async () => response(302, { location: 'https://other.example.org/' }),
  }), /跳转不在允许/);
  await assert.rejects(() => fetchFeed(target, {
    allows, resolve: dns, connect: async () => response(200, { 'content-type': 'text/html' }),
  }), /不会抓取网页/);
  await assert.rejects(() => fetchFeed(target, { allows, resolve: dns, connect: async () =>
    response(200, { 'content-type': 'application/json' }, [Buffer.alloc(1_500_001)]) }), /响应太大/);
  await assert.rejects(() => fetchFeed(target, { allows, resolve: dns, connect: async () =>
    response(429, { 'retry-after': '120' }) }), (error) => /限流/.test(error.message) && error.retryAt > Date.now());
});

test('审阅并导入暂存工作区；保留旧条目、赞和草稿；构建仅公开选中的条目', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-crawl-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const file = path.join(dir, 'entries.json');
  const crawlerFile = path.join(dir, 'private', 'crawler.json');
  const likes = path.join(dir, 'likes.json');
  const legacy = { id: 'existing', slug: 'existing', vault: 'tools', status: 'published', kind: 'tool',
    name_zh: '原来工具', summary_zh: '已发布工具。', tags: ['工具', '演示'],
    source: { url: 'https://github.com/kunkundi/crossdesk' }, retained_legacy_field: true };
  const draft = { ...legacy, id: 'hidden-draft', slug: 'hidden-draft', status: 'draft', name_zh: '私有草稿', source: {} };
  const content = `${JSON.stringify([legacy, draft], null, 2)}\n`;
  fs.writeFileSync(file, content);
  fs.writeFileSync(likes, '{"counts":{"existing":18}}');
  let requests = 0;
  const password = 'offline-test-password';
  const admin = createAdminServer({ password, secret: 'offline-only-secret-long', entriesFile: file,
    crawlerFile, crawlerAllowedHosts: host, auditFile: path.join(dir, 'audit.log'),
    crawlerTransport: (...args) => { requests++; return mockedFeed(...args); } });
  await new Promise((resolve) => admin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => admin.close(resolve)));
  const base = `http://127.0.0.1:${admin.address().port}`;
  let cookie;
  const get = (url) => fetch(`${base}${url}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const submit = (url, fields) => fetch(`${base}${url}`, { method: 'POST', redirect: 'manual',
    headers: cookie ? { cookie } : {}, body: new URLSearchParams(fields) });
  for (const route of ['/crawler', '/crawler/sources', '/crawler/candidate?id=nope']) {
    assert.equal((await get(route)).headers.get('location'), '/login');
  }
  for (const route of ['/crawler/run', '/crawler/sources', '/crawler/candidate', '/crawler/export']) {
    assert.equal((await submit(route, { csrf: 'absent' })).headers.get('location'), '/login');
  }
  const auth = await submit('/login', { password });
  cookie = auth.headers.get('set-cookie').split(';')[0];
  const landing = await (await get('/crawler')).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(landing)[1];
  assert.equal((await submit('/crawler/sources', { ...source('github'), csrf: 'wrong' })).status, 403);
  for (const config of [source('github'), source('itch'), source('youtube'), source('apple'), source('rss'),
    source('rss', { name: '限流测试', url: `https://${host}/limited.xml` })]) {
    assert.equal((await submit('/crawler/sources', { ...config, csrf })).status, 303);
  }
  assert.equal((await submit('/crawler/run', { id: 'all', csrf })).status, 303);
  assert.equal(requests, 6);
  assert.equal((await submit('/crawler/run', { id: 'all', csrf })).status, 303);
  assert.equal(requests, 6, '不得在冷却期内重复请求');
  assert.equal(fs.statSync(crawlerFile).mode & 0o777, 0o600);
  const review = await (await get('/crawler')).text();
  assert.match(review, /无热度数据/);
  assert.match(review, /1,842 星标/);
  assert.match(review, /上游限流/);
  assert.match(review, /重复网址：原来工具/);
  assert.match(review, /&lt;em&gt;来源标题&lt;\/em&gt;/);
  assert.doesNotMatch(review, /<em>来源标题<\/em>/);
  const narrowed = await (await get('/crawler?vault=entertainment&q=月球')).text();
  assert.match(narrowed, /月球邮差/);
  assert.doesNotMatch(narrowed, /focus-desk/);
  const state = JSON.parse(fs.readFileSync(crawlerFile, 'utf8'));
  const saved = state.batches[state.sources.find(({ adapter }) => adapter === 'github').id].items[0];
  const moon = state.batches[state.sources.find(({ adapter }) => adapter === 'itch').id].items[0];
  assert.equal((await submit('/crawler/export', { csrf, selection: saved.id })).status, 400);
  const form = (candidate, edits) => ({
    csrf, id: candidate.id, slug: 'offline-feature', title: '专注桌面计时器',
    summary_zh: '用一个小钟专注十分钟。', tags: '计时,专注', vault: 'tools', kind: 'tool', ...edits,
  });
  assert.equal((await submit('/crawler/candidate', form(saved, { kind: 'music' }))).status, 400);
  assert.equal((await submit('/crawler/candidate', form(saved, { tags: '一个标签' }))).status, 400);
  for (const [candidate, edits] of [[saved, {}], [moon, {
    vault: 'demands', kind: 'feature', slug: 'offline-moon', title: '想找一款月球小游戏', tags: '需求,游戏',
  }]]) {
    const updated = await submit('/crawler/candidate', form(candidate, edits));
    assert.equal(updated.status, 303);
    const preview = await (await get(updated.headers.get('location'))).text();
    assert.match(preview, new RegExp(`data-vault-template="${edits.vault || 'tools'}"`));
    const rev = /name="rev" value="([^"]+)"/.exec(preview)[1];
    assert.equal((await submit('/crawler/candidate', { csrf, id: candidate.id, rev: 'old', action: 'approve' })).status, 400);
    assert.equal((await submit('/crawler/candidate', { csrf, id: candidate.id, rev, action: 'approve' })).status, 303);
  }
  const exportResult = await submit('/crawler/export', [
    ['csrf', csrf], ['selection', saved.id], ['selection', moon.id],
  ]);
  assert.match(exportResult.headers.get('content-disposition'), /attachment/);
  const payload = await exportResult.json();
  assert.deepEqual(payload.entries.map(({ id }) => id), ['offline-feature', 'offline-moon']);
  assert.equal(fs.readFileSync(file, 'utf8'), content, '管理站导出不能写内容或赞');
  const staged = applyCrawlerExport(file, payload, path.join(dir, 'backups'));
  assert.equal(fs.readFileSync(staged.backup, 'utf8'), content);
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(stored.slice(0, 2), [legacy, draft]);
  assert.equal(stored[3].origin, 'crawler');
  assert.equal(stored[3].title_zh, '想找一款月球小游戏');
  assert.equal(fs.readFileSync(likes, 'utf8'), '{"counts":{"existing":18}}');
  assert.throws(() => applyCrawlerExport(file, payload, path.join(dir, 'backups')), /重复/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), stored, '重复导入不得产生部分写入');
  assert.equal((await submit('/crawler/export', { csrf, selection: saved.id })).status, 400);
  assert.equal(canonicalUrl('https://youtu.be/abcdefghijk?utm_source=a'), canonicalUrl('https://www.youtube.com/watch?v=abcdefghijk'));

  const adminUrl = 'https://admin.new-living-guide.example/crawler';
  for (const flag of ['0', '1']) {
    const out = path.join(dir, `dist-${flag}`);
    const built = spawnSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', out], {
      cwd: root, encoding: 'utf8', env: { ...process.env, NLG_ENTRIES_PATH: file, NLG_LIKES_PATH: likes,
        PUBLIC_NLG_ADMIN_DEBUG: flag, PUBLIC_NLG_ADMIN_URL: adminUrl, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
    const client = path.join(out, 'client');
    const read = (page) => fs.readFileSync(path.join(client, page, 'index.html'), 'utf8');
    assert.match(read('tools/offline-feature'), /专注桌面计时器/);
    assert.match(read('tools'), /原来工具/);
    assert.match(read('demands/offline-moon'), /nlg-demo\.itch\.io\/moon-post/);
    assert.doesNotMatch(read('tools'), /私有草稿|note-canvas/);
    assert.equal(fs.existsSync(path.join(client, 'crawler')), false);
    assert.equal(read('').includes(adminUrl), flag === '1');
  }
});
