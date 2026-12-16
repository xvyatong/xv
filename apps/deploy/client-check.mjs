import fs from 'node:fs';
import path from 'node:path';
import { inside } from './guard.mjs';

const ASSET = /(?:href|src)\s*=\s*["']([^"']*_astro\/[^"'?#\s]+)["']/gi;

export function astroRefs(html) {
  return [...String(html).matchAll(ASSET)].map((match) => match[1]);
}

function walkHtml(dir, found = []) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) walkHtml(file, found);
    else if (name.endsWith('.html')) found.push(file);
  }
  return found;
}

export function assertFullClient(clientDir) {
  const indexPath = path.join(clientDir, 'index.html');
  if (!fs.existsSync(indexPath) || !fs.statSync(indexPath).isFile()) {
    throw new Error('dist/client/index.html 不存在。整份 dist/client 必须一起发布。');
  }
  const indexRefs = astroRefs(fs.readFileSync(indexPath, 'utf8'));
  if (!indexRefs.some((ref) => ref.endsWith('.css'))) {
    throw new Error('首页没有引用 _astro 里的 CSS。漏发样式会让首页 CSS 404。');
  }
  const refs = walkHtml(clientDir).flatMap((file) => astroRefs(fs.readFileSync(file, 'utf8')));
  if (refs.length === 0) throw new Error('构建产物没有 _astro 资源。');
  for (const ref of refs) {
    const rel = ref.replace(/^https?:\/\/[^/]+/i, '').replace(/^\//, '');
    if (!rel.startsWith('_astro/') || rel.includes('..')) throw new Error('资源路径无效。');
    const file = path.resolve(clientDir, rel);
    if (!inside(clientDir, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error(`缺少 ${rel}。整份 dist/client（含 _astro）必须一起发布。`);
    }
  }
}

export function assertReleaseBuild(releaseDir) {
  assertFullClient(path.join(releaseDir, 'dist', 'client'));
  const entry = path.join(releaseDir, 'dist', 'server', 'entry.mjs');
  if (!fs.existsSync(entry) || !fs.statSync(entry).isFile()) {
    throw new Error('缺少 dist/server/entry.mjs。不能只发布静态目录。');
  }
}
