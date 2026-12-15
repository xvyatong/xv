import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { entriesFile, likesFile, templatesDir } from '../shared/paths.mjs';

const snap = process.argv[2];
if (!snap) {
  console.error('用法: node scripts/restore.mjs <备份目录>');
  process.exit(1);
}

const dir = path.resolve(snap);
const manifestPath = path.join(dir, 'MANIFEST.json');
const entriesSnap = path.join(dir, 'entries.json');
const templatesSnap = path.join(dir, 'templates');
if (!fs.existsSync(manifestPath) || !fs.existsSync(entriesSnap) || !fs.existsSync(templatesSnap)) {
  console.error('这不是一份内容 + 模板备份。');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const actual = crypto.createHash('sha256').update(fs.readFileSync(entriesSnap)).digest('hex');
if (manifest.sha256?.['entries.json'] !== actual) {
  console.error('entries.json 校验不一致，没有恢复。');
  process.exit(1);
}

const entriesDest = entriesFile();
fs.mkdirSync(path.dirname(entriesDest), { recursive: true });
fs.copyFileSync(entriesSnap, entriesDest);
fs.cpSync(templatesSnap, templatesDir(), { recursive: true });

if (manifest.likes && fs.existsSync(path.join(dir, 'likes.json'))) {
  const likesDest = likesFile();
  fs.mkdirSync(path.dirname(likesDest), { recursive: true });
  fs.copyFileSync(path.join(dir, 'likes.json'), likesDest);
}

console.log('已恢复内容 JSON 与模板。');
