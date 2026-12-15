import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DONATE_EMPTY, readDonate } from '../shared/donate.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempFile(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nlg-donate-'));
  const file = path.join(dir, 'donate.json');
  fs.writeFileSync(file, body);
  return file;
}

test('捐赠配置默认为空，页面只留收款位置', () => {
  const stored = JSON.parse(fs.readFileSync(path.join(repoRoot, 'data', 'donate.json'), 'utf8'));
  assert.deepEqual(stored, { pay_url: '', qr_url: '' });
  const donate = readDonate(path.join(repoRoot, 'data', 'donate.json'));
  assert.equal(donate.configured, false);
  assert.equal(donate.payUrl, '');
  assert.equal(donate.qrUrl, '');

  const page = fs.readFileSync(path.join(repoRoot, 'src', 'pages', 'donate', 'index.astro'), 'utf8');
  const header = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteHeader.astro'), 'utf8');
  const footer = fs.readFileSync(path.join(repoRoot, 'src', 'components', 'SiteFooter.astro'), 'utf8');
  assert.equal(DONATE_EMPTY, '收款方式待配置');
  assert.match(page, /捐赠/);
  assert.match(page, /金额以后可以自选/);
  assert.match(page, /\{DONATE_EMPTY\}/);
  assert.equal(header.match(/href="\/donate\/"/g)?.length, 2);
  assert.match(footer, /href="\/donate\/"/);
  assert.doesNotMatch(`${page}\n${JSON.stringify(stored)}`, /wx[a-z0-9]{8,}|alipay|商户号/i);
});

test('只接受外部 http 链接，不把账号原文当成收款方式', () => {
  const file = tempFile(JSON.stringify({
    pay_url: 'javascript:alert(1)',
    qr_url: 'wxid_example_merchant',
  }));
  assert.deepEqual(readDonate(file), { payUrl: '', qrUrl: '', configured: false });

  const ready = readDonate(tempFile(JSON.stringify({
    pay_url: 'https://pay.example.com/support',
    qr_url: 'https://images.example.com/qr.png',
  })));
  assert.equal(ready.configured, true);
  assert.equal(ready.payUrl, 'https://pay.example.com/support');
  assert.equal(ready.qrUrl, 'https://images.example.com/qr.png');

  const creds = readDonate(tempFile(JSON.stringify({
    pay_url: 'https://user:secret@pay.example.com/x',
    qr_url: 'not a url',
  })));
  assert.equal(creds.configured, false);
});
