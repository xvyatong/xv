import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('捐赠页只显示微信赞赏码', () => {
  const image = fs.readFileSync(path.join(repoRoot, 'public', 'wechat-tip.png'));
  assert.equal(crypto.createHash('sha256').update(image).digest('hex'), '2c04812d072526e6e2c7b697b93515d1c85839fa0ab39541a0fbc3a37733483c');

  const page = fs.readFileSync(path.join(repoRoot, 'src', 'pages', 'donate', 'index.astro'), 'utf8');
  const header = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteHeader.astro'), 'utf8');
  const footer = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteFooter.astro'), 'utf8');
  assert.match(page, /src="\/wechat-tip\.png"/);
  assert.match(page, /alt="许雅彤 的赞赏码"/);
  assert.match(page, /金额在微信里自选/);
  assert.match(page, /<h1[^>]*>支持作者<\/h1>/);
  assert.match(page, /title="支持作者 · 新生活指南"/);
  assert.doesNotMatch(page, /爱发电|Sponsors|Ko-fi|支付宝|填你的链接|捐赠|Donate|<form/i);
  assert.equal(fs.existsSync(path.join(repoRoot, 'data', 'donate.json')), false);
  assert.equal(header.match(/href="\/donate\/"/g)?.length, 2);
  assert.equal(header.match(/支持作者/g)?.length, 2);
  assert.doesNotMatch(header, /捐赠/);
  assert.match(footer, /href="\/donate\/"/);
  assert.match(footer, /支持作者/);
  assert.doesNotMatch(footer, /捐赠/);
});
