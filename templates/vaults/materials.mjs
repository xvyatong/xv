import { kindLabel } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'materials';

export function renderEmpty() {
  return renderEmptyFrame(TEMPLATE, '还没有条目', '资料仓还是空的。skills、提示词和参考发布后会出现在这里。');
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
    vaultName: '资料仓',
    vaultHref: '/materials/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `${note('照着做的资料放这里。正文只链到外面，不把文件存进本站。')}${sourceBlock(entry)}`,
  });
}

function note(text) {
  return `<p class="entry-note">${text}</p>`;
}
