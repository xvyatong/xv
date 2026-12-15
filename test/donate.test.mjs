import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('支持作者页不提供收款方式，导航里没有入口', () => {
  const page = fs.readFileSync(path.join(repoRoot, 'src', 'pages', 'donate', 'index.astro'), 'utf8');
  const header = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteHeader.astro'), 'utf8');
  const footer = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteFooter.astro'), 'utf8');
  assert.match(page, /<h1[^>]*>支持作者<\/h1>/);
  assert.match(page, /title="支持作者 · 新生活指南"/);
  assert.match(page, /暂时没有开放的支持方式/);
  assert.doesNotMatch(page, /wechat-tip|赞赏|微信|支付宝|爱发电|Ko-fi|Sponsors|<img|<form/i);
  assert.doesNotMatch(`${header}\n${footer}`, /\/donate\/|支持作者|wechat-tip/);
  assert.equal(fs.existsSync(path.join(repoRoot, 'public', 'wechat-tip.png')), false);
});
