import { escapeHtml, safeHttpUrl } from '../shared/html.mjs';

function inline(raw) {
  const re = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let html = '';
  let last = 0;
  for (const match of String(raw).matchAll(re)) {
    html += escapeHtml(raw.slice(last, match.index));
    if (match[0].startsWith('![')) {
      const url = safeHttpUrl(match[2]);
      html += url
        ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(match[1])}" />`
        : escapeHtml(match[0]);
    } else if (match[3] !== undefined) {
      const url = safeHttpUrl(match[4]);
      html += url
        ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(match[3])}</a>`
        : escapeHtml(match[0]);
    } else if (match[5] !== undefined) {
      html += `<strong>${escapeHtml(match[5])}</strong>`;
    }
    last = match.index + match[0].length;
  }
  html += escapeHtml(raw.slice(last));
  return html;
}

export function renderMarkdown(source) {
  const lines = String(source || '').replaceAll('\r\n', '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null;

  function flushParagraph() {
    if (!paragraph.length) return;
    blocks.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
  }

  function flushList() {
    if (!list) return;
    const tag = list.type;
    blocks.push(`<${tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`);
    list = null;
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length + 1;
      blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(trimmed);
    const ordered = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (bullet || ordered) {
      flushParagraph();
      const type = bullet ? 'ul' : 'ol';
      if (!list || list.type !== type) {
        flushList();
        list = { type, items: [] };
      }
      list.items.push((bullet || ordered)[1]);
      continue;
    }
    flushList();
    paragraph.push(trimmed);
  }
  flushParagraph();
  flushList();
  return blocks.join('\n');
}
