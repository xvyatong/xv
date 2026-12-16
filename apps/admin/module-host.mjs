import fs from 'node:fs';
import path from 'node:path';
import { readEntries } from '../../shared/entries.mjs';
import { atomicWrite } from '../../shared/atomic-write.mjs';
import { crawlerLockBusy, withCrawlerLock } from '../../shared/run-lock.mjs';
import { moduleMissingPage, moduleSettingsPage } from './crawler-html.mjs';
import { discoverModules } from './module-registry.mjs';
import { settingsFromForm, settingsFromJson } from './module-schema.mjs';
import {
  createScheduleStore, cronMatches, parseCron, scheduleSlot,
} from './module-schedule.mjs';

const ID = /^[a-z][a-z0-9-]{0,40}$/;

export function createModuleHost({
  stateFile, entriesFile, modulesDir, transport, explain, env = process.env,
} = {}) {
  const store = createScheduleStore(stateFile);
  const runs = new Map();
  const fired = new Set();
  let timer = null;
  let firstTick = null;
  let modulesPromise = null;

  function modules() {
    modulesPromise ??= discoverModules(modulesDir);
    return modulesPromise;
  }

  async function moduleById(id) {
    return (await modules()).find((mod) => mod.manifest.id === id) || null;
  }

  function runtimeFor(mod) {
    if (transport) {
      return { transport, explain: explain || (async () => ({ ok: false, reason: 'unconfigured' })) };
    }
    const runtime = mod.createRuntime?.(env) || {};
    return { transport: runtime.transport, explain: explain || runtime.explain };
  }

  async function list() {
    const installed = await modules();
    const saved = await store.ensure(installed);
    const busy = crawlerLockBusy(stateFile);
    const rows = installed.map((mod) => {
      const id = mod.manifest.id;
      const run = runs.get(id);
      return {
        id,
        name: mod.manifest.name,
        version: mod.manifest.version,
        summary: mod.manifest.summary || '',
        capabilities: [...mod.manifest.capabilities],
        ...saved[id],
        running: Boolean(run) && !run.controller.signal.aborted,
        stopping: Boolean(run) && run.controller.signal.aborted,
      };
    });
    return { rows, busy: busy && !rows.some((row) => row.running || row.stopping), error: '' };
  }

  async function start(ids) {
    const installed = await modules();
    const notes = [];
    let changed = 0;
    for (const id of ids) {
      const mod = installed.find((item) => item.manifest.id === id);
      if (!mod?.manifest.capabilities.includes('start')) {
        notes.push('没有这个可运行的模块。');
        continue;
      }
      if (runs.has(id)) {
        notes.push(`${mod.manifest.name}这一轮还在跑。`);
        continue;
      }
      if (crawlerLockBusy(stateFile)) {
        notes.push('已有一轮在运行，请稍后再开始。');
        continue;
      }
      const slot = { controller: new AbortController(), promise: null };
      runs.set(id, slot);
      slot.promise = execute(mod, slot.controller.signal);
      slot.promise.finally(() => { if (runs.get(id) === slot) runs.delete(id); });
      changed += 1;
    }
    if (!changed) return { note: notes[0] || '没有开始。' };
    return { note: '已开始。这一轮结束后，结果会出现在下面。' };
  }

  async function pause(ids) {
    const installed = await modules();
    const notes = [];
    let changed = 0;
    for (const id of ids) {
      const mod = installed.find((item) => item.manifest.id === id);
      if (!mod?.manifest.capabilities.includes('pause')) {
        notes.push('这个模块不能暂停。');
        continue;
      }
      const saved = await store.ensure([mod]);
      const current = saved[id];
      runs.get(id)?.controller.abort();
      await store.update(id, {
        paused: true,
        auto: false,
        enabled: current.enabled !== false,
        resumeAuto: current.paused ? current.resumeAuto === true : current.auto === true,
      }, mod.settingsSchema);
      changed += 1;
    }
    if (!changed) return { note: notes[0] || '没有可暂停的模块。' };
    return { note: '已暂停。正在跑的这一轮会停下来，自动运行也已关掉。' };
  }

  async function resume(ids) {
    const installed = await modules();
    let changed = 0;
    for (const id of ids) {
      const mod = installed.find((item) => item.manifest.id === id);
      if (!mod) continue;
      const saved = await store.ensure([mod]);
      const restore = saved[id]?.resumeAuto === true;
      await store.update(id, { paused: false, resumeAuto: false, auto: restore, enabled: true }, mod.settingsSchema);
      changed += 1;
    }
    return { note: changed ? '已恢复。' : '没有可恢复的模块。' };
  }

  async function setAuto(ids, on) {
    const installed = await modules();
    let changed = 0;
    for (const id of ids) {
      const mod = installed.find((item) => item.manifest.id === id);
      if (!mod?.manifest.capabilities.includes('schedule')) continue;
      await store.update(id, on
        ? { auto: true, paused: false, resumeAuto: false, enabled: true }
        : { auto: false, resumeAuto: false }, mod.settingsSchema);
      changed += 1;
    }
    if (!changed) return { note: '没有可设置自动运行的模块。' };
    return { note: on ? '已打开自动运行。管理站开着才会到点执行。' : '已关闭自动运行。' };
  }

  async function tick(now = new Date()) {
    const { rows } = await list();
    for (const row of rows) {
      if (!row.enabled || !row.auto || row.paused || row.running || row.stopping) continue;
      if (!row.capabilities.includes('schedule') || !cronMatches(row.cron, now, row.timezone)) continue;
      const slot = scheduleSlot(now, row.timezone);
      const key = `${row.id}:${slot}`;
      if (row.lastAutoKey === slot || fired.has(key)) continue;
      if (crawlerLockBusy(stateFile)) continue;
      fired.add(key);
      const mod = await moduleById(row.id);
      if (mod) await store.update(row.id, { lastAutoKey: slot }, mod.settingsSchema);
      await start([row.id]);
    }
  }

  function startScheduler(everyMs = 30_000) {
    if (timer) return stopScheduler;
    const kick = () => { tick(new Date()).catch(() => {}); };
    timer = setInterval(kick, everyMs);
    timer.unref?.();
    firstTick = setTimeout(kick, 1000);
    firstTick.unref?.();
    return stopScheduler;
  }

  function stopScheduler() {
    if (timer) clearInterval(timer);
    if (firstTick) clearTimeout(firstTick);
    timer = null;
    firstTick = null;
  }

  async function execute(mod, signal) {
    const id = mod.manifest.id;
    const fail = (message, extra = {}) => store.update(id, {
      lastRun: { at: Date.now(), ok: false, stopped: false, message, ...extra },
    }, mod.settingsSchema);
    try {
      const saved = await store.ensure([mod]);
      if (signal.aborted) {
        await fail('已暂停，这一轮没有开始。', { ok: true, stopped: true });
        return;
      }
      const next = await withCrawlerLock(stateFile, async () => {
        if (signal.aborted) {
          const error = new Error('已暂停');
          error.code = 'MODULE_PAUSED';
          throw error;
        }
        const runtime = runtimeFor(mod);
        if (typeof runtime.transport !== 'function') throw new Error('这个模块不能读取来源。');
        const state = readState(stateFile);
        const entries = readEntries(entriesFile);
        const result = await mod.run({
          state, entries, signal, now: new Date(), env,
          settings: saved[id].settings,
          transport: runtime.transport,
          explain: runtime.explain,
        });
        if (!result || typeof result !== 'object' || Array.isArray(result)) {
          throw new Error('这一轮没有完成。');
        }
        writeState(stateFile, result);
        return result;
      });
      const daily = next.daily || {};
      await store.update(id, {
        lastRun: {
          at: Number(daily.at) || Date.now(),
          ok: !daily.discover?.error && daily.stopped !== true,
          stopped: daily.stopped === true,
          message: daily.summary || '这一轮已结束。',
        },
      }, mod.settingsSchema);
    } catch (error) {
      if (error?.code === 'CRAWLER_BUSY') {
        await fail('已有一轮在运行，这一轮没有开始。');
        return;
      }
      if (error?.code === 'MODULE_PAUSED') {
        await fail('已暂停，这一轮停在这里。', { ok: true, stopped: true });
        return;
      }
      await fail(error instanceof Error && /^(这个模块|这一轮)/.test(error.message) ? error.message : '这一轮没有完成。');
    }
  }

  async function handle({ url, method, session, form, audit }) {
    const templateMatch = /^\/crawler\/modules\/([a-z][a-z0-9-]{0,40})\/template$/.exec(url.pathname);
    if (templateMatch) return downloadTemplate(templateMatch[1], { method, session });
    const match = /^\/crawler\/modules\/([a-z][a-z0-9-]{0,40})$/.exec(url.pathname);
    if (match) return settings(match[1], { url, method, session, form, audit });
    if (url.pathname !== '/crawler/modules') return { status: 404, html: moduleMissingPage(session) };
    if (method !== 'POST') return { location: '/crawler' };
    const ids = selectedIds(form);
    const action = Array.isArray(form?.action) ? '' : String(form?.action || '');
    if (!ids.length) return redirect('请先勾选一个模块。');
    const actions = {
      start: () => start(ids),
      pause: () => pause(ids),
      resume: () => resume(ids),
      'enable-auto': () => setAuto(ids, true),
      'auto-on': () => setAuto(ids, true),
      'auto-off': () => setAuto(ids, false),
    };
    if (!actions[action]) return redirect('没有这个操作。');
    const result = await actions[action]();
    audit(`crawler_module_${action.replaceAll('-', '_')}`, ids.join(','));
    return redirect(result.note);
  }

  async function settings(id, { url, method, session, form, audit }) {
    const mod = await moduleById(id);
    if (!mod?.manifest.capabilities.includes('settings')) return { status: 404, html: moduleMissingPage(session) };
    const saved = await store.ensure([mod]);
    const record = saved[id];
    const view = {
      id, name: mod.manifest.name, summary: mod.manifest.summary || '', schema: mod.settingsSchema,
      template: typeof mod.exportTemplate === 'function' && typeof mod.importTemplate === 'function',
    };
    if (method === 'GET') {
      return {
        html: moduleSettingsPage({
          module: view, record, session,
          saved: url.searchParams.get('saved') === '1',
          imported: url.searchParams.get('imported') === '1',
        }),
      };
    }
    if (method !== 'POST') return { status: 405, html: moduleMissingPage(session) };
    const action = Array.isArray(form?.action) ? '' : String(form?.action || '');
    try {
      if (action === 'import') {
        if (typeof mod.importTemplate !== 'function') throw new Error('这个模块不能导入方案。');
        const patch = mod.importTemplate(String(form?.template || ''));
        await store.update(id, patch, mod.settingsSchema);
        audit('crawler_module_template_import', id);
        return { location: `/crawler/modules/${id}?imported=1` };
      }
      if (action !== 'save' && action !== 'json') throw new Error('没有这个操作。');
      const cron = parseCron(form?.cron || record.cron);
      const settings = action === 'json'
        ? settingsFromJson(mod.settingsSchema, form.json)
        : settingsFromForm(mod.settingsSchema, form || {});
      await store.update(id, { cron, settings }, mod.settingsSchema);
      audit('crawler_module_settings', id);
      return { location: `/crawler/modules/${id}?saved=1` };
    } catch (error) {
      const message = error instanceof Error ? error.message : '没有保存。';
      const shown = action === 'import' ? `方案没有导入，当前设置未改。${message}` : message;
      return {
        status: 400,
        html: moduleSettingsPage({
          module: view,
          record: { ...record, cron: String(form?.cron || record.cron || '').slice(0, 80) },
          session, message: shown,
          jsonText: action === 'json' ? String(form?.json || '').slice(0, 4000) : '',
          templateText: action === 'import' ? String(form?.template || '').slice(0, 8000) : '',
        }),
      };
    }
  }

  async function downloadTemplate(id, { method, session }) {
    if (method !== 'GET') return { status: 405, html: moduleMissingPage(session) };
    const mod = await moduleById(id);
    if (typeof mod?.exportTemplate !== 'function') return { status: 404, html: moduleMissingPage(session) };
    const saved = await store.ensure([mod]);
    const body = `${JSON.stringify(mod.exportTemplate(saved[id]), null, 2)}\n`;
    return { download: { filename: `${id}-crawler-template.json`, body } };
  }

  return { list, start, pause, resume, setAuto, tick, handle, startScheduler, stop: stopScheduler, store };
}

function selectedIds(form) {
  const raw = form?.module;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const ids = [];
  for (const item of list) {
    const id = String(item || '');
    if (ID.test(id) && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, 20);
}

function redirect(note) {
  return { location: `/crawler?module_note=${encodeURIComponent(String(note || '').slice(0, 200))}` };
}

function readState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return { sources: [], batches: {}, limits: {}, linkChecks: {} };
    throw new Error('无法读取私有爬虫数据。');
  }
}

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  atomicWrite(file, `${JSON.stringify(state, null, 2)}\n`);
}
