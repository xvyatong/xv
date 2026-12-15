import { escapeHtml } from '../../shared/html.mjs';
import { displayTitle } from '../../shared/entries.mjs';
import {
  ARTIFACT_STATUSES,
  ARTIFACT_TYPES,
  DEMAND_STATUSES,
  KINDS,
  PUBLISH_STATUSES,
  VAULTS,
} from '../../shared/vaults.mjs';
import { renderCard, renderDetail } from '../../templates/index.mjs';

const ADMIN_CSS = `
  :root { color-scheme: light; --ink:#15241f; --soft:#3d524a; --line:rgba(21,36,31,.14); --jade:#145249; --paper:#f4f8f6; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Noto Sans SC", "Segoe UI", sans-serif; color: var(--ink); background: var(--paper); }
  header, main, .foot { width: min(960px, calc(100% - 2rem)); margin: 0 auto; }
  header { display: flex; flex-wrap: wrap; gap: .75rem 1rem; align-items: center; padding: 1rem 0; }
  header a { color: var(--jade); }
  header form { margin-left: auto; }
  h1 { font-size: 1.6rem; margin: 0 0 .5rem; }
  a { color: var(--jade); }
  button, .button { min-height: 2.75rem; border-radius: .7rem; border: 1px solid var(--line); background: white; padding: 0 1rem; font: inherit; cursor: pointer; }
  button.primary { background: var(--jade); color: white; border-color: var(--jade); }
  label { display: grid; gap: .35rem; font-size: .92rem; color: var(--soft); }
  input, select, textarea { width: 100%; min-height: 2.75rem; border: 1px solid var(--line); border-radius: .7rem; padding: .55rem .7rem; font: inherit; color: var(--ink); background: white; }
  textarea { min-height: 8rem; resize: vertical; }
  .grid { display: grid; gap: .8rem; }
  .split { display: grid; gap: .8rem; grid-template-columns: 1fr; }
  @media (min-width: 720px) { .split { grid-template-columns: 1fr 1fr; } }
  .error { background: #fff4f0; border: 1px solid #e7b2a4; border-radius: .8rem; padding: .8rem 1rem; }
  .banner { background: white; border: 1px solid var(--line); border-radius: .8rem; padding: .8rem 1rem; }
  .admin-item { margin: 1rem 0 1.4rem; }
  .admin-meta { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin: 0 0 .4rem; font-size: .9rem; }
  fieldset { border: 1px solid var(--line); border-radius: .9rem; padding: .9rem; }
  legend { padding: 0 .3rem; }
  .foot { color: var(--soft); font-size: .85rem; padding: 2rem 0 3rem; }
  .login { width: min(28rem, calc(100% - 2rem)); margin: 8vh auto; }
`;

export function page({
  title, body, session, previewCss = false, styles = '',
  footer = '口令 + 会话只是这一版。后面换成 Passkey。这里写入共享内容 JSON；访客站只读，点赞不写进条目。',
}) {
  const nav = session
    ? `<header>
        <a href="/">全部条目</a>
        <a href="/edit">新条目</a>
        <a href="/crawler">爬虫工作台</a>
        <form method="post" action="/logout">
          <input type="hidden" name="csrf" value="${escapeHtml(session.csrf)}" />
          <button type="submit">退出</button>
        </form>
      </header>`
    : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,560&family=Noto+Sans+SC:wght@400;500&family=Noto+Serif+SC:wght@560&display=swap" rel="stylesheet" />
  ${previewCss ? '<link rel="stylesheet" href="/assets/vault.css" />' : ''}
  <style>${ADMIN_CSS}${styles}</style>
</head>
<body>
  ${nav}
  <main>${body}</main>
  <p class="foot">${escapeHtml(footer)}</p>
</body>
</html>`;
}

export function loginPage(error) {
  return page({
    title: '登录 · 新生活指南管理',
    body: `<section class="login">
      <h1>管理登录</h1>
      <p>只给站点主人。口令放在服务器环境变量里，不写进页面。</p>
      ${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
      <form class="grid" method="post" action="/login">
        <label>管理口令
          <input type="password" name="password" autocomplete="current-password" required />
        </label>
        <button class="primary" type="submit">进入</button>
      </form>
    </section>`,
  });
}

export function listPage(entries, session, vaultFilter) {
  const filters = [`<a href="/">全部</a>`, ...VAULTS.map((vault) => `<a href="/?vault=${vault.id}">${escapeHtml(vault.nameZh)}</a>`)].join(' · ');
  const shown = vaultFilter ? entries.filter((entry) => entry.vault === vaultFilter) : entries;
  const cards = shown.length
    ? shown
        .map((entry) => {
          const status = PUBLISH_STATUSES.find((item) => item.id === entry.status)?.label || entry.status;
          return `<section class="admin-item">
            <p class="admin-meta"><strong>${escapeHtml(status)}</strong> · <a href="/edit?id=${escapeHtml(entry.id)}">编辑</a> · <a href="/preview?id=${escapeHtml(entry.id)}">预览</a></p>
            ${renderCard(entry, { preview: true, href: `/preview?id=${encodeURIComponent(entry.id)}` })}
          </section>`;
        })
        .join('\n')
    : '<p>这一边还没有条目。</p>';
  return page({
    title: '条目 · 新生活指南管理',
    session,
    previewCss: true,
    body: `<h1>条目</h1>
      <p class="banner">改模板文件会同时改变这里的卡片和访客站。草稿不会出现在访客站。</p>
      <p>${filters}</p>
      ${cards}`,
  });
}

export function editPage(entry, session, error) {
  const kinds = JSON.stringify(KINDS).replaceAll('<', '\\u003c');
  const artifacts = (entry.artifacts || [])
    .map((item) => `${item.type}|${item.status}|${item.href || ''}`)
    .join('\n');
  return page({
    title: `${entry.id ? '编辑' : '新条目'} · 新生活指南管理`,
    session,
    body: `<h1>${entry.id ? '编辑条目' : '新条目'}</h1>
      ${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
      <form class="grid" method="post" action="/save">
        <input type="hidden" name="csrf" value="${escapeHtml(session.csrf)}" />
        <input type="hidden" name="original_id" value="${escapeHtml(entry.id || '')}" />
        <input type="hidden" name="published_at" value="${escapeHtml(entry.published_at || '')}" />
        <div class="split">
          ${field('id', 'id（稳定，创建后别改）', entry.id, entry.id ? 'readonly' : '')}
          ${field('slug', 'slug（网址用）', entry.slug || entry.id)}
        </div>
        <div class="split">
          ${select('vault', '仓', VAULTS.map((vault) => [vault.id, vault.nameZh]), entry.vault || 'tools')}
          ${select('kind', '种类', kindOptions(entry.vault || 'tools'), entry.kind)}
        </div>
        <div class="split">
          ${select('status', '发布状态', PUBLISH_STATUSES.map((item) => [item.id, item.label]), entry.status || 'draft')}
          ${select('tag_source', '标签来源', [['manual', '手写'], ['auto', '自动'], ['mixed', '混合']], entry.tag_source || 'manual')}
        </div>
        <div class="split">
          ${field('name_zh', '中文名（工具到娱乐）', entry.name_zh)}
          ${field('title_zh', '需求标题（仅需求仓）', entry.title_zh)}
        </div>
        ${field('name_en', '英文名，可空', entry.name_en)}
        ${area('summary_zh', '一句白话摘要', entry.summary_zh, 3)}
        ${field('tags', '标签，2 到 5 个，用逗号分开', (entry.tags || []).join('，'))}
        ${area('body_md', '正文（Markdown，配图写外链）', entry.body_md, 12)}
        ${area('image_urls', '配图外链，每行一个 http(s)', (entry.image_urls || []).join('\n'), 3)}
        <fieldset>
          <legend>工具仓 · 获取方式</legend>
          <div class="grid">
            ${area('privacy', '使用时注意，可空', entry.privacy, 3)}
            ${area('artifacts', '每行：类型|状态|链接。类型 web-local / exe / apk / bat / docs-only。状态 ready / trying / planned / unsupported / failed。链接必须是外链，没有就留空。', artifacts, 4)}
            <p class="banner">类型参考：${ARTIFACT_TYPES.map((item) => `${item.id} ${item.label}`).join(' · ')}。状态：${ARTIFACT_STATUSES.map((item) => item.id).join(' / ')}。不要填写本站文件地址。</p>
          </div>
        </fieldset>
        <fieldset>
          <legend>需求仓</legend>
          <div class="split">
            ${select('origin', '来源', [['', '（非需求仓留空）'], ['agent', 'agent'], ['crawler', '爬虫']], entry.origin)}
            ${select('demand_status', '需求进度', [['', '（非需求仓留空）'], ...DEMAND_STATUSES.map((item) => [item.id, item.label])], entry.demand_status)}
          </div>
          ${field('origin_ref', '来源编号，可空', entry.origin_ref)}
          ${field('links_to', '相关链接，逗号或换行', (entry.links_to || []).join('\n'))}
        </fieldset>
        <div class="split">
          ${field('source_note', '来源说明', entry.source?.note)}
          ${field('source_url', '来源链接', entry.source?.url)}
        </div>
        ${field('related', '相关 id，逗号分开', (entry.related || []).join(', '))}
        <p>下架请改成「已归档」。这里不提供硬删除。</p>
        <button class="primary" type="submit">保存到内容 JSON</button>
      </form>
      <script>
        const kinds = ${kinds};
        const vault = document.querySelector('[name=vault]');
        const kind = document.querySelector('[name=kind]');
        function refill() {
          const options = kinds[vault.value] || [];
          const current = kind.value;
          kind.innerHTML = options.map((item) => '<option value="' + item.id + '">' + item.label + '</option>').join('');
          if (options.some((item) => item.id === current)) kind.value = current;
        }
        vault.addEventListener('change', refill);
      </script>`,
  });
}

export function previewPage(entry, session, peerIds = []) {
  const detail = renderDetail(entry, {
    preview: true,
    vaultHref: `/?vault=${entry.vault}`,
    peerIds,
  });
  const status = PUBLISH_STATUSES.find((item) => item.id === entry.status)?.label || entry.status;
  const visibility = entry.status === 'published'
    ? '这是已发布条目。访客站只读这份 JSON，改完要重新构建后才会更新。'
    : '访客站看不到这条。只有「已发布」会进入访客站。';
  return page({
    title: `预览 ${displayTitle(entry)}`,
    session,
    previewCss: true,
    body: `<p class="banner">管理预览 · ${escapeHtml(status)} · 与访客站同一套分仓模板。${escapeHtml(visibility)} <a href="/edit?id=${escapeHtml(entry.id)}">返回编辑</a></p>
      ${detail}`,
  });
}

export function field(name, label, value, extra = '') {
  return `<label>${escapeHtml(label)}<input name="${escapeHtml(name)}" value="${escapeHtml(value || '')}" ${extra} /></label>`;
}

export function area(name, label, value, rows) {
  return `<label>${escapeHtml(label)}<textarea name="${escapeHtml(name)}" rows="${rows}">${escapeHtml(value || '')}</textarea></label>`;
}

export function select(name, label, options, current) {
  const html = options
    .map(([id, text]) => `<option value="${escapeHtml(id)}"${id === current ? ' selected' : ''}>${escapeHtml(text)}</option>`)
    .join('');
  const id = `select-${escapeHtml(name)}`;
  return `<label for="${id}"><span id="${id}-label">${escapeHtml(label)}</span><select id="${id}"
    aria-labelledby="${id}-label" name="${escapeHtml(name)}">${html}</select></label>`;
}

export function kindOptions(vault) {
  return (Object.hasOwn(KINDS, vault) ? KINDS[vault] : KINDS.tools).map((item) => [item.id, item.label]);
}
