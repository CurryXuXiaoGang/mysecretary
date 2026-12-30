import test from 'node:test';
import assert from 'node:assert/strict';
import { redact, redactRecord, withholdIfSuspicious } from './redact.mjs';
import { parseErrorEvent } from './parse.mjs';
import { leaks } from './test-helpers.mjs';

const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

test('邮箱', () => {
  const out = redact('验证码邮件发送失败 to=alice@example.com: provider down');
  assert.equal(out, '验证码邮件发送失败 to=<email>: provider down');
  assert.ok(!out.includes('alice'));
});

test('JWT 和 Bearer 令牌', () => {
  const out = redact(`token check failed ${JWT} / retry with Bearer abc.def-123_xyz`);
  assert.ok(!out.includes('eyJ'));
  assert.ok(!out.includes('abc.def'));
  assert.ok(out.includes('<jwt>'));
  assert.ok(out.includes('Bearer <token>'));
});

test('Authorization 头：认证方案和凭证一起替换（Bearer、Basic、Digest）', () => {
  for (const header of ['Authorization: Bearer abc.def-123_xyz', 'Authorization: Basic dXNlcjpwYXNz', 'authorization=Digest user123pass', 'AUTHORIZATION: Basic dXNlcjpwYXNz']) {
    const out = redact(header);
    assert.ok(!/abc\.def|dXNlcjpwYXNz|user123pass/.test(out), `泄漏：${header} -> ${out}`);
    assert.ok(out.endsWith('<redacted>'), `${header} -> ${out}`);
  }
  assert.equal(redact('{"Authorization": "Basic dXNlcjpwYXNz"}'), '{"Authorization": <redacted>}');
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

// ---- 对抗测试发现的问题（独立审查员用真实代码复现出来的）----

test('带分隔符的 16 位编号和手机号被替换', () => {
  for (const s of ['order 2021 1200 5500 0000', 'order 2021-1200-5500-0001', 'phone 138-0013-8000', 'phone 138 0013 8000', 'phone +86 138 0013 8000']) {
    const out = redact(s);
    assert.ok(!/\d{4}[- ]\d{4}|\d{3}[- ]\d{4}/.test(out), `泄漏：${s} -> ${out}`);
    assert.ok(out.includes('<num>'));
  }
  assert.equal(redact('at 2026-12-11 10:00:00 and port 3000'), 'at 2026-12-11 10:00:00 and port 3000');
});

test('AWS 访问密钥、GitHub 令牌、sk- 密钥', () => {
  const out = redact('AKIAIOSFODNN7EXAMPLE ghp_abcdefghijklmnopqrstuvwxyz0123456789 github_pat_11ABCDEFG0123456789_abcdefghijklmnop sk-0123456789abcdef');
  assert.ok(!/AKIA|ghp_abc|github_pat_11|sk-0123/.test(out), out);
  assert.ok(out.includes('<aws-key>') && out.includes('<github-token>'));
});

test('非 ASCII 的邮箱', () => {
  const out = redact('联系 用户@example.com 或 jürgen.müller+tag@exämple.de');
  assert.ok(!out.includes('用户@') && !out.includes('müller'), out);
  assert.equal(out.split('<email>').length - 1, 2);
});

test('被转义过两次的 JSON 里的密码也要替换', () => {
  const out = redact('payload {\\"password\\":\\"hunter2\\",\\"api_key\\":\\"sk-live-abc\\"}');
  assert.ok(!out.includes('hunter2') && !out.includes('sk-live-abc'), out);
});

test('正则耗时不随输入长度平方增长：长字母串、重复关键字、重复起始标记', () => {
  const nasty = {
    'a * 200000': 'a'.repeat(200_000),
    'password * 30000': 'password'.repeat(30_000),
    'a@ * 50000': 'a@'.repeat(50_000),
    'eyJ. * 30000': 'eyJabcdef.'.repeat(30_000),
    'PARAMETERS: [ * 20000': 'PARAMETERS: ['.repeat(20_000),
    'BEGIN PRIVATE KEY * 5000': '-----BEGIN PRIVATE KEY-----'.repeat(5_000),
    'digits-dashes * 30000': '1234-'.repeat(30_000),
  };
  for (const [label, input] of Object.entries(nasty)) {
    const start = performance.now();
    redact(input);
    const ms = performance.now() - start;
    assert.ok(ms < 1500, `${label} 耗时 ${ms.toFixed(0)} ms`);
  }
});

test('redactRecord：超大消息先限制大小再脱敏，耗时很小，并标注已截断', () => {
  const start = performance.now();
  const rec = redactRecord({ context: 'X', message: `${'word '.repeat(100_000)}`, stack: `Error: x\n${'    at f (/app/a.js:1:1)\n'.repeat(5000)}` });
  assert.ok(performance.now() - start < 1000);
  assert.equal(rec.truncated, true);
  assert.ok(rec.message.length <= 2001);
  assert.ok(rec.stack.split('\n').length <= 40);
});

test('redactRecord：单个超长的"词"被整体丢弃，用占位符说明，不留半截内容', () => {
  const rec = redactRecord({ context: 'X', message: 'k'.repeat(50_000), stack: '' });
  assert.equal(rec.message, '<内容过长，已丢弃>');
  assert.equal(rec.truncated, true);
});

test('redactRecord：密钥正好跨在预截断的边界上，输出里没有半截密钥', () => {
  const secret = `ghp_${'A1'.repeat(18)}`;
  const message = `${'a '.repeat(3999)}${secret} tail`;
  const rec = redactRecord({ context: 'X', message, stack: '' });
  assert.ok(!rec.message.includes('ghp_') && !rec.message.includes('A1A1'), rec.message.slice(-40));
  const stack = `${'    at f (/app/a.js:1:1) '.repeat(1)}${'b '.repeat(3999)}${secret}`;
  const rec2 = redactRecord({ context: 'X', message: 'm', stack });
  assert.ok(!rec2.stack.includes('ghp_') && !rec2.stack.includes('A1A1'));
});

test('没有结束标记的私钥块和查询参数：一直替换到末尾，不会原样留下', () => {
  const key = redact('sign failed -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nabcdef');
  assert.ok(!key.includes('MIIEvQ') && !key.includes('abcdef'), key);
  assert.ok(key.startsWith('sign failed <private-key>'));
  const params = redact('query failed -- PARAMETERS: ["bob@example.com","secret-value"');
  assert.ok(!params.includes('bob@') && !params.includes('secret-value'), params);
  assert.ok(params.endsWith('PARAMETERS: <redacted>'));
});

// ---------------------------------------------------------------- harden-triage-redaction：新增规则
// 所有"密钥"都是假值：公开的文档示例，或明显编出来的。

const b64 = (len, seed) => Buffer.from(Array.from({ length: len }, (_, i) => (i * 53 + seed) % 256)).toString('base64');
const AWS_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const SESSION_TOKEN = `FwoGZXIvYXdzEBYaD${b64(150, 7)}`;
const RSA_SIGN = b64(240, 11);

function assertNoLeak(inputs, secrets) {
  for (const text of inputs) {
    const out = redact(text);
    for (const secret of secrets) assert.ok(!leaks(out, secret), `泄漏 ${secret.slice(0, 12)}…：${text.slice(0, 80)} -> ${out.slice(0, 120)}`);
  }
}

test('AWS 秘密访问密钥：有键名、没有键名都整个抹掉，不残留尾巴', () => {
  assertNoLeak(
    [`AWS_SECRET_ACCESS_KEY=${AWS_SECRET}`, `signing with ${AWS_SECRET} failed`, `{"aws_secret_access_key":"${AWS_SECRET}"}`],
    [AWS_SECRET],
  );
});

test('AWS 会话令牌、X-Amz 头和访问密钥 ID', () => {
  const signature = '3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f1a2c4e6b8d0f13';
  assertNoLeak(
    [`AWS_SESSION_TOKEN=${SESSION_TOKEN}`, `X-Amz-Security-Token: ${SESSION_TOKEN}`, `GET /x?X-Amz-Signature=${signature}&X-Amz-Expires=300`, `AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE`],
    [SESSION_TOKEN, signature, 'AKIAIOSFODNN7EXAMPLE'],
  );
});

test('各家 API key：厂商前缀和键值', () => {
  // 用拼接写这些假值：GitHub 推送保护会按字面量把它们当成真密钥拦下
  const keys = ['sk-ant-api03-AbCdEfGh1234567890IjKlMnOpQrStUv', `sk_${'live'}_4eC39HqLyjWDarjtT1zdp7dc`, 'AIzaSyA-1234567890abcdefghijklmnopqrstuv', `xoxb-${'123456789012'}-abcdefghijklmnop`, `glpat-${'AbCdEfGh1234567890Ij'}`];
  assertNoLeak(keys.map((k) => `request rejected, key ${k} invalid`), keys);
  assertNoLeak(['x-api-key: 9f8e7d6c5b4a39281706f5e4d3c2b1a0', 'access_key=AbCd1234EfGh5678', 'client_secret=Zq8Xw3Er5Ty7'], ['9f8e7d6c5b4a39281706f5e4d3c2b1a0', 'AbCd1234EfGh5678', 'Zq8Xw3Er5Ty7']);
});

test('连接串里的账号密码：主机名带点、不带点都抹掉，协议主机端口库名保留', () => {
  const a = redact('connect failed postgres://app:Sup3rSecretPw@db:5432/mysecretary');
  const b = redact('connect failed redis://:Sup3rSecretPw@cache.internal:6379');
  for (const out of [a, b]) assert.ok(!out.includes('Sup3rSecretPw'), out);
  assert.ok(a.includes('postgres://') && a.includes('db:5432/mysecretary') && !a.includes('app:'), a);
  assert.ok(b.includes('redis://') && b.includes('cache.internal:6379'), b);
  assert.equal(redact('GET https://api.example.com:8443/v1/chat?e=a'), 'GET https://api.example.com:8443/v1/chat?e=a');
});

test('Cookie 和 Set-Cookie 头：值整个抹掉', () => {
  assertNoLeak(['Cookie: sessionid=s3ss10nV4lu3AbC9; csrftoken=Xy9Zq1Wv2', 'Set-Cookie: sid=Qw3rTy5UiOp7; Path=/; HttpOnly', '{"Cookie":"sessionid=s3ss10nV4lu3AbC9"}'], ['s3ss10nV4lu3AbC9', 'Xy9Zq1Wv2', 'Qw3rTy5UiOp7']);
});

test('短键名精确匹配：pin、otp、pwd、pass、sid、session 的值被抹掉，bypass、sign_type、out_trade_no 不被误伤', () => {
  assertNoLeak(['pin=48291577 otp=98765432', 'pwd=Tr0ub4dor3xX pass=C0rrectHorseBatt', 'sid=Xy9Zq1Wv2Ab session=s3ss10nV4lu3 session_id=Ab12Cd34Ef56'], ['48291577', '98765432', 'Tr0ub4dor3xX', 'C0rrectHorseBatt', 'Xy9Zq1Wv2Ab', 's3ss10nV4lu3', 'Ab12Cd34Ef56']);
  const kept = 'bypass=1 sign_type=RSA2 out_trade_no=apm4x1k2z9a1b2c3d4e5 notify_id=n-1 sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH trade_status=TRADE_CLOSED';
  assert.equal(redact(kept), kept);
});

test('支付宝字段：签名、授权令牌、买家卖家、交易号、biz_content 的值被抹掉', () => {
  assertNoLeak(
    [`sign=${RSA_SIGN}`, 'buyer_logon_id=abc***@163.com', 'trade_no=2024121122001400001234567890', 'seller_id=2088101117955611 buyer_id=2088102146225135', 'app_auth_token=202412BBd1f2c3e4a5b6c7d8e9f0a1b2c3d4', 'app_id=2021000000000000', 'biz_content={"out_trade_no":"apm4x1k2z9a1b2c3d4e5","total_amount":"9.90"}'],
    [RSA_SIGN, 'abc***@163.com', '2024121122001400001234567890', '2088101117955611', '2088102146225135', '202412BBd1f2c3e4a5b6c7d8e9f0a1b2c3d4', '2021000000000000', 'total_amount'],
  );
});

test('没有头尾的 PEM 正文和 64 位以上的 base64 长串被抹掉；全小写的长路径不动', () => {
  assertNoLeak([`pem body ${b64(300, 3)} end`], [b64(300, 3)]);
  const path = '/app/dist/billing/alipay/alipay/orders/handlers/notification/receiver/x';
  assert.equal(redact(path), path);
});

test('新规则脱敏两次与一次结果相同', () => {
  const dirty = `postgres://app:Sup3rSecretPw@db:5432/x Cookie: sid=Qw3rTy5UiOp7 pin=48291577 ${AWS_SECRET} sign=${RSA_SIGN} sk_${'live'}_4eC39HqLyjWDarjtT1zdp7dc`;
  const once = redact(dirty);
  assert.equal(redact(once), once);
});

test('新规则的正则耗时不随输入长度平方增长', () => {
  const inputs = {
    '://:x * 50000': '://:x'.repeat(50_000),
    'a://b: * 30000': 'a://b:'.repeat(30_000),
    'Cookie: * 20000': 'Cookie: '.repeat(20_000),
    'a/ * 100000': 'a/'.repeat(100_000),
    'Ab1/ * 50000': 'Ab1/'.repeat(50_000),
    'sign= * 30000': 'sign='.repeat(30_000),
    'pin:" * 30000': 'pin:"'.repeat(30_000),
    'biz_content=" * 30000': 'biz_content="'.repeat(30_000),
  };
  for (const [label, input] of Object.entries(inputs)) {
    const start = performance.now();
    redact(input);
    const ms = performance.now() - start;
    assert.ok(ms < 1500, `${label} 耗时 ${ms.toFixed(0)} ms`);
  }
});

// ---------------------------------------------------------------- harden-triage-credential-phrases：自然语言凭证用例
// 假值 Zq8Xw3Er5Ty7Ui9（15 位，不像任何厂商格式）；{V} 是占位模板。

const run = redact;
const FAKE = 'Zq8Xw3Er5Ty7Ui9';

// 值里任何连续 8 个字符
const fragments = (value, n = 8) =>
  Array.from({ length: value.length - n + 1 }, (_, i) => value.slice(i, i + n));

const POSITIVES = [
  'Invalid API key: {V}',
  'Invalid API key {V} rejected',
  'access key: {V}',
  'secret key: {V}',
  'Invalid token {V} expired',
  'login failed password {V} wrong',
  'Bad credentials {V}',
  'api key provided is {V}',
  'Authorization failed, secret = "{V}"',
  'session id {V} not found',
  'Incorrect API key provided: {V}. You can find it',
];

// 带引号的值由已有的键=值规则连引号一起替换（已有用例 `{"Authorization": "Basic …"}` 锁定了这个行为），
// 所以这一条只断言引号前的前文保留，不断言结尾的引号；startsWith 也去掉尾部引号再比较
const QUOTED_VALUE = new Set(['Authorization failed, secret = "{V}"']);

for (const template of POSITIVES) {
  test(`自然语言凭证被抹掉，周围文字保留：${template}`, () => {
    const [before, after] = template.split('{V}');
    const out = run(template.replace('{V}', FAKE));
    for (const piece of fragments(FAKE)) assert.ok(!out.includes(piece), `残留 ${piece}`);
    const beforePrefix = QUOTED_VALUE.has(template) ? before.replace(/["']$/, '') : before;
    assert.ok(out.startsWith(beforePrefix), `前文被改动：${out}`);
    if (!QUOTED_VALUE.has(template)) {
      assert.ok(out.endsWith(after), `后文被改动：${out}`);
      assert.ok(out.length > before.length + after.length, '中间应有占位符');
    }
  });
}

const UUID = '2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f';

const NEGATIVES = [
  // tasks 1.1 点名的 14 条
  'password authentication failed for user "postgres"',
  'token expired',
  'Invalid token',
  'invalid API key',
  'secret key length must be 32 bytes',
  'access key not found',
  'Cookie parsing failed',
  'credentials are required',
  'session 12345678 expired',
  'token 1234567890 issued at 2026-12-14T02:39:19Z',
  `session ${UUID} expired`,
  `token for user ${UUID} revoked`,
  '通知入账失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：database is down',
  'token endpoint https://api.example.com/oauth2/token returned 500',
  // 派生自设计决策 6：这几个词不进自然语言凭证词
  `sign ${FAKE} failed`,
  `pin ${FAKE} invalid`,
  `pass ${FAKE} denied`,
  `lookup key ${FAKE} failed`,
  // 派生自设计决策 2 里被放弃的方案举的例子
  'password authentication',
  'token verification_service_unavailable',
  // 缺口 G3：补充 2 条同类普通措辞（凭证词后面跟普通单词/纯数字，值不像凭证）
  'api key count 3 exceeded',
  'secret version 20261213',
];

test('不该动的普通措辞共 22 条', () => assert.equal(NEGATIVES.length, 22));

for (const input of NEGATIVES) {
  test(`普通措辞原样保留：${input}`, () => assert.equal(run(input), input));
}

test('新规则脱敏两次与一次相同', () => {
  for (const template of POSITIVES) {
    const once = run(template.replace('{V}', FAKE));
    assert.equal(run(once), once);
  }
});

const BUDGET_MS = 1500;
const TIMING_INPUTS = {
  '重复 password': 'password '.repeat(20000),
  '重复 token a': 'token a '.repeat(20000),
  '重复 api key': 'api key '.repeat(20000),
  '凭证词后接很长的字母数字串': 'token ' + 'a1'.repeat(100000),
  '凭证词后接很长的字母数字串再接普通词': 'token ' + 'a1'.repeat(100000) + ' end',
};

for (const [name, input] of Object.entries(TIMING_INPUTS)) {
  test(`耗时在 ${BUDGET_MS} ms 内：${name}`, () => {
    const t0 = performance.now();
    run(input);
    assert.ok(performance.now() - t0 < BUDGET_MS);
  });
}

test('ISO 时间戳跟在凭证词后面不被误抹', () => {
  const isoInputs = [
    'token 2026-12-14T02:39:19Z',
    'token created at 2026-12-14T02:39:19Z',
    'token expired at 2026-12-14T02:39:19Z',
    'api key rotated 20261214T023919Z',
    'secret refreshed at 2026-12-14 02:39:19',
  ];
  for (const s of isoInputs) assert.equal(run(s), s, `被误抹：${s}`);
});

test('用户编号', () => {
  for (const [input, expected] of [
    ['聊天回复失败 user=3：boom', '聊天回复失败 user=<n>：boom'],
    ['用户 10001 批量计算失败: boom', '用户 <n> 批量计算失败: boom'],
    ['userId: 3, userId=3', 'userId: <n>, userId=<n>'],
    ['{"userId":"3","user_id":3}', '{"userId":"<n>","user_id":<n>}'],
    [`WHERE user_id = '3'`, `WHERE user_id = '<n>'`],
    ['Key (user_id)=(3) already exists.', 'Key (user_id)=(<n>) already exists.'],
  ]) assert.equal(redact(input), expected);
  const keep = '反馈 5 失败 order=12 挪动逾期任务 7 失败 superuser=1 用户 abc';
  assert.equal(redact(keep), keep);
});

// util.inspect 打印 TypeORM 错误的样子：参数分成几行、小写键名。内容是假数据
const DUMP = [
  'QueryFailedError: unsupported Unicode escape sequence',
  '    at PostgresQueryRunner.query (/app/node_modules/typeorm/driver.js:1:1) {',
  "  query: 'INSERT INTO \"user_plugins\"(\"id\", \"package\") VALUES ($1, $2)',",
  '  parameters: [',
  "    'u-abc',",
  `    '{"howTo":"紫色长颈鹿] } 慢一点"}'`,
  '  ],',
  '  driverError: error: unsupported Unicode escape sequence',
  "  where: 'JSON data, line 1: 紫色长颈鹿'",
  '}',
].join('\n');

const throughTriage = (event) => withholdIfSuspicious(redactRecord(parseErrorEvent(JSON.stringify({ level: 'error', context: 'ExceptionsHandler', ...event }))));

test('小写多行的参数列表：从参数开始删到末尾，语句和代码帧保留', () => {
  for (const event of [{ message: DUMP }, { message: 'unsupported', stack: DUMP }]) {
    const rec = throughTriage(event);
    assert.ok(!JSON.stringify(rec).includes('长颈鹿'), JSON.stringify(rec));
    assert.equal(rec.withheld, false);
    assert.ok(rec.stack.includes('PostgresQueryRunner.query'));
    assert.ok(rec.stack.includes('INSERT INTO'));
  }
});

test('参数列表的其他写法：JSON 键名、对象、首字母大写', () => {
  for (const text of ['x {"parameters":["长颈鹿"]}', 'x parameters: {\n  name: \'长颈鹿\'\n}', 'x Parameters = [\n\'长颈鹿\']']) {
    assert.ok(!redact(text).includes('长颈鹿'), redact(text));
  }
});

test('认不出、又像带了参数的写法整段扣留', () => {
  for (const message of [
    'query failed with params [ \'长颈鹿\' ]',
    'query failed, parameters were: (\'长颈鹿\')\n[1]',
    'parameters: Array(101) [ \'长颈鹿\' ]',
    "insert failed { driverError: error: boom, where: '长颈鹿' }",
    "insert failed\n  parameters: '长颈鹿'",
  ]) {
    const rec = throughTriage({ message });
    assert.ok(!JSON.stringify(rec).includes('长颈鹿'), JSON.stringify(rec));
  }
});

test('提到参数的普通报错不扣留', () => {
  for (const message of ['Missing required parameters', 'invalid parameter: out_trade_no', '数据库报错 code=22P02', 'Tool x failed: QueryFailedError: 数据库报错 code=23505 constraint=UQ_abc']) {
    assert.equal(throughTriage({ message }).withheld, false, message);
  }
});

test('数据库原话里引用的值被替换', () => {
  const out = redact('QueryFailedError: invalid input syntax for type bigint: "长颈鹿"\ninvalid input value for enum status: "长颈鹿"');
  assert.ok(!out.includes('长颈鹿'), out);
  assert.ok(out.includes('for type bigint'));
});

test('超长的参数标记不会让脱敏变慢', () => {
  for (const input of ['parameters '.repeat(30_000), 'parameters: '.repeat(30_000), `params${' '.repeat(100_000)}x`]) {
    const start = performance.now();
    withholdIfSuspicious({ context: '', message: redact(input), stack: '' });
    assert.ok(performance.now() - start < 1500);
  }
});
