import { escapeHtml, safeHttpUrl } from '../shared/html.mjs';
import { displayTitle } from '../shared/entries.mjs';
import { renderMarkdown } from './markdown.mjs';
import { entryMarkdown } from '../shared/entries.mjs';

function tagsHtml(tags) {
  return tags.map((tag) => `<span class="entry-tag">${escapeHtml(tag)}</span>`).join('');
}

function likeButton(entry, opts) {
  if (opts.preview) {
    return `<button type="button" class="like-btn" disabled>赞 <span data-like-heat>—</span></button>`;
  }
  return `<button type="button" class="like-btn" data-like-id="${escapeHtml(entry.id)}" aria-pressed="false" title="全站点赞计数">
    <span data-like-label>赞</span>
    <span data-like-heat>—</span>
  </button>`;
}

export function renderEmptyFrame(template, title, text) {
  return `<div class="entry-empty" data-vault-template="${escapeHtml(template)}" role="status">
    <p class="entry-empty-title">${escapeHtml(title)}</p>
    <p class="entry-empty-text">${escapeHtml(text)}</p>
  </div>`;
}

export function renderCardFrame(entry, opts, skin) {
  const title = displayTitle(entry);
  const href = opts.href || `/${entry.vault}/${entry.slug}/`;
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  return `<article class="entry-card vault-skin-${escapeHtml(skin.template)}" data-vault-template="${escapeHtml(skin.template)}" data-entry-id="${escapeHtml(entry.id)}" data-entry-tags="${escapeHtml(tags.join(','))}" data-updated="${escapeHtml(entry.updated || '')}">
    <div class="entry-card-top">
      <div class="entry-card-main">
        <div class="entry-title-row">
          <span class="rank-badge" data-rank-badge hidden></span>
          <h2><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></h2>
        </div>
        <p class="entry-summary">${escapeHtml(entry.summary_zh || '')}</p>
      </div>
      ${likeButton(entry, opts)}
    </div>
    <div class="entry-meta">
      ${tagsHtml(tags)}
      ${skin.meta ? `<span class="entry-kind">${escapeHtml(skin.meta)}</span>` : ''}
    </div>
  </article>`;
}

export function renderDetailFrame(entry, opts, skin) {
  const title = displayTitle(entry);
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  const peers = Array.isArray(opts.peerIds) ? opts.peerIds.filter(Boolean) : [];
  const nameEn = entry.vault === 'demands' ? '' : entry.name_en;
  const markdown = renderMarkdown(opts.markdown ?? entryMarkdown(entry));
  const images = extraImages(entry);
  return `<article class="entry-detail vault-skin-${escapeHtml(skin.template)}" data-vault-template="${escapeHtml(skin.template)}" data-entry-id="${escapeHtml(entry.id)}">
    <p class="entry-crumb"><a href="${escapeHtml(opts.vaultHref || skin.vaultHref)}">${escapeHtml(skin.vaultName)}</a></p>
    <div class="entry-title-row">
      <span class="rank-badge" data-rank-badge hidden data-rank-peers="${escapeHtml(peers.join(','))}"></span>
      <h1>${escapeHtml(title)}</h1>
    </div>
    ${nameEn ? `<p class="entry-en">${escapeHtml(nameEn)}</p>` : ''}
    <p class="entry-summary entry-summary-lg">${escapeHtml(entry.summary_zh || '')}</p>
    <div class="entry-actions">${likeButton(entry, opts)}</div>
    <div class="entry-meta">
      ${skin.meta ? `<span class="entry-tag">${escapeHtml(skin.meta)}</span>` : ''}
      ${tagsHtml(tags)}
      ${entry.updated ? `<span class="entry-tag">更新 ${escapeHtml(entry.updated)}</span>` : ''}
    </div>
    ${images}
    ${skin.extras || ''}
    ${markdown ? `<div class="prose-nlg">${markdown}</div>` : ''}
  </article>`;
}

function extraImages(entry) {
  const urls = Array.isArray(entry.image_urls) ? entry.image_urls : [];
  const body = `${entry.body_md || ''}`;
  const extras = urls.map((url) => safeHttpUrl(url)).filter((url) => url && !body.includes(url));
  if (!extras.length) return '';
  return `<div class="entry-figures">${extras
    .map((url) => `<img src="${escapeHtml(url)}" alt="" />`)
    .join('')}</div>`;
}

export function sourceBlock(entry) {
  const note = entry.source?.note || '';
  const url = entry.source?.url || '';
  if (!note && !url) return '';
  const link = url
    ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(note || url)}</a>`
    : escapeHtml(note);
  return `<section class="entry-block"><h2>来源</h2><p>${link}</p></section>`;
}
