import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backupsDir, entriesFile, externalPath, likesFile, requiresExternalData, templatesDir } from '../shared/paths.mjs';

const dest = process.argv[2]
  ? requiresExternalData() ? externalPath('备份目录', process.argv[2]) : path.resolve(process.argv[2])
  : path.join(backupsDir(), new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));

const entries = entriesFile();
if (!fs.existsSync(entries)) {
  console.error(`找不到内容 JSON：${entries}`);
  process.exit(1);
}
const templates = templatesDir();
if (!fs.existsSync(templates)) {
  console.error(`找不到模板目录：${templates}`);
  process.exit(1);
}

fs.mkdirSync(dest, { recursive: true });
fs.copyFileSync(entries, path.join(dest, 'entries.json'));
fs.cpSync(templates, path.join(dest, 'templates'), { recursive: true });

const likes = likesFile();
const likesCopied = fs.existsSync(likes);
if (likesCopied) fs.copyFileSync(likes, path.join(dest, 'likes.json'));

const manifest = {
  created: new Date().toISOString(),
  entries: 'entries.json',
  templates: 'templates',
  likes: likesCopied ? 'likes.json' : null,
  sha256: {
    'entries.json': sha256(path.join(dest, 'entries.json')),
  },
};
fs.writeFileSync(path.join(dest, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(dest);

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
