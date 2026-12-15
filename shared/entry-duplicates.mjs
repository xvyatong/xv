import { displayTitle } from './entries.mjs';

export function canonicalUrl(raw) {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be' || (host === 'youtube.com' && url.pathname === '/watch')) {
      const video = host === 'youtu.be' ? url.pathname.slice(1).replace(/\/$/, '') : url.searchParams.get('v');
      if (video) return `youtube.com/watch?v=${video}`;
    }
    let pathname = url.pathname.replace(/\/+$/, '');
    if (host === 'github.com') pathname = pathname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return `${host}${url.port ? `:${url.port}` : ''}${pathname}${url.search}`;
  } catch {
    return '';
  }
}

const titleKey = (value) => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export function duplicateEntries(entries) {
  const keys = new Map();
  const names = (item) => [
    ['id', item.id], ['slug', item.vault && item.slug ? `${item.vault}/${item.slug}` : ''],
    ['网址', canonicalUrl(item.source?.url)], ['标题', titleKey(displayTitle(item))],
    ['标题', titleKey(item.name_en)],
  ];
  function add(item) {
    for (const [label, value] of names(item)) if (value) keys.set(`${label}:${value}`, item);
  }
  for (const item of entries) add(item);
  return {
    add,
    find(item) {
      for (const [label, value] of names(item)) {
        const hit = value && keys.get(`${label}:${value}`);
        if (hit) return `重复${label}：${displayTitle(hit)}`;
      }
      return '';
    },
  };
}
