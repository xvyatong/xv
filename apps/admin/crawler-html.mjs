import { displayTitle, vaultName } from '../../shared/entries.mjs';
import { escapeHtml as e } from '../../shared/html.mjs';
import { entryTitleField, KINDS, kindLabel, VAULTS } from '../../shared/vaults.mjs';
import { renderDetail } from '../../templates/index.mjs';
import { ADAPTERS, MAX_SOURCES } from './feed-adapters.mjs';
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
  .crawl .bad { color:#8b2f24; }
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
  .crawl th:first-child { width:7%; } .crawl th:nth-child(2) { width:15%; } .crawl th:nth-child(3) { width:39%; }
  .crawl th:nth-child(4), .crawl th:nth-child(5) { width:13%; }
  .crawl tbody tr + tr td { border-top:1px solid var(--line); }
  .crawl tr:has(input:checked) { background:#f0f8f4; }
  .crawl input[type=checkbox] { width:1.18rem; min-height:0; height:1.18rem; accent-color:var(--jade); margin:.18rem; }
  .crawl .url { display:block; font-size:.77rem; color:#48695e; overflow-wrap:anywhere; }
  .crawl .source-list { display:grid; gap:.6rem; padding:0; margin:.8rem 0 0; list-style:none; }
  .crawl .source-list li { border-top:1px solid var(--line); padding:.55rem 0; }
  .crawl textarea { min-height:4.7rem; }
  .crawl code { overflow-wrap:anywhere; }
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
const adapterOptions = Object.entries(ADAPTERS).map(([id, value]) => [id, value.label]);
const js = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const hidden = (name, value) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const csrf = (session) => hidden('csrf', session.csrf);
const pill = (text, warn = false) => `<span class="pill${warn ? ' warn' : ''}">${e(text)}</span>`;
const safeNotice = (message) => message ? `<p role="alert" class="error">${e(message)}</p>` : '';

function frame(title, session, body, previewCss = false) {
  return page({ title: `${title} · 新生活指南管理`, session, styles: STYLES, previewCss,
    footer: '这里的来源、候选和预览均为私有。只有导入内容分支、人工合并 PR 并重建后，访客才会看到新条目。',
    body: `<div class="crawl">${body}</div>` });
}

function runButton(session, sourceId, text, disabled = false) {
  return `<form method="post" action="/crawler/run">${csrf(session)}${hidden('id', sourceId)}
    <button class="primary"${disabled ? ' disabled' : ''}>${e(text)}</button></form>`;
}

const timestamp = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short' });

function sourceStatus(state, source, session) {
  const batch = state.batches[source.id];
  const cooling = (batch?.retryAt || 0) > Date.now();
  const message = batch?.message || '';
  return `<li><div class="top">
    <div><strong>${e(source.name)}</strong> · ${pill(batch?.status === 'ok' ? '已完成' :
      batch?.status === 'error' ? '抓取失败' : batch?.status === 'wait' && cooling ? '等待重试' : '未运行', batch?.status === 'error')}
      <p class="muted">${e(message)}${cooling ? ` 可重试：${e(timestamp.format(batch.retryAt))}（上海）` : ''}</p>
    </div>
    <div class="actions"><a href="/crawler/sources?id=${e(source.id)}">编辑来源</a>
      ${runButton(session, source.id, batch?.status === 'error' || batch?.status === 'wait' ? '重试' : '抓取', cooling)}
    </div></div></li>`;
}

function metric(item) {
  if (item.rank !== null) return `#${item.rank} · 榜单`;
  if (item.metric === null || item.metric === undefined) return '无热度数据';
  const label = { stars: '星标', views: '播放', field: item.source.metricPath }[item.source.popularity];
  return `${item.metric.toLocaleString('zh-CN')} ${label}`;
}

export function crawlerPage({ state, session, search, message, running, items }) {
  const q = (search.get('q') || '').slice(0, 100);
  const source = search.get('source') || '';
  const vault = search.get('vault') || '';
  const status = search.get('status') || '';
  const targetVault = (item) => item.review?.entry.vault || item.source.vault;
  const ready = (item) => item.review?.approved && !item.duplicate;
  const approved = items.filter(ready).length;
  const shown = items.filter((item) =>
    (!q || [item.title, item.review?.entry ? displayTitle(item.review.entry) : '', item.url]
      .some((value) => value.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()))) &&
    (!source || item.source.id === source) && (!vault || targetVault(item) === vault) &&
    (!status || (status === 'reviewed' && ready(item)) ||
      (status === 'duplicate' && (item.duplicate || item.sibling)) ||
      (status === 'pending' && !item.review?.approved && !item.duplicate)));
  return frame('爬虫工作台', session, `
    <section class="hero"><p class="kicker">新生活指南 / 私有管理区</p><h1>爬虫工作台</h1>
      <p>从公开订阅找候选，在同一套分仓模板里预览。确认后可导出，由你开 PR，合并前访客看不到。</p></section>
    ${safeNotice(message)}
    <div class="stats">
      <div><strong>${state.sources.length}</strong><span class="muted">已配来源</span></div>
      <div><strong>${items.length}</strong><span class="muted">私有候选</span></div>
      <div><strong>${approved}</strong><span class="muted">可选导出</span></div>
    </div>
    <section class="panel">
      <div class="top"><div><h2>1. 抓取来源</h2><p class="muted">手动抓取，按来源用原始榜单或数值；没有热度就如实标注。</p></div>
        <div class="actions"><a class="button" href="/crawler/sources">配置来源</a>
        ${state.sources.length ? runButton(session, 'all', '运行全部来源', running) : ''}</div></div>
      ${state.sources.length ? `<details${state.sources.some((source) => state.batches[source.id]?.status === 'error') ? ' open' : ''}>
        <summary>查看各来源状态 / 重试</summary><ul class="source-list">
          ${state.sources.map((source) => sourceStatus(state, source, session)).join('')}
        </ul></details>` : '<p>还没有来源。点「配置来源」可从示例开始。</p>'}
    </section>
    <section class="panel">
      <div class="top"><div><h2>2. 审阅候选</h2><p class="muted">点「编辑预览」写中文摘要和标签，再确认。当前显示 ${shown.length} 条。</p></div></div>
      <form class="filters" method="get" action="/crawler">
        ${field('q', '标题或网址', q, 'maxlength="100" placeholder="搜索候选"')}
        ${select('source', '来源', [['', '全部来源'], ...state.sources.map((item) => [item.id, item.name])], source)}
        ${select('vault', '目标仓', [['', '全部仓'], ...VAULT_OPTIONS], vault)}
        ${select('status', '状态', [['', '全部状态'], ['pending', '待审阅'], ['reviewed', '已确认'], ['duplicate', '重复提示']], status)}
        <button>筛选</button>
      </form>
      ${shown.length ? `<form method="post" action="/crawler/export" class="grid">${csrf(session)}
        <div class="table-wrap"><table role="table" aria-label="候选审阅列表">
          <thead role="rowgroup"><tr role="row">${['选择', '来源', '标题 / 网址', '热度', '目标仓', '审阅'].map((head) => `<th scope="col" role="columnheader">${head}</th>`).join('')}</tr></thead>
          <tbody role="rowgroup">${shown.map((item) => `<tr role="row">
            <td role="cell" data-label="选择"><input type="checkbox" name="selection" value="${e(item.id)}"
              aria-label="选择 ${e(item.review?.entry ? displayTitle(item.review.entry) : item.title)}"${ready(item) ? '' : ' disabled'}></td>
            <td role="cell" data-label="来源">${e(item.source.name)}${item.stale ? '<p class="muted">上次保留</p>' : ''}</td>
            <td role="cell"><strong>${e(item.review?.entry ? displayTitle(item.review.entry) : item.title)}</strong>
              <a class="url" href="${e(item.url)}" rel="noreferrer" target="_blank">${e(item.url)}</a>
              ${item.duplicate || item.sibling ? `<p class="muted bad">${e(item.duplicate || `候选内${item.sibling}（请只选一条）`)}</p>` : ''}</td>
            <td role="cell" data-label="热度">${e(metric(item))}</td>
            <td role="cell" data-label="目标仓">${e(vaultName(targetVault(item)))}</td>
            <td role="cell" data-label="审阅">${item.duplicate ? pill('内容重复', true) :
              `${pill(ready(item) ? '已确认' : '待审阅')}<p><a href="/crawler/candidate?id=${e(item.id)}">编辑预览</a></p>`}</td>
          </tr>`).join('')}</tbody></table></div>
        <div class="actions"><button type="submit" class="primary"${shown.some(ready) ? '' : ' disabled'}>导出所选条目</button>
          <span class="muted">下载新增条目 JSON；不改现有内容、不提交、不自动发布。</span></div>
      </form>` : '<p>没有符合条件的候选。先运行来源，或清除筛选。</p>'}
    </section>`);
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
      <p>最多配置 ${MAX_SOURCES} 个。只读取支持的公开订阅或列表 API；普通网页不能使用。</p>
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
        <span class="url">${e(item.url)}</span></div><div class="actions"><a href="/crawler/sources?id=${e(item.id)}">编辑</a>
        <form method="post" action="/crawler/sources" onsubmit="return confirm('删除这个来源及其私有候选和预览？')">
          ${csrf(session)}${hidden('id', item.id)}${hidden('action', 'remove')}<button>删除来源</button></form></div></div></li>`).join('')}</ul>` :
      '<p class="muted">还没有来源。</p>'}</section>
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
  return frame('编辑预览', session, `
    <p><a href="/crawler">← 返回候选</a></p>
    <section class="panel"><h1>编辑预览</h1>
      <p>${e(candidate.source.name)} · ${e(metric(candidate))} · ${e(candidate.title)}</p>
      <a class="url" href="${e(candidate.url)}" target="_blank" rel="noreferrer">${e(candidate.url)}</a>
      ${candidate.context ? `<p class="muted">上游备注：${e(candidate.context)}</p>` : ''}
      ${safeNotice(message)}
      <form class="grid" method="post" action="/crawler/candidate" data-crawl-editor>
        ${csrf(session)}${hidden('id', candidate.id)}
        <div class="split">${select('vault', '目标仓', VAULT_OPTIONS, draft.vault)}
          ${select('kind', '条目种类', kindOptions(draft.vault), draft.kind)}</div>
        ${field('title', '给访客看的中文标题', draft[entryTitleField(draft.vault)], 'required maxlength="80"')}
        ${field('slug', '网址短名（英文小写、数字、短横线）', draft.slug, 'required maxlength="100"')}
        ${area('summary_zh', '用中文写一句你的推荐理由（最多 500 字）', draft.summary_zh, 3)}
        ${field('tags', '2 到 5 个标签，用逗号分开', (draft.tags || []).join('，'), 'required maxlength="160"')}
        <div class="actions"><button class="primary">更新访客预览</button>
          <span class="muted">更新后需要重新确认。来源链接固定，不加载上游媒体。</span></div>
      </form>
    </section>
    ${candidate.review && canApprove ? `<section class="panel"><div class="top">
      <div><h2>访客样式预览</h2><p class="muted">${candidate.review.approved ? '已确认 · 返回列表勾选导出' : '仍是私有预览 · 看完再确认'}</p></div>
      <form class="actions" method="post" action="/crawler/candidate">
        ${csrf(session)}${hidden('id', candidate.id)}${hidden('rev', candidate.review.rev)}
        ${!candidate.review.approved ? '<button class="primary" name="action" value="approve">确认供导出</button>' : ''}
        <button name="action" value="revoke">清除预览</button>
      </form></div>${renderDetail(candidate.review.entry, { preview: true, vaultHref: '/crawler' })}</section>` : ''}
    ${kindScript()}`, true);
}
