import { lookup } from 'node:dns/promises';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { publicUrl } from '../../shared/public-url.mjs';

const MAX_BYTES = 1_500_000;
const MAX_REDIRECTS = 2;
const V6_GLOBAL = ipaddr.parseCIDR('2000::/3');
const V6_RESERVED = ['2001::/23', '2002::/16', '3fff::/20'].map((cidr) => ipaddr.parseCIDR(cidr));

export class FeedError extends Error {
  constructor(message, retryAt = 0) {
    super(message);
    this.retryAt = retryAt;
  }
}

export function isPublicAddress(address) {
  try {
    const ip = ipaddr.parse(address);
    if (ip.range() !== 'unicast') return false;
    return ip.kind() === 'ipv4' || (ip.match(V6_GLOBAL) && !V6_RESERVED.some((range) => ip.match(range)));
  } catch {
    return false;
  }
}

function abortable(promise, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function retryAfter(value) {
  if (!value) return 0;
  const date = /^\d{1,9}$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(date) ? date : 0;
}

// Keep the hostname for TLS/SNI, but make the connection use the checked DNS answer.
function request(url, address, signal, extraHeaders = {}) {
  const headers = {
    'user-agent': 'New-Living-Guide-Feed-Reader/1.0',
    accept: extraHeaders.accept || 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml',
    'accept-encoding': 'identity',
  };
  if (extraHeaders.authorization) headers.authorization = extraHeaders.authorization;
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      agent: false,
      signal,
      family: address.family,
      lookup: (_host, _options, callback) => callback(null, address.address, address.family),
      headers,
    }, resolve);
    req.on('error', reject);
  });
}

export function feedHeaders(headers = {}) {
  const extra = {};
  if (typeof headers.accept === 'string') extra.accept = headers.accept.slice(0, 200);
  if (typeof headers.authorization === 'string' && /^[\w .+\/=-]{8,300}$/.test(headers.authorization)) {
    extra.authorization = headers.authorization;
  }
  return extra;
}

export async function fetchFeed(raw, { allows, resolve = lookup, connect, headers, signal: parentSignal } = {}) {
  const extraHeaders = feedHeaders(headers);
  const connectRequest = connect || ((url, address, signal) => request(url, address, signal, extraHeaders));
  const timeout = AbortSignal.timeout(8_000);
  const signal = parentSignal ? AbortSignal.any([timeout, parentSignal]) : timeout;
  let url = publicUrl(raw);
  const initialHost = url?.hostname;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!url || url.hostname !== initialHost || !allows?.(url)) {
        throw new FeedError('来源地址或跳转不在允许范围内。');
      }
      const addresses = await abortable(resolve(url.hostname, { all: true, verbatim: true }), signal);
      if (!addresses.length || addresses.some(({ address, family }) =>
        ![4, 6].includes(family) || !isPublicAddress(address))) {
        throw new FeedError('来源 DNS 没有安全的公网地址。');
      }
      const response = await connectRequest(url, addresses.find(({ family }) => family === 4) || addresses[0], signal);
      const status = response.statusCode || 0;
      try {
        if ([301, 302, 303, 307, 308].includes(status)) {
          if (!response.headers.location || hop === MAX_REDIRECTS) throw new FeedError('来源跳转失败或次数过多。');
          url = publicUrl(new URL(response.headers.location, url).href);
          continue;
        }
        if (status !== 200) {
          const reason = status === 429 || (status === 403 && response.headers['x-ratelimit-remaining'] === '0')
            ? '上游限流' : status === 401 || status === 403 ? '上游未授权或禁止访问' : '来源暂不可用';
          const reset = /^\d{1,12}$/.test(response.headers['x-ratelimit-reset'] || '')
            ? Number(response.headers['x-ratelimit-reset']) * 1000 : 0;
          throw new FeedError(`${reason}（HTTP ${status}）。`, Math.max(retryAfter(response.headers['retry-after']), reset));
        }
        const type = (response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (!/^(?:application\/(?:[\w.-]+\+)?(?:json|xml)|text\/xml)$/.test(type)) {
          throw new FeedError('来源没有返回支持的 JSON 或 RSS/Atom；不会抓取网页。');
        }
        if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
          throw new FeedError('来源返回了不支持的压缩格式。');
        }
        if (Number(response.headers['content-length']) > MAX_BYTES) throw new FeedError('来源响应太大。');
        const chunks = [];
        let length = 0;
        for await (const chunk of response) {
          signal.throwIfAborted();
          length += chunk.length;
          if (length > MAX_BYTES) throw new FeedError('来源响应太大。');
          chunks.push(chunk);
        }
        return { text: Buffer.concat(chunks).toString('utf8'), url };
      } finally {
        response.destroy();
      }
    }
  } catch (error) {
    if (error instanceof FeedError) throw error;
    if (parentSignal?.aborted) {
      const aborted = new Error('已停止');
      aborted.code = 'ABORT_ERR';
      throw aborted;
    }
    throw new FeedError(signal.aborted ? '来源响应超时。' : '无法连接来源或读取响应。');
  }
}
