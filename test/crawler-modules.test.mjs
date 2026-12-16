import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADAPTERS } from '../apps/admin/feed-adapters.mjs';
import { exportTemplate, importTemplate } from '../apps/admin/crawler-modules/github.mjs';
import { createModuleHost } from '../apps/admin/module-host.mjs';
import { discoverModules } from '../apps/admin/module-registry.mjs';
import {
  cronMatches, createScheduleStore, isCron, parseCron, scheduleSlot,
} from '../apps/admin/module-schedule.mjs';
import { pushedSince } from '../apps/admin/github-repo.mjs';
import { createAdminServer } from '../apps/admin/server.mjs';

const token = 'github_pat_should_not_be_stored';
const morning = new Date('2026-12-16T00:00:00.000Z');

test('模块目录只发现带清单的文件，Gitee 还没装进项目', async () => {
  const installed = await discoverModules();
  assert.deepEqual(installed.map((mod) => mod.manifest.id), ['github']);
  assert.equal(installed[0].manifest.name, 'GitHub 采集');
  assert.equal(installed[0].manifest.version, '1.1.0');
  assert.match(installed[0].manifest.summary, /点开始即可/);
  assert.deepEqual(installed[0].manifest.capabilities, ['start', 'pause', 'schedule', 'settings']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-modules-'));
  fs.writeFileSync(path.join(dir, 'gitee.mjs'), `export const manifest = {
    id: 'gitee', name: 'Gitee 采集', version: '0.1.0', capabilities: ['start'],
  };
  export async function run(ctx) { return ctx.state; }
  `);
  fs.writeFileSync(path.join(dir, 'notes.mjs'), 'export const note = 1;\n');
  fs.writeFileSync(path.join(dir, 'skip.mjs'), `export const manifest = {
    id: 'other', name: '不对', version: '0.0.1', capabilities: ['start'],
  };
  export async function run() { return {}; }
  `);
  fs.writeFileSync(path.join(dir, 'README.txt'), 'not a module');
  const found = await discoverModules(dir);
  assert.deepEqual(found.map((mod) => mod.manifest.id), ['gitee']);
});

test('时间表和模块设置写在爬虫目录旁，不收密钥', async () => {
  assert.equal(cronMatches('0 8 * * *', morning), true);
  assert.equal(cronMatches('0 8 * * 3', morning), true);
  assert.equal(cronMatches('0 8 * * 1', morning), false);
  assert.equal(cronMatches('30 8 * * *', morning), false);
  assert.equal(scheduleSlot(morning), '2026-12-16T08:00');
  assert.equal(isCron('0 8 * * * && curl'), false);
  assert.throws(() => parseCron('0 8 * * *; rm -rf /'), /格式不对/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-schedule-'));
  const stateFile = path.join(dir, 'crawler.json');
  const schema = (await discoverModules()).find((mod) => mod.manifest.id === 'github').settingsSchema;
  const store = createScheduleStore(stateFile);
  await store.update('github', {
    enabled: true, auto: true, cron: '15 9 * * *',
    settings: { pendingTarget: 4, activityDays: 30, token },
  }, schema);
  const raw = fs.readFileSync(store.file, 'utf8');
  assert.equal(fs.statSync(store.file).mode & 0o777, 0o600);
  assert.equal(raw.includes(token), false);
  assert.doesNotMatch(raw, /Bearer|password|secret/i);
  const again = JSON.parse(fs.readFileSync(store.file, 'utf8'));
  assert.equal(again.modules.github.enabled, true);
  assert.equal(again.modules.github.auto, true);
  assert.equal(again.modules.github.cron, '15 9 * * *');
  assert.deepEqual(again.modules.github.settings, { query: 'stars:>100', pendingTarget: 4, activityDays: 30 });
});

test('到点只跑已打开自动、且没暂停的模块', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-tick-'));
  const modulesDir = path.join(dir, 'modules');
  const marker = path.join(dir, 'marker.txt');
  fs.mkdirSync(modulesDir);
  fs.writeFileSync(path.join(modulesDir, 'gitee.mjs'), `import fs from 'node:fs';
    export const manifest = {
      id: 'gitee', name: 'Gitee 采集', version: '0.1.0',
      capabilities: ['start', 'pause', 'schedule', 'settings'],
    };
    export const settingsSchema = { type: 'object', additionalProperties: false, properties: {} };
    export async function run(ctx) {
      fs.appendFileSync(ctx.env.MARKER, 'run\\n');
      return ctx.state;
    }
  `);
  const stateFile = path.join(dir, 'crawler.json');
  const entriesFile = path.join(dir, 'entries.json');
  fs.writeFileSync(entriesFile, '[]\n');
  const host = createModuleHost({
    stateFile, entriesFile, modulesDir, env: { MARKER: marker },
    transport: async () => ({ text: '{}', url: new URL('https://example.com/feed') }),
  });
  await host.pause(['gitee']);
  await host.tick(morning);
  assert.equal(fs.existsSync(marker), false);
  await host.setAuto(['gitee'], true);
  await host.tick(morning);
  await host.tick(morning);
  await until(() => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'run\n');
  const saved = JSON.parse(fs.readFileSync(host.store.file, 'utf8'));
  assert.equal(saved.modules.gitee.auto, true);
  assert.equal(saved.modules.gitee.lastAutoKey, '2026-12-16T08:00');
  assert.equal(fs.readFileSync(marker, 'utf8'), 'run\n');
});

test('开始接口要登录和 CSRF，设置会留下来，暂停会停掉这一轮', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-module-http-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entriesFile = path.join(dir, 'entries.json');
  const crawlerFile = path.join(dir, 'crawler.json');
  fs.writeFileSync(entriesFile, `${JSON.stringify([{
    id: 'live', slug: 'live', vault: 'tools', status: 'published', kind: 'tool',
    name_zh: '已收录', summary_zh: '已经在库里。', tags: ['工具', '示例'],
    source: { url: 'https://github.com/acme/live' },
  }])}\n`);
  fs.writeFileSync(crawlerFile, JSON.stringify({
    sources: [{
      id: 'gh', adapter: 'github', name: '效率工具', url: ADAPTERS.github.example,
      vault: 'tools', kind: 'tool', popularity: 'stars',
    }],
    batches: {}, limits: {}, linkChecks: {},
  }));
  const calls = [];
  const admin = createAdminServer({
    password: 'offline-test-password', secret: 'offline-only-secret-long',
    entriesFile, crawlerFile, auditFile: path.join(dir, 'audit.log'),
    crawlerBackupDir: path.join(dir, 'backups'),
    env: { GITHUB_TOKEN: token },
    moduleTransport: async (raw, options = {}) => {
      calls.push(String(raw));
      if (options.signal?.aborted) throw Object.assign(new Error('aborted'), { code: 'ABORT_ERR' });
      const url = new URL(raw);
      if (url.pathname === '/search/repositories') {
        return { text: JSON.stringify({ items: [repo('one', 30), repo('two', 20), repo('three', 10)] }), url };
      }
      return { text: JSON.stringify({ html_url: 'https://github.com/acme/live', archived: false }), url };
    },
  });
  await new Promise((resolve) => admin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => admin.close(resolve)));
  const base = `http://127.0.0.1:${admin.address().port}`;
  let cookie = '';
  const get = (url) => fetch(`${base}${url}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const submit = (url, fields) => fetch(`${base}${url}`, {
    method: 'POST', redirect: 'manual', headers: cookie ? { cookie } : {}, body: new URLSearchParams(fields),
  });
  assert.equal((await submit('/crawler/modules', { action: 'start', module: 'github' })).headers.get('location'), '/login');
  assert.equal((await get('/crawler/modules/github')).headers.get('location'), '/login');
  const auth = await submit('/login', { password: 'offline-test-password' });
  cookie = auth.headers.get('set-cookie').split(';')[0];
  const landing = await (await get('/crawler')).text();
  assert.match(landing, /GitHub 采集/);
  assert.match(landing, /开始所选/);
  assert.match(landing, /打开所选的自动运行/);
  const csrf = /name="csrf" value="([^"]+)"/.exec(landing)[1];
  assert.equal((await submit('/crawler/modules', { csrf: 'wrong', action: 'start', module: 'github' })).status, 403);
  const none = await submit('/crawler/modules', { csrf, action: 'start' });
  assert.match(await (await get(none.headers.get('location'))).text(), /请先勾选/);

  const cron = '15 9 31 2 *';
  assert.equal((await submit('/crawler/modules/github', {
    csrf, action: 'save', pendingTarget: '1', activityDays: '30', cron,
  })).status, 303);
  const savedPage = await (await get('/crawler/modules/github?saved=1')).text();
  assert.match(savedPage, /已保存/);
  assert.match(savedPage, /待审大约几条/);
  assert.match(savedPage, /默认搜索词/);
  assert.match(savedPage, /下载当前方案/);
  assert.match(savedPage, /导入方案/);
  assert.match(savedPage, /data-template-file/);
  assert.match(savedPage, /stars:(?:>|&gt;)100/);
  const badCron = await submit('/crawler/modules/github', {
    csrf, action: 'save', pendingTarget: '1', activityDays: '30', cron: '0 8 * * *; rm -rf /',
  });
  assert.equal(badCron.status, 400);
  assert.match(await badCron.text(), /格式不对/);
  const badJson = await submit('/crawler/modules/github', {
    csrf, action: 'json', cron, json: JSON.stringify({ pendingTarget: 1, activityDays: 30, shell: 'rm -rf /' }),
  });
  assert.equal(badJson.status, 400);
  assert.match(await badJson.text(), /不能识别/);
  const scheduleFile = path.join(dir, 'crawler-modules.json');
  const before = JSON.parse(fs.readFileSync(scheduleFile, 'utf8')).modules.github;
  assert.equal(before.cron, cron);
  assert.deepEqual(before.settings, { query: 'stars:>100', pendingTarget: 1, activityDays: 30 });
  assert.equal(fs.readFileSync(scheduleFile, 'utf8').includes(token), false);

  assert.equal((await submit('/crawler/modules', { csrf, action: 'enable-auto', module: 'github' })).status, 303);
  assert.equal((await submit('/crawler/modules', { csrf, action: 'start', module: 'github' })).status, 303);
  await until(() => {
    const state = JSON.parse(fs.readFileSync(crawlerFile, 'utf8'));
    return state.batches?.gh?.items?.length === 1;
  });
  const short = pushedSince(new Date(), 30);
  const long = pushedSince(new Date(), 180);
  const decoded = calls.map((url) => decodeURIComponent(url.replaceAll('+', ' ')));
  assert.notEqual(short, long);
  assert.equal(decoded.some((url) => url.includes(`pushed:>=${short}`)), true);
  assert.equal(decoded.some((url) => url.includes(`pushed:>=${long}`)), false);
  assert.equal(calls.some((url) => /zipball|tarball|\/\.git(?:\/|$)/.test(url)), false);
  const done = JSON.parse(fs.readFileSync(scheduleFile, 'utf8')).modules.github;
  assert.equal(done.enabled, true);
  assert.equal(done.auto, true);
  assert.equal(done.lastRun.ok, true, done.lastRun.message);
  assert.match(done.lastRun.message, /新增待审 1/);
  assert.equal(JSON.stringify(done).includes(token), false);
  const board = await (await get('/crawler')).text();
  assert.match(board, /审阅候选|待审核/);
  assert.match(board, /acme\/one|one/);
});

test('暂停会停掉正在跑的一轮，并关掉自动，直到恢复', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-module-pause-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entriesFile = path.join(dir, 'entries.json');
  const crawlerFile = path.join(dir, 'crawler.json');
  fs.writeFileSync(entriesFile, `${JSON.stringify([{
    id: 'live', slug: 'live', vault: 'tools', status: 'published', kind: 'tool',
    name_zh: '已收录', summary_zh: '已经在库里。', tags: ['工具', '示例'],
    source: { url: 'https://github.com/acme/live' },
  }])}\n`);
  fs.writeFileSync(crawlerFile, '{"sources":[],"batches":{}}\n');
  let release;
  const started = new Promise((resolve) => { release = resolve; });
  const admin = createAdminServer({
    password: 'offline-test-password', secret: 'offline-only-secret-long',
    entriesFile, crawlerFile, auditFile: path.join(dir, 'audit.log'),
    crawlerBackupDir: path.join(dir, 'backups'),
    moduleTransport: async (_raw, options = {}) => {
      release();
      await new Promise((resolve, reject) => {
        const fail = () => reject(Object.assign(new Error('aborted'), { code: 'ABORT_ERR' }));
        if (options.signal?.aborted) return fail();
        const timer = setTimeout(() => reject(new Error('pause did not abort')), 4000);
        options.signal?.addEventListener('abort', () => { clearTimeout(timer); fail(); }, { once: true });
      });
      return { text: '{}', url: new URL('https://api.github.com/repos/acme/live') };
    },
  });
  await new Promise((resolve) => admin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => admin.close(resolve)));
  const base = `http://127.0.0.1:${admin.address().port}`;
  const auth = await fetch(`${base}/login`, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: 'offline-test-password' }),
  });
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const get = (url) => fetch(`${base}${url}`, { redirect: 'manual', headers: { cookie } });
  const submit = (url, fields) => fetch(`${base}${url}`, {
    method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams(fields),
  });
  const csrf = /name="csrf" value="([^"]+)"/.exec(await (await get('/crawler')).text())[1];
  assert.equal((await submit('/crawler/modules', { csrf, action: 'auto-on', module: 'github' })).status, 303);
  const starting = submit('/crawler/modules', { csrf, action: 'start', module: 'github' });
  await started;
  assert.equal((await submit('/crawler/modules', { csrf, action: 'pause', module: 'github' })).status, 303);
  await until(async () => {
    const html = await (await get('/crawler')).text();
    return html.includes('已暂停') && !html.includes('正在运行') && !html.includes('正在停');
  });
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'crawler-modules.json'), 'utf8')).modules.github;
  assert.equal(saved.paused, true);
  assert.equal(saved.auto, false);
  assert.equal(saved.resumeAuto, true);
  assert.equal(saved.enabled, true);
  assert.equal((await submit('/crawler/modules', { csrf, action: 'resume', module: 'github' })).status, 303);
  const resumed = JSON.parse(fs.readFileSync(path.join(dir, 'crawler-modules.json'), 'utf8')).modules.github;
  assert.equal(resumed.paused, false);
  assert.equal(resumed.auto, true);
  assert.equal(resumed.resumeAuto, false);
  await starting;
});

test('命令行沿用已保存的条数，但不取消暂停', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-cli-'));
  const entries = path.join(dir, 'entries.json');
  const crawler = path.join(dir, 'crawler.json');
  fs.writeFileSync(entries, '[]\n');
  fs.writeFileSync(crawler, `${JSON.stringify({
    sources: [{ id: 'gh', adapter: 'github', name: 'GitHub', query: 'topic:productivity' }],
    batches: { gh: { items: [{
      id: 'c1', url: 'https://github.com/acme/one', title: 'One', rejected: false,
      english: { primary: false },
    }] } },
  })}\n`);
  fs.writeFileSync(path.join(dir, 'crawler-modules.json'), `${JSON.stringify({
    version: 1,
    modules: { github: {
      enabled: true, auto: false, paused: true, resumeAuto: true,
      cron: '0 8 * * *', timezone: 'Asia/Shanghai',
      settings: { pendingTarget: 1, activityDays: 30 },
      lastRun: null, lastAutoKey: '',
    } },
  })}\n`);
  const ran = spawnSync(process.execPath, [path.join(import.meta.dirname, '../scripts/crawler-daily.mjs')], {
    cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'development', GITHUB_TOKEN: '', TENCENT_AGENT_API_KEY: '',
      NLG_ENTRIES_PATH: entries, NLG_CRAWLER_PATH: crawler,
    },
  });
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /待审已有约 1 条/);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'crawler-modules.json'), 'utf8')).modules.github;
  assert.equal(saved.paused, true);
  assert.equal(saved.auto, false);
  assert.equal(saved.resumeAuto, true);
  assert.equal(saved.settings.pendingTarget, 1);
  assert.match(saved.lastRun.message, /待审已有约 1 条/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('采集方案可导出导入，坏文件不改现有数据', async () => {
  const saved = exportTemplate({
    cron: '0 8 * * *', auto: false,
    settings: { query: 'stars:>100', pendingTarget: 10, activityDays: 180, token },
  });
  assert.equal(JSON.stringify(saved).includes(token), false);
  assert.equal(saved.format, 'nlg-crawler-template');
  assert.equal(saved.module, 'github');
  assert.deepEqual(saved.filters, { fork: false, archived: false, sort: 'stars', recentlyPushed: true });
  assert.deepEqual(importTemplate(JSON.stringify(saved)), {
    settings: { query: 'stars:>100', pendingTarget: 10, activityDays: 180 },
    cron: '0 8 * * *',
    auto: false,
    resumeAuto: false,
  });
  assert.throws(() => importTemplate('{'), /JSON/);
  assert.throws(() => importTemplate(JSON.stringify({ ...saved, module: 'gitee' })), /不是 GitHub/);
  assert.throws(() => importTemplate(JSON.stringify({ ...saved, shell: 'rm' })), /不能识别/);
  assert.throws(() => importTemplate(JSON.stringify({
    ...saved, filters: { ...saved.filters, fork: true },
  })), /过滤条件/);
  assert.throws(() => importTemplate(JSON.stringify({
    ...saved, settings: { query: 'stars:>100', pendingTarget: 99, activityDays: 30 },
  })), /待审大约几条/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-template-'));
  const entriesFile = path.join(dir, 'entries.json');
  const crawlerFile = path.join(dir, 'crawler.json');
  const original = {
    sources: [],
    batches: { keep: { items: [{ id: 'keep', title: '留着', url: 'https://example.com/keep' }] } },
    limits: {},
    linkChecks: {},
  };
  fs.writeFileSync(entriesFile, `${JSON.stringify([{
    id: 'live', slug: 'live', vault: 'tools', status: 'published', kind: 'tool',
    name_zh: '已收录', summary_zh: '已经在库里。', tags: ['工具', '示例'],
    source: { url: 'https://github.com/acme/live' },
  }])}\n`);
  fs.writeFileSync(crawlerFile, `${JSON.stringify(original)}\n`);
  const calls = [];
  const admin = createAdminServer({
    password: 'offline-test-password', secret: 'offline-only-secret-long',
    entriesFile, crawlerFile, auditFile: path.join(dir, 'audit.log'),
    crawlerBackupDir: path.join(dir, 'backups'),
    moduleTransport: async (raw) => {
      calls.push(String(raw));
      const url = new URL(raw);
      if (url.pathname === '/search/repositories') {
        return { text: JSON.stringify({ items: [repo('one', 30), repo('two', 20), repo('three', 10)] }), url };
      }
      return { text: JSON.stringify({ html_url: 'https://github.com/acme/live', archived: false }), url };
    },
  });
  await new Promise((resolve) => admin.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${admin.address().port}`;
  const anonymous = await fetch(`${base}/crawler/modules/github/template`, { redirect: 'manual' });
  assert.equal(anonymous.headers.get('location'), '/login');
  const auth = await fetch(`${base}/login`, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: 'offline-test-password' }),
  });
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const get = (url) => fetch(`${base}${url}`, { redirect: 'manual', headers: { cookie } });
  const submit = (url, fields) => fetch(`${base}${url}`, {
    method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams(fields),
  });
  const page = await (await get('/crawler')).text();
  assert.match(page, /勾选 GitHub 后点「开始」即可/);
  assert.match(page, /还没有自建来源/);
  const csrf = /name="csrf" value="([^"]+)"/.exec(page)[1];
  const downloaded = await get('/crawler/modules/github/template');
  assert.match(downloaded.headers.get('content-disposition') || '', /github-crawler-template\.json/);
  const file = await downloaded.json();
  assert.equal(file.module, 'github');
  assert.equal(file.settings.query, 'stars:>100');
  assert.equal(JSON.stringify(file).includes('token'), false);
  const beforeCrawl = fs.readFileSync(crawlerFile, 'utf8');
  const scheduleFile = path.join(dir, 'crawler-modules.json');
  const beforeModules = fs.readFileSync(scheduleFile, 'utf8');
  const bad = await submit('/crawler/modules/github', {
    csrf, action: 'import', template: JSON.stringify({ ...file, filters: { fork: true } }),
  });
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /方案没有导入，当前设置未改/);
  assert.equal(fs.readFileSync(crawlerFile, 'utf8'), beforeCrawl);
  assert.equal(fs.readFileSync(scheduleFile, 'utf8'), beforeModules);
  const next = {
    ...file,
    cron: '0 7 * * *',
    auto: false,
    settings: { query: 'topic:cli', pendingTarget: 2, activityDays: 30 },
  };
  assert.equal((await submit('/crawler/modules/github', {
    csrf, action: 'import', template: JSON.stringify(next),
  })).status, 303);
  assert.equal(fs.readFileSync(crawlerFile, 'utf8'), beforeCrawl);
  const imported = JSON.parse(fs.readFileSync(scheduleFile, 'utf8')).modules.github;
  assert.equal(imported.cron, '0 7 * * *');
  assert.deepEqual(imported.settings, { query: 'topic:cli', pendingTarget: 2, activityDays: 30 });
  const importedPage = await (await get('/crawler/modules/github?imported=1')).text();
  assert.match(importedPage, /已导入/);
  assert.match(importedPage, /topic:cli/);
  assert.equal((await submit('/crawler/modules', { csrf, action: 'start', module: 'github' })).status, 303);
  await until(() => {
    const state = JSON.parse(fs.readFileSync(crawlerFile, 'utf8'));
    return state.batches?.['github-builtin']?.items?.length === 2;
  });
  const state = JSON.parse(fs.readFileSync(crawlerFile, 'utf8'));
  assert.equal(state.batches.keep.items[0].title, '留着');
  assert.equal(state.linkChecks['github.com/acme/live'].status, 'ok');
  const entry = JSON.parse(fs.readFileSync(entriesFile, 'utf8'))[0];
  assert.equal(entry.status, 'published');
  assert.equal(entry.source.url, 'https://github.com/acme/live');
  const short = pushedSince(new Date(), 30);
  const decoded = calls.map((url) => decodeURIComponent(url.replaceAll('+', ' ')));
  assert.equal(decoded.some((url) => url.includes('topic:cli') && url.includes('fork:false') && url.includes(`pushed:>=${short}`)), true);
  assert.equal(calls.some((url) => /zipball|tarball/.test(url)), false);
  const done = JSON.parse(fs.readFileSync(scheduleFile, 'utf8')).modules.github;
  assert.match(done.lastRun.message, /内置热门搜索/);
  assert.doesNotMatch(done.lastRun.message, /还没有 GitHub 来源/);
  assert.equal(done.settings.query, 'topic:cli');
  await new Promise((resolve) => admin.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
});

function repo(name, stars) {
  return {
    name, full_name: `acme/${name}`, html_url: `https://github.com/acme/${name}`,
    description: 'A small focus timer for deep work sessions.', stargazers_count: stars,
    fork: false, archived: false, topics: ['focus', 'timer'], language: 'JavaScript',
    owner: { login: 'acme', html_url: 'https://github.com/acme', avatar_url: 'https://avatars.githubusercontent.com/u/7' },
  };
}

async function until(read, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timed out');
}
