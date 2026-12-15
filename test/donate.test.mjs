import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DONATE_CHANNELS, DONATE_PLACEHOLDER, readDonate } from '../shared/donate.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempFile(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-donate-'));
  const file = path.join(dir, 'donate.json');
  fs.writeFileSync(file, body);
  return file;
}

test('五个渠道默认留空，页面用占位文案', () => {
  const stored = JSON.parse(fs.readFileSync(path.join(repoRoot, 'data', 'donate.json'), 'utf8'));
  assert.deepEqual(Object.keys(stored), DONATE_CHANNELS.map((channel) => channel.id));
  for (const value of Object.values(stored)) assert.equal(value, '');

  const donate = readDonate(path.join(repoRoot, 'data', 'donate.json'));
  assert.deepEqual(donate.channels.map((channel) => channel.name), [
    '爱发电',
    'Gitee / GitHub Sponsors',
    'Ko-fi',
    '微信官方赞赏码',
    '支付宝打赏',
  ]);
  assert.ok(donate.channels.every((channel) => channel.href === '' && channel.image === ''));

  const page = fs.readFileSync(path.join(repoRoot, 'src', 'pages', 'donate', 'index.astro'), 'utf8');
  const header = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteHeader.astro'), 'utf8');
  const footer = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteFooter.astro'), 'utf8');
  assert.equal(DONATE_PLACEHOLDER, '填你的链接');
  assert.match(page, /\{DONATE_PLACEHOLDER\}/);
  assert.doesNotMatch(page, /<form|金额输入|checkout/i);
  assert.equal(header.match(/href="\/donate\/"/g)?.length, 2);
  assert.match(footer, /href="\/donate\/"/);

  const binaries = fs.readdirSync(path.join(repoRoot, 'data')).filter((name) => /\.(png|jpe?g|gif|webp|svg)$/i.test(name));
  assert.deepEqual(binaries, []);
});

test('只接受外链，图片地址单独显示，账号原文不当成链接', () => {
  const empty = readDonate(tempFile(JSON.stringify({
    afdian: 'javascript:alert(1)',
    sponsors: 'not a url',
    kofi: 'https://user:secret@ko-fi.com/x',
    wechat_qr: 'wxid_example_merchant',
    alipay: '',
  })));
  assert.ok(empty.channels.every((channel) => channel.href === '' && channel.image === ''));

  const ready = readDonate(tempFile(JSON.stringify({
    afdian: 'https://afdian.com/a/example',
    sponsors: 'https://github.com/sponsors/example',
    kofi: 'https://ko-fi.com/example',
    wechat_qr: 'https://images.example.com/wechat.png',
    alipay: 'https://images.example.com/alipay.jpg?size=large',
  })));
  assert.equal(ready.channels.find((channel) => channel.id === 'afdian').href, 'https://afdian.com/a/example');
  assert.equal(ready.channels.find((channel) => channel.id === 'sponsors').href, 'https://github.com/sponsors/example');
  assert.equal(ready.channels.find((channel) => channel.id === 'kofi').href, 'https://ko-fi.com/example');
  assert.equal(ready.channels.find((channel) => channel.id === 'wechat_qr').image, 'https://images.example.com/wechat.png');
  assert.equal(ready.channels.find((channel) => channel.id === 'wechat_qr').href, '');
  assert.equal(ready.channels.find((channel) => channel.id === 'alipay').image, 'https://images.example.com/alipay.jpg?size=large');

  const alipayLink = readDonate(tempFile(JSON.stringify({
    alipay: 'https://qr.example.com/pay',
  }))).channels.find((channel) => channel.id === 'alipay');
  assert.equal(alipayLink.href, 'https://qr.example.com/pay');
  assert.equal(alipayLink.image, '');
});
