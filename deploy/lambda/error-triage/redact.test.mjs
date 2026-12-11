import test from 'node:test';
import assert from 'node:assert/strict';
import { redact, redactRecord } from './redact.mjs';

const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

test('邮箱', () => {
  const out = redact('验证码邮件发送失败 to=alice@example.com: provider down');
  assert.equal(out, '验证码邮件发送失败 to=<email>: provider down');
  assert.ok(!out.includes('alice'));
});

test('JWT 和 Bearer 令牌', () => {
  const out = redact(`token check failed ${JWT} / Authorization: Bearer abc.def-123_xyz`);
  assert.ok(!out.includes('eyJ'));
  assert.ok(!out.includes('abc.def'));
  assert.ok(out.includes('<jwt>'));
  assert.ok(out.includes('Bearer <token>'));
});

test('16 位订单号和 11 位手机号被替换，10 位时间戳和短编号保留', () => {
  const out = redact('order 2021000000000000 phone 13800138000 ts 1796959901 order=1');
  assert.ok(!out.includes('2021000000000000'));
  assert.ok(!out.includes('13800138000'));
  assert.ok(out.includes('1796959901'));
  assert.ok(out.includes('order=1'));
  assert.equal(out.split('<num>').length - 1, 2);
});

test('IPv4 与 IPv6，时间 12:30:45 不会被当成 IPv6', () => {
  const out = redact('from 203.0.113.7 and 2001:db8::1 and fe80::1 and ::1 at 12:30:45');
  assert.ok(!out.includes('203.0.113.7'));
  assert.ok(!out.includes('2001:db8'));
  assert.ok(!out.includes('fe80'));
  assert.ok(out.includes('12:30:45'));
  assert.equal(out.split('<ip>').length - 1, 4);
});

test('疑似密钥的长随机串被替换，UUID、文件路径、长标识符保留', () => {
  const out = redact(
    'key sk-abcdef0123456789ABCDEF0123456789 user=2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f at /app/dist/billing/alipay/alipay-orders.service.js:210:15 AlipayOrdersServiceHandlerFactory',
  );
  assert.ok(!out.includes('abcdef0123456789ABCDEF0123456789'));
  assert.ok(out.includes('<secret>'));
  assert.ok(out.includes('2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f'));
  assert.ok(out.includes('/app/dist/billing/alipay/alipay-orders.service.js:210:15'));
  assert.ok(out.includes('AlipayOrdersServiceHandlerFactory'));
});

test('敏感键对应的值被整体替换，名字相近但不是密钥的字段保留', () => {
  const out = redact(
    'password=hunter2 "api_key":"sk-live-abc" client_secret: s3cr3t access_token=abc123 output_tokens: 5 tokensToCharge=7 token expired',
  );
  assert.ok(!out.includes('hunter2'));
  assert.ok(!out.includes('sk-live-abc'));
  assert.ok(!out.includes('s3cr3t'));
  assert.ok(!out.includes('abc123'));
  assert.ok(out.includes('output_tokens: 5'));
  assert.ok(out.includes('tokensToCharge=7'));
  assert.ok(out.includes('token expired'));
});

test('PEM 私钥整块被替换', () => {
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nabcdefghijklmnop\n-----END PRIVATE KEY-----';
  const out = redact(`sign failed with ${pem} please check`);
  assert.ok(!out.includes('MIIEvQ'));
  assert.ok(out.includes('<private-key>'));
  assert.ok(out.includes('please check'));
});

test('数据库报错里的查询参数整体替换（含邮箱和密码哈希）', () => {
  const msg =
    'query failed: INSERT INTO "users"("email","password_hash") VALUES ($1, $2) -- PARAMETERS: ["bob@example.com","$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ0123456"]';
  const out = redact(msg);
  assert.ok(!out.includes('bob@example.com'));
  assert.ok(!out.includes('$2b$10$'));
  assert.ok(out.includes('INSERT INTO "users"'));
  assert.ok(out.includes('PARAMETERS: <redacted>'));
});

test('单独出现的 bcrypt 哈希被替换', () => {
  const out = redact('hash $2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ0123456 mismatch');
  assert.ok(!out.includes('$2b$10$'));
  assert.ok(out.includes('<hash>'));
});

test('回归样例：本仓库真实的 ERROR 日志样式', () => {
  assert.equal(
    redact('通知入账失败 notify_id=notify-1 out_trade_no=ap1abc order=1：database is down'),
    '通知入账失败 notify_id=notify-1 out_trade_no=ap1abc order=1：database is down',
  );
  assert.equal(
    redact('ALIPAY_REFUND_FAILED order=1 sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH 支付宝拒绝了退款'),
    'ALIPAY_REFUND_FAILED order=1 sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH 支付宝拒绝了退款',
  );
});

test('脱敏两次与一次结果相同', () => {
  const dirty = `to=alice@example.com ${JWT} 2021000000000000 password=x 203.0.113.7 sk-abcdef0123456789ABCDEF0123456789 Bearer zzz`;
  const once = redact(dirty);
  assert.equal(redact(once), once);
});

test('终端颜色码被去掉', () => {
  assert.equal(redact('\x1b[31mboom\x1b[39m'), 'boom');
});

test('redactRecord：消息超过 2000 个字符被截断并标注', () => {
  const rec = redactRecord({ context: 'X', message: 'a '.repeat(1500), stack: '' });
  assert.equal(rec.truncated, true);
  assert.ok(rec.message.length <= 2001);
  assert.ok(rec.message.endsWith('…'));
});

test('redactRecord：堆栈超过 40 行被截断并标注，未超限则原样保留', () => {
  const frames = Array.from({ length: 60 }, (_, i) => `    at f${i} (/app/a.js:${i + 1}:1)`);
  const big = redactRecord({ context: 'X', message: 'boom', stack: ['Error: boom', ...frames].join('\n') });
  assert.equal(big.truncated, true);
  assert.equal(big.stack.split('\n').length, 40);

  const small = redactRecord({ context: 'X', message: 'boom', stack: ['Error: boom', ...frames.slice(0, 5)].join('\n') });
  assert.equal(small.truncated, false);
  assert.equal(small.stack.split('\n').length, 6);
});

test('redactRecord：上下文、消息、堆栈都经过脱敏，原文片段不残留', () => {
  const rec = redactRecord({
    context: 'Verification',
    message: 'send failed to=alice@example.com',
    stack: 'Error: send failed to=alice@example.com\n    at send (/app/a.js:1:1)',
  });
  assert.ok(!JSON.stringify(rec).includes('alice'));
});
