import { escapeHtml, safeHttpUrl } from '../../shared/html.mjs';
import { kindLabel } from '../../shared/vaults.mjs';
import { ARTIFACT_STATUSES, ARTIFACT_TYPES } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'tools';

export function renderEmpty() {
  return renderEmptyFrame(TEMPLATE, '还没有条目', '工具仓还没有已发布的工具。入库并标成已发布后，会出现在这里。');
}

export function renderCard(entry, opts = {}) {
  return renderCardFrame(entry, opts, {
    template: TEMPLATE,
    meta: `${kindLabel(TEMPLATE, entry.kind)} · ${entry.updated || ''}`.replace(/ · $/, ''),
  });
}

export function renderDetail(entry, opts = {}) {
  return renderDetailFrame(entry, opts, {
    template: TEMPLATE,
    vaultName: '工具仓',
    vaultHref: '/tools/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `${artifactsBlock(entry)}${privacyBlock(entry)}${sourceBlock(entry)}`,
  });
}

function artifactsBlock(entry) {
  const artifacts = Array.isArray(entry.artifacts) ? entry.artifacts : [];
  if (!artifacts.length) return '';
  const rows = artifacts
    .map((artifact) => {
      const type = ARTIFACT_TYPES.find((item) => item.id === artifact.type)?.label || artifact.type;
      const status = ARTIFACT_STATUSES.find((item) => item.id === artifact.status)?.label || artifact.status;
      const href = safeHttpUrl(artifact.href);
      const action = href
        ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${artifact.type === 'docs-only' ? '查看' : '去下载'}</a>`
        : '<span class="entry-muted">暂无链接</span>';
      return `<li><span>${escapeHtml(type)} · ${escapeHtml(status)}</span>${action}</li>`;
    })
    .join('');
  return `<section class="entry-block"><h2>获取方式</h2><ul class="entry-artifacts">${rows}</ul><p class="entry-muted">安装包在对方网站，本站不存文件。</p></section>`;
}

function privacyBlock(entry) {
  if (!entry.privacy) return '';
  return `<section class="entry-block"><h2>使用时注意</h2><p>${escapeHtml(entry.privacy)}</p></section>`;
}
