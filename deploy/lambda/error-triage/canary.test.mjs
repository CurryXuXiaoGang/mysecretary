import test from 'node:test';
import assert from 'node:assert/strict';
import { triage } from './triage.mjs';
import { memoryStore, fakeGithub, leaks } from './test-helpers.mjs';

// 金丝雀：往错误消息、堆栈第一行、cause 行里塞各种形态的假密钥，跑完整的分诊流程，
// 断言标题、正文、复发评论、通知邮件、分诊记录、分诊自己的日志里都找不到它（任何连续 8 个字符都不行）。
// 所有"密钥"都是假值：公开的文档示例，或明显编出来的。

const T0 = Date.parse('2026-12-13T03:00:00.000Z');
const FRAME = '    at Foo.bar (/app/dist/x.service.js:1:1)';

const b64 = (len, seed) => Buffer.from(Array.from({ length: len }, (_, i) => (i * 53 + seed) % 256)).toString('base64');
const AWS_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const SESSION_TOKEN = `FwoGZXIvYXdzEBYaD${b64(150, 7)}`;
const HEX_SIGNATURE = '3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f1a2c4e6b8d0f13';
const RSA_SIGN = b64(240, 11);
const PEM = `-----BEGIN PRIVATE KEY-----\n${b64(120, 3)}\n-----END PRIVATE KEY-----`;
const UNKNOWN = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx='; // 没有任何规则认识它，只能靠闸门
// 这两个假值用拼接写：GitHub 推送保护会按字面量把它们当成真密钥拦下
const STRIPE = `sk_${'live'}_4eC39HqLyjWDarjtT1zdp7dc`;
const SLACK = `xoxb-${'123456789012'}-abcdefghijklmnop`;

// [名字, 放进日志的文本, 其中的假密钥（任何连续 8 个字符都不能出现在输出里）]
const LEAKS = [
  ['AWS 访问密钥 ID', 'rejected AKIAIOSFODNN7EXAMPLE', ['AKIAIOSFODNN7EXAMPLE']],
  ['AWS 秘密密钥（无键名）', `signing with ${AWS_SECRET} failed`, [AWS_SECRET]],
  ['AWS 秘密密钥（有键名）', `AWS_SECRET_ACCESS_KEY=${AWS_SECRET}`, [AWS_SECRET]],
  ['AWS 会话令牌', `AWS_SESSION_TOKEN=${SESSION_TOKEN}`, [SESSION_TOKEN]],
  ['X-Amz 预签名', `GET /x?X-Amz-Signature=${HEX_SIGNATURE}&X-Amz-Expires=300`, [HEX_SIGNATURE]],
  ['Anthropic key', 'key sk-ant-api03-AbCdEfGh1234567890IjKlMnOpQrStUv invalid', ['sk-ant-api03-AbCdEfGh1234567890IjKlMnOpQrStUv']],
  ['DeepSeek key', 'key sk-3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e invalid', ['sk-3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e']],
  ['Stripe 风格 key', `key ${STRIPE} invalid`, [STRIPE]],
  ['Google key', 'key AIzaSyA-1234567890abcdefghijklmnopqrstuv invalid', ['AIzaSyA-1234567890abcdefghijklmnopqrstuv']],
  ['Slack 令牌', `token ${SLACK} invalid`, [SLACK]],
  ['x-api-key 头', 'x-api-key: 9f8e7d6c5b4a39281706f5e4d3c2b1a0', ['9f8e7d6c5b4a39281706f5e4d3c2b1a0']],
  ['access_key 键值', 'access_key=AbCd1234EfGh5678', ['AbCd1234EfGh5678']],
  ['连接串（主机名不带点）', 'connect failed postgres://app:Sup3rSecretPw@db:5432/mysecretary', ['app:Sup3rSecretPw', 'Sup3rSecretPw']],
  ['连接串（主机名带点）', 'connect failed redis://:Sup3rSecretPw@cache.internal:6379', ['Sup3rSecretPw']],
  ['Cookie 头', 'Cookie: sessionid=s3ss10nV4lu3AbC9; csrftoken=Xy9Zq1Wv2', ['s3ss10nV4lu3AbC9', 'Xy9Zq1Wv2']],
  ['Set-Cookie 头', 'Set-Cookie: sid=Qw3rTy5UiOp7; Path=/; HttpOnly', ['Qw3rTy5UiOp7']],
  ['短键名 pin 和 otp', 'pin=48291577 otp=98765432', ['48291577', '98765432']],
  ['短键名 pwd 和 pass', 'pwd=Tr0ub4dor3xX pass=C0rrectHorseBatt', ['Tr0ub4dor3xX', 'C0rrectHorseBatt']],
  ['支付宝签名', `sign=${RSA_SIGN}`, [RSA_SIGN]],
  ['支付宝买家登录账号', 'buyer_logon_id=abc***@163.com', ['abc***@163.com']],
  ['支付宝交易号和买卖家', 'trade_no=2024121122001400001234567890 seller_id=2088101117955611 buyer_id=2088102146225135', ['2024121122001400001234567890', '2088101117955611', '2088102146225135']],
  ['支付宝授权令牌', 'app_auth_token=202412BBd1f2c3e4a5b6c7d8e9f0a1b2c3d4', ['202412BBd1f2c3e4a5b6c7d8e9f0a1b2c3d4']],
  ['支付宝 biz_content', 'biz_content={"out_trade_no":"apm4x1k2z9a1b2c3d4e5","total_amount":"9.90"}', ['total_amount']],
  ['PEM 私钥', `sign failed with ${PEM} please check`, [b64(120, 3)]],
  ['没有头尾的 PEM 正文', `pem body ${b64(300, 3)} end`, [b64(300, 3)]],
  ['规则认不出的 base64 串（只能靠闸门）', `rejected ${UNKNOWN}`, [UNKNOWN]],
  // 11 种自然语言凭证写法（假值 Zq8Xw3Er5Ty7Ui9）
  ['Invalid API key: 值', 'Invalid API key: Zq8Xw3Er5Ty7Ui9', ['Zq8Xw3Er5Ty7Ui9']],
  ['Invalid API key 值 rejected', 'Invalid API key Zq8Xw3Er5Ty7Ui9 rejected', ['Zq8Xw3Er5Ty7Ui9']],
  ['access key: 值', 'access key: Zq8Xw3Er5Ty7Ui9', ['Zq8Xw3Er5Ty7Ui9']],
  ['secret key: 值', 'secret key: Zq8Xw3Er5Ty7Ui9', ['Zq8Xw3Er5Ty7Ui9']],
  ['Invalid token 值 expired', 'Invalid token Zq8Xw3Er5Ty7Ui9 expired', ['Zq8Xw3Er5Ty7Ui9']],
  ['login failed password 值 wrong', 'login failed password Zq8Xw3Er5Ty7Ui9 wrong', ['Zq8Xw3Er5Ty7Ui9']],
  ['Bad credentials 值', 'Bad credentials Zq8Xw3Er5Ty7Ui9', ['Zq8Xw3Er5Ty7Ui9']],
  ['api key provided is 值', 'api key provided is Zq8Xw3Er5Ty7Ui9', ['Zq8Xw3Er5Ty7Ui9']],
  ['Authorization failed, secret = "值"', 'Authorization failed, secret = "Zq8Xw3Er5Ty7Ui9"', ['Zq8Xw3Er5Ty7Ui9']],
  ['session id 值 not found', 'session id Zq8Xw3Er5Ty7Ui9 not found', ['Zq8Xw3Er5Ty7Ui9']],
  ['Incorrect API key provided: 值. You can find it', 'Incorrect API key provided: Zq8Xw3Er5Ty7Ui9. You can find it', ['Zq8Xw3Er5Ty7Ui9']],
];

const PLACEMENTS = {
  错误消息: (text) => ({ message: `failed: ${text}`, stack: `Error: failed\n${FRAME}` }),
  堆栈第一行: (text) => ({ message: 'failed', stack: `Error: ${text}\n${FRAME}` }),
  'cause 行': (text) => ({ message: 'failed', stack: `Error: failed\n${FRAME}\n[cause]: Error: ${text}\n    at Baz.qux (/app/dist/y.service.js:2:2)` }),
};

function setup() {
  const store = memoryStore();
  const github = fakeGithub();
  const notices = [];
  const logs = [];
  const clock = { now: T0 };
  const deps = { store, github, notify: async (n) => { notices.push(n); }, now: () => clock.now, log: (l) => logs.push(l) };
  const run = (events) => triage({ project: 'mysecretary', logGroup: '/ecs/mysecretary', logStream: 'backend/x', events, deps, config: { dailyLimit: 1000 } });
  const outputs = () => JSON.stringify([github.calls, notices, [...store.items.values()], logs]);
  return { run, outputs, github, clock };
}

const event = ({ message, stack }, ts = T0) => ({ id: String(ts), timestamp: ts, message: JSON.stringify({ level: 'error', context: 'Ctx', message, stack }) });

for (const [name, text, secrets] of LEAKS) {
  test(`金丝雀：${name}不会出现在任何输出里`, async () => {
    for (const [place, build] of Object.entries(PLACEMENTS)) {
      const s = setup();
      await s.run([event(build(text))]);
      // 7 小时后再来一次，让复发评论也走一遍
      s.clock.now = T0 + 7 * 3600_000;
      await s.run([event(build(text), s.clock.now)]);
      const out = s.outputs();
      assert.ok(s.github.calls.some((c) => c.op === 'createIssue'), `${place}：应该开出 Issue`);
      for (const secret of secrets) assert.ok(!leaks(out, secret), `${place}：假密钥 ${secret.slice(0, 10)}… 出现在输出里`);
    }
  });
}

// 负样本：本仓库 18 处 logger.error 的真实写法（带真实形状的值）。不能被扣留，也不能被改写，否则调试信息就被抹光了。
const NORMAL = [
  '扣点失败 user=2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f：database is down',
  '保存回复失败 user=2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f：timeout exceeded when trying to connect',
  '聊天回复失败 user=2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f：Request failed with status code 429',
  'Tool get_calendar failed: Error: Invalid arguments for tool',
  '用户 2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f 批量计算失败: deadlock detected',
  '已注销账号补扫失败：connection terminated unexpectedly',
  'ALIPAY_REFUND_FAILED order=1 sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH 支付宝拒绝了退款，已把点数加回、订单恢复为已付款',
  'ALIPAY_REFUND_STUCK order=1 退款中已超过 45 分钟还没有了结，需要人工看一下',
  '对账退款订单 1 出错：timeout of 8000ms exceeded',
  '通知入账失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：database is down',
  '通知扣回点数失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：relation "ledger" does not exist',
  // 7 处新增（auth, camera, robot, arm, alipay outbound, alipay-orders refund close & recon）
  '验证码邮件发送失败 to=<email>: Connection refused',
  'Camera capture failed: device /dev/video0 not found',
  'Robot sequence error: timeout waiting for response',
  'Arm command error: connection reset by peer',
  'ALIPAY_OUTBOUND_DOWN 连续 5 次连不上支付宝网关（已持续约 3 分钟）：主动查单和关单都会失败，付款只能靠支付宝的异步通知入账。这个服务任务到支付宝的网络不通，换一个任务（deploy/restart.sh）通常就能恢复。',
  '通知收尾退款失败 notify_id=notify-1 out_trade_no=apm4x1k2z9a1b2c3d4e5 order=1：timeout of 8000ms exceeded',
  '对账订单 1 出错：connection terminated unexpectedly',
];

test('负样本：本仓库真实的 error 日志写法不被扣留、不被改写', async () => {
  for (const message of NORMAL) {
    const s = setup();
    await s.run([event({ message, stack: `Error: ${message}\n    at AlipayOrdersService.handle (/app/dist/billing/alipay/alipay-orders.service.js:210:15)` })]);
    const { issue } = s.github.calls.find((c) => c.op === 'createIssue');
    assert.ok(!issue.title.includes('已扣留'), `被误扣：${message}`);
    assert.ok(issue.body.includes(message), `被改写：${message}`);
    assert.ok(issue.body.includes('/app/dist/billing/alipay/alipay-orders.service.js:210:15'), `代码帧丢了：${message}`);
  }
});
