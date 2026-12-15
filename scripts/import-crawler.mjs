import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { applyCrawlerExport } from '../shared/crawler-import.mjs';
import { repoRoot } from '../shared/paths.mjs';

try {
  const [exportFile, ...extra] = process.argv.slice(2);
  if (!exportFile || extra.length) throw new Error('用法：npm run crawler:import -- ~/Downloads/nlg-crawler-additions.json');
  const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  const branch = git('branch', '--show-current');
  const primary = git('for-each-ref', '--format=%(symref:short)', 'refs/remotes/origin/HEAD').split('/').slice(1).join('/');
  if (!branch || ['master', 'main', primary].includes(branch)) {
    throw new Error('请在专门用于内容 PR 的分支和本地检出中导入，不能在默认分支执行。');
  }
  const relative = 'data/entries.json';
  git('ls-files', '--error-unmatch', relative);
  if (git('status', '--porcelain', '--', relative)) throw new Error('条目文件有未提交的变化，请先处理。');
  if (!fs.statSync(exportFile).isFile() || fs.statSync(exportFile).size > 300_000) throw new Error('导出文件无效或过大。');
  const input = fs.readFileSync(exportFile, 'utf8');
  const result = applyCrawlerExport(path.join(repoRoot, relative), JSON.parse(input), path.join(repoRoot, 'backups'));
  console.log(`已向本地 PR 工作区新增 ${result.count} 条；原文件备份：${result.backup}`);
  console.log('请检查 git diff、运行构建，再提交到内容分支并人工开 PR。');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
