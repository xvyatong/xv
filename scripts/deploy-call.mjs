import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { COMMANDS } from '../apps/deploy/recipes.mjs';
import { signRequest } from '../apps/deploy/sign.mjs';

const secret = process.env.DEPLOY_HMAC_SECRET || '';
const command = process.argv[2] || '';
const gitSha = process.argv[3] || '';

if (!secret || secret.length < 16) {
  console.error('需要环境变量 DEPLOY_HMAC_SECRET。不要把密钥写在命令里。');
  process.exit(1);
}
if (!COMMANDS.includes(command) || process.argv.length > 4) {
  console.error('用法：node scripts/deploy-call.mjs <update-code|rebuild-visitor|restart-admin|health> [40位提交号]');
  process.exit(1);
}
if (gitSha && (command !== 'update-code' || !/^[0-9a-f]{40}$/.test(gitSha))) {
  console.error('提交号只能交给 update-code，并且是 40 位小写十六进制。');
  process.exit(1);
}

const base = new URL(process.env.DEPLOY_URL || 'http://127.0.0.1:8790');
if ((base.protocol !== 'http:' && base.protocol !== 'https:') || base.username || base.password) {
  console.error('DEPLOY_URL 只能是不带账号的 http 或 https。');
  process.exit(1);
}

function request(method, pathname, body) {
  const raw = body == null ? '' : JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(16).toString('hex');
  const signature = signRequest(secret, {
    timestamp, nonce, method, pathname, rawBody: Buffer.from(raw),
  });
  const lib = base.protocol === 'https:' ? https : http;
  const payload = Buffer.from(raw);
  return new Promise((resolve, reject) => {
    const req = lib.request({
      protocol: base.protocol,
      hostname: base.hostname,
      port: base.port || (base.protocol === 'https:' ? 443 : 80),
      path: pathname,
      method,
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
        'x-nlg-timestamp': timestamp,
        'x-nlg-nonce': nonce,
        'x-nlg-signature': `v1=${signature}`,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch { data = { error: '响应不是 JSON。' }; }
        resolve({ status: res.statusCode || 0, data });
      });
    });
    req.on('error', () => reject(new Error('连不上部署代理。')));
    if (payload.length) req.write(payload);
    req.end();
  });
}

const posted = await request('POST', '/deploy/jobs', gitSha ? { command, git_sha: gitSha } : { command });
if (posted.status !== 202 || !posted.data.id) {
  console.error(posted.data.error || `部署代理返回 HTTP ${posted.status}。`);
  process.exit(1);
}
console.log(`任务 ${posted.data.id} ${posted.data.status}`);
const deadline = Date.now() + 20 * 60 * 1000;
let last = posted.data;
while (!['succeeded', 'failed', 'rolled-back'].includes(last.status)) {
  if (Date.now() > deadline) {
    console.error('等待超时。部署代理仍在跑，没有打印密钥。');
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const got = await request('GET', `/deploy/jobs/${posted.data.id}`, null);
  if (got.status !== 200) {
    console.error(got.data.error || `查询任务失败 HTTP ${got.status}。`);
    process.exit(1);
  }
  last = got.data;
}
console.log(JSON.stringify({ id: last.id, command: last.command, status: last.status, sha: last.sha || '', error: last.error || '' }));
process.exit(last.status === 'succeeded' ? 0 : 1);
