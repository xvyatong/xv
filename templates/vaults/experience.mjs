import { kindLabel } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'experience';

export function renderEmpty() {
  return renderEmptyFrame(TEMPLATE, '还没有条目', '经验仓还没有复盘。做过、踩过坑的笔记发布后会出现在这里。');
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
    vaultName: '经验仓',
    vaultHref: '/experience/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `<p class="entry-note">写做过的事和改法，不写还没试过的空想。</p>${sourceBlock(entry)}`,
  });
}
