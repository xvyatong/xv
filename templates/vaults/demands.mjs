import { escapeHtml, safeHttpUrl } from '../../shared/html.mjs';
import { DEMAND_STATUSES, kindLabel } from '../../shared/vaults.mjs';
import { renderCardFrame, renderDetailFrame, renderEmptyFrame, sourceBlock } from '../frame.mjs';

const TEMPLATE = 'demands';

export function renderEmpty() {
  return renderEmptyFrame(
    TEMPLATE,
    '还没有条目',
    '需求仓只收 agent 或爬虫整理的候选。访客可以点赞看排名，不能在这里投稿。',
  );
}

export function renderCard(entry, opts = {}) {
  const progress = DEMAND_STATUSES.find((item) => item.id === entry.demand_status)?.label || entry.demand_status;
  const origin = entry.origin === 'crawler' ? '爬虫' : entry.origin === 'agent' ? 'agent' : entry.origin;
  return renderCardFrame(entry, opts, {
    template: TEMPLATE,
    meta: [origin, progress].filter(Boolean).join(' · '),
  });
}

export function renderDetail(entry, opts = {}) {
  const progress = DEMAND_STATUSES.find((item) => item.id === entry.demand_status)?.label || entry.demand_status;
  const origin = entry.origin === 'crawler' ? '爬虫' : entry.origin === 'agent' ? 'agent' : entry.origin;
  return renderDetailFrame(entry, opts, {
    template: TEMPLATE,
    vaultName: '需求仓',
    vaultHref: '/demands/',
    meta: kindLabel(TEMPLATE, entry.kind),
    extras: `<p class="entry-note">这条由 ${escapeHtml(origin || '机器')} 写入${progress ? ` · ${escapeHtml(progress)}` : ''}。页面上只能点赞，不能投稿。</p>${sourceBlock(entry)}${linksBlock(entry)}`,
  });
}

function linksBlock(entry) {
  const links = Array.isArray(entry.links_to) ? entry.links_to.filter(Boolean) : [];
  if (!links.length) return '';
  const items = links
    .map((link) => {
      const url = safeHttpUrl(link);
      return `<li>${url ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(url)}</a>` : escapeHtml(link)}</li>`;
    })
    .join('');
  return `<section class="entry-block"><h2>相关</h2><ul>${items}</ul></section>`;
}
