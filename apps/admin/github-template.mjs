import { validateSettings } from './module-schema.mjs';
import { DEFAULT_CRON, SCHEDULE_ZONE, isCron, parseCron } from './module-schedule.mjs';
import { ACTIVITY_DAYS, PENDING_TARGET, githubQuery } from './github-repo.mjs';

export const TEMPLATE_FORMAT = 'nlg-crawler-template';
export const TEMPLATE_VERSION = 1;
export const TEMPLATE_FILTERS = Object.freeze({
  fork: false,
  archived: false,
  sort: 'stars',
  recentlyPushed: true,
});

const TOP_KEYS = new Set(['format', 'version', 'module', 'name', 'cron', 'timezone', 'auto', 'settings', 'filters']);
const MAX_TEMPLATE = 8000;

export function exportGithubTemplate(record) {
  const current = record && typeof record === 'object' ? record : {};
  const settings = current.settings && typeof current.settings === 'object' ? current.settings : {};
  const pendingTarget = Number.isInteger(settings.pendingTarget) ? settings.pendingTarget : PENDING_TARGET;
  const activityDays = Number.isInteger(settings.activityDays) ? settings.activityDays : ACTIVITY_DAYS;
  return {
    format: TEMPLATE_FORMAT,
    version: TEMPLATE_VERSION,
    module: 'github',
    name: 'GitHub 采集方案',
    cron: isCron(current.cron) ? String(current.cron).trim() : DEFAULT_CRON,
    timezone: SCHEDULE_ZONE,
    auto: current.auto === true,
    settings: {
      query: githubQuery(settings.query),
      pendingTarget,
      activityDays,
    },
    filters: { ...TEMPLATE_FILTERS },
  };
}

export function importGithubTemplate(text, schema) {
  const value = readTemplate(text);
  const settings = readSettings(value.settings, schema);
  const patch = { settings };
  if (Object.hasOwn(value, 'cron')) patch.cron = parseCron(value.cron);
  if (Object.hasOwn(value, 'auto')) {
    if (value.auto === true) {
      patch.auto = true;
      patch.paused = false;
      patch.resumeAuto = false;
      patch.enabled = true;
    } else if (value.auto === false) {
      patch.auto = false;
      patch.resumeAuto = false;
    } else {
      throw new Error('自动运行只能是 true 或 false。');
    }
  }
  return patch;
}

function readTemplate(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('请选择或贴上方案文件。');
  if (text.length > MAX_TEMPLATE) throw new Error('方案文件太大。');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('方案文件里有不能使用的字符。');
  if (/"__proto__"|"constructor"|"prototype"/.test(text)) throw new Error('方案文件里有不能使用的字段。');
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('方案文件不是合法的 JSON。'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('方案文件格式不对。');
  if (Object.keys(value).some((key) => !TOP_KEYS.has(key))) throw new Error('方案文件里有不能识别的字段。');
  if (value.format !== TEMPLATE_FORMAT) throw new Error('这不是采集方案文件。');
  if (value.version !== TEMPLATE_VERSION) throw new Error('这个方案版本不能用。');
  if (value.module !== 'github') throw new Error('这个方案不是 GitHub 采集模块的。');
  if (value.name !== undefined && (typeof value.name !== 'string' || value.name.length > 40 || /[\r\n]/.test(value.name))) {
    throw new Error('方案名称格式不对。');
  }
  if (value.timezone !== undefined && value.timezone !== SCHEDULE_ZONE) throw new Error('时间表只支持上海时区。');
  if (value.filters !== undefined) assertFilters(value.filters);
  return value;
}

function readSettings(value, schema) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('方案里缺少设置。');
  for (const [key, prop] of Object.entries(schema?.properties || {})) {
    if (!Object.hasOwn(value, key)) throw new Error(`方案里缺少${prop.title || key}。`);
  }
  return validateSettings(schema, value, 'json');
}

function assertFilters(filters) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) throw new Error('过滤条件格式不对。');
  if (Object.keys(filters).some((key) => !Object.hasOwn(TEMPLATE_FILTERS, key))) {
    throw new Error('过滤条件里有不能识别的字段。');
  }
  for (const [key, expected] of Object.entries(TEMPLATE_FILTERS)) {
    if (Object.hasOwn(filters, key) && filters[key] !== expected) {
      throw new Error('过滤条件只能是：排除 fork、排除已归档、按星标、只要最近有更新。');
    }
  }
}
