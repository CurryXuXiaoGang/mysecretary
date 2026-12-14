import test from 'node:test';
import assert from 'node:assert/strict';
import { redactRecord, suspiciousChecks, withholdIfSuspicious, WITHHELD_MESSAGE } from './redact.mjs';

const FRAME = '    at Foo.bar (/app/dist/billing/alipay/alipay-orders.service.js:210:15)';
const rec = (message, stack = `Error: x\n${FRAME}`, context = 'Ctx') => ({ context, message, stack, truncated: false });

// 闸门看的是"脱敏之后"的内容，所以这里直接喂没经过规则表的原文，模拟"规则没认出来"的情况。
test('四种残留各自触发', () => {
  assert.deepEqual(suspiciousChecks(rec('connect failed postgres://app:pw1234@db:5432/x')), ['url-credentials']);
  assert.deepEqual(suspiciousChecks(rec('bad key -----BEGIN RSA PRIVATE KEY-----')), ['private-key-header']);
  assert.deepEqual(suspiciousChecks(rec('token Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=')), ['long-random-string', 'credential-phrase-residue']);
  assert.deepEqual(suspiciousChecks(rec('login failed x-auth-key: Abc12345')), ['sensitive-key-residue']);
});

test('闸门认识的敏感键名：值像样才触发，已被替换成占位的不触发', () => {
  // credential-phrase-residue co-triggers for keys that are also NL_CRED_WORDS (or match a multi-word entry)
  const _nlCredKeys = new Set(['password', 'passwd', 'passcode', 'pwd', 'secret', 'token', 'apikey', 'credential', 'cookie', 'signature']);
  for (const key of ['password', 'passwd', 'passcode', 'pwd', 'pin', 'otp', 'secret', 'token', 'apikey', 'auth', 'credential', 'cookie', 'session', 'sid', 'sign', 'signature', 'userPassword', 'db_secret']) {
    const expected = _nlCredKeys.has(key)
      ? ['sensitive-key-residue', 'credential-phrase-residue']
      : ['sensitive-key-residue'];
    assert.deepEqual(suspiciousChecks(rec(`${key}: Abcd1234Efgh`)), expected, key);
  }
  assert.deepEqual(suspiciousChecks(rec('password: <redacted> token=<secret>')), []);
  assert.deepEqual(suspiciousChecks(rec('session: expired pin: 4829 token: abc')), [], '值太短或像普通单词，不触发');
});

test('堆栈里的非代码帧行（错误名首行、cause 行）也要检查', () => {
  assert.deepEqual(suspiciousChecks(rec('failed', `Error: failed with Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=\n${FRAME}`)), ['long-random-string']);
  assert.deepEqual(suspiciousChecks(rec('failed', `Error: failed\n${FRAME}\n[cause]: Error: connect postgres://app:pw1234@db/x\n    at Baz.qux (/app/y.js:2:2)`)), ['url-credentials']);
  assert.deepEqual(suspiciousChecks({ context: 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=', message: 'x', stack: '' }), ['long-random-string']);
});

test('代码帧不参与长串检查，但仍要过 URL 账号密码和私钥头', () => {
  const longPath = '    at f (/app/dist/v2/AbCdEfGhIjKlMnOpQrStUvWx1234/x.service.js:1:1)';
  assert.deepEqual(suspiciousChecks(rec('failed', `Error: failed\n${longPath}`)), []);
  assert.deepEqual(suspiciousChecks(rec('failed', 'Error: failed\n    at f (https://user:pw1234@host/x.js:1:1)')), ['url-credentials']);
});

test('普通内容不触发：UUID、本项目订单标识、文件路径、类名、日期、状态码', () => {
  const normal = [
    '扣点失败 user=2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f：database is down',
    '通知入账失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：database is down',
    'ALIPAY_REFUND_FAILED order=1 sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH 支付宝拒绝了退款',
    'at /app/dist/billing/alipay/alipay-orders.service.js:210:15 AlipayOrdersServiceHandlerFactory',
    'Request failed with status code 429 at 2026-12-13T03:00:00.000Z output_tokens: 5 tokensToCharge=7',
    'Key (email)=(<email>) already exists. primary key: id',
  ];
  for (const message of normal) assert.deepEqual(suspiciousChecks(rec(message)), [], message);
});

test('没有可疑残留：原样返回，withheld 为 false', () => {
  const clean = rec('database is down');
  const out = withholdIfSuspicious(clean);
  assert.equal(out.withheld, false);
  assert.deepEqual(out.checks, []);
  assert.equal(out.message, 'database is down');
  assert.equal(out.stack, clean.stack);
  assert.equal(out.context, 'Ctx');
});

test('有可疑残留：消息换成占位，堆栈只剩代码帧，上下文去掉，原文一个字都不留', () => {
  const secret = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=';
  const out = withholdIfSuspicious({ context: 'Ctx', message: `boom ${secret}`, stack: `Error: boom ${secret}\n${FRAME}\n[cause]: Error: ${secret}`, truncated: true });
  assert.equal(out.withheld, true);
  assert.deepEqual(out.checks, ['long-random-string']);
  assert.equal(out.message, WITHHELD_MESSAGE);
  assert.equal(out.context, '');
  assert.equal(out.stack, FRAME);
  assert.equal(out.truncated, true);
  assert.ok(!JSON.stringify(out).includes('Zm9vYmFy'));
});

test('触发扣留时，自己带 URL 账号密码的代码帧也一并去掉', () => {
  const out = withholdIfSuspicious(rec('boom -----BEGIN PRIVATE KEY-----', `Error: x\n${FRAME}\n    at g (https://user:pw1234@host/x.js:1:1)`));
  assert.equal(out.stack, FRAME);
});

test('和规则表串起来：规则没认出来的 base64 串经过规则后仍被闸门扣留，认得出的被规则抹掉后不扣留', () => {
  const unknown = withholdIfSuspicious(redactRecord({ context: 'Ctx', message: 'rejected Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=', stack: `Error: rejected\n${FRAME}` }));
  assert.equal(unknown.withheld, true);
  const known = withholdIfSuspicious(redactRecord({ context: 'Ctx', message: 'postgres://app:Sup3rSecretPw@db:5432/x refused, pin=48291577', stack: `Error: refused\n${FRAME}` }));
  assert.equal(known.withheld, false);
  assert.ok(!known.message.includes('Sup3rSecretPw') && !known.message.includes('48291577'));
});

test('闸门的正则耗时不随输入长度平方增长', () => {
  const inputs = {
    'a * 200000': 'a'.repeat(200_000),
    'Ab1/ * 50000': 'Ab1/'.repeat(50_000),
    'key=" * 30000': 'key="'.repeat(30_000),
    'a://b: * 30000': 'a://b:'.repeat(30_000),
    'password: * 30000': 'password: '.repeat(30_000),
  };
  for (const [label, message] of Object.entries(inputs)) {
    const start = performance.now();
    suspiciousChecks(rec(message));
    const ms = performance.now() - start;
    assert.ok(ms < 1500, `${label} 耗时 ${ms.toFixed(0)} ms`);
  }
});

// ────────────────────────────────────────────────
// Task 2：credential-phrase-residue 检查类别 + 33 键遍历（红灯用例）
// ────────────────────────────────────────────────

const gate = (text) => suspiciousChecks(rec(text))

const FAKE = 'Zq8Xw3Er5Ty7Ui9'
const UUID = '2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f'

const PHRASE_TRIGGERS = [
  `token ${FAKE}`,                    // 空格
  `token: ${FAKE}`,                   // 冒号
  `token=${FAKE}`,                    // 等号
  `Invalid token ${FAKE} expired`,    // 隔一个词
  `password provided is ${FAKE}`,     // 隔两个词
  `secret key ${FAKE}`,
  `Bad credentials ${FAKE}`,
]
for (const text of PHRASE_TRIGGERS) {
  test(`凭证词后仍有像凭证的串时触发：${text}`, () => {
    assert.ok(gate(text).includes('credential-phrase-residue'))
  })
}

const PHRASE_NON_TRIGGERS = [
  'password authentication failed',
  'token expired',
  `token ${UUID}`,                    // 凭证词后面是 UUID
  'token <redacted>',                 // 已被替换成占位
  'Invalid token <redacted> expired',
]
for (const text of PHRASE_NON_TRIGGERS) {
  test(`不触发：${text}`, () => assert.deepEqual(gate(text), []))
}

const ALL_KEYS = [
  'password', 'passwd', 'passcode', 'secret', 'token', 'api_key', 'apikey',
  'access_key', 'secret_key', 'private_key', 'credential', 'credentials',
  'signature', 'authorization', 'pass', 'pwd', 'pin', 'otp', 'sid', 'sign',
  'session', 'session_id', 'aws_access_key_id', 'aws_secret_access_key',
  'aws_session_token', 'app_private_key', 'alipay_public_key', 'app_auth_token',
  'seller_id', 'buyer_id', 'buyer_logon_id', 'trade_no', 'app_id',
]

test('键名遍历共 33 个', () => assert.equal(ALL_KEYS.length, 33))

for (const key of ALL_KEYS) {
  test(`规则认识的键名，闸门也认识：${key}`, () => {
    assert.ok(gate(`${key}: Abcd1234Efgh`).includes('sensitive-key-residue'))
  })
}

test('out_trade_no 不被当成 trade_no', () => {
  assert.deepEqual(gate('out_trade_no=apm4x1k2z9a1b2c3d4e5'), [])
})

const VALUE_CONDITION = [
  ['password: ab12cd', true],                   // 6 位含数字
  ['password: ab12c', false],                   // 5 位含数字
  ['password: abcdefghijklmnop', true],         // 16 位纯字母
  ['password: abcdefghijklmno', false],         // 15 位纯字母
]
for (const [text, shouldTrip] of VALUE_CONDITION) {
  test(`键=值 的值条件：${text}`, () => {
    assert.equal(gate(text).includes('sensitive-key-residue'), shouldTrip)
  })
}

test('代码帧行不参与凭证词检查', () => {
  const frame = '    at tokenizer.parse (/app/dist/token2026abc/x.js:1:2)'
  assert.deepEqual(suspiciousChecks(rec('failed', `Error: failed\n${frame}`)), [])
})

test('credential-phrase-residue 检查的正则耗时不随输入长度平方增长', () => {
  const inputs = {
    'token * 30000':           'token '.repeat(30_000),
    'password ab * 30000':     'password ab '.repeat(30_000),
    'token + a1*100000':       'token ' + 'a1'.repeat(100_000),
    'api key * 30000':         'api key '.repeat(30_000),
  };
  for (const [label, message] of Object.entries(inputs)) {
    const start = performance.now();
    suspiciousChecks(rec(message));
    const ms = performance.now() - start;
    assert.ok(ms < 1500, `${label} 耗时 ${ms.toFixed(0)} ms`);
  }
})
