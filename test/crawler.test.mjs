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
import { canonicalUrl } from '../shared/entry-duplicates.mjs';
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

test('已收录与新候选共用列表；收录写共享内容，构建只公开已收录条目', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-crawl-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const file = path.join(dir, 'entries.json');
  const crawlerFile = path.join(dir, 'private', 'crawler.json');
  const backups = path.join(dir, 'backups');
  const likes = path.join(dir, 'likes.json');
  const legacy = { id: 'existing', slug: 'existing', vault: 'tools', status: 'published', kind: 'tool',
    name_zh: '原来工具', summary_zh: '已发布工具。', tags: ['工具', '演示'],
    source: { url: 'https://github.com/kunkundi/crossdesk' }, retained_legacy_field: true };
  const draft = { ...legacy, id: 'hidden-draft', slug: 'hidden-draft', status: 'draft', name_zh: '私有草稿', source: {} };
  const content = `${JSON.stringify([legacy, draft], null, 2)}\n`;
  fs.writeFileSync(file, content);
  fs.writeFileSync(likes, '{"counts":{"existing":18}}');
  let requests = 0;
  let nextGithubBatch = false;
  const password = 'offline-test-password';
  const admin = createAdminServer({ password, secret: 'offline-only-secret-long', entriesFile: file,
    crawlerFile, crawlerAllowedHosts: host, crawlerBackupDir: backups, auditFile: path.join(dir, 'audit.log'),
    crawlerTransport: async (...args) => {
      requests++;
      const feed = await mockedFeed(...args);
      if (nextGithubBatch && feed.url.hostname === 'api.github.com') {
        feed.text = JSON.stringify({ items: [
          { name: 'new-tool', html_url: 'https://github.com/nlg-demo/new-tool', stargazers_count: 21 },
        ] });
      }
      return feed;
    } });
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
  assert.equal((await get('/?vault=tools')).headers.get('location'), '/crawler?vault=tools');
  const table = async (filters = '') => (await get(`/crawler${filters}`)).text();
  const rows = (html) => (html.match(/<tbody[^>]*>[\s\S]*?<\/tbody>/)?.[0].match(/<tr role="row">/g) || []).length;
  const landing = await (await get('/crawler')).text();
  assert.equal(rows(landing), 2);
  assert.match(landing, /原来工具/);
  assert.match(landing, /已收录/);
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
  const review = await table();
  assert.equal(rows(review), 10, '2 条原有数据 + 8 条不重复的候选');
  assert.match(review, /无热度数据/);
  assert.match(review, /1,842 星标/);
  assert.match(review, /上游限流/);
  assert.match(review, /跳过 1 条重复/);
  assert.doesNotMatch(review, /<strong>CrossDesk<\/strong>/);
  assert.match(review, /&lt;em&gt;来源标题&lt;\/em&gt;/);
  assert.doesNotMatch(review, /<em>来源标题<\/em>/);
  const narrowed = await table('?vault=entertainment&q=月球');
  assert.match(narrowed, /月球邮差/);
  assert.doesNotMatch(narrowed, /focus-desk/);
  const state = JSON.parse(fs.readFileSync(crawlerFile, 'utf8'));
  const github = state.sources.find(({ adapter }) => adapter === 'github');
  const [saved] = state.batches[github.id].items;
  const [moon, wind] = state.batches[state.sources.find(({ adapter }) => adapter === 'itch').id].items;
  assert.equal(rows(await table(`?source=${github.id}`)), 2);
  assert.equal((await submit('/crawler/export', { csrf })).status, 404);
  assert.doesNotMatch(review, /导出所选条目/);
  nextGithubBatch = true;
  delete state.limits[github.url]; // emulate cooldown expiry without waiting
  fs.writeFileSync(crawlerFile, JSON.stringify(state));
  assert.equal((await submit('/crawler/run?vault=tools', { csrf, id: github.id })).headers.get('location'), '/crawler?vault=tools');
  assert.equal(rows(await table()), 11);
  assert.match(await table('?status=pending'), /new-tool/);
  assert.match(await table('?status=pending'), /focus-desk/, '原候选不会被下一批抓取替换');

  const adminUrl = 'https://admin.new-living-guide.example/crawler';
  function build(flag) {
    const out = path.join(dir, `dist-${flag}`);
    const built = spawnSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', out], {
      cwd: root, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production', NLG_ENTRIES_PATH: file, NLG_LIKES_PATH: likes,
        PUBLIC_NLG_ADMIN_DEBUG: flag, PUBLIC_NLG_ADMIN_URL: adminUrl, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
    const client = path.join(out, 'client');
    const read = (page) => fs.readFileSync(path.join(client, page, 'index.html'), 'utf8');
    assert.equal(fs.existsSync(path.join(client, 'crawler')), false);
    assert.equal(read('').includes(adminUrl), flag === '1');
    return { client, read };
  }
  const form = (candidate, edits) => ({
    csrf, id: candidate.id, slug: 'offline-feature', title: '专注桌面计时器',
    summary_zh: '用一个小钟专注十分钟。', tags: '计时,专注', vault: 'tools', kind: 'tool', ...edits,
  });
  assert.equal((await submit('/crawler/candidate', form(saved, { kind: 'music' }))).status, 400);
  assert.equal((await submit('/crawler/candidate', form(saved, { tags: '一个标签' }))).status, 400);
  const staged = [];
  for (const [candidate, edits] of [[saved, {}], [moon, {
    vault: 'demands', kind: 'feature', slug: 'offline-moon', title: '想找一款月球小游戏', tags: '需求,游戏',
  }]]) {
    const updated = await submit('/crawler/candidate', form(candidate, edits));
    assert.equal(updated.status, 303);
    const preview = await (await get(updated.headers.get('location'))).text();
    assert.match(preview, new RegExp(`data-vault-template="${edits.vault || 'tools'}"`));
    const rev = /name="rev" value="([^"]+)"/.exec(preview)[1];
    assert.equal((await submit('/crawler/candidate', { csrf, id: candidate.id, rev: 'old', action: 'approve' })).status, 400);
    staged.push({ csrf, id: candidate.id, rev, action: 'approve' });
  }
  assert.equal((await submit('/crawler/candidate', { csrf, id: wind.id, action: 'reject' })).status, 303);
  assert.match(await table('?status=rejected'), /微风棋局/);
  assert.doesNotMatch(await table('?status=pending'), /微风棋局/);
  assert.equal((await submit('/crawler/candidate', { csrf, id: wind.id, action: 'reopen' })).status, 303);
  assert.match(await table('?status=pending'), /微风棋局/);
  assert.equal((await submit('/crawler/candidate', { csrf, id: wind.id, action: 'reject' })).status, 303);
  assert.equal(fs.readFileSync(file, 'utf8'), content, '抓取、预览和驳回都不改公开数据');
  const before = build('0');
  assert.match(before.read('tools'), /原来工具/);
  assert.doesNotMatch(before.read('tools'), /私有草稿|专注桌面计时器/);
  assert.equal(fs.existsSync(path.join(before.client, 'tools/offline-feature')), false);

  for (const approval of staged) {
    assert.equal((await submit('/crawler/candidate', { ...approval, csrf: 'wrong' })).status, 403);
    assert.equal((await submit('/crawler/candidate', approval)).status, 303);
    assert.equal((await submit('/crawler/candidate', approval)).status, 409);
  }
  assert.equal(rows(await table()), 11, '确认收录只改变原行状态，不新增一行');
  const publishedRows = await table(`?source=${github.id}&status=published&vault=tools`);
  assert.equal(rows(publishedRows), 1);
  assert.match(publishedRows, /专注桌面计时器/);
  assert.doesNotMatch(await table('?status=pending'), /专注桌面计时器/);
  const snapshots = fs.readdirSync(backups).map((name) => fs.readFileSync(path.join(backups, name, 'entries.json'), 'utf8'));
  assert.equal(snapshots.length, 2);
  assert.ok(snapshots.includes(content));
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(stored.slice(0, 2), [legacy, draft]);
  assert.deepEqual(stored.slice(2).map(({ id, status }) => [id, status]), [
    ['offline-feature', 'published'], ['offline-moon', 'published'],
  ]);
  assert.equal(stored[3].origin, 'crawler');
  assert.equal(stored[3].title_zh, '想找一款月球小游戏');
  assert.equal(fs.readFileSync(likes, 'utf8'), '{"counts":{"existing":18}}');
  assert.equal(canonicalUrl('https://youtu.be/abcdefghijk?utm_source=a'), canonicalUrl('https://www.youtube.com/watch?v=abcdefghijk'));

  const after = build('1');
  const runtime = (entryPath) => spawnSync(process.execPath, [path.join(after.client, '..', 'server', 'entry.mjs')], {
    cwd: root, encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'production', ASTRO_NODE_AUTOSTART: 'disabled',
      NLG_ENTRIES_PATH: entryPath, NLG_LIKES_PATH: likes,
    },
  });
  const rejected = runtime(path.join(root, 'data', 'entries.json'));
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /NLG_ENTRIES_PATH.*仓库外/);
  const accepted = runtime(file);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(after.read('tools/offline-feature'), /专注桌面计时器/);
  assert.match(after.read('tools'), /原来工具/);
  assert.match(after.read('demands/offline-moon'), /nlg-demo\.itch\.io\/moon-post/);
  assert.doesNotMatch(after.read('tools'), /私有草稿|note-canvas|new-tool/);
  assert.doesNotMatch(after.read('entertainment'), /微风棋局/);
});
