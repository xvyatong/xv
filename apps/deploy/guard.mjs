import fs from 'node:fs';
import path from 'node:path';

export function inside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`));
}

export function assertSeparated(releasesDir, dataRoot) {
  const releases = path.resolve(releasesDir);
  const data = path.resolve(dataRoot);
  const releasesReal = fs.existsSync(releases) ? fs.realpathSync(releases) : releases;
  const dataReal = fs.existsSync(data) ? fs.realpathSync(data) : data;
  if (inside(data, releases) || inside(releases, data) || inside(dataReal, releasesReal) || inside(releasesReal, dataReal)) {
    throw new Error('发布目录和生产数据目录必须分开。');
  }
}

const RELEASE_NAME = /^rel-[a-z0-9-]+$/;

export function assertChildRelease(releasesDir, dest, dataRoot) {
  const name = path.basename(dest);
  if (!RELEASE_NAME.test(name) || path.resolve(dest) !== path.resolve(releasesDir, name)) {
    throw new Error('发布目录必须是发布根目录下的 rel- 子目录。');
  }
  assertSeparated(releasesDir, dataRoot);
  return name;
}

export function assertReleaseName(name) {
  if (!RELEASE_NAME.test(String(name || ''))) throw new Error('发布目录名无效。');
  return name;
}
