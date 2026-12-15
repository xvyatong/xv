import { kindLabel } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'entertainment';

export function renderEmpty() {
  return renderEmptyFrame(TEMPLATE, '还没有条目', '娱乐仓还没有节目、游戏或音乐。外链发布后会出现在这里。');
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
    vaultName: '娱乐仓',
    vaultHref: '/entertainment/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `<p class="entry-note">好看、好玩的都走外链。本站不存视频、音乐和游戏包。</p>${sourceBlock(entry)}`,
  });
}
