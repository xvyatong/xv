import fs from 'node:fs';

export const ALLOWED_REMOTE = 'https://gitee.com/xu-yatong/New-Living-Guide.git';
export const ALLOWED_BRANCH = 'master';
export const COMMANDS = Object.freeze(['update-code', 'rebuild-visitor', 'restart-admin', 'health']);
export const ALLOWED_STEPS = new Set([
  'fetch',
  'copy-current',
  'npm-ci',
  'test',
  'build-visitor',
  'verify-client',
  'publish',
  'restart-visitor',
  'restart-admin',
  'health',
  'health-visitor',
  'health-admin',
]);

function requireOrder(steps, earlier, later, label) {
  const from = steps.indexOf(earlier);
  const to = steps.indexOf(later);
  if (from < 0 || to < 0 || from > to) {
    throw new Error(`${label} 必须先做 ${earlier}，再做 ${later}。`);
  }
}

export function loadRecipes(file) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error('无法读取部署配方。');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('部署配方格式无效。');
  if (raw.version !== 1) throw new Error('部署配方版本不受支持。');
  if (raw.remote !== ALLOWED_REMOTE) throw new Error('部署配方里的远程地址不在允许名单。');
  if (raw.branch !== ALLOWED_BRANCH) throw new Error('部署配方只允许 master。');
  const listed = raw.commands;
  if (!listed || typeof listed !== 'object' || Array.isArray(listed)) throw new Error('部署配方缺少命令。');
  const extra = Object.keys(listed).filter((name) => !COMMANDS.includes(name));
  if (extra.length) throw new Error('部署配方含有未登记的命令。');
  const commands = {};
  for (const name of COMMANDS) {
    const steps = listed[name];
    if (!Array.isArray(steps) || steps.length === 0 || steps.some((step) => typeof step !== 'string' || !ALLOWED_STEPS.has(step))) {
      throw new Error(`命令 ${name} 含有不允许的步骤。`);
    }
    commands[name] = steps.slice();
  }
  requireOrder(commands['update-code'], 'fetch', 'verify-client', 'update-code');
  requireOrder(commands['update-code'], 'verify-client', 'publish', 'update-code');
  requireOrder(commands['update-code'], 'publish', 'restart-visitor', 'update-code');
  requireOrder(commands['update-code'], 'publish', 'restart-admin', 'update-code');
  requireOrder(commands['update-code'], 'restart-visitor', 'health', 'update-code');
  requireOrder(commands['rebuild-visitor'], 'verify-client', 'publish', 'rebuild-visitor');
  requireOrder(commands['rebuild-visitor'], 'publish', 'restart-visitor', 'rebuild-visitor');
  requireOrder(commands['rebuild-visitor'], 'restart-visitor', 'health-visitor', 'rebuild-visitor');
  requireOrder(commands['restart-admin'], 'restart-admin', 'health-admin', 'restart-admin');
  return { version: 1, remote: raw.remote, branch: raw.branch, commands };
}
