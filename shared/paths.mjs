import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRepoRoot(start) {
  let dir = start;
  for (let i = 0; i < 8; i += 1) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.name === 'new-living-guide') return dir;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = findRepoRoot(moduleDir) || findRepoRoot(process.cwd()) || path.resolve(moduleDir, '..');

export function requiresExternalData() {
  return process.env.NODE_ENV === 'production' || process.env.NLG_REQUIRE_EXTERNAL_DATA === '1';
}

function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`));
}

// Resolve existing ancestors too: a new file under an external symlink may end up in the checkout.
function physicalPath(target) {
  try {
    fs.lstatSync(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return path.join(physicalPath(path.dirname(target)), path.basename(target));
  }
  return fs.realpathSync(target);
}

export function externalPath(key, value = process.env[key]) {
  if (!value || !path.isAbsolute(value)) throw new Error(`${key} 必须设置为仓库外的绝对路径。`);
  const target = path.resolve(value);
  let physical;
  try {
    physical = physicalPath(target);
  } catch {
    throw new Error(`${key} 无法解析；请检查权限和符号链接。`);
  }
  if (inside(repoRoot, target) || inside(fs.realpathSync(repoRoot), physical)) {
    throw new Error(`${key} 必须在仓库外，不能指向仓库内的路径。`);
  }
  return physical;
}

function dataPath(key, relative, { value = process.env[key], strict = requiresExternalData() } = {}) {
  return strict ? externalPath(key, value) : value ? path.resolve(value) : path.join(repoRoot, relative);
}

export function entriesFile(options) {
  return dataPath('NLG_ENTRIES_PATH', 'data/entries.json', options);
}

export function likesFile(options) {
  return dataPath('NLG_LIKES_PATH', 'data/likes.json', options);
}

export function auditFile(options) {
  return dataPath('NLG_AUDIT_PATH', 'data/audit.log', options);
}

export function crawlerFile(options) {
  return dataPath('NLG_CRAWLER_PATH', '.admin-private/crawler.json', options);
}

export function backupsDir(options) {
  return dataPath('NLG_BACKUPS_PATH', 'backups', options);
}

export function assertDistinctDataFiles(files) {
  const physical = files.map(physicalPath);
  if (new Set(physical).size !== files.length) throw new Error('内容、点赞、爬虫和审计数据必须使用不同文件。');
}

export function assertEntriesExist(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error('NLG_ENTRIES_PATH 的内容文件不存在或不是文件；请检查数据路径和挂载。');
  }
}

export function visitorDataPaths(options = {}) {
  const { strict = requiresExternalData(), entries, likes } = options;
  const file = entriesFile({ strict, value: entries });
  const likesPath = likesFile({ strict, value: likes });
  if (strict) {
    assertDistinctDataFiles([file, likesPath]);
    assertEntriesExist(file);
  }
  return { file, likesPath };
}

export function templatesDir() {
  return process.env.NLG_TEMPLATES_DIR
    ? path.resolve(process.env.NLG_TEMPLATES_DIR)
    : path.join(repoRoot, 'templates');
}
