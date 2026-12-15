import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { countsForPublished, vote } from '../shared/likes.mjs';
import { visitorDataPaths } from '../shared/paths.mjs';

const votedHeader = 'nlg_voted';

export function createLikesServer(opts = {}) {
  const { file: entriesFile, likesPath: file } = visitorDataPaths({ entries: opts.entriesFile, likes: opts.file });

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== '/api/likes') {
        send(res, 404, { error: '没有这个接口' });
        return;
      }
      if (req.method === 'GET') {
        const voted = readVoted(req);
        send(res, 200, { counts: countsForPublished({ file, entriesFile }), voted });
        return;
      }
      if (req.method === 'POST') {
        const body = await readJson(req, 2048);
        if (!body || typeof body.id !== 'string') {
          send(res, 400, { error: '需要 JSON：{"id":"..."}' });
          return;
        }
        const voted = new Set(readVoted(req));
        const result = await vote(body.id, { file, entriesFile, already: voted.has(body.id) });
        if (!result.ok) {
          send(res, result.status, { error: result.error });
          return;
        }
        voted.add(result.id);
        const cookie = `${votedHeader}=${[...voted].slice(-200).join(',')}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
        send(res, 200, { id: result.id, count: result.count, voted: true }, cookie);
        return;
      }
      res.writeHead(405, { allow: 'GET, POST' });
      res.end();
    } catch (error) {
      send(res, 500, { error: error instanceof Error ? error.message : '点赞服务出错' });
    }
  });
}

function readVoted(req) {
  const header = req.headers.cookie || '';
  const pair = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${votedHeader}=`));
  if (!pair) return [];
  return pair
    .slice(votedHeader.length + 1)
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
    .slice(0, 200);
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求太大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, cookie) {
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  };
  if (cookie) headers['set-cookie'] = cookie;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.LIKES_PORT || 8788);
  const host = process.env.LIKES_HOST || '127.0.0.1';
  createLikesServer().listen(port, host, () => {
    console.log(`点赞接口 http://${host}:${port}/api/likes`);
  });
}
