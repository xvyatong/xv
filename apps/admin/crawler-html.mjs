import { vaultName } from '../../shared/entries.mjs';
import { escapeHtml as e } from '../../shared/html.mjs';
import { entryTitleField, KINDS, kindLabel, VAULTS } from '../../shared/vaults.mjs';
import { renderDetail } from '../../templates/index.mjs';
import { ADAPTERS, MAX_SOURCES } from './feed-adapters.mjs';
import { isBuiltinGithubSource } from './github-repo.mjs';
import { describeCron } from './module-schedule.mjs';
import { area, field, kindOptions, page, select } from './html.mjs';

const STYLES = `
  .crawl { display:grid; gap:1.05rem; padding:.45rem 0 1rem; }
  .crawl p { line-height:1.6; margin:.25rem 0; }
  .crawl h2 { font-size:1.12rem; margin:.1rem 0 .45rem; }
  .crawl h1 { font-size:clamp(1.65rem, 3.8vw, 2.45rem); letter-spacing:-.03em; margin:.3rem 0; }
  .crawl .hero { border-radius:1.2rem; background:linear-gradient(115deg,#113e38,#21584d); color:#f4fffa; padding:clamp(1.1rem, 4vw, 2.1rem); }
  .crawl .kicker { font-size:.75rem; font-weight:700; letter-spacing:.11em; }
  .crawl .hero p { color:#d5eee4; }
  .crawl .panel { min-width:0; border:1px solid var(--line); background:white; border-radius:1rem; padding:clamp(.85rem, 2.6vw, 1.3rem); }
  .crawl .actions { display:flex; flex-wrap:wrap; gap:.55rem .8rem; align-items:center; }
  .crawl .top { display:flex; flex-wrap:wrap; justify-content:space-between; gap:.65rem; align-items:center; }
  .crawl .button { display:inline-flex; align-items:center; text-decoration:none; color:var(--jade); }
  .crawl .muted { color:var(--soft); font-size:.88rem; }
  .crawl .pill { font-size:.8rem; display:inline-block; white-space:nowrap; border-radius:999px; padding:.18rem .55rem; background:#edf5f1; color:#19493c; }
  .crawl .pill.warn { background:#fff1df; color:#753f12; }
  .crawl .stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:.55rem; }
  .crawl .stats div { background:#e9f2ee; border-radius:.85rem; padding:.62rem .8rem; }
  .crawl .stats strong { display:block; font-size:1.32rem; line-height:1.25; }
  .crawl .filters { display:grid; gap:.55rem; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:end; margin:.85rem 0; }
  .crawl .table-wrap { min-width:0; border:1px solid var(--line); border-radius:.75rem; overflow:hidden; }
  .crawl table { width:100%; table-layout:fixed; border-collapse:collapse; text-align:left; font-size:.9rem; }
  .crawl th, .crawl td { vertical-align:top; padding:.72rem .62rem; overflow-wrap:anywhere; }
  .crawl th { background:#edf4f0; color:#23493e; font-weight:650; }
  .crawl th:first-child { width:13%; } .crawl th:nth-child(2) { width:15%; } .crawl th:nth-child(3) { width:36%; }
  .crawl th:nth-child(4), .crawl th:nth-child(5) { width:13%; }
  .crawl tbody tr + tr td { border-top:1px solid var(--line); }
  .crawl .url { display:block; font-size:.77rem; color:#48695e; overflow-wrap:anywhere; }
  .crawl .source-list { display:grid; gap:.6rem; padding:0; margin:.8rem 0 0; list-style:none; }
  .crawl .source-list li { border-top:1px solid var(--line); padding:.55rem 0; }
  .crawl textarea { min-height:4.7rem; }
  .crawl code, .crawl pre { overflow-wrap:anywhere; white-space:pre-wrap; }
  .crawl img { display:block; max-width:100%; height:auto; }
  .crawl .module-row { display:grid; gap:.45rem .8rem; border-top:1px solid var(--line); padding:.8rem 0; }
  .crawl .module-row .check { display:flex; gap:.6rem; align-items:flex-start; color:var(--ink); font-size:1rem; }
  .crawl input[type="checkbox"] { width:1.15rem; min-height:1.15rem; margin-top:.2rem; padding:0; accent-color:var(--jade); }
  @media(min-width:740px) { .crawl .module-row { grid-template-columns:minmax(0,1.4fr) minmax(12rem,auto); align-items:center; } }
  @media(min-width:740px) { .crawl .filters { grid-template-columns:1.7fr repeat(3,minmax(0,1fr)) auto; } }
  @media(max-width:680px) {
    .crawl table, .crawl tbody { display:block; }
    .crawl thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .crawl tbody tr { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.2rem .65rem; padding:.65rem; }
    .crawl tbody tr + tr { border-top:1px solid var(--line); }
    .crawl td, .crawl tbody tr + tr td { display:block; border:0; padding:.25rem; }
    .crawl td:nth-child(3) { grid-column:1/-1; grid-row:1; }
    .crawl td[data-label]::before { content:attr(data-label); display:block; font-size:.72rem; color:var(--soft); margin-bottom:.12rem; }
  }
`;

const VAULT_OPTIONS = VAULTS.map((vault) => [vault.id, vault.nameZh]);
const STATUSES = [
  ['published', '已收录'], ['pending', '待审核'], ['rejected', '已驳回'],
  ['draft', '草稿'], ['archived', '已归档'],
];
const adapterOptions = Object.entries(ADAPTERS).map(([id, value]) => [id, value.label]);
const js = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const hidden = (name, value) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const csrf = (session) => hidden('csrf', session.csrf);
const pill = (text, warn = false) => `<span class="pill${warn ? ' warn' : ''}">${e(text)}</span>`;
const safeNotice = (message) => message ? `<p role="alert" class="error">${e(message)}</p>` : '';

function frame(title, session, body, previewCss = false) {
  return page({ title: `${title} · 新生活指南管理`, session, styles: STYLES, previewCss,
    footer: '抓取和预览不改变访客内容。只有确认收录的条目会进入访客站的下一次构建。',
    body: `<div class="crawl">${body}</div>` });
}

function runButton(session, sourceId, text, filter, disabled = false) {
  return `<form method="post" action="/crawler/run${filter}">${csrf(session)}${hidden('id', sourceId)}
    <button class="primary"${disabled ? ' disabled' : ''}>${e(text)}</button></form>`;
}

const timestamp = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short' });

function sourceStatus(state, source, session, filter) {
  const batch = state.batches[source.id];
  const cooling = (batch?.retryAt || 0) > Date.now();
  const message = batch?.message || '';
  return `<li><div class="top">
    <div><strong>${e(source.name)}</strong> · ${pill(batch?.status === 'ok' ? '已完成' :
      batch?.status === 'error' ? '抓取失败' : batch?.status === 'wait' && cooling ? '等待重试' : '未运行', batch?.status === 'error')}
      <p class="muted">${e(message)}${cooling ? ` 可重试：${e(timestamp.format(batch.retryAt))}（上海）` : ''}</p>
    </div>
    <div class="actions">${source.builtin ? '<a href="/crawler/modules/github">到采集模块开始</a>'
      : `<a href="/crawler/sources?id=${e(source.id)}">编辑来源</a>
      ${runButton(session, source.id, batch?.status === 'error' || batch?.status === 'wait' ? '重试' : '抓取', filter, cooling)}`}
    </div></div></li>`;
}

function metric(item) {
  if (item.rank !== null && item.rank !== undefined) return `#${item.rank} · 榜单`;
  if (item.metric === null || item.metric === undefined) return '无热度数据';
  const label = { stars: '星标', views: '播放', field: item.source.metricPath }[item.source.popularity];
  return `${item.metric.toLocaleString('zh-CN')} ${label}`;
}

export function crawlerPage({ state, session, search, message, running, items, modules = null }) {
  const q = (search.get('q') || '').slice(0, 100);
  const source = search.get('source') || '';
  const vault = search.get('vault') || '';
  const status = search.get('status') || '';
  const filter = search.size ? `?${e(search.toString())}` : '';
  const note = (search.get('module_note') || '').slice(0, 200);
  const sourceStep = modules ? '2' : '1';
  const tableStep = modules ? '3' : '2';
  const sources = new Map(state.sources.map((item) => [item.id, item.name]));
  for (const item of items) sources.set(item.source.id, item.source.name);
  const shown = items.filter((item) =>
    (!q || [item.title, item.url]
      .some((value) => value.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()))) &&
    (!source || item.source.id === source) && (!vault || item.vault === vault) &&
    (!status || item.status === status));
  return frame('爬虫工作台', session, `
    <section class="hero"><p class="kicker">新生活指南 / 私有管理区</p><h1>爬虫工作台</h1>
      <p>已收录和新抓取的候选都在这张表。待审核的内容不会公开，确认收录后才会进入访客站。</p>
      ${dailyLine(state)}</section>
    ${safeNotice(message || note)}
    ${modules ? moduleBoard(modules, session) : ''}
    <div class="stats">
      <div><strong>${items.length}</strong><span class="muted">全部条目</span></div>
      <div><strong>${items.filter((item) => item.status === 'published').length}</strong><span class="muted">已收录</span></div>
      <div><strong>${items.filter((item) => item.status === 'pending').length}</strong><span class="muted">待审核</span></div>
    </div>
    <section class="panel">
      <div class="top"><div><h2>${sourceStep}. 抓取来源</h2><p class="muted">手动抓取，按来源用原始榜单或数值；没有热度就如实标注。</p></div>
        <div class="actions"><a class="button" href="/crawler/sources">配置来源</a>
        ${state.sources.some((source) => !isBuiltinGithubSource(source)) ? runButton(session, 'all', '运行全部来源', filter, running) : ''}</div></div>
      ${state.sources.length ? `<details${state.sources.some((source) => state.batches[source.id]?.status === 'error') ? ' open' : ''}>
        <summary>查看各来源状态 / 重试</summary><ul class="source-list">
          ${state.sources.map((source) => sourceStatus(state, source, session, filter)).join('')}
        </ul></details>` : '<p>还没有自建来源。勾选 GitHub 后点「开始」即可采集，不必先保存搜索。其他网站可以点「配置来源」。</p>'}
    </section>
    <section class="panel">
      <div class="top"><div><h2>${tableStep}. 全部条目</h2><p class="muted">点「审阅候选」编辑并预览，满意后点「确认收录」。当前显示 ${shown.length} 条。</p></div>
        <a href="/edit">手工添加条目</a></div>
      <form class="filters" method="get" action="/crawler">
        ${field('q', '标题或网址', q, 'maxlength="100" placeholder="搜索条目"')}
        ${select('source', '来源', [['', '全部来源'], ...sources], source)}
        ${select('vault', '目标仓', [['', '全部仓'], ...VAULT_OPTIONS], vault)}
        ${select('status', '状态', [['', '全部状态'], ...STATUSES], status)}
        <button>筛选</button>
      </form>
      ${shown.length ? `<div class="table-wrap"><table role="table" aria-label="全部条目列表">
          <thead role="rowgroup"><tr role="row">${['状态', '来源', '标题 / 网址', '热度', '目标仓', '操作'].map((head) => `<th scope="col" role="columnheader">${head}</th>`).join('')}</tr></thead>
          <tbody role="rowgroup">${shown.map((item) => `<tr role="row">
            <td role="cell" data-label="状态">${pill(STATUSES.find(([id]) => id === item.status)?.[1] || item.status, item.status === 'rejected')}</td>
            <td role="cell" data-label="来源">${e(item.source.name)}</td>
            <td role="cell"><strong>${e(item.title)}</strong>
              ${linkNote(item.linkCheck)}
              ${item.url ? `<a class="url" href="${e(item.url)}" rel="noreferrer" target="_blank">${e(item.url)}</a>` : ''}
              ${item.linkCheck?.status === 'renamed' && item.linkCheck.suggestedUrl
                ? `<span class="url">建议新地址：${e(item.linkCheck.suggestedUrl)}（不会自动改）</span>` : ''}</td>
            <td role="cell" data-label="热度">${e(metric(item))}</td>
            <td role="cell" data-label="目标仓">${e(vaultName(item.vault))}</td>
            <td role="cell" data-label="操作"><a href="${e(item.editHref)}">${item.status === 'pending' ?
              '审阅候选' : item.status === 'rejected' ? '查看候选' : '编辑条目'}</a></td>
          </tr>`).join('')}</tbody></table></div>` : '<p>没有符合条件的条目。可以运行来源，或清除筛选。</p>'}
    </section>`);
}

function moduleBoard(modules, session) {
  const rows = modules.rows || [];
  return `<section class="panel" id="crawler-modules">
    <div class="top"><div><h2>1. 采集模块</h2>
      <p class="muted">每个已安装的模块一行。勾选 GitHub 后点「开始」即可采集，不必先保存搜索来源。也可以一起打开自动运行。暂停会停掉正在跑的这一轮，并关掉自动运行，直到你点恢复。</p>
      <p class="muted">打开自动后，只要这个管理站开着，就会按时间表跑。默认每天早上 8:00（上海）。服务器上另挂的定时命令不会跟着暂停。</p>
    </div></div>
    ${safeNotice(modules.error)}
    ${modules.busy ? '<p class="muted">有别的抓取正在写同一份数据，请等它结束再点开始。</p>' : ''}
    <form id="module-bulk" method="post" action="/crawler/modules">${csrf(session)}
      <div class="actions"><button class="primary" name="action" value="start">开始所选</button>
        <button name="action" value="enable-auto">打开所选的自动运行</button></div>
    </form>
    ${rows.length ? rows.map((row) => moduleRow(row, session)).join('') : '<p>还没有安装采集模块。</p>'}
  </section>`;
}

function moduleRow(row, session) {
  const pausing = row.stopping;
  const showPause = row.running || pausing || !row.paused;
  const action = showPause ? 'pause' : 'resume';
  const label = pausing ? '正在停' : showPause ? '暂停' : '恢复';
  const status = row.stopping ? '正在停' : row.running ? (row.paused ? '正在运行（自动仍关着）' : '正在运行')
    : row.paused ? '已暂停' : row.auto ? '自动开着' : '未在运行';
  const last = row.lastRun?.at
    ? `上次 ${timestamp.format(row.lastRun.at)}（上海）：${row.lastRun.message || ''}`
    : '还没有从这里跑过。';
  return `<article class="module-row">
    <div><label class="check"><input form="module-bulk" type="checkbox" name="module" value="${e(row.id)}">
      <span><strong>${e(row.name)}</strong> · ${e(row.version)}<br>
      <span class="muted">${e(status)} · ${e(describeCron(row.cron))}${row.enabled === false ? ' · 已停用' : ''}</span></span></label>
      ${row.summary ? `<p class="muted">${e(row.summary)}</p>` : ''}
      <p class="muted">${e(last)}</p></div>
    <div class="actions">
      <form method="post" action="/crawler/modules">${csrf(session)}${hidden('module', row.id)}${hidden('action', 'start')}
        <button class="primary"${row.running || pausing ? ' disabled' : ''}>开始</button></form>
      <form method="post" action="/crawler/modules">${csrf(session)}${hidden('module', row.id)}${hidden('action', action)}
        <button${pausing ? ' disabled' : ''}>${e(label)}</button></form>
      <form method="post" action="/crawler/modules">${csrf(session)}${hidden('module', row.id)}
        ${hidden('action', row.auto ? 'auto-off' : 'auto-on')}
        <button>${row.auto ? '关闭自动' : '打开自动'}</button></form>
      ${row.capabilities?.includes('settings') ? `<a class="button" href="/crawler/modules/${e(row.id)}">设置</a>` : ''}
    </div></article>`;
}

export function moduleSettingsPage({
  module, record, session, message = '', saved = false, imported = false, jsonText = '', templateText = '',
}) {
  const settings = record.settings || {};
  const fields = Object.entries(module.schema?.properties || {}).map(([key, prop]) => {
    const bounds = prop.type === 'integer'
      ? `inputmode="numeric" min="${Number(prop.minimum)}" max="${Number(prop.maximum)}"`
      : 'maxlength="80"';
    const help = prop.help ? `<p class="muted">${e(prop.help)}</p>` : '';
    return `${field(key, prop.title || key, String(settings[key] ?? prop.default ?? ''), bounds)}${help}`;
  }).join('');
  const advanced = jsonText || JSON.stringify(settings, null, 2);
  return frame(`${module.name} · 设置`, session, `
    <p><a href="/crawler">← 返回工作台</a></p>
    <section class="panel"><h1>${e(module.name)}</h1>
      ${module.summary ? `<p>${e(module.summary)}</p>` : ''}
      <p class="muted">令牌和密钥仍在服务器的环境文件里。这里只保存搜索词、数字和时间表，不能写命令。没有自建 GitHub 来源时，点开始会用默认搜索词。</p>
      ${saved ? '<p class="banner">已保存。</p>' : ''}
      ${imported ? '<p class="banner">已导入。勾选 GitHub 后点开始，就会按这个方案采集。</p>' : ''}
      ${safeNotice(message)}
      <form method="post" action="/crawler/modules/${e(module.id)}" class="grid">
        ${csrf(session)}${hidden('action', 'save')}
        ${fields}
        ${field('cron', '自动运行时间', record.cron || '0 8 * * *', 'required maxlength="80" spellcheck="false" autocomplete="off"')}
        <p class="muted">五段时间，按上海时间。0 8 * * * 表示每天早上 8:00。管理站开着才会到点运行。</p>
        <div class="actions"><button class="primary">保存设置</button></div>
      </form>
    </section>
    <section class="panel"><h2>高级 JSON</h2>
      <p class="muted">只改这一模块自己的设置。保存前会按模块规定的格式检查，对不上就不保存。</p>
      <form method="post" action="/crawler/modules/${e(module.id)}" class="grid">
        ${csrf(session)}${hidden('action', 'json')}${hidden('cron', record.cron || '0 8 * * *')}
        ${area('json', 'JSON 设置', advanced, 8)}
        <div class="actions"><button>保存 JSON</button></div>
      </form>
    </section>
    ${module.template ? templatePanel(module, session, templateText) : ''}`);
}

function templatePanel(module, session, templateText) {
  return `<section class="panel"><h2>采集方案</h2>
      <p>可以把当前搜索词、待审条数、最近更新天数和时间表存成一个 JSON 文件，换一台机器时再导入。文件里没有令牌。不导入也能用：勾选 GitHub 后点开始，就会按默认热门搜索采集。</p>
      <p class="muted">运行时固定排除 fork 和已归档，按星标从高到低，并只留最近有更新的仓库。已保存的 GitHub 来源优先于这份默认搜索。</p>
      <div class="actions"><a class="button" href="/crawler/modules/${e(module.id)}/template">下载当前方案</a></div>
      <form method="post" action="/crawler/modules/${e(module.id)}" class="grid">
        ${csrf(session)}${hidden('action', 'import')}
        <label>选择方案文件<input type="file" accept="application/json,.json" data-template-file></label>
        <p class="muted">选中文件后会填进下面的文本框。也可以直接粘贴，再点导入。格式不对就不会改现有设置和候选。</p>
        ${area('template', '方案 JSON', templateText, 10)}
        <div class="actions"><button class="primary">导入方案</button></div>
      </form>
      <script>
        const templateFile = document.querySelector('[data-template-file]');
        const templateBox = document.querySelector('[name=template]');
        templateFile?.addEventListener('change', () => {
          const chosen = templateFile.files && templateFile.files[0];
          if (!chosen || !templateBox) return;
          const reader = new FileReader();
          reader.onload = () => { templateBox.value = String(reader.result || ''); };
          reader.readAsText(chosen);
        });
      </script>
    </section>`;
}

export function moduleMissingPage(session) {
  return frame('没有这个模块', session, `<p><a href="/crawler">← 返回工作台</a></p><p>没有这个采集模块。</p>`);
}

function dailyLine(state) {
  const daily = state.daily;
  if (!daily?.at) return '<p class="muted">每日任务尚未运行。它只检查链接、补充待审，不会自动收录。</p>';
  const link = daily.link || {};
  const discover = daily.discover || {};
  const explain = daily.explain || {};
  const detail = discover.error || discover.message || '';
  return `<p class="muted">上次每日任务 ${e(timestamp.format(daily.at))}（上海）：检查 ${Number(link.checked) || 0} 条链接，待处理 ${Number(link.needsReview) || 0} 条；新增待审 ${Number(discover.added) || 0} 条；中文说明 ${Number(explain.written) || 0} 条。${detail ? e(detail) : ''}</p>`;
}

function linkNote(check) {
  if (!check) return '';
  if (check.needsReview) return pill('链接待处理', true);
  if (check.status === 'renamed') return pill('上游已改名', true);
  if (check.status === 'archived') return pill('上游已归档', true);
  return '';
}

function imageFigures(urls) {
  const safe = (Array.isArray(urls) ? urls : []).map((url) => {
    const href = String(url || '').trim();
    return /^https?:\/\//i.test(href) && !/^https?:\/\/[^/]*@/i.test(href) ? href : '';
  }).filter(Boolean);
  if (!safe.length) return '';
  return `<div class="entry-figures">${safe.map((url) => `<img src="${e(url)}" alt="" />`).join('')}</div>`;
}

function originals(candidate, draft) {
  const original = candidate.english?.original || candidate.context || '';
  const primary = candidate.english?.primary === true;
  const skipped = candidate.english?.primary === false;
  const chinese = candidate.explanation?.summaryZh || '';
  const body = candidate.explanation?.bodyZh || draft?.body_md || '';
  const reason = candidate.explanation?.reason || '';
  const note = skipped ? '这条不是英文为主，没有调用腾讯云。'
    : chinese ? '中文说明在上面，按来源、能干什么、怎么用、去哪下载写短。英文原文留在下面。'
      : reason === 'unconfigured' ? '未配置腾讯云密钥，还没有中文说明。英文原文保留。'
        : reason === 'failed' ? '腾讯云这次没有写成说明。可以手写，英文原文仍保留。'
          : '英文项目会写成简短中文说明。确认收录前可以先改。';
  const license = candidate.github?.license;
  const meta = candidate.github
    ? `${license && license !== 'NOASSERTION' ? `许可证 ${license}` : '未见许可证'}${candidate.github.archived ? ' · 上游已归档' : ''}`
    : '';
  const images = Array.isArray(draft?.image_urls) && draft.image_urls.length
    ? draft.image_urls
    : candidate.images;
  return `<h2>中文说明</h2>
    <p class="muted">${e(note)}</p>
    ${chinese ? `<p>${e(chinese)}</p>` : ''}
    ${body ? `<pre>${e(body)}</pre>` : ''}
    ${imageFigures(images)}
    <h2>${primary ? '英文原文' : '原文'}</h2>
    <p>${original ? e(original) : '没有可用的原文。'}</p>
    ${meta ? `<p class="muted">${e(meta)}</p>` : ''}`;
}

function kindScript(extra = '') {
  return `<script>
    const form = document.querySelector('[data-crawl-editor]');
    const kinds = ${js(KINDS)};
    const vault = form.elements.vault;
    const kind = form.elements.kind;
    const fillKinds = (selected = kind.value) => kind.replaceChildren(
      ...kinds[vault.value].map(item => new Option(item.label, item.id, false, item.id === selected))
    );
    vault.addEventListener('change', () => fillKinds());
    ${extra}
  </script>`;
}

export function settingsPage({ state, session, source, message }) {
  const values = source || { adapter: 'github', vault: 'tools', kind: 'tool', popularity: 'stars' };
  const locales = Object.fromEntries(Object.entries(ADAPTERS).map(([id, item]) =>
    [id, { popularity: item.popularity, example: item.example, vault: item.vault, kind: item.kind }]));
  return frame('配置来源', session, `<p><a href="/crawler">← 返回工作台</a></p>
    <section class="panel"><div class="top"><h1>${values.id ? '编辑来源' : '配置来源'}</h1>
      ${values.id ? '<a href="/crawler/sources">＋ 添加新来源</a>' : ''}</div>
      <p>最多配置 ${MAX_SOURCES} 个。只读取支持的公开订阅或列表 API；普通网页不能使用。GitHub 采集不用先在这里保存来源，勾选后点开始即可。</p>
      ${safeNotice(message)}
      <form method="post" action="/crawler/sources" class="grid" data-crawl-editor>
        ${csrf(session)}${hidden('id', values.id || '')}
        <div class="split">${field('name', '自定义名称', values.name, 'required maxlength="60" placeholder="例：开源效率工具"')}
          ${select('adapter', '来源格式', adapterOptions, values.adapter)}</div>
        ${field('url', '公开订阅或列表网址（HTTPS）', values.url, 'required maxlength="2048" placeholder="https://"')}
        <div class="actions"><button type="button" data-example>填入该格式示例</button>
        <span class="muted">自有 RSS/JSON 需管理员在服务器允许该主机。</span></div>
        <div class="split">${select('vault', '默认目标仓', VAULT_OPTIONS, values.vault)}
          ${select('kind', '默认条目种类', kindOptions(values.vault), values.kind)}</div>
        <div class="split">${select('popularity', '热度如何表示', ADAPTERS[values.adapter]?.popularity || [], values.popularity)}
          ${field('metricPath', 'JSON 数值字段（仅选该项时）', values.metricPath, 'maxlength="131" placeholder="例：stats.views"')}</div>
        <p class="muted">只有真实的榜单才选「按来源榜单顺序」，不要把最近发布顺序当成热度。更改抓取规则会清空该来源旧候选和预览。</p>
        <div class="actions"><button class="primary">保存来源</button></div>
      </form>
    </section>
    <section class="panel"><h2>已配置的来源</h2>${state.sources.length ? `<ul class="source-list">${state.sources.map((item) =>
      `<li><div class="top"><div><strong>${e(item.name)}</strong> · ${e(vaultName(item.vault))}
        <span class="url">${e(item.url)}</span>${item.builtin ? '<p class="muted">内置搜索。改搜索词请到 GitHub 采集的设置。</p>' : ''}</div><div class="actions">${item.builtin
        ? `<a href="/crawler/modules/github">改搜索设置</a>`
        : `<a href="/crawler/sources?id=${e(item.id)}">编辑</a>`}
        <form method="post" action="/crawler/sources" onsubmit="return confirm('删除这个来源及其私有候选和预览？')">
          ${csrf(session)}${hidden('id', item.id)}${hidden('action', 'remove')}<button>删除来源</button></form></div></div></li>`).join('')}</ul>` :
      '<p class="muted">还没有自建来源。GitHub 采集勾选后点开始即可。</p>'}</section>
    ${kindScript(`
      const formats = ${js(locales)};
      const adapter = form.elements.adapter;
      const example = form.querySelector('[data-example]');
      function sync(change) {
        const format = formats[adapter.value];
        example.disabled = !format.example;
        if (change) {
          form.elements.popularity.replaceChildren(...format.popularity.map(([id, label]) => new Option(label, id)));
          vault.value = format.vault;
          fillKinds(format.kind);
        }
      }
      adapter.addEventListener('change', () => sync(true));
      example.addEventListener('click', () => { form.elements.url.value = formats[adapter.value].example; });
      sync(false);
    `)}`);
}

export function candidatePage({ candidate, session, draft, message, canApprove = false }) {
  return frame('审阅候选', session, `
    <p><a href="/crawler">← 返回全部条目</a></p>
    <section class="panel"><div class="top"><h1>审阅候选</h1>
      <form method="post" action="/crawler/candidate">
        ${csrf(session)}${hidden('id', candidate.id)}
        ${candidate.rejected ? '<button name="action" value="reopen">恢复待审</button>' :
          '<button name="action" value="reject">驳回候选</button>'}
      </form></div>
      <p>${e(candidate.source.name)} · ${e(metric(candidate))} · ${e(candidate.title)}</p>
      <a class="url" href="${e(candidate.url)}" target="_blank" rel="noreferrer">${e(candidate.url)}</a>
      ${originals(candidate, draft)}
      ${safeNotice(message)}
      ${candidate.rejected ? '<p class="muted">已驳回，访客看不到。恢复待审后可以继续编辑。</p>' :
        `<form class="grid" method="post" action="/crawler/candidate" data-crawl-editor>
        ${csrf(session)}${hidden('id', candidate.id)}
        <div class="split">${select('vault', '目标仓', VAULT_OPTIONS, draft.vault)}
          ${select('kind', '条目种类', kindOptions(draft.vault), draft.kind)}</div>
        ${field('title', '给访客看的中文标题', draft[entryTitleField(draft.vault)], 'required maxlength="80"')}
        ${field('name_en', '英文名（保留原文专名，可空）', draft.name_en || '', 'maxlength="120"')}
        ${field('slug', '网址短名（英文小写、数字、短横线）', draft.slug, 'required maxlength="100"')}
        ${area('summary_zh', '一句中文说明（最多 500 字）', draft.summary_zh, 3)}
        ${area('body_md', '分节说明：来源、能干什么、怎么用、去哪下载。中文在上。', draft.body_md || '', 8)}
        ${field('tags', '2 到 5 个标签，用逗号分开', (draft.tags || []).join('，'), 'required maxlength="160"')}
        ${area('image_urls', '配图热链，每行一个。原项目有图就全部留下，没有就空着。只存网址，不下载。', (draft.image_urls || []).join('\n'), 6)}
        <div class="actions"><button class="primary">更新访客预览</button>
          <span class="muted">保存预览不会收录。图片只热链，不下载、不入库。</span></div>
      </form>`}
    </section>
    ${candidate.review && canApprove && !candidate.rejected ? `<section class="panel"><div class="top">
      <div><h2>访客样式预览</h2><p class="muted">目前仍是待审核。收录后，访客站下次构建就会包含这条。</p></div>
      <form class="actions" method="post" action="/crawler/candidate">
        ${csrf(session)}${hidden('id', candidate.id)}${hidden('rev', candidate.review.rev)}
        <button class="primary" name="action" value="approve">确认收录</button>
      </form></div>${renderDetail(candidate.review.entry, { preview: true, vaultHref: '/crawler' })}</section>` : ''}
    ${candidate.rejected ? '' : kindScript()}`, true);
}
