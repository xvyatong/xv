import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from '../../shared/atomic-write.mjs';
import { defaultSettings, validateSettings } from './module-schema.mjs';

export const DEFAULT_CRON = '0 8 * * *';
export const SCHEDULE_ZONE = 'Asia/Shanghai';

const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const WEEK = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function modulesFile(stateFile) {
  return path.join(path.dirname(stateFile), 'crawler-modules.json');
}

export function isCron(value) {
  if (typeof value !== 'string' || value.length > 80) return false;
  const parts = value.trim().split(/ +/);
  if (parts.length !== 5) return false;
  return parts.every((part, index) => fieldOk(part, RANGES[index][0], RANGES[index][1]));
}

export function parseCron(value) {
  const cron = String(value || '').trim();
  if (!isCron(cron)) throw new Error('自动运行时间格式不对。用五段数字，例如 0 8 * * *。');
  return cron;
}

export function describeCron(cron) {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron || '');
  if (!match) return `按时间表 ${cron || DEFAULT_CRON}（上海）`;
  return `每天 ${match[2].padStart(2, '0')}:${match[1].padStart(2, '0')}（上海）`;
}

export function zonedParts(date, timeZone = SCHEDULE_ZONE) {
  const map = {};
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date)) {
    map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(map.year), month: Number(map.month), day: Number(map.day),
    hour, minute: Number(map.minute), weekday: WEEK[map.weekday],
  };
}

export function scheduleSlot(date, timeZone = SCHEDULE_ZONE) {
  const parts = zonedParts(date, timeZone);
  const pad = (value) => String(value).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function cronMatches(expr, date, timeZone = SCHEDULE_ZONE) {
  if (!isCron(expr) || !(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const parts = expr.trim().split(/ +/);
  const now = zonedParts(date, timeZone);
  if (!fieldMatches(parts[0], now.minute, 0)) return false;
  if (!fieldMatches(parts[1], now.hour, 0)) return false;
  if (!fieldMatches(parts[3], now.month, 1)) return false;
  const domStar = parts[2] === '*';
  const dowStar = parts[4] === '*';
  const domOk = fieldMatches(parts[2], now.day, 1);
  const dowOk = dowMatches(parts[4], now.weekday);
  if (domStar && dowStar) return true;
  if (domStar) return dowOk;
  if (dowStar) return domOk;
  return domOk || dowOk;
}

export function createScheduleStore(stateFile) {
  const file = modulesFile(stateFile);
  let chain = Promise.resolve();
  const enqueue = (fn) => {
    const job = chain.then(fn, fn);
    chain = job.then(() => {}, () => {});
    return job;
  };
  const readSync = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad');
      parsed.modules = parsed.modules && typeof parsed.modules === 'object' && !Array.isArray(parsed.modules)
        ? parsed.modules : {};
      return parsed;
    } catch (error) {
      if (error.code === 'ENOENT') return { version: 1, modules: {} };
      throw new Error('无法读取采集模块的设置。');
    }
  };
  const writeSync = (data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    atomicWrite(file, `${JSON.stringify({ version: 1, modules: data.modules }, null, 2)}\n`);
  };
  return {
    file,
    read: () => enqueue(async () => readSync()),
    ensure(modules) {
      return enqueue(async () => {
        const data = readSync();
        let changed = !fs.existsSync(file);
        for (const mod of modules) {
          const id = mod.manifest.id;
          const next = cleanRecord(data.modules[id], mod.settingsSchema);
          if (JSON.stringify(data.modules[id]) !== JSON.stringify(next)) {
            data.modules[id] = next;
            changed = true;
          }
        }
        if (changed) writeSync(data);
        return data.modules;
      });
    },
    update(id, patch, schema = null) {
      return enqueue(async () => {
        const data = readSync();
        const current = data.modules[id] || {};
        const merged = {
          ...current,
          ...patch,
          settings: Object.hasOwn(patch, 'settings') ? patch.settings : current.settings,
        };
        data.modules[id] = cleanRecord(merged, schema);
        writeSync(data);
        return data.modules[id];
      });
    },
  };
}

export function cleanRecord(record, schema) {
  const current = record && typeof record === 'object' ? record : {};
  const paused = current.paused === true;
  return {
    enabled: current.enabled !== false,
    auto: current.auto === true && !paused,
    paused,
    resumeAuto: current.resumeAuto === true,
    cron: isCron(current.cron) ? String(current.cron).trim() : DEFAULT_CRON,
    timezone: SCHEDULE_ZONE,
    settings: schema ? schemaSettings(schema, current.settings) : cleanSettings(current.settings),
    lastRun: cleanLastRun(current.lastRun),
    lastAutoKey: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(current.lastAutoKey || '') ? current.lastAutoKey : '',
  };
}

function schemaSettings(schema, value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const allowed = {};
  for (const key of Object.keys(schema?.properties || {})) {
    if (Object.hasOwn(input, key)) allowed[key] = input[key];
  }
  try {
    return validateSettings(schema, allowed, 'json');
  } catch {
    return defaultSettings(schema);
  }
}

function cleanSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const settings = {};
  for (const [key, item] of Object.entries(value)) {
    if (!/^[a-z][A-Za-z0-9]{0,40}$/.test(key)) continue;
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 100000) settings[key] = item;
    else if (typeof item === 'string' && item.length <= 80 && !/[\r\n\u0000]/.test(item)) settings[key] = item;
  }
  return settings;
}

function cleanLastRun(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const at = Number(value.at);
  return {
    at: Number.isFinite(at) ? at : Date.now(),
    ok: value.ok === true,
    stopped: value.stopped === true,
    message: String(value.message || '').replace(/[\r\n]/g, ' ').slice(0, 300),
  };
}

function fieldOk(part, min, max) {
  if (!part || part.length > 40) return false;
  const pieces = part.split(',');
  if (!pieces.length || pieces.length > 12) return false;
  return pieces.every((piece) => pieceOk(piece, min, max));
}

function pieceOk(piece, min, max) {
  const match = /^(\*|\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/.exec(piece);
  if (!match) return false;
  const [, start, end, step] = match;
  if (step && Number(step) === 0) return false;
  if (start === '*') return !end;
  const from = Number(start);
  const to = end === undefined ? from : Number(end);
  return from >= min && to <= max && from <= to && (!step || Number(step) <= max);
}

function fieldMatches(part, value, min) {
  return part.split(',').some((piece) => pieceMatches(piece, value, min));
}

function pieceMatches(piece, value, min) {
  const match = /^(\*|\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/.exec(piece);
  if (!match) return false;
  const [, start, end, stepRaw] = match;
  const step = stepRaw ? Number(stepRaw) : 1;
  if (start === '*') return (value - min) % step === 0;
  const from = Number(start);
  const to = end === undefined ? from : Number(end);
  if (value < from || value > to) return false;
  return step === 1 || (value - from) % step === 0;
}

function dowMatches(part, weekday) {
  if (fieldMatches(part, weekday, 0)) return true;
  return weekday === 0 && fieldMatches(part, 7, 0);
}
