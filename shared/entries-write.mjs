import fs from 'node:fs';
import path from 'node:path';
import { readEntries, shanghaiToday } from './entries.mjs';
import { backupsDir, entriesFile } from './paths.mjs';
import { atomicWrite } from './atomic-write.mjs';
import {
  ARTIFACT_STATUSES,
  ARTIFACT_TYPES,
  DEMAND_STATUSES,
  entryTitleField,
  KINDS,
  PUBLISH_STATUSES,
  VAULT_IDS,
} from './vaults.mjs';
import { isHttpUrl } from './html.mjs';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TAG_SOURCE = ['manual', 'auto', 'mixed'];

function allowsWrite(opts) {
  return opts.allowWrite === true || process.env.NLG_ALLOW_CONTENT_WRITE === '1';
}

export function validateEntry(input, { existingIds = [] } = {}) {
  const errors = [];
  const vault = String(input.vault || '').trim();
  const id = String(input.id || '').trim();
  const slug = String(input.slug || '').trim();
  const status = String(input.status || 'draft').trim();
  const kind = String(input.kind || '').trim();
  const nameZh = String(input.name_zh || '').trim();
  const titleZh = String(input.title_zh || '').trim();
  const summary = String(input.summary_zh || '').trim();
  const tags = normalizeTags(input.tags);

  if (!VAULT_IDS.includes(vault)) errors.push('仓必须是工具、资料、创意、经验、娱乐、需求之一。');
  if (!SLUG.test(id)) errors.push('id 要用小写英文和短横线，例如 remote-desktop。');
  if (!SLUG.test(slug)) errors.push('slug 要用小写英文和短横线。');
  if (!PUBLISH_STATUSES.some((item) => item.id === status)) errors.push('发布状态无效。');
  if (VAULT_IDS.includes(vault) && !KINDS[vault].some((item) => item.id === kind)) {
    errors.push('这一仓的种类不对。');
  }
  const titles = { name_zh: nameZh, title_zh: titleZh };
  if (!titles[entryTitleField(vault)]) errors.push(vault === 'demands' ? '需求仓要填中文标题。' : '要填中文名。');
  if (!summary) errors.push('要填一句白话摘要。');
  if (summary.length > 500) errors.push('摘要请控制在 500 字以内。');
  if (nameZh.length > 80 || titleZh.length > 80) errors.push('标题请控制在 80 字以内。');
  if (tags.length < 2 || tags.length > 5) errors.push('标签要 2 到 5 个。');
  if (String(input.body_md || '').length > 100_000) errors.push('正文太长。');

  const tagSource = TAG_SOURCE.includes(input.tag_source) ? input.tag_source : 'manual';
  const imageUrls = normalizeLines(input.image_urls);
  for (const url of imageUrls) {
    if (!isHttpUrl(url)) errors.push(`配图只能是 http(s) 外链：${url}`);
  }
  if (imageUrls.length > 100) errors.push('配图外链最多 100 条。');

  const sourceUrl = String(input.source?.url || input.source_url || '').trim();
  if (sourceUrl && !isHttpUrl(sourceUrl)) errors.push('来源链接只能是 http(s)。');

  const artifacts = vault === 'tools' ? normalizeArtifacts(input.artifacts) : [];
  for (const artifact of artifacts) {
    if (!ARTIFACT_TYPES.some((item) => item.id === artifact.type)) errors.push('获取方式的类型无效。');
    if (!ARTIFACT_STATUSES.some((item) => item.id === artifact.status)) errors.push('获取方式的状态无效。');
    if (artifact.href && !isHttpUrl(artifact.href)) errors.push('获取链接只能是 http(s) 外链，本站不存安装包。');
  }

  let origin = '';
  let originRef = '';
  let demandStatus = '';
  if (vault === 'demands') {
    origin = String(input.origin || '').trim();
    originRef = String(input.origin_ref || '').trim();
    demandStatus = String(input.demand_status || 'open').trim();
    if (origin !== 'agent' && origin !== 'crawler') errors.push('需求仓的来源只能是 agent 或 crawler。');
    if (!DEMAND_STATUSES.some((item) => item.id === demandStatus)) errors.push('需求进度无效。');
  }

  const related = normalizeStringList(input.related).filter((item) => SLUG.test(item) || isHttpUrl(item));
  const linksTo = normalizeStringList(input.links_to).filter((item) => SLUG.test(item) || isHttpUrl(item));
  if (existingIds.filter((item) => item === id).length > 1) errors.push('id 重复。');

  const updated = DAY.test(String(input.updated || '')) ? String(input.updated) : shanghaiToday();
  let publishedAt = String(input.published_at || '').trim();
  if (publishedAt && !DAY.test(publishedAt)) errors.push('发布日期格式应为 YYYY-MM-DD。');
  if (status === 'published' && !publishedAt) publishedAt = shanghaiToday();

  const bodyPath = String(input.body_path || '').trim().replaceAll('\\', '/');
  if (bodyPath && (bodyPath.includes('..') || !bodyPath.startsWith('bodies/'))) {
    errors.push('body_path 只能指向 data/bodies/ 下的相对路径。');
  }

  const entry = {
    id,
    slug,
    vault,
    status,
    kind,
    name_zh: nameZh,
    title_zh: titleZh,
    name_en: String(input.name_en || '').trim(),
    summary_zh: summary,
    tags,
    tag_source: tagSource,
    body_md: String(input.body_md || ''),
    body_path: bodyPath,
    image_urls: imageUrls,
    artifacts,
    privacy: vault === 'tools' ? String(input.privacy || '').trim() : '',
    source: {
      note: String(input.source?.note || input.source_note || '').trim(),
      url: sourceUrl,
    },
    related,
    origin,
    origin_ref: originRef,
    demand_status: demandStatus,
    links_to: linksTo,
    updated,
    published_at: publishedAt,
  };

  return { ok: errors.length === 0, errors, entry };
}

export function writeEntries(entries, opts = {}) {
  if (!allowsWrite(opts)) {
    throw new Error('内容 JSON 只读：当前进程不允许写入');
  }
  const file = opts.file || entriesFile();
  const cleaned = [];
  for (const item of entries) {
    const result = validateEntry(item);
    if (!result.ok) {
      throw new Error(result.errors.join(' '));
    }
    cleaned.push(result.entry);
  }
  const ids = cleaned.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) throw new Error('id 重复，没有写入。');
  const order = new Map(VAULT_IDS.map((id, index) => [id, index]));
  cleaned.sort((a, b) => order.get(a.vault) - order.get(b.vault) || a.slug.localeCompare(b.slug));
  writeContent(file, cleaned);
  return cleaned;
}

export function saveEntry(input, opts = {}) {
  const file = opts.file || entriesFile();
  const result = validateEntry(input);
  if (!result.ok) return result;
  if (opts.createOnly) return appendEntry(file, result, opts);
  const current = readEntries(file);
  const next = current.filter((entry) => entry.id !== result.entry.id);
  if (next.length === current.length && current.some((entry) => entry.id === result.entry.id)) {
    return { ok: false, errors: ['没有写上这条。'], entry: result.entry };
  }
  const duplicateSlug = next.some(
    (entry) => entry.vault === result.entry.vault && entry.slug === result.entry.slug,
  );
  if (duplicateSlug) return { ok: false, errors: ['这个仓里已经有相同 slug。'], entry: result.entry };
  writeEntries([...next, result.entry], { ...opts, file });
  return result;
}

// Approval adds a single validated entry without rewriting legacy objects or overwriting an id.
function appendEntry(file, result, opts) {
  if (!allowsWrite(opts)) throw new Error('内容 JSON 只读：当前进程不允许写入');
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const current = before === null ? [] : JSON.parse(before);
  if (!Array.isArray(current) || !current.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error('内容 JSON 必须是条目数组。');
  }
  const reject = (message) => ({ ...result, ok: false, errors: [message] });
  if (current.some((item) => item.id === result.entry.id)) return reject('此短名已存在，不会覆盖原条目。');
  if (current.some((item) => item.vault === result.entry.vault && item.slug === result.entry.slug)) {
    return reject('这个仓里已经有相同短名。');
  }
  if (before !== null) {
    const dir = opts.backupDir || backupsDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const snapshot = fs.mkdtempSync(path.join(dir, 'crawler-'));
    atomicWrite(path.join(snapshot, 'entries.json'), before);
  }
  const latest = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (latest !== before) return reject('内容刚刚更新，请刷新后重试。');
  writeContent(file, [...current, result.entry]);
  return result;
}

function writeContent(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o644;
  atomicWrite(file, `${JSON.stringify(items, null, 2)}\n`, mode);
}

function normalizeTags(value) {
  return normalizeStringList(value)
    .map((tag) => tag.replaceAll(',', ' ').trim())
    .filter(Boolean)
    .slice(0, 8);
}

function normalizeLines(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || '')
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeStringList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || '')
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeArtifacts(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => ({
        type: String(item?.type || '').trim(),
        status: String(item?.status || '').trim(),
        href: String(item?.href || '').trim(),
      }))
      .filter((item) => item.type || item.href);
  }
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [type = '', status = '', ...rest] = line.split('|');
      return { type: type.trim(), status: status.trim(), href: rest.join('|').trim() };
    });
}
