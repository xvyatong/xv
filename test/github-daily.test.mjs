import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ADAPTERS } from '../apps/admin/feed-adapters.mjs';
import { FeedError, feedHeaders } from '../apps/admin/feed-fetch.mjs';
import { githubDailyAllows, keptEnglish, openCandidates, runGithubDaily } from '../apps/admin/github-daily.mjs';
import {
  dailySearchUrl, interpretRepo, isEnglishPrimary, nextLinkCheck, projectImageUrls, pushedSince,
  storedProjectImages,
} from '../apps/admin/github-repo.mjs';
import { agentChatUrl, explainWithTencent, parseExplanation } from '../apps/admin/tencent-agent.mjs';
import { candidatePage, crawlerPage } from '../apps/admin/crawler-html.mjs';
import { acquireLock, githubRequestHeaders } from '../scripts/crawler-daily.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const now = new Date('2026-12-16T00:00:00.000Z');
const english = 'A small focus timer for deep work sessions.';
const chinese = '这是一个用来记笔记和整理资料的中文项目，适合每天复盘。';
const shot = 'https://raw.githubusercontent.com/acme/english/main/shot.png';
const readme = `This README explains a small focus timer for deep work.\n\n![界面](${shot})\n\n![相对](docs/board.png)`;

test('英文判断、搜索条件和链接标记', () => {
  assert.equal(isEnglishPrimary(english), true);
  assert.equal(isEnglishPrimary(chinese), false);
  assert.equal(isEnglishPrimary('CrossDesk'), false);
  assert.equal(isEnglishPrimary(''), false);
  assert.equal(ADAPTERS.gitee, undefined);
  const built = new URL(dailySearchUrl(
    'https://api.github.com/search/repositories?q=topic%3Aproductivity+fork%3Atrue&sort=updated&per_page=25',
    now, 2,
  ));
  assert.equal(built.searchParams.get('sort'), 'stars');
  assert.equal(built.searchParams.get('per_page'), '10');
  assert.equal(built.searchParams.get('page'), '2');
  assert.match(built.searchParams.get('q'), /fork:false/);
  assert.match(built.searchParams.get('q'), /archived:false/);
  assert.match(built.searchParams.get('q'), new RegExp(`pushed:>=${pushedSince(now)}`));
  assert.equal(ADAPTERS.github.allows(built), true);
  assert.equal(githubDailyAllows(new URL('https://api.github.com/repos/acme/demo/zipball/main')), false);
  assert.equal(githubDailyAllows(new URL('https://github.com/acme/demo.git')), false);

  let check = nextLinkCheck(null, { status: 'missing' }, 1);
  check = nextLinkCheck(check, { status: 'soft_fail', message: '超时' }, 2);
  assert.equal(check.status, 'soft_fail');
  assert.equal(check.missingStreak, 1);
  assert.equal(check.needsReview, false);
  check = nextLinkCheck(check, { status: 'missing' }, 3);
  check = nextLinkCheck(check, { status: 'missing' }, 4);
  assert.equal(check.missingStreak, 3);
  assert.equal(check.needsReview, true);
  check = nextLinkCheck(check, interpretRepo('github.com/acme/live', {
    html_url: 'https://github.com/acme/live', archived: false,
  }), 5);
  assert.equal(check.status, 'ok');
  assert.equal(check.needsReview, false);
  const renamed = interpretRepo('github.com/acme/old-name', { html_url: 'https://github.com/acme/new-name' });
  assert.equal(renamed.status, 'renamed');
  assert.equal(renamed.suggestedUrl, 'https://github.com/acme/new-name');
});

test('腾讯云只接受允许的地址，并保留英文改写', async () => {
  assert.equal(agentChatUrl('').hostname, 'tokenhub.tencentmaas.com');
  assert.equal(agentChatUrl('').pathname, '/v1/responses');
  assert.throws(() => agentChatUrl('http://tokenhub.tencentmaas.com/v1'), /允许范围/);
  assert.throws(() => agentChatUrl('https://api.hunyuan.cloud.tencent.com/v1'), /允许范围/);
  assert.throws(() => agentChatUrl('https://tokenhub.tencentmaas.com/v1/chat/completions'), /允许范围/);
  assert.throws(() => agentChatUrl('https://evil.example.net/v1'), /允许范围/);
  const parsed = parseExplanation({
    output: [{
      type: 'message',
      content: [{ type: 'output_text', text: '```json\n{"summary_zh":"用来计时，适合短时专注。","source_zh":"来自 acme/english。","can_zh":"给短时工作计时。","how_zh":"打开后设十分钟。","download_zh":""}\n```' }],
    }],
  });
  assert.equal(parsed.summaryZh, '用来计时，适合短时专注。');
  assert.match(parsed.bodyZh, /## 来源/);
  assert.ok(parsed.bodyZh.indexOf('## 来源') < parsed.bodyZh.indexOf('## 能干什么'));
  assert.ok(parsed.bodyZh.indexOf('## 能干什么') < parsed.bodyZh.indexOf('## 怎么用'));
  assert.doesNotMatch(parsed.bodyZh, /去哪下载/);
  const legacy = parseExplanation({
    choices: [{ message: { content: '{"summary_zh":"用来计时。","body_zh":"打开后设十分钟。"}' } }],
  });
  assert.equal(legacy.bodyZh, '打开后设十分钟。');
  const base = 'https://raw.githubusercontent.com/acme/english/main/README.md';
  assert.deepEqual(projectImageUrls(readme, base), [
    shot,
    'https://raw.githubusercontent.com/acme/english/main/docs/board.png',
  ]);
  assert.deepEqual(projectImageUrls(`<img src="https://github.com/acme/english/blob/main/docs/board.png"><img src="data:image/png;base64,aaaa">`, base), [
    'https://raw.githubusercontent.com/acme/english/main/docs/board.png',
  ]);
  assert.deepEqual(projectImageUrls('', base), []);
  assert.deepEqual(storedProjectImages({ github: { avatarUrl: 'https://avatars.githubusercontent.com/u/7' } }), []);
  assert.equal(feedHeaders({ authorization: 'Bearer good-token' }).authorization, 'Bearer good-token');
  assert.equal(feedHeaders({ authorization: 'Bearer bad\ntoken' }).authorization, undefined);
  assert.equal(githubRequestHeaders('').authorization, undefined);
  assert.match(githubRequestHeaders('github_pat_read_only_token').authorization, /^Bearer github_pat_read_only_token$/);
  let posted = 0;
  const skipped = await explainWithTencent({ original: english }, {
    env: {}, post() { posted += 1; throw new Error('network'); },
  });
  assert.equal(skipped.reason, 'unconfigured');
  assert.equal(posted, 0);
  let sent;
  const explained = await explainWithTencent({ name: 'english', original: english }, {
    env: { TENCENT_AGENT_API_KEY: 'sk-testkey12' },
    post(url, { body }) {
      sent = { href: String(url), body: JSON.parse(body) };
      return '{"output":[{"type":"message","content":[{"type":"output_text","text":"{\\"summary_zh\\":\\"用来计时。\\",\\"source_zh\\":\\"acme\\"}"}]}]}';
    },
  });
  assert.equal(sent.href, 'https://tokenhub.tencentmaas.com/v1/responses');
  assert.equal(sent.body.model, 'hy4-flash');
  assert.equal(sent.body.stream, false);
  assert.match(sent.body.instructions, /summary_zh/);
  assert.match(sent.body.input, new RegExp(english));
  assert.equal(sent.body.messages, undefined);
  assert.equal(explained.summaryZh, '用来计时。');
  const entry = keptEnglish({ body_md: '中文说明。', summary_zh: '用来计时。' }, {
    english: { primary: true, original: english },
  });
  assert.match(entry.body_md, /英文原文/);
  assert.match(entry.body_md, new RegExp(english));
  assert.equal(keptEnglish(entry, { english: { primary: true, original: english } }).body_md, entry.body_md);
  assert.equal(keptEnglish({ body_md: '' }, { english: { primary: false, original: chinese } }).body_md, '');
});

test('每日任务只打标、补到约 10 条，英文才写说明', async () => {
  const calls = [];
  const explain = async (input) => {
    calls.push(input.name);
    return { ok: true, summaryZh: '用来计时，适合短时专注。', bodyZh: '打开后设十分钟。' };
  };
  const entries = [
    freeze('live', 'https://github.com/acme/live'),
    freeze('gone', 'https://github.com/acme/gone'),
    freeze('old', 'https://github.com/acme/old-name'),
    freeze('flaky', 'https://github.com/acme/flaky'),
  ];
  const source = {
    id: 'gh', adapter: 'github', name: '效率工具', url: ADAPTERS.github.example,
    vault: 'demands', kind: 'feature', popularity: 'stars',
  };
  const requested = [];
  const transport = async (raw) => {
    const url = new URL(raw);
    requested.push(url.pathname + url.search);
    assert.doesNotMatch(url.pathname, /zipball|tarball|\.git$/);
    assert.equal(url.hostname, 'api.github.com');
    if (url.pathname === '/search/repositories') {
      return { text: JSON.stringify({ items: searchItems() }), url };
    }
    if (url.pathname.endsWith('/readme')) {
      return { text: JSON.stringify({ encoding: 'base64', content: Buffer.from(readme).toString('base64') }), url };
    }
    const repo = url.pathname.split('/').at(-1);
    if (repo === 'gone') throw new FeedError('来源暂不可用（HTTP 404）。');
    if (repo === 'flaky') throw new FeedError('来源响应超时。');
    if (repo === 'old-name') return { text: JSON.stringify({ html_url: 'https://github.com/acme/new-name' }), url };
    if (repo === 'live') return { text: JSON.stringify({ html_url: 'https://github.com/acme/Live', archived: true }), url };
    throw new FeedError('来源暂不可用（HTTP 404）。');
  };
  let state = {
    sources: [source],
    batches: { gh: { items: [
      { id: 'rej', title: 'Rejected', url: 'https://github.com/acme/rejected', rejected: true },
      { id: 'pend', title: 'Same Name', url: 'https://github.com/acme/pending-one', rejected: false,
        english: { primary: false, original: '已有中文说明。' } },
    ] } },
  };
  for (let round = 0; round < 3; round += 1) {
    state = await runGithubDaily({ state, entries, transport, explain, now });
  }
  for (const entry of entries) assert.equal(entry.status, 'published');
  assert.equal(state.linkChecks['github.com/acme/gone'].needsReview, true);
  assert.equal(state.linkChecks['github.com/acme/gone'].status, 'missing');
  assert.equal(state.linkChecks['github.com/acme/live'].status, 'archived');
  assert.equal(state.linkChecks['github.com/acme/old-name'].status, 'renamed');
  assert.equal(state.linkChecks['github.com/acme/old-name'].suggestedUrl, 'https://github.com/acme/new-name');
  assert.equal(state.linkChecks['github.com/acme/flaky'].status, 'soft_fail');
  assert.equal(state.linkChecks['github.com/acme/flaky'].needsReview, false);
  const items = state.batches.gh.items;
  assert.equal(items.some((item) => item.url.includes('/rejected')), true);
  assert.equal(items.filter((item) => item.title === 'Same Name').length, 2);
  assert.equal(items.some((item) => item.url.includes('/forked')), false);
  const englishItem = items.find((item) => item.url.includes('/english'));
  assert.equal(englishItem.english.original, english);
  assert.equal(englishItem.explanation.summaryZh, '用来计时，适合短时专注。');
  assert.deepEqual(englishItem.images, [shot]);
  assert.match(englishItem.github.avatarUrl, /^https:\/\/avatars\.githubusercontent\.com\//);
  const readmeItem = items.find((item) => item.url.includes('/needs-readme'));
  assert.equal(readmeItem.english.primary, true);
  assert.match(readmeItem.english.original, /focus timer/);
  const chineseItem = items.find((item) => item.url.includes('/chinese'));
  assert.equal(chineseItem.english.primary, false);
  assert.equal(chineseItem.explanation.summaryZh, '');
  assert.deepEqual(calls.filter((name) => name.includes('chinese')), []);
  assert.ok(calls.some((name) => name.includes('english')));
  assert.ok(openCandidates(state, entries).length <= 10);
  assert.ok(requested.some((url) => url.startsWith('/search/repositories')));
  assert.equal(requested.some((url) => /zipball|tarball/.test(url)), false);
});

test('新来源一次最多补到 10 条，第一页都见过才看下一页', async () => {
  const entries = [];
  const known = Array.from({ length: 10 }, (_item, index) => repo(`known-${index}`, `Known ${index}`, english, 100 - index));
  const fresh = repo('fresh', 'Fresh tool', english, 1);
  const requested = [];
  const state = await runGithubDaily({
    state: { sources: [{ id: 'gh', adapter: 'github', name: '效率', url: ADAPTERS.github.example, vault: 'tools', kind: 'tool', popularity: 'stars' }] },
    entries, now, explain: async () => ({ ok: true, summaryZh: '用来计时，适合短时专注。', bodyZh: '' }),
    transport: async (raw) => {
      const url = new URL(raw);
      requested.push(url.searchParams.get('page'));
      const page = url.searchParams.get('page');
      const items = page === '2' ? [fresh] : known;
      return { text: JSON.stringify({ items }), url };
    },
  });
  assert.equal(state.batches.gh.items.length, 10);
  assert.equal(requested.includes('2'), false);

  const next = await runGithubDaily({
    state: {
      sources: state.sources,
      batches: { gh: { items: known.map((item, index) => ({
        id: `k${index}`, title: item.name, url: item.html_url, rejected: true,
      })) } },
    },
    entries, now, explain: async () => ({ ok: false, reason: 'unconfigured' }),
    transport: async (raw) => {
      const url = new URL(raw);
      const page = url.searchParams.get('page');
      return { text: JSON.stringify({ items: page === '2' ? [fresh] : known }), url };
    },
  });
  assert.equal(next.batches.gh.items.some((item) => item.url.includes('/fresh')), true);
  assert.equal(next.daily.discover.added, 1);
});

test('待审已满时不再搜索，搜索失败也不清空待审', async () => {
  const entries = [freeze('live', 'https://github.com/acme/live')];
  const pending = Array.from({ length: 10 }, (_item, index) => ({
    id: `p${index}`, title: `待审${index}`, url: `https://github.com/acme/held-${index}`, rejected: false,
    english: { primary: false, original: '中文项目，不用翻译。' },
  }));
  const requested = [];
  const state = {
    sources: [{ id: 'gh', adapter: 'github', name: '效率', url: ADAPTERS.github.example, vault: 'tools', kind: 'tool', popularity: 'stars' }],
    batches: { gh: { items: pending } },
  };
  const full = await runGithubDaily({
    state, entries, now,
    explain: async () => { throw new Error('不应调用'); },
    transport: async (raw) => {
      requested.push(new URL(raw).pathname);
      if (new URL(raw).pathname === '/search/repositories') throw new Error('不该搜索');
      return { text: JSON.stringify({ html_url: 'https://github.com/acme/live', archived: false }), url: new URL(raw) };
    },
  });
  assert.equal(full.daily.discover.added, 0);
  assert.match(full.daily.discover.message, /不添加/);
  assert.equal(requested.includes('/search/repositories'), false);
  assert.equal(openCandidates(full, entries).length, 10);

  const failed = await runGithubDaily({
    state: { sources: state.sources, batches: { gh: { items: [pending[0]] } } },
    entries, now, explain: async () => ({ ok: false, reason: 'unconfigured' }),
    transport: async (raw) => {
      const url = new URL(raw);
      if (url.pathname === '/search/repositories') throw new FeedError('无法连接来源或读取响应。');
      return { text: JSON.stringify({ html_url: 'https://github.com/acme/live' }), url };
    },
  });
  assert.equal(failed.batches.gh.items.length, 1);
  assert.match(failed.daily.discover.error, /无法连接/);
  assert.equal(failed.daily.link.ok, 1);
});

test('没有自建来源时用内置热门搜索，未授权时说明要令牌', async () => {
  const entry = freeze('live', 'https://github.com/acme/live');
  const urls = [];
  const state = await runGithubDaily({
    state: { sources: [], batches: {}, linkChecks: {} },
    entries: [entry], now,
    explain: async () => ({ ok: false, reason: 'unconfigured' }),
    transport: async (raw) => {
      const url = new URL(raw);
      urls.push(`${url.pathname}${url.search}`);
      assert.doesNotMatch(url.pathname, /zipball|tarball|\.git$/);
      if (url.pathname === '/search/repositories') {
        return { text: JSON.stringify({ items: [
          repo('fresh', 'Fresh tool', english, 9, { avatar: 'https://avatars.githubusercontent.com/u/9' }),
          repo('forked', 'Forked', english, 8, { fork: true }),
        ] }), url };
      }
      return { text: JSON.stringify({ html_url: 'https://github.com/acme/live', archived: false }), url };
    },
  });
  assert.equal(entry.status, 'published');
  assert.equal(state.linkChecks['github.com/acme/live'].status, 'ok');
  assert.equal(state.linkChecks['github.com/acme/live'].needsReview, false);
  assert.equal(state.sources.some((source) => source.id === 'github-builtin' && source.builtin), true);
  const items = state.batches['github-builtin'].items;
  assert.equal(items.length, 1);
  assert.match(items[0].url, /\/fresh$/);
  assert.equal(items[0].explanation.reason, 'unconfigured');
  assert.match(items[0].github.avatarUrl, /^https:\/\/avatars\.githubusercontent\.com\//);
  assert.match(state.daily.discover.message, /内置热门搜索/);
  assert.doesNotMatch(`${state.daily.discover.message} ${state.daily.discover.error}`, /还没有 GitHub 来源/);
  const search = urls.find((item) => item.startsWith('/search/repositories'));
  const query = new URL(`https://api.github.com${search}`).searchParams.get('q');
  assert.match(query, /stars:>100/);
  assert.match(query, /fork:false/);
  assert.match(query, /archived:false/);
  assert.match(query, /pushed:>=/);

  const denied = await runGithubDaily({
    state: { sources: [], batches: {} },
    entries: [], now,
    explain: async () => { throw new Error('不应调用'); },
    transport: async (raw) => {
      if (new URL(raw).pathname === '/search/repositories') throw new FeedError('上游未授权或禁止访问（HTTP 401）。');
      throw new Error('不应请求别的地址');
    },
  });
  assert.equal(denied.daily.discover.added, 0);
  assert.match(denied.daily.discover.error, /GITHUB_TOKEN/);
  assert.doesNotMatch(denied.daily.discover.error, /还没有 GitHub 来源/);
});

test('已有自建 GitHub 来源时不改用内置搜索', async () => {
  const urls = [];
  const state = await runGithubDaily({
    state: {
      sources: [
        { id: 'github-builtin', adapter: 'github', builtin: true, name: '内置', url: ADAPTERS.github.example, vault: 'tools', kind: 'tool', popularity: 'stars' },
        { id: 'gh', adapter: 'github', name: '效率', url: ADAPTERS.github.example, vault: 'tools', kind: 'tool', popularity: 'stars' },
      ],
    },
    entries: [], now, explain: async () => ({ ok: false, reason: 'unconfigured' }),
    transport: async (raw) => {
      urls.push(String(raw));
      return { text: JSON.stringify({ items: [repo('custom', 'Custom', english, 5)] }), url: new URL(raw) };
    },
  });
  assert.equal(urls.filter((item) => item.includes('/search/repositories')).length, 1);
  assert.ok(urls.some((item) => item.includes('/readme')));
  assert.match(decodeURIComponent(urls.find((item) => item.includes('/search/repositories'))), /topic:productivity/);
  assert.equal(state.batches.gh.items.length, 1);
  assert.equal(state.batches['github-builtin'], undefined);
});

test('审阅页同时给出中文说明和英文原文，外链只是网址', () => {
  const html = candidatePage({
    candidate: {
      id: 'demo', title: 'Demo', url: 'https://github.com/acme/english', rejected: false,
      source: { name: 'GitHub', popularity: 'stars', adapter: 'github', vault: 'tools', kind: 'tool' },
      context: english, english: { primary: true, original: english },
      explanation: { summaryZh: '用来计时，适合短时专注。', bodyZh: '## 来源\n\nGitHub 上的 acme/english。' },
      github: { license: '', archived: false, avatarUrl: 'https://avatars.githubusercontent.com/u/7' },
      images: [shot],
    },
    session: { csrf: 'csrf-token' },
    draft: {
      vault: 'tools', kind: 'tool', slug: 'demo', name_zh: 'Demo', name_en: 'Demo',
      summary_zh: '用来计时，适合短时专注。', body_md: '## 怎么用\n\n打开后设十分钟。', tags: ['计时', '专注'],
      image_urls: [shot],
    },
  });
  assert.ok(html.indexOf('中文说明') < html.indexOf('英文原文'));
  assert.match(html, /英文原文/);
  assert.match(html, /A small focus timer/);
  assert.match(html, /用来计时，适合短时专注/);
  assert.match(html, /来源/);
  assert.match(html, new RegExp(`src="${shot.replaceAll('/', '\\/')}"`));
  assert.match(html, /未见许可证/);
  assert.match(html, /raw\.githubusercontent\.com\/acme\/english\/main\/shot\.png/);
  assert.doesNotMatch(html, /data:image|base64,/);
  const board = crawlerPage({
    state: { sources: [], batches: {}, daily: {
      at: Date.parse('2026-12-16T00:00:00Z'), link: { checked: 2, needsReview: 1 },
      discover: { added: 0, message: '待审已有约 10 条，今天不添加。' }, explain: { written: 1 },
    } },
    session: { csrf: 'csrf-token' }, search: new URLSearchParams(),
    items: [{
      title: 'Old', url: 'https://github.com/acme/old-name', source: { id: 'gh', name: 'GitHub', popularity: 'stars' },
      vault: 'tools', status: 'published', editHref: '/edit?id=old',
      linkCheck: { needsReview: false, status: 'renamed', suggestedUrl: 'https://github.com/acme/new-name' },
    }],
  });
  assert.match(board, /上游已改名/);
  assert.match(board, /不会自动改/);
  assert.match(board, /不会自动收录|不添加/);
});

test('每日命令拒绝仓库内的生产路径，锁不会重入', () => {
  const ran = spawnSync(process.execPath, [path.join(root, 'scripts/crawler-daily.mjs')], {
    cwd: root, encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'production', GITHUB_TOKEN: '', TENCENT_AGENT_API_KEY: '',
      NLG_ENTRIES_PATH: 'data/entries.json',
      NLG_CRAWLER_PATH: path.join(os.tmpdir(), 'nlg-must-not-run', 'crawler.json'),
    },
  });
  assert.notEqual(ran.status, 0);
  assert.match(`${ran.stderr}`, /NLG_ENTRIES_PATH/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-lock-'));
  const lock = path.join(dir, 'crawler.json.lock');
  assert.equal(acquireLock(lock), true);
  assert.equal(acquireLock(lock), false);
  fs.rmSync(lock, { force: true });
  assert.equal(acquireLock(lock), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

function freeze(id, url) {
  return Object.freeze({
    id, slug: id, status: 'published', vault: 'tools', source: Object.freeze({ url }),
  });
}

function searchItems() {
  return [
    repo('gone', 'Gone', 'Already published repository with an English description here.', 90),
    repo('rejected', 'Rejected', english, 80),
    repo('pending-one', 'Same Name', chinese, 70),
    repo('forked', 'Forked copy of a popular project today.', english, 60, { fork: true }),
    repo('same-name', 'Same Name', 'Another repository that shares a title but is not the same project.', 50),
    repo('english', 'acme/english', english, 40, { avatar: 'https://avatars.githubusercontent.com/u/7' }),
    repo('chinese', 'acme/chinese', chinese, 30),
    repo('needs-readme', 'acme/needs-readme', '', 20),
  ];
}

function repo(name, title, description, stars, extra = {}) {
  return {
    name: title, full_name: `acme/${name}`, html_url: `https://github.com/acme/${name}`,
    description, stargazers_count: stars, fork: extra.fork === true, archived: false,
    topics: ['focus', 'timer'], language: 'JavaScript',
    owner: { login: 'acme', html_url: 'https://github.com/acme', avatar_url: extra.avatar || '' },
  };
}
