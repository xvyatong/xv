import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureDeployDirs, loadDeployConfig, normalizeIp } from './config.mjs';
import { httpRequest } from './health.mjs';
import { COMMANDS } from './recipes.mjs';
import { createDefaultOps, runRecipe } from './runner.mjs';
import { signaturesMatch } from './sign.mjs';

const SKEW_SEC = 300;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const JOB_ID = /^[0-9a-f]{32}$/;

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error('请求太大。');
        error.status = 413;
        reject(error);
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

export function clientAddress(req, trustProxy) {
  const peer = normalizeIp(req.socket?.remoteAddress || '');
  if (!trustProxy) return peer;
  if (peer !== '127.0.0.1' && peer !== '::1') return peer;
  const header = req.headers['x-forwarded-for'];
  if (typeof header !== 'string') return peer;
  const parts = header.split(',').map((item) => item.trim()).filter(Boolean);
  if (parts.length !== 1) return '';
  return normalizeIp(parts[0]);
}

export function parseCommandBody(raw) {
  let data;
  try {
    data = JSON.parse(Buffer.from(raw).toString('utf8') || '{}');
  } catch {
    const error = new Error('请求体不是 JSON。');
    error.status = 400;
    throw error;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const error = new Error('请求体必须是对象。');
    error.status = 400;
    throw error;
  }
  const extra = Object.keys(data).filter((key) => key !== 'command' && key !== 'git_sha');
  if (extra.length) {
    const error = new Error('请求里有不允许的字段。');
    error.status = 400;
    throw error;
  }
  if (typeof data.command !== 'string' || !COMMANDS.includes(data.command)) {
    const error = new Error('未知命令。');
    error.status = 400;
    throw error;
  }
  let gitSha = '';
  if (data.git_sha != null && data.git_sha !== '') {
    if (typeof data.git_sha !== 'string' || !/^[0-9a-f]{40}$/.test(data.git_sha)) {
      const error = new Error('git_sha 必须是 40 位小写提交号。');
      error.status = 400;
      throw error;
    }
    if (data.command !== 'update-code') {
      const error = new Error('只有 update-code 可以指定提交号。');
      error.status = 400;
      throw error;
    }
    gitSha = data.git_sha;
  }
  return { command: data.command, gitSha };
}

function loadNonces(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function rememberNonce(file, nonce, nowSec) {
  const data = loadNonces(file);
  for (const [key, exp] of Object.entries(data)) {
    if (Number(exp) < nowSec) delete data[key];
  }
  if (data[nonce]) return false;
  data[nonce] = nowSec + SKEW_SEC;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

function publicJob(job) {
  return {
    id: job.id,
    command: job.command,
    status: job.status,
    sha: job.sha || '',
    error: job.error || '',
    done: job.done || [],
  };
}

export function createDeployServer(config, ops = { ...createDefaultOps(), request: httpRequest }) {
  ensureDeployDirs(config);
  const nonceFile = path.join(config.stateDir, 'nonces.json');
  const jobs = new Map();
  let active = null;
  let tail = Promise.resolve();
  const hits = new Map();

  function save(job) {
    jobs.set(job.id, job);
    const file = path.join(config.stateDir, 'jobs', `${job.id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, `${JSON.stringify(publicJob(job))}\n`, { mode: 0o600 });
  }

  function limited(ip, now) {
    const windowStart = now - 60_000;
    const recent = (hits.get(ip) || []).filter((stamp) => stamp > windowStart);
    if (recent.length >= 60) return true;
    recent.push(now);
    hits.set(ip, recent);
    return false;
  }

  function authorize(req, rawBody, pathname) {
    const ip = clientAddress(req, config.trustProxy);
    if (!ip || !config.allowIps.has(ip)) {
      const error = new Error('forbidden');
      error.status = 403;
      throw error;
    }
    if (limited(ip, Date.now())) {
      const error = new Error('too many requests');
      error.status = 429;
      throw error;
    }
    const timestamp = String(req.headers['x-nlg-timestamp'] || '');
    const nonce = String(req.headers['x-nlg-nonce'] || '');
    const signature = String(req.headers['x-nlg-signature'] || '');
    if (!/^\d{10}$/.test(timestamp) || !NONCE.test(nonce)) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - Number(timestamp)) > SKEW_SEC) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
    if (!signaturesMatch(config.secret, {
      timestamp, nonce, method: req.method, pathname, rawBody,
    }, signature)) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
    if (!rememberNonce(nonceFile, nonce, nowSec)) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.search) {
        sendJson(res, 400, { error: '请求不能带查询参数。' });
        return;
      }
      const rawBody = await readBody(req);
      authorize(req, rawBody, url.pathname);
      if (req.method === 'GET' && JOB_ID.test(url.pathname.slice('/deploy/jobs/'.length)) && url.pathname.startsWith('/deploy/jobs/')) {
        const id = url.pathname.slice('/deploy/jobs/'.length);
        const job = jobs.get(id);
        if (!job) {
          sendJson(res, 404, { error: '没有这个任务。' });
          return;
        }
        sendJson(res, 200, publicJob(job));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/deploy/jobs') {
        const { command, gitSha } = parseCommandBody(rawBody);
        if (active) {
          sendJson(res, 409, { error: '已有部署在进行。', id: active.id });
          return;
        }
        const job = {
          id: crypto.randomBytes(16).toString('hex'),
          command,
          gitSha,
          status: 'queued',
          sha: '',
          error: '',
          done: [],
        };
        active = job;
        save(job);
        tail = tail.then(async () => {
          job.status = 'running';
          save(job);
          const result = await runRecipe({
            command,
            gitSha,
            config,
            ops,
            onStep: (step) => {
              job.done.push(step);
              save(job);
            },
          });
          job.status = result.status;
          job.sha = result.sha || '';
          job.error = result.error || '';
          save(job);
          console.log(JSON.stringify({ deploy: job.id, command: job.command, status: job.status, sha: job.sha }));
        }).finally(() => {
          active = null;
        });
        sendJson(res, 202, publicJob(job));
        return;
      }
      sendJson(res, 404, { error: '没有这个接口。' });
    } catch (error) {
      const status = error?.status || 500;
      const message = status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : (error instanceof Error ? error.message : '部署代理出错。');
      if (!res.headersSent) sendJson(res, status, { error: message });
    }
  });
  server.whenIdle = () => tail;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = loadDeployConfig();
    const server = createDeployServer(config);
    server.listen(config.port, config.host, () => {
      console.log(`部署代理 http://${config.host}:${config.port}/ （只接受已签名的配方命令）`);
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : '部署代理无法启动。');
    process.exit(1);
  }
}
