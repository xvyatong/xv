import { spawn } from 'node:child_process';
import path from 'node:path';

const ALLOWED_BINS = new Set(['git', 'npm', 'systemctl']);

export function redact(text) {
  return String(text || '')
    .replace(/\/\/[^/\s:]+:[^@/\s]+@/g, '//***@')
    .replace(/(DEPLOY_HMAC_SECRET|ADMIN_PASSWORD|ADMIN_SESSION_SECRET|GITHUB_TOKEN|TENCENT_AGENT_API_KEY|TENCENT_AGENT_API_ID|PRIVATE[_-]?TOKEN)=\S+/gi, '$1=***')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 400);
}

export function runArgv(file, args, { cwd, env, timeoutMs = 60_000 } = {}) {
  const base = path.basename(String(file || ''));
  if (!ALLOWED_BINS.has(base) || String(file).includes('\0')) {
    return Promise.reject(new Error('拒绝执行未登记的程序。'));
  }
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || /[\0\r\n]/.test(arg))) {
    return Promise.reject(new Error('拒绝执行带换行或非文本参数的程序。'));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-2000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-2000);
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${base} 退出码 ${code}。${redact(stderr)}`.trim()));
    });
  });
}

export function toolEnv(extra = {}) {
  const env = {
    PATH: process.env.PATH || '',
    HOME: process.env.HOME || '',
    LANG: process.env.LANG || 'C.UTF-8',
    GIT_TERMINAL_PROMPT: '0',
  };
  for (const [key, value] of Object.entries(extra)) {
    if (/SECRET|PASSWORD|TOKEN|KEY/i.test(key)) throw new Error('不能把密钥传给构建或拉取进程。');
    if (value != null) env[key] = String(value);
  }
  return env;
}
