import fs from 'node:fs';
import path from 'node:path';
import { publishedEntries } from './entries.mjs';
import { likesFile } from './paths.mjs';

const queues = new Map();
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function locked(file, fn) {
  const prev = queues.get(file) || Promise.resolve();
  const run = prev.then(fn, fn);
  queues.set(
    file,
    run.then(
      () => {},
      () => {},
    ),
  );
  return run;
}

export function readCounts(file = likesFile()) {
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const counts = parsed?.counts && typeof parsed.counts === 'object' ? parsed.counts : {};
  const clean = {};
  for (const [id, value] of Object.entries(counts)) {
    if (!SLUG.test(id)) continue;
    const n = Number(value);
    if (Number.isInteger(n) && n >= 0) clean[id] = n;
  }
  return clean;
}

function writeCounts(file, counts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ counts }, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function publishedIdSet(entriesFile) {
  return new Set(publishedEntries(entriesFile).map((entry) => entry.id));
}

export function countsForPublished(opts = {}) {
  const file = opts.file || likesFile();
  const ids = publishedIdSet(opts.entriesFile);
  const stored = readCounts(file);
  const counts = {};
  for (const id of ids) counts[id] = stored[id] || 0;
  return counts;
}

export function vote(id, opts = {}) {
  const file = opts.file || likesFile();
  return locked(file, async () => {
    if (!SLUG.test(String(id || ''))) {
      return { ok: false, status: 400, error: 'id 无效' };
    }
    const ids = publishedIdSet(opts.entriesFile);
    if (!ids.has(id)) {
      return { ok: false, status: 404, error: '没有这条已发布条目' };
    }
    const counts = readCounts(file);
    const already = Boolean(opts.already);
    if (!already) counts[id] = (counts[id] || 0) + 1;
    else counts[id] = counts[id] || 0;
    writeCounts(file, counts);
    return { ok: true, status: 200, id, count: counts[id], voted: true, changed: !already };
  });
}
