import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isPublicAddress } from './feed-fetch.mjs';

const DEFAULT_BASE = 'https://tokenhub.tencentmaas.com/v1';
const DEFAULT_MODEL = 'hy4-flash';
const HOST = /^tokenhub\.tencentmaas\.com$/;
const KEY = /^[A-Za-z0-9._-]{8,256}$/;
const MODEL = /^[\w.-]{1,64}$/;

const SYSTEM = [
  '你是「新生活指南」的编辑，给不懂英文的读者写说明。',
  '资料已经由爬虫采好。只根据这些资料做理解后的中文说明，不要逐句对译，不要把原文再写一遍。',
  '不要编造资料里没有的功能、步骤、图片或下载地址。',
  '言简意赅，每节一两句，不要啰嗦。产品的英文名保持英文。',
  '图片由系统另附，不要输出图片地址。',
  '只输出一个 JSON 对象，不要 Markdown。',
  '格式：{"summary_zh":"不超过80字","source_zh":"来源","can_zh":"能干什么","how_zh":"怎么用","download_zh":"去哪下载"}',
  '来源写项目名和页面。能干什么写它解决什么。怎么用写最短用法。去哪下载只写资料里已有的发布页或主页；没有就空字符串。',
].join('');

export function agentChatUrl(raw = '') {
  const base = String(raw || '').trim() || DEFAULT_BASE;
  const url = new URL(base.includes('://') ? base : `https://${base}`);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !HOST.test(url.hostname)) {
    throw new Error('腾讯云接口地址不在允许范围内。');
  }
  if (url.pathname === '/' || url.pathname === '') url.pathname = '/v1/responses';
  else if (url.pathname.endsWith('/v1')) url.pathname = `${url.pathname}/responses`;
  else if (!url.pathname.endsWith('/responses')) throw new Error('腾讯云接口地址不在允许范围内。');
  url.search = '';
  url.hash = '';
  return url;
}

function clip(value, length) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, length);
}

export function explanationPrompt(input) {
  return [
    `名称：${clip(input.name, 120)}`,
    `页面：${clip(input.url, 300)}`,
    `主页：${clip(input.homepage, 300)}`,
    `简介：${clip(input.description, 500)}`,
    `主题：${(input.topics || []).map((topic) => clip(topic, 40)).filter(Boolean).slice(0, 20).join('、')}`,
    `语言：${clip(input.language, 50)}`,
    `原文：${clip(input.original, 1500)}`,
  ].join('\n');
}

function sectionBody(parsed) {
  const sections = [
    ['来源', parsed.source_zh],
    ['能干什么', parsed.can_zh],
    ['怎么用', parsed.how_zh],
    ['去哪下载', parsed.download_zh],
  ];
  return sections.map(([title, text]) => {
    const value = clip(text, 800);
    return value ? `## ${title}\n\n${value}` : '';
  }).filter(Boolean).join('\n\n');
}

function responseText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text;
  const parts = [];
  for (const item of data?.output || []) {
    for (const block of item?.content || []) {
      if (block?.type === 'output_text' && typeof block.text === 'string') parts.push(block.text);
    }
  }
  if (parts.length) return parts.join('');
  const content = data?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

export function parseExplanation(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const content = responseText(data);
  if (!content.trim()) return null;
  const fenced = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const parsed = JSON.parse(fenced.slice(start, end + 1));
  let summary = clip(parsed.summary_zh, 4000);
  let body = sectionBody(parsed) || clip(parsed.body_zh, 8000);
  if (!summary) return null;
  if (summary.length > 500) {
    body = clip(`${summary}${body ? ` ${body}` : ''}`, 8000);
    summary = summary.slice(0, 500);
  }
  return { summaryZh: summary, bodyZh: body };
}

function defaultPost(url, { key, body }) {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(20_000);
    lookup(url.hostname, { all: true, verbatim: true }).then((addresses) => {
      if (!addresses.length || addresses.some(({ address, family }) =>
        ![4, 6].includes(family) || !isPublicAddress(address))) {
        reject(new Error('腾讯云接口地址不可用。'));
        return;
      }
      const address = addresses.find(({ family }) => family === 4) || addresses[0];
      const req = https.request(url, {
        method: 'POST',
        agent: false,
        signal,
        family: address.family,
        lookup: (_host, _options, callback) => callback(null, address.address, address.family),
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      }, (response) => {
        const chunks = [];
        let length = 0;
        response.on('data', (chunk) => {
          length += chunk.length;
          if (length > 100_000) {
            response.destroy();
            reject(new Error('腾讯云响应太大。'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          if (response.statusCode !== 200) {
            reject(new Error('腾讯云接口没有返回说明。'));
            return;
          }
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
      });
      req.on('error', () => reject(new Error('无法连接腾讯云。')));
      req.end(body);
    }, () => reject(new Error('无法连接腾讯云。')));
  });
}

export async function explainWithTencent(input, { env = process.env, post = defaultPost } = {}) {
  const key = String(env.TENCENT_AGENT_API_KEY || '').trim();
  if (!key) return { ok: false, reason: 'unconfigured' };
  if (!KEY.test(key)) return { ok: false, reason: 'bad-key' };
  const model = MODEL.test(String(env.TENCENT_AGENT_MODEL || '')) ? env.TENCENT_AGENT_MODEL : DEFAULT_MODEL;
  let endpoint;
  try { endpoint = agentChatUrl(env.TENCENT_AGENT_BASE_URL); } catch {
    return { ok: false, reason: 'bad-endpoint' };
  }
  const body = JSON.stringify({
    model,
    instructions: SYSTEM,
    input: explanationPrompt(input),
    stream: false,
  });
  try {
    const text = await post(endpoint, { key, body });
    const explanation = parseExplanation(text);
    return explanation ? { ok: true, ...explanation } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
