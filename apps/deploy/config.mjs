import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSeparated } from './guard.mjs';
import { loadRecipes } from './recipes.mjs';
import { repoRoot } from '../../shared/paths.mjs';

const PLACEHOLDER = /replace-with/i;
const UNIT = /^[a-zA-Z0-9][a-zA-Z0-9:@._-]{0,63}$/;

export function normalizeIp(value) {
  let ip = String(value || '').trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  if (ip.startsWith('::ffff:')) ip = ip.slice('::ffff:'.length);
  if (!net.isIP(ip)) return '';
  return ip;
}

function requireUrl(value, label) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${label} 不是有效地址。`); }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error(`${label} 只能是不带账号的 http 或 https。`);
  }
  return url.href;
}

export function loadDeployConfig(env = process.env, { recipeFile } = {}) {
  const secret = env.DEPLOY_HMAC_SECRET || '';
  if (secret.length < 16 || PLACEHOLDER.test(secret)) {
    throw new Error('需要独立的 DEPLOY_HMAC_SECRET（至少 16 位），不能用示例值。');
  }
  if ((env.ADMIN_PASSWORD && secret === env.ADMIN_PASSWORD) || (env.ADMIN_SESSION_SECRET && secret === env.ADMIN_SESSION_SECRET)) {
    throw new Error('DEPLOY_HMAC_SECRET 必须和后台口令、会话密钥不同。');
  }
  const strict = env.NODE_ENV === 'production' || env.NLG_DEPLOY_STRICT === '1';
  let allowIps;
  if (!env.DEPLOY_ALLOW_IPS) {
    if (strict) throw new Error('正式环境必须设置 DEPLOY_ALLOW_IPS。');
    allowIps = ['127.0.0.1', '::1'];
  } else {
    allowIps = env.DEPLOY_ALLOW_IPS.split(',').map((item) => normalizeIp(item.trim())).filter(Boolean);
    if (!allowIps.length) throw new Error('DEPLOY_ALLOW_IPS 没有可用的地址。');
  }
  const releasesDir = env.NLG_RELEASES_DIR || '';
  const dataRoot = env.NLG_DATA_ROOT || '/var/lib/xv';
  if (!path.isAbsolute(releasesDir)) throw new Error('NLG_RELEASES_DIR 必须是绝对路径。');
  if (!path.isAbsolute(dataRoot)) throw new Error('NLG_DATA_ROOT 必须是绝对路径。');
  assertSeparated(releasesDir, dataRoot);
  for (const key of ['NLG_ENTRIES_PATH', 'NLG_LIKES_PATH']) {
    const value = env[key] || '';
    if (!path.isAbsolute(value) || !value.startsWith(`${path.resolve(dataRoot)}${path.sep}`)) {
      throw new Error(`${key} 必须是数据目录里的绝对路径。`);
    }
  }
  const stateDir = env.NLG_DEPLOY_STATE_DIR || path.join(releasesDir, '.agent');
  if (!path.isAbsolute(stateDir)) throw new Error('NLG_DEPLOY_STATE_DIR 必须是绝对路径。');
  assertSeparated(stateDir, dataRoot);
  const host = env.DEPLOY_HOST || '127.0.0.1';
  const loopback = host === '127.0.0.1' || host === '::1' || host === 'localhost';
  if (!loopback && env.DEPLOY_ALLOW_PUBLIC_BIND !== '1') {
    throw new Error('部署代理默认只监听本机。公开绑定要单独设置 DEPLOY_ALLOW_PUBLIC_BIND=1。');
  }
  const visitorUnit = env.NLG_VISITOR_UNIT || 'nlg-visitor';
  const adminUnit = env.NLG_ADMIN_UNIT || 'nlg-admin';
  if (!UNIT.test(visitorUnit) || !UNIT.test(adminUnit)) throw new Error('服务名无效。');
  const publicDebug = env.PUBLIC_NLG_ADMIN_DEBUG === '1' ? '1' : '0';
  const publicAdminUrl = env.PUBLIC_NLG_ADMIN_URL || '';
  if (publicDebug === '1') {
    let admin;
    try { admin = new URL(publicAdminUrl); } catch { admin = null; }
    if (!admin || admin.protocol !== 'https:' || admin.username || admin.password) {
      throw new Error('PUBLIC_NLG_ADMIN_URL 必须是不带账号的 https 地址。');
    }
  }
  const recipe = loadRecipes(recipeFile || path.join(repoRoot, 'deploy', 'update.json'));
  return {
    secret,
    allowIps: new Set(allowIps),
    trustProxy: env.DEPLOY_TRUST_PROXY === '1',
    releasesDir,
    dataRoot,
    stateDir,
    entriesPath: env.NLG_ENTRIES_PATH,
    likesPath: env.NLG_LIKES_PATH,
    publicDebug,
    publicAdminUrl,
    visitorUnit,
    adminUnit,
    visitorHealthUrl: requireUrl(env.NLG_VISITOR_HEALTH_URL || 'http://127.0.0.1:4321/', 'NLG_VISITOR_HEALTH_URL'),
    adminHealthUrl: requireUrl(env.NLG_ADMIN_HEALTH_URL || 'http://127.0.0.1:8787/login', 'NLG_ADMIN_HEALTH_URL'),
    host,
    port: Number(env.DEPLOY_PORT || 8790),
    recipe,
  };
}

export function defaultRecipeFile() {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), '../../deploy/update.json');
}

export function ensureDeployDirs(config) {
  fs.mkdirSync(config.releasesDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(config.stateDir, { recursive: true, mode: 0o700 });
  assertSeparated(config.releasesDir, config.dataRoot);
}
