import fs from 'node:fs';
import { donateFile } from './paths.mjs';

export const DONATE_PLACEHOLDER = '填你的链接';

export const DONATE_CHANNELS = [
  { id: 'afdian', name: '爱发电' },
  { id: 'sponsors', name: 'Gitee / GitHub Sponsors' },
  { id: 'kofi', name: 'Ko-fi' },
  { id: 'wechat_qr', name: '微信官方赞赏码' },
  { id: 'alipay', name: '支付宝打赏' },
];

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;

function httpUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (url.username || url.password) return '';
  return url.href;
}

function isImage(url) {
  try {
    return IMAGE_EXT.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function readDonate(file = donateFile()) {
  let raw = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      raw = {};
    }
  }
  const channels = DONATE_CHANNELS.map((channel) => {
    const href = httpUrl(raw[channel.id]);
    const image = href && isImage(href) ? href : '';
    return {
      id: channel.id,
      name: channel.name,
      href: image ? '' : href,
      image,
    };
  });
  return { channels };
}
