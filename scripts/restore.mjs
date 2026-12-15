import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from '../shared/atomic-write.mjs';
import { assertDistinctDataFiles, externalPath } from '../shared/paths.mjs';

try {
  const [snap, ...flags] = process.argv.slice(2);
  if (!snap || snap.startsWith('-') || !flags.includes('--confirm') ||
      flags.some((flag) => !['--confirm', '--restore-templates'].includes(flag))) {
    throw new Error('恢复会覆盖现有数据。先核对快照和目标，再运行：npm run restore -- <备份目录> --confirm [--restore-templates]');
  }

  const dir = path.resolve(snap);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
  const entries = fs.readFileSync(path.join(dir, 'entries.json'));
  const actual = crypto.createHash('sha256').update(entries).digest('hex');
  if (manifest.sha256?.['entries.json'] !== actual || !Array.isArray(JSON.parse(entries))) {
    throw new Error('备份内容校验不通过，没有恢复。');
  }

  // Validate all selected destinations and inputs before changing any of them.
  const entriesDest = externalPath('NLG_ENTRIES_PATH');
  const likesDest = manifest.likes ? externalPath('NLG_LIKES_PATH') : null;
  const likes = likesDest ? fs.readFileSync(path.join(dir, 'likes.json')) : null;
  const templatesDest = flags.includes('--restore-templates') ? externalPath('NLG_TEMPLATES_DIR') : null;
  const templatesSnap = path.join(dir, 'templates');
  if (likes) {
    const counts = JSON.parse(likes)?.counts;
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) throw new Error('备份点赞数据无效。');
    assertDistinctDataFiles([entriesDest, likesDest]);
  }
  if (templatesDest && !fs.statSync(templatesSnap).isDirectory()) throw new Error('备份没有模板目录。');

  const files = [[entriesDest, entries], ...(likesDest ? [[likesDest, likes]] : [])];
  const modes = files.map(([dest]) => {
    if (!fs.existsSync(dest)) return 0o640;
    const stat = fs.statSync(dest);
    if (!stat.isFile()) throw new Error('恢复目标不是普通文件。');
    return stat.mode & 0o777;
  });
  for (const [i, [dest, source]] of files.entries()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    atomicWrite(dest, source, modes[i]);
  }

  if (templatesDest) fs.cpSync(templatesSnap, templatesDest, { recursive: true });
  console.log('已恢复内容及所选快照数据。');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
