import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRepoRoot() {
  let dir = path.dirname(fileURLToPath(import.meta.url));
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
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

export const repoRoot = findRepoRoot();

export function entriesFile() {
  return process.env.NLG_ENTRIES_PATH
    ? path.resolve(process.env.NLG_ENTRIES_PATH)
    : path.join(repoRoot, 'data', 'entries.json');
}

export function likesFile() {
  return process.env.NLG_LIKES_PATH
    ? path.resolve(process.env.NLG_LIKES_PATH)
    : path.join(repoRoot, 'data', 'likes.json');
}

export function donateFile() {
  return process.env.NLG_DONATE_PATH
    ? path.resolve(process.env.NLG_DONATE_PATH)
    : path.join(repoRoot, 'data', 'donate.json');
}

export function auditFile() {
  return process.env.NLG_AUDIT_PATH
    ? path.resolve(process.env.NLG_AUDIT_PATH)
    : path.join(repoRoot, 'data', 'audit.log');
}

export function templatesDir() {
  return process.env.NLG_TEMPLATES_DIR
    ? path.resolve(process.env.NLG_TEMPLATES_DIR)
    : path.join(repoRoot, 'templates');
}

export function backupsDir() {
  return process.env.NLG_BACKUPS_PATH
    ? path.resolve(process.env.NLG_BACKUPS_PATH)
    : path.join(repoRoot, 'backups');
}
