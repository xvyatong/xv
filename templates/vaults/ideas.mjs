import { kindLabel } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'ideas';

export function renderEmpty() {
  return renderEmptyFrame(TEMPLATE, '还没有条目', '创意仓还没有草稿。灵感写下来并发布后会出现在这里。');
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
    vaultName: '创意仓',
    vaultHref: '/ideas/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `<p class="entry-note">还在展开的想法。还不能当成品工具用。</p>${sourceBlock(entry)}`,
  });
}
