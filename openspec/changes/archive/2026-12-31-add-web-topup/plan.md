# 网页版充值（add-web-topup）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 在网页上也能充值：看余额、选套餐、去支付宝付款、回来以后知道点数到没到账，还能看充值记录、申请退款；和支付宝签好以前，页面照常能看，点付款会说还没开通。

**架构：** 后端的 `AlipayService` 装手机和网页两个支付宝应用，每笔订单按它的 `platform` 挑应用；网页下单是单独一个接口，回一个打开就是付款页的地址。网页新页面 `/billing` 照手机充值页做；付完款回来到没到账由 `web/src/billing/useTopup.ts` 去问服务端，支付宝带回来的「成功」不看。手机 App 和它用的接口一个字不改。

**技术栈：** NestJS、TypeORM、PostgreSQL、`alipay-sdk` 4.14.0；React 19、React Router、Vite、Vitest、Testing Library。不加依赖，不改数据库。

**规格：** `openspec/changes/add-web-topup/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/billing.html` 和 `specs/`。执行者要一起读。

## 全局约束

- **红线：** 钱和点数只在服务端确认后变动。支付宝带回网页的任何内容都不能改订单、余额，也不能让页面写「充值成功」。
- **每个按用户的查询都带 `user_id`**：别人的订单号和不存在的订单号，回答要一模一样（404）。
- **手机不受影响：** `POST /billing/alipay/orders` 的请求和回复一个字段都不变；网页应用没配置时，手机的下单、对账、退款照常。
- **不泄密：** 日志、报错、接口回复里不出现私钥、签名、付款地址；报配置错只点名是哪一项，不带值。
- **`alipay.web` 三项**（`app_id`、`app_private_key`、`alipay_public_key`）整组不填照常启动，只填一部分拒绝启动；`YOUR_` 开头的占位符算没填。
- **文字：** 和手机同名的键逐字一样（`web/src/sharedtexts.test.ts` 会比）；网页自己的几句写在 `i18n.ts`「只有网页才有的说明」那一段。中英文都要有。
- **颜色、字号、圆角**只用 `web/src/theme.css` 里的变量和 `openspec/design.md` 令牌表里的值，深浅色都要看。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** 不用 `npx`，一律用 `./node_modules/.bin/` 下的。后端测试要本机 5432 端口的 PostgreSQL；输出里出现「无法准备测试库」就是没连上、测试被跳过了，不算通过。后端整套和网页整套不要同时跑，会连库超时。
- **计划里的 diff** 可以存成文件用 `git apply` 打上；打不上就照着改，内容以计划为准。
- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `backend/src/billing/alipay/alipay.service.ts` | 装两个应用；网页付款地址；查单、关单、退款、验通知按应用分开 | 1 |
| `backend/src/billing/alipay/alipay-orders.service.ts`、`order-refund.service.ts`、`billing.controller.ts` | 网页下单；通知要和订单的应用对上；按订单号查；没配置时怎么办 | 2 |
| `backend/src/i18n/messages.ts`、`backend/src/analytics/events.json` | 「还没开通」的说明；订单事件加网页 | 2 |
| `deploy/docker/entrypoint.js` | 容器启动前检查 `alipay.web` | 3 |
| `web/src/billing/lastOrder.ts`（新）、`useTopup.ts`（新） | 去付的是哪一单；回来以后问到没到账 | 4 |
| `web/src/pages/Billing.tsx`（新）、`chat/NoCredits.tsx`（新）、`theme.css`、`i18n.ts` | 充值页、横幅、样式、文字 | 4 |
| `web/src/App.tsx`、`pageTemplate.ts`、`pages/Settings.tsx`、`chat/`、`analytics/events.ts` | 路由、两个入口、使用统计 | 4 |
| `openspec/`、`docs/`、`README.md`、`backend/SETUP.md`、`deploy/README.md`、两份配置模板 | 文档 | 5 |

## 和 tasks.md 的对应

| 计划 | 做完勾 tasks.md | 计划 | 做完勾 tasks.md |
|---|---|---|---|
| Task 1 | 1.1 | Task 4 | 3.1 到 3.5 |
| Task 2 | 1.2、1.3、1.4、1.5 | Task 5 | 2.2、4.1 |
| Task 3 | 2.1 | Task 6 | 3.6、5.1 |

4.2（政策和协议）由 curryxu 仓库负责；5.2 到 5.4 在合并以后，都不在这份计划里。

## 写代码时定下的（提案没写，或者和提案不一样的；`design.md` 和规格已经跟着改）

- **返回地址不带自己的参数。** 提案原来写 `/billing?order=<订单号>`。支付宝的示例代码写明这个地址「不能加 ?id=123 这类自定义参数」，跳回来时它自己会加上 `out_trade_no`，读这个就行。
- **网页应用没配置时，每分钟对账跳过网页订单。** 一批只取最早的 50 笔，查不了的一直占着位置，手机订单会轮不到。
- **网页应用没配置时不算「连上过支付宝」。** 第一版会把手机那边连不上的计数清零，漏掉告警。
- **占位符算没填。** 以前本机照抄 `config.example.yaml`、留着 `YOUR_…`，开发模式也启动不了；和容器入口统一。
- **「还没开通」的那句话由服务端给**，中英文都有，网页原样显示。
- **去付的那一单按账号分开记，退出登录就删**：同一个标签页换了人，不能看到上一个人充值成功。
- **刷新、登录过期再回来，接着确认**，有结果以后才不再提示。
- **点了付款 10 秒还在这一页，说没能打开支付宝**；在付款页停很久再退回来的，不能误报。
- **下单还没回来人就走了，不再把他带去付款。**
- **充好以后，聊天的横幅马上没了**：不只主页，从任务详情、插件提问页进来的，返回时也要能直接输入。

## 这份计划验证过什么

代码先在仓库外的副本里按任务顺序跑过，下面每一步的数量都是实际输出。

**真的后端、真的数据库、真的 Chromium，配一个本机的假支付宝**（真的验签名、真的发通知）走过 30 项，全过，逐项写在 tasks.md 3.6。日志里没有签名、私钥和付款人信息。

**故意改坏 46 处关键代码**（拿错应用、不核对是谁的订单、没配置也照退、提前写充值成功、换了人还提示……），相关的测试全都抓到了。

没有真的连过支付宝：要等签约以后（tasks.md 5.3）。

---

### Task 1：后端认得两个支付宝应用（tasks.md 1.1）

**文件：**
- 改：`backend/src/billing/alipay/alipay.service.ts`、`backend/src/billing/alipay/testing/alipay-test-kit.ts`
- 测试：`backend/src/billing/alipay/alipay.service.web.spec.ts`（新）

**接口（后面的任务要用）：**
- `WEB_ALIPAY_SETTINGS`：`['web.app_id', 'web.app_private_key', 'web.alipay_public_key']`
- `alipay.canServe(platform: string): boolean`：这个平台的订单现在有没有应用可用
- `alipay.createWebPayUrl(order: PayOrder): string`：付款地址；没配置时抛错
- `alipay.queryTrade(outTradeNo, platform?)`、`closeTrade(outTradeNo, platform?)`、`refundTrade(req, platform?)`、`queryRefund(outTradeNo, outRequestNo, platform?)`：不写平台就是手机
- `alipay.isAppOf(platform: string, appId: unknown): boolean`：通知是不是这笔订单自己的应用发的
- 测试夹具：`webSettings()`、`webNotification(overrides?)`、`TEST_WEB_APP_ID`、`testKeys.webPrivate`、`testKeys.webPublicPem`、`testKeys.webAlipayPublic`

- [ ] **Step 1：放测试。** 夹具先改：

```diff
--- a/backend/src/billing/alipay/testing/alipay-test-kit.ts
+++ b/backend/src/billing/alipay/testing/alipay-test-kit.ts
@@ -15,6 +15,10 @@ const appKeys = rsa('pkcs1');
 const appKeysPkcs8 = rsa('pkcs8');
 const alipayKeys = rsa('pkcs8');
+// 网页是同一个商家的另一个应用，两把密钥都是自己的
+const webKeys = rsa('pkcs8');
+const webAlipayKeys = rsa('pkcs8');
 
 export const TEST_APP_ID = '2021000000000000';
+export const TEST_WEB_APP_ID = '2021000000000001';
 export const TEST_SELLER_ID = '2088000000000000';
 export const TEST_NOTIFY_URL = 'https://mysecretary.curryxu.com/api/billing/alipay/notify';
@@ -26,7 +30,12 @@ export const testKeys = {
   appPublicPem: appKeys.publicKey,
   alipayPublic: normalizeKey(alipayKeys.publicKey),
+  webPrivate: normalizeKey(webKeys.privateKey),
+  webPublicPem: webKeys.publicKey,
+  webAlipayPublic: normalizeKey(webAlipayKeys.publicKey),
 };
 
-export type AlipaySettings = Partial<Record<'app_id' | 'app_private_key' | 'alipay_public_key' | 'seller_id' | 'notify_url' | 'gateway', string>>;
+export type AlipaySettings = Partial<
+  Record<'app_id' | 'app_private_key' | 'alipay_public_key' | 'seller_id' | 'notify_url' | 'gateway' | 'web.app_id' | 'web.app_private_key' | 'web.alipay_public_key', string>
+>;
 
 export const validSettings = (): AlipaySettings => ({
@@ -39,9 +48,18 @@ export const validSettings = (): AlipaySettings => ({
 });
 
-// 假的 ConfigService：app.mode 和 alipay.* 以外的键返回默认值
+// 手机和网页两个应用都配好
+export const webSettings = (): AlipaySettings => ({
+  ...validSettings(),
+  'web.app_id': TEST_WEB_APP_ID,
+  'web.app_private_key': testKeys.webPrivate,
+  'web.alipay_public_key': testKeys.webAlipayPublic,
+});
+
+// 假的 ConfigService：app.mode、app.public_url 和 alipay.* 以外的键返回默认值
 export function fakeConfig(mode: string, alipay: AlipaySettings = validSettings()): ConfigService {
   return {
     get: (key: string, fallback?: unknown) => {
       if (key === 'app.mode') return mode;
+      if (key === 'app.public_url') return 'https://mysecretary.curryxu.com';
       if (key.startsWith('alipay.')) return alipay[key.slice('alipay.'.length) as keyof AlipaySettings] ?? fallback;
       return fallback;
@@ -82,2 +100,7 @@ export function successNotification(overrides: Record<string, string> = {}): Rec
   });
 }
+
+// 网页应用那边的同一条通知：应用 ID 和签名用的钥匙都换成网页的
+export function webNotification(overrides: Record<string, string> = {}): Record<string, string> {
+  return signWithKey(successNotification({ app_id: TEST_WEB_APP_ID, ...overrides }), webAlipayKeys.privateKey);
+}
```

新建 `backend/src/billing/alipay/alipay.service.web.spec.ts`：

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createVerify } from 'crypto';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlipayService, WEB_ALIPAY_SETTINGS } from './alipay.service';
import { fakeConfig, successNotification, testKeys, validSettings, webNotification, webSettings, TEST_APP_ID, TEST_NOTIFY_URL, TEST_SELLER_ID, TEST_WEB_APP_ID } from './testing/alipay-test-kit';

afterEach(() => vi.restoreAllMocks());

const both = (overrides: Record<string, string | undefined> = {}) => new AlipayService(fakeConfig('production', { ...webSettings(), ...overrides }));
const phoneOnly = () => new AlipayService(fakeConfig('production', validSettings()));
const failure = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
type Sdk = { exec: (...args: unknown[]) => Promise<unknown> };
const sdks = (service: AlipayService) => service as unknown as { sdk: Sdk; web: Sdk };
const refund = { outTradeNo: 'ap1web', amountCents: 500, outRequestNo: 'rf-1', reason: '用户申请退款' };

describe('网页支付宝应用的配置', () => {
  it('三项都填了，网页订单有应用可用', () => {
    expect(both().canServe('web')).toBe(true);
    expect(both().canServe('android')).toBe(true);
  });

  it('一项都没填照常启动，手机的照常可用', () => {
    expect(phoneOnly().canServe('web')).toBe(false);
    expect(phoneOnly().canServe('android')).toBe(true);
    expect(phoneOnly().enabled).toBe(true);
  });

  it('读得到 config.yaml 里嵌套的写法', () => {
    const { 'web.app_id': app_id, 'web.app_private_key': app_private_key, 'web.alipay_public_key': alipay_public_key, ...phone } = webSettings();
    const config = new ConfigService({ app: { mode: 'production' }, alipay: { ...phone, web: { app_id, app_private_key, alipay_public_key } } });
    expect(new AlipayService(config).canServe('web')).toBe(true);
  });

  it.each(WEB_ALIPAY_SETTINGS)('少了 alipay.%s 就拒绝启动，只点名缺的，不带值', (missing) => {
    const message = failure(() => both({ [missing]: '' }));
    expect(message).toContain(`alipay.${missing}`);
    for (const other of WEB_ALIPAY_SETTINGS.filter((k) => k !== missing)) expect(message).not.toContain(`alipay.${other}`);
    expect(message).not.toContain(TEST_WEB_APP_ID);
  });

  it('还是占位符的算没填：全是占位符照常启动，只换了一项的点名另外两项', () => {
    const placeholders = { 'web.app_id': 'YOUR_ALIPAY_WEB_APP_ID', 'web.app_private_key': 'YOUR_KEY', 'web.alipay_public_key': 'YOUR_KEY' };
    expect(both(placeholders).canServe('web')).toBe(false);
    const message = failure(() => both({ ...placeholders, 'web.app_id': TEST_WEB_APP_ID }));
    expect(message).toContain('alipay.web.app_private_key');
    expect(message).toContain('alipay.web.alipay_public_key');
  });

  it('开发模式里手机那五项留着模板的占位符，也能启动', () => {
    const template = { app_id: 'YOUR_ALIPAY_APP_ID', app_private_key: 'YOUR_ALIPAY_APP_PRIVATE_KEY', alipay_public_key: 'YOUR_ALIPAY_PUBLIC_KEY', seller_id: 'YOUR_ALIPAY_SELLER_ID', notify_url: 'https://your-domain.com/x' };
    expect(new AlipayService(fakeConfig('dev_test', template)).enabled).toBe(false);
  });

  it('两个应用 ID 一样就拒绝启动', () => {
    expect(failure(() => both({ 'web.app_id': TEST_APP_ID }))).toContain('alipay.web.app_id');
  });

  it('网页的密钥不能用，点名的是网页那一项', () => {
    expect(failure(() => both({ 'web.app_private_key': 'bm90IGEga2V5' }))).toContain('alipay.web.app_private_key');
    expect(failure(() => both({ 'web.alipay_public_key': 'bm90IGEga2V5' }))).toContain('alipay.web.alipay_public_key');
  });
});

describe('网页的付款地址', () => {
  const order = { outTradeNo: 'ap1web', amountCents: 1000, subject: '我的秘书-点数充值', expiresAt: new Date('2026-12-30T13:00:00Z') };

  it('用网页应用签名；付完回充值页，返回地址不带参数', () => {
    const q = new URL(both().createWebPayUrl(order)).searchParams;
    expect(q.get('method')).toBe('alipay.trade.page.pay');
    expect(q.get('app_id')).toBe(TEST_WEB_APP_ID);
    expect(q.get('notify_url')).toBe(TEST_NOTIFY_URL);
    expect(q.get('return_url')).toBe('https://mysecretary.curryxu.com/billing');
    expect(JSON.parse(q.get('biz_content')!)).toEqual({
      out_trade_no: 'ap1web', total_amount: '10.00', subject: '我的秘书-点数充值', product_code: 'FAST_INSTANT_TRADE_PAY', time_expire: '2026-12-30 21:00:00',
    });
    const content = [...q.keys()].filter((k) => k !== 'sign').sort().map((k) => `${k}=${q.get(k)}`).join('&');
    expect(createVerify('RSA-SHA256').update(content, 'utf8').verify(testKeys.webPublicPem, q.get('sign')!, 'base64')).toBe(true);
  });

  it('没开通时生成不了', () => {
    expect(() => phoneOnly().createWebPayUrl(order)).toThrow(/alipay\.web/);
  });
});

describe('查单、关单、退款用订单自己的应用', () => {
  const calls: [string, (s: AlipayService, platform?: string) => Promise<unknown>][] = [
    ['查单', (s, p) => s.queryTrade('ap1web', p)],
    ['关单', (s, p) => s.closeTrade('ap1web', p)],
    ['退款', (s, p) => s.refundTrade(refund, p)],
    ['查退款', (s, p) => s.queryRefund('ap1web', 'rf-1', p)],
  ];

  it.each(calls)('%s：网页订单只找网页应用，手机订单只找手机应用', async (_name, run) => {
    const service = both();
    const phone = vi.spyOn(sdks(service).sdk, 'exec').mockResolvedValue({ code: '10000' });
    const web = vi.spyOn(sdks(service).web, 'exec').mockResolvedValue({ code: '10000' });
    await run(service, 'web');
    expect([phone.mock.calls.length, web.mock.calls.length]).toEqual([0, 1]);
    await run(service, 'android');
    await run(service);
    expect([phone.mock.calls.length, web.mock.calls.length]).toEqual([2, 1]);
  });

  it('网页应用没配置：都回「还不知道」，订单不会被动', async () => {
    const service = phoneOnly();
    expect((await service.queryTrade('ap1web', 'web')).state).toBe('unknown');
    expect(await service.closeTrade('ap1web', 'web')).toBe('failed');
    expect((await service.refundTrade(refund, 'web')).result).toBe('unknown');
    expect(await service.queryRefund('ap1web', 'rf-1', 'web')).toBe('unknown');
  });

  const down = () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    return () => error.mock.calls.filter((c) => String(c[0]).includes('ALIPAY_OUTBOUND_DOWN')).length;
  };
  const offline = new Error('HttpClient Request error: ETIMEDOUT');

  it('连不上支付宝时两个应用一起计数', async () => {
    const service = both();
    vi.spyOn(sdks(service).sdk, 'exec').mockRejectedValue(offline);
    vi.spyOn(sdks(service).web, 'exec').mockRejectedValue(offline);
    const alerts = down();
    for (let i = 0; i < 3; i++) await service.queryTrade('o1');
    await service.queryTrade('ap1web', 'web');
    expect(alerts()).toBe(0);
    await service.queryTrade('ap1web', 'web');
    expect(alerts()).toBe(1);
  });

  it('网页应用没配置时查网页订单，不会把连不上的次数清零', async () => {
    const service = phoneOnly();
    vi.spyOn(sdks(service).sdk, 'exec').mockRejectedValue(offline);
    const alerts = down();
    for (let i = 0; i < 4; i++) await service.queryTrade('o1');
    await service.queryTrade('ap1web', 'web');
    await service.queryTrade('o1');
    expect(alerts()).toBe(1);
  });
});

describe('两个应用的通知分开认', () => {
  it('各用各的支付宝公钥验签', () => {
    for (const params of [successNotification(), webNotification()]) {
      expect(both().verifyNotify(params)).toBe(true);
      expect(both().matchesMerchant(params)).toBe(true);
    }
  });

  it('写着手机应用、签名却是网页那边的，验不过；反过来也一样', () => {
    expect(both().verifyNotify(webNotification({ app_id: TEST_APP_ID }))).toBe(false);
    expect(both().verifyNotify(successNotification({ app_id: TEST_WEB_APP_ID }))).toBe(false);
  });

  it('不认识的应用、没开通的网页应用都验不过', () => {
    expect(both().verifyNotify(webNotification({ app_id: '2021999999999999' }))).toBe(false);
    expect(both().matchesMerchant({ app_id: '2021999999999999', seller_id: TEST_SELLER_ID })).toBe(false);
    expect(phoneOnly().verifyNotify(webNotification())).toBe(false);
    expect(phoneOnly().matchesMerchant(webNotification())).toBe(false);
  });

  it('订单在哪下的，就只认哪个应用的通知', () => {
    expect(both().isAppOf('web', TEST_WEB_APP_ID)).toBe(true);
    expect(both().isAppOf('android', TEST_APP_ID)).toBe(true);
    expect(both().isAppOf('web', TEST_APP_ID)).toBe(false);
    expect(both().isAppOf('android', TEST_WEB_APP_ID)).toBe(false);
    expect(phoneOnly().isAppOf('web', TEST_APP_ID)).toBe(false);
    expect(phoneOnly().isAppOf('web', undefined)).toBe(false);
  });
});
```

- [ ] **Step 2：看着它失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/billing/alipay/alipay.service.web.spec.ts
```

预期：整个文件跑不起来，`TypeError: Cannot read properties of undefined (reading 'every')`（`WEB_ALIPAY_SETTINGS` 还没有）。

- [ ] **Step 3：放实现**

```diff
--- a/backend/src/billing/alipay/alipay.service.ts
+++ b/backend/src/billing/alipay/alipay.service.ts
@@ -2,6 +2,7 @@ import { Injectable, Logger } from '@nestjs/common';
 import { ConfigService } from '@nestjs/config';
 import { createPublicKey } from 'crypto';
 import { AlipaySdk } from 'alipay-sdk';
+import { publicUrl } from '../../session/auth-urls';
 import { centsToYuanString, formatBeijingTime, normalizeKey, yuanStringToCents } from './alipay.util';
 
 export const ALIPAY_PRODUCTION_GATEWAY = 'https://openapi.alipay.com/gateway.do';
@@ -10,6 +11,9 @@ export const ALIPAY_SANDBOX_GATEWAY = 'https://openapi-sandbox.dl.alipaydev.com/
 // 生产计费模式下必填的配置项（名字就是 config.yaml 里 alipay: 下的键）
 export const REQUIRED_ALIPAY_SETTINGS = ['app_id', 'app_private_key', 'alipay_public_key', 'seller_id', 'notify_url'] as const;
 
+// 网页应用的三项，商家号、网关、通知地址和手机应用共用。一项没填是网页充值还没开通，只填一部分算配错
+export const WEB_ALIPAY_SETTINGS = ['web.app_id', 'web.app_private_key', 'web.alipay_public_key'] as const;
+
 export type TradeState = 'paid' | 'pending' | 'closed' | 'not_exist' | 'unknown';
 
 export interface TradeSnapshot {
@@ -39,7 +43,7 @@ export interface RefundRequest {
   reason: string;
 }
 
-export interface AppPayOrder {
+export interface PayOrder {
   outTradeNo: string;
   amountCents: number;
   subject: string;
@@ -57,17 +61,21 @@ export class AlipayService {
   private outboundFailures = 0;
   private outboundFailingSince = 0;
   private outboundLastAlert = 0;
-  private readonly sdk: AlipaySdk | null;
-  private readonly appId: string;
+  private readonly sdk: AlipaySdk | null; // 手机 App 的应用
+  private readonly web: AlipaySdk | null; // 网页的应用，没开通时是 null
   private readonly sellerId: string;
   private readonly notifyUrl: string;
 
-  constructor(config: ConfigService) {
-    const get = (key: string) => String(config.get<string>(`alipay.${key}`) ?? '').trim();
-    const missing = REQUIRED_ALIPAY_SETTINGS.filter((key) => !get(key)).map((key) => `alipay.${key}`);
+  constructor(private readonly config: ConfigService) {
+    // 还是 YOUR_ 开头的占位符算没填，和容器入口（deploy/docker/entrypoint.js）一样
+    const get = (key: string) => {
+      const value = String(config.get<string>(`alipay.${key}`) ?? '').trim();
+      return value.startsWith('YOUR_') ? '' : value;
+    };
+    const missingOf = (keys: readonly string[]) => keys.filter((key) => !get(key)).map((key) => `alipay.${key}`);
+    const missing = missingOf(REQUIRED_ALIPAY_SETTINGS);
     const production = config.get<string>('app.mode', 'production') === 'production';
 
-    this.appId = get('app_id');
     this.sellerId = get('seller_id');
     this.notifyUrl = get('notify_url');
 
@@ -75,47 +83,57 @@ export class AlipayService {
       // 只写缺了哪一项，绝不带任何配置的值
       if (production) throw new Error(`生产计费模式需要支付宝配置，缺少：${missing.join('、')}`);
       this.sdk = null;
+      this.web = null;
       return;
     }
+    this.sdk = loadSdk(get, '');
 
-    const privateKey = normalizeKey(get('app_private_key'));
-    const alipayPublicKey = normalizeKey(get('alipay_public_key'));
-    this.sdk = new AlipaySdk({
-      appId: this.appId,
-      privateKey,
-      alipayPublicKey,
-      gateway: get('gateway') || ALIPAY_PRODUCTION_GATEWAY,
-      signType: 'RSA2',
-      timeout: 8000,
-    });
-    this.assertKeysUsable(alipayPublicKey);
+    const webMissing = missingOf(WEB_ALIPAY_SETTINGS);
+    if (webMissing.length === WEB_ALIPAY_SETTINGS.length) {
+      this.web = null;
+      return;
+    }
+    if (webMissing.length > 0) throw new Error(`网页支付宝应用（alipay.web）要么三项都填，要么都不填，缺少：${webMissing.join('、')}`);
+    // 订单和通知靠应用 ID 分清是哪一边的
+    if (get('web.app_id') === get('app_id')) throw new Error('alipay.web.app_id 和 alipay.app_id 一样：网页要用另建的那个支付宝应用');
+    this.web = loadSdk(get, 'web.');
   }
 
   get enabled(): boolean {
     return this.sdk !== null;
   }
 
-  // 启动时离线检查两把密钥真的能用，格式不对（比如 PKCS1/PKCS8 弄反）在这里就失败，而不是等到第一个用户付款
-  private assertKeysUsable(alipayPublicKey: string): void {
-    try {
-      this.sdk!.sdkExecute('alipay.trade.app.pay', { bizContent: { outTradeNo: 'startup-check', totalAmount: '0.01', subject: 'startup-check' } });
-    } catch {
-      throw new Error('alipay.app_private_key 无法用于签名，请检查它是不是完整的 RSA2（2048 位）应用私钥，PKCS#1 和 PKCS#8 两种格式都可以');
-    }
-    try {
-      createPublicKey({ key: Buffer.from(alipayPublicKey, 'base64'), format: 'der', type: 'spki' });
-    } catch {
-      throw new Error('alipay.alipay_public_key 不是有效的公钥');
-    }
+  // 订单在哪下的就归哪个应用管：查单、关单、退款都得用它。不写平台就是手机 App
+  private sdkFor(platform?: string): AlipaySdk | null {
+    return platform === 'web' ? this.web : this.sdk;
+  }
+
+  private requireSdk(platform?: string): AlipaySdk {
+    const sdk = this.sdkFor(platform);
+    if (!sdk) throw new Error(`支付宝没有配置（alipay.${platform === 'web' ? 'web.' : ''}*）`);
+    return sdk;
   }
 
-  private requireSdk(): AlipaySdk {
-    if (!this.sdk) throw new Error('支付宝没有配置（alipay.*）');
-    return this.sdk;
+  // 这个平台的订单，现在有没有应用可用
+  canServe(platform: string): boolean {
+    return this.sdkFor(platform) !== null;
+  }
+
+  // 向支付宝发一次请求，顺便记下连没连上（回了话就算连上，不管业务结果）。应用没配置时不发，也不记
+  private async call(platform: string | undefined, method: string, bizContent: Record<string, string>): Promise<Record<string, string>> {
+    const sdk = this.requireSdk(platform);
+    try {
+      const r = (await sdk.exec(method, { bizContent }, { validateSign: true })) as Record<string, string>;
+      this.noteOutbound(true);
+      return r;
+    } catch (err) {
+      this.noteOutbound(!isConnectivityError(err));
+      throw err;
+    }
   }
 
   // 生成给手机支付宝 SDK 用的、带签名的 orderStr
-  createAppPayString(order: AppPayOrder): string {
+  createAppPayString(order: PayOrder): string {
     return this.requireSdk().sdkExecute('alipay.trade.app.pay', {
       notifyUrl: this.notifyUrl,
       bizContent: {
@@ -128,11 +146,26 @@ export class AlipayService {
     });
   }
 
+  // 生成网页的付款地址：浏览器打开它就是支付宝的付款页。
+  // 付完回到充值页，返回地址不带自己的参数（支付宝不保证原样带回），订单号由支付宝跳回时加上
+  createWebPayUrl(order: PayOrder): string {
+    return this.requireSdk('web').pageExecute('alipay.trade.page.pay', 'GET', {
+      notifyUrl: this.notifyUrl,
+      returnUrl: `${publicUrl(this.config)}/billing`,
+      bizContent: {
+        outTradeNo: order.outTradeNo,
+        totalAmount: centsToYuanString(order.amountCents),
+        subject: order.subject,
+        productCode: 'FAST_INSTANT_TRADE_PAY',
+        timeExpire: formatBeijingTime(order.expiresAt),
+      },
+    });
+  }
+
   // 查单。任何网络、响应验签、格式错误都返回 unknown（调用方让订单保持待付，稍后再查），不向外抛。
-  async queryTrade(outTradeNo: string): Promise<TradeSnapshot> {
+  async queryTrade(outTradeNo: string, platform?: string): Promise<TradeSnapshot> {
     try {
-      const r = (await this.requireSdk().exec('alipay.trade.query', { bizContent: { outTradeNo } }, { validateSign: true })) as Record<string, string>;
-      this.noteOutbound(true);
+      const r = await this.call(platform, 'alipay.trade.query', { outTradeNo });
       if (r.code === '10000') {
         return {
           state: mapTradeStatus(r.tradeStatus),
@@ -146,59 +179,53 @@ export class AlipayService {
       this.logger.warn(`查单失败 out_trade_no=${outTradeNo} code=${r.code} sub_code=${r.subCode}`);
       return { state: 'unknown', outTradeNo, detail: r.subCode ?? r.code };
     } catch (err) {
-      this.noteOutbound(!isConnectivityError(err));
       this.logger.warn(`查单出错 out_trade_no=${outTradeNo}：${describeError(err)}`);
       return { state: 'unknown', outTradeNo, detail: 'error' };
     }
   }
 
   // 关闭未付款的交易。交易不存在也算关闭成功（买家根本没发起过支付）。
-  async closeTrade(outTradeNo: string): Promise<CloseResult> {
+  async closeTrade(outTradeNo: string, platform?: string): Promise<CloseResult> {
     try {
-      const r = (await this.requireSdk().exec('alipay.trade.close', { bizContent: { outTradeNo } }, { validateSign: true })) as Record<string, string>;
-      this.noteOutbound(true);
+      const r = await this.call(platform, 'alipay.trade.close', { outTradeNo });
       if (r.code === '10000') return 'closed';
       if (r.subCode === 'ACQ.TRADE_NOT_EXIST') return 'not_exist';
       this.logger.warn(`关单失败 out_trade_no=${outTradeNo} code=${r.code} sub_code=${r.subCode}`);
       return 'failed';
     } catch (err) {
-      this.noteOutbound(!isConnectivityError(err));
       this.logger.warn(`关单出错 out_trade_no=${outTradeNo}：${describeError(err)}`);
       return 'failed';
     }
   }
 
   // 全额退款。任何网络、验签、格式错误都返回 unknown（调用方保持「退款中」稍后用同一个请求号再确认），不向外抛。
-  async refundTrade(req: RefundRequest): Promise<RefundOutcome> {
+  async refundTrade(req: RefundRequest, platform?: string): Promise<RefundOutcome> {
     try {
-      const r = (await this.requireSdk().exec(
-        'alipay.trade.refund',
-        { bizContent: { outTradeNo: req.outTradeNo, refundAmount: centsToYuanString(req.amountCents), outRequestNo: req.outRequestNo, refundReason: req.reason } },
-        { validateSign: true },
-      )) as Record<string, string>;
-      this.noteOutbound(true);
+      const r = await this.call(platform, 'alipay.trade.refund', {
+        outTradeNo: req.outTradeNo,
+        refundAmount: centsToYuanString(req.amountCents),
+        outRequestNo: req.outRequestNo,
+        refundReason: req.reason,
+      });
       if (r.code === '10000') return r.fundChange === 'Y' ? { result: 'success' } : { result: 'unknown', subCode: `fund_change_${r.fundChange ?? 'missing'}` };
       // 20000 是支付宝自己的系统错误，请求可能已经生效，不能当成被拒绝
       if (r.code === '20000') return { result: 'unknown', subCode: r.subCode };
       return { result: 'rejected', subCode: r.subCode ?? r.code };
     } catch (err) {
-      this.noteOutbound(!isConnectivityError(err));
       this.logger.warn(`退款出错 out_trade_no=${req.outTradeNo} out_request_no=${req.outRequestNo}：${describeError(err)}`);
       return { result: 'unknown', subCode: 'error' };
     }
   }
 
   // 用同一个退款请求号查退款结果。只有 REFUND_SUCCESS 算成功；查不到说明之前的请求没有生效。
-  async queryRefund(outTradeNo: string, outRequestNo: string): Promise<RefundQueryResult> {
+  async queryRefund(outTradeNo: string, outRequestNo: string, platform?: string): Promise<RefundQueryResult> {
     try {
-      const r = (await this.requireSdk().exec('alipay.trade.fastpay.refund.query', { bizContent: { outTradeNo, outRequestNo } }, { validateSign: true })) as Record<string, string>;
-      this.noteOutbound(true);
+      const r = await this.call(platform, 'alipay.trade.fastpay.refund.query', { outTradeNo, outRequestNo });
       if (r.code === '10000') return r.refundStatus === 'REFUND_SUCCESS' ? 'success' : 'not_found';
       if (r.subCode === 'ACQ.TRADE_NOT_EXIST') return 'not_found';
       this.logger.warn(`退款查询失败 out_trade_no=${outTradeNo} out_request_no=${outRequestNo} code=${r.code} sub_code=${r.subCode}`);
       return 'unknown';
     } catch (err) {
-      this.noteOutbound(!isConnectivityError(err));
       this.logger.warn(`退款查询出错 out_trade_no=${outTradeNo} out_request_no=${outRequestNo}：${describeError(err)}`);
       return 'unknown';
     }
@@ -230,19 +257,53 @@ export class AlipayService {
     }
   }
 
-  // 异步通知验签。传入 Express 已解码的表单参数。任何异常都按验签失败处理。
+  // 异步通知验签，用通知写明的那个应用的支付宝公钥。传入 Express 已解码的表单参数。任何异常都按验签失败处理。
   verifyNotify(params: Record<string, unknown>): boolean {
     try {
-      return this.requireSdk().checkNotifySignV2(params) === true;
+      return this.sdkOf(params.app_id)?.checkNotifySignV2(params) === true;
     } catch {
       return false;
     }
   }
 
+  private sdkOf(appId: unknown): AlipaySdk | null {
+    return [this.sdk, this.web].find((sdk) => sdk !== null && sdk.config.appId === appId) ?? null;
+  }
+
   // 通知里的 app_id 和 seller_id 必须是我们自己的（以配置为准，不信订单里自带的值）
   matchesMerchant(params: Record<string, unknown>): boolean {
-    return this.enabled && params.app_id === this.appId && params.seller_id === this.sellerId;
+    return this.sdkOf(params.app_id) !== null && params.seller_id === this.sellerId;
+  }
+
+  // 通知是不是这笔订单自己的应用发来的
+  isAppOf(platform: string, appId: unknown): boolean {
+    const sdk = this.sdkFor(platform);
+    return sdk !== null && sdk.config.appId === appId;
+  }
+}
+
+// 按一组配置建一个应用。启动时离线检查两把密钥真的能用，格式不对在这里就失败，而不是等到第一个用户付款
+function loadSdk(get: (key: string) => string, prefix: '' | 'web.'): AlipaySdk {
+  const alipayPublicKey = normalizeKey(get(`${prefix}alipay_public_key`));
+  const sdk = new AlipaySdk({
+    appId: get(`${prefix}app_id`),
+    privateKey: normalizeKey(get(`${prefix}app_private_key`)),
+    alipayPublicKey,
+    gateway: get('gateway') || ALIPAY_PRODUCTION_GATEWAY,
+    signType: 'RSA2',
+    timeout: 8000,
+  });
+  try {
+    sdk.sdkExecute('alipay.trade.app.pay', { bizContent: { outTradeNo: 'startup-check', totalAmount: '0.01', subject: 'startup-check' } });
+  } catch {
+    throw new Error(`alipay.${prefix}app_private_key 无法用于签名，请检查它是不是完整的 RSA2（2048 位）应用私钥，PKCS#1 和 PKCS#8 两种格式都可以`);
+  }
+  try {
+    createPublicKey({ key: Buffer.from(alipayPublicKey, 'base64'), format: 'der', type: 'spki' });
+  } catch {
+    throw new Error(`alipay.${prefix}alipay_public_key 不是有效的公钥`);
   }
+  return sdk;
 }
 
 // 查单结果的状态映射：只有这一张表决定"算不算已付款"
```

- [ ] **Step 4：看着它通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/billing && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
```

预期：16 个文件、300 条全过；类型检查没有输出。旧的测试一条都不用改。

- [ ] **Step 5：勾上 tasks.md 的 1.1，提交**

```bash
git add backend/src/billing/alipay/ openspec/changes/add-web-topup/tasks.md
git commit -m "后端认得手机和网页两个支付宝应用" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2：网页下单、通知、查询、退款（tasks.md 1.2 到 1.5）

**文件：**
- 改：`backend/src/billing/alipay/alipay-orders.service.ts`、`backend/src/billing/alipay/order-refund.service.ts`、`backend/src/billing/billing.controller.ts`、`backend/src/billing/entities/purchase-order.entity.ts`（只有注释）、`backend/src/i18n/messages.ts`、`backend/src/analytics/events.json`
- 测试：`backend/src/billing/alipay/web-orders.http.spec.ts`（新）；改 `backend/src/billing/alipay/testing/billing-http-fixture.ts`、`backend/src/billing/alipay/testing/orders-fixture.ts`、`backend/src/billing/alipay/alipay-orders.confirm.spec.ts`、`backend/src/billing/alipay/order-refund.service.spec.ts`、`backend/src/analytics/server-events.spec.ts`

**用到：** Task 1 的 `canServe`、`createWebPayUrl`、`isAppOf`，和四个方法的 `platform` 参数。

**产出（Task 4 的网页要用）：**
- `POST /api/billing/alipay/web-orders`，收 `{ packageCode }`，201 回 `{ orderId, outTradeNo, status, expiresAt, amountCents, points, payUrl }`；本地开发回 `status: 'paid'`，没有 `payUrl`
- 没开通：503，`{ code: 'web_topup_unavailable', message }`，`message` 是给人看的那一句
- `GET /api/billing/alipay/orders/<订单标识或订单号>`，回 `{ orderId, status, points, amountCents, paidAt, expiresAt }`，别人的和不存在的都是 404

- [ ] **Step 1：放测试。** 夹具和旧断言（旧断言只是多了一个参数 `'android'`）：

```diff
--- a/backend/src/analytics/server-events.spec.ts
+++ b/backend/src/analytics/server-events.spec.ts
@@ -305,4 +305,10 @@ describe.skipIf(!ds)('后端记的结果事件（真库、真服务，模型和
   });
 
+  it('网页下的单，订单事件记成网页', async () => {
+    await services.orders.createOrder(ME, { packageCode: 'standard', platform: 'web' });
+    expect(analytics.events.filter((e) => e.name.startsWith('order_')).map((e) => [e.name, e.platform]))
+      .toEqual([['order_created', 'web'], ['order_paid', 'web']]);
+  });
+
   it.each(SERVER_EVENTS)('%s：记的时候一直没有回应，业务也照常做完', async (name) => {
     const record = vi.spyOn(analytics, 'record').mockReturnValue(new Promise(() => {}));
--- a/backend/src/billing/alipay/alipay-orders.confirm.spec.ts
+++ b/backend/src/billing/alipay/alipay-orders.confirm.spec.ts
@@ -102,5 +102,5 @@ describe.skipIf(!ds)('active confirmation of pending orders', () => {
       await orders.reconcilePending();
 
-      expect(close).toHaveBeenCalledWith(order.channelOrderId);
+      expect(close).toHaveBeenCalledWith(order.channelOrderId, 'android');
       expect((await orderRow(ds!, order.id)).status).toBe(3);
       expect((await credit.getBalance(userId)).balance).toBe(0);
--- a/backend/src/billing/alipay/order-refund.service.spec.ts
+++ b/backend/src/billing/alipay/order-refund.service.spec.ts
@@ -165,5 +165,5 @@ describe.skipIf(!ds)('OrderRefundService（整笔一点没用才能退，先扣
       expect(Number(refunds[0].deltaMilliPoints)).toBe(-500_000);
       expect(refunds[0].relatedOrderId).toBe(order.id);
-      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }]]);
+      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'android']]);
     });
 
@@ -395,6 +395,6 @@ describe.skipIf(!ds)('OrderRefundService（整笔一点没用才能退，先扣
       await svc.refunds.reconcileRefunding();
 
-      expect(query).toHaveBeenCalledWith(order.channelOrderId, `rf-${order.id}`);
-      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }]]);
+      expect(query).toHaveBeenCalledWith(order.channelOrderId, `rf-${order.id}`, 'android');
+      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'android']]);
       expect((await orderRow(ds!, order.id)).status).toBe(4);
       expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
--- a/backend/src/billing/alipay/testing/billing-http-fixture.ts
+++ b/backend/src/billing/alipay/testing/billing-http-fixture.ts
@@ -17,10 +17,10 @@ import { AlipayOrdersService } from '../alipay-orders.service';
 import { OrderRefundService } from '../order-refund.service';
 import { AlipayService } from '../alipay.service';
-import { fakeConfig } from './alipay-test-kit';
+import { AlipaySettings, fakeConfig } from './alipay-test-kit';
 import { testGuardProvider, tokenFor } from '../../../testing/session';
 
 // 用线上同款的 HTTP 配置（setupApp）和真实的全局登录守卫起一个只含计费控制器的应用，数据库是测试库
-export async function createBillingApp(ds: DataSource, mode: 'production' | 'dev_test' = 'production') {
-  const config = fakeConfig(mode, undefined) as ConfigService;
+export async function createBillingApp(ds: DataSource, mode: 'production' | 'dev_test' = 'production', settings?: AlipaySettings) {
+  const config = fakeConfig(mode, settings) as ConfigService;
   const repo = (entity: Function) => ({ provide: getRepositoryToken(entity as never), useValue: ds.getRepository(entity as never) });
 
--- a/backend/src/billing/alipay/testing/orders-fixture.ts
+++ b/backend/src/billing/alipay/testing/orders-fixture.ts
@@ -52,4 +52,5 @@ export interface PendingOrderOptions {
   status?: number;
   channel?: string;
+  platform?: string;
 }
 
@@ -61,5 +62,5 @@ export async function insertOrder(ds: DataSource, userId: string, o: PendingOrde
     repo.create({
       userId,
-      platform: 'android',
+      platform: o.platform ?? 'android',
       channel: o.channel ?? 'alipay',
       channelOrderId: outTradeNo,
```

新建 `backend/src/billing/alipay/web-orders.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { PurchaseOrder } from '../entities/purchase-order.entity';
import { insertOrder, ledger, ORDER_ENTITIES, orderRow, PendingOrderOptions, resetOrdersDb } from './testing/orders-fixture';
import { createBillingApp } from './testing/billing-http-fixture';
import { successNotification, testKeys, validSettings, webNotification, webSettings, TEST_WEB_APP_ID } from './testing/alipay-test-kit';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);
type Ctx = Awaited<ReturnType<typeof createBillingApp>>;

describe.skipIf(!ds)('网页充值接口（真的登录守卫，三种配置各起一个）', () => {
  let open: Ctx; // 手机和网页两个应用都配好了
  let closed: Ctx; // 只有手机的，网页还没开通
  let dev: Ctx; // 本地开发
  let userId: string;

  beforeAll(async () => {
    [open, closed, dev] = await Promise.all([createBillingApp(ds!, 'production', webSettings()), createBillingApp(ds!, 'production', validSettings()), createBillingApp(ds!, 'dev_test', {})]);
  });
  afterAll(async () => {
    await Promise.all([open, closed, dev].map((c) => c?.app.close()));
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
  });

  const auth = (c: Ctx, id = userId) => ({ Authorization: `Bearer ${c.tokenFor(id)}` });
  const create = (c: Ctx, body: object, headers: object = auth(c)) => request(c.baseUrl).post('/api/billing/alipay/web-orders').set(headers).send(body);
  const createInApp = (c: Ctx) => request(c.baseUrl).post('/api/billing/alipay/orders').set(auth(c)).send({ packageCode: 'standard' });
  const status = (c: Ctx, key: string, id = userId) => request(c.baseUrl).get(`/api/billing/alipay/orders/${key}`).set(auth(c, id));
  const notify = (c: Ctx, params: Record<string, string>) => request(c.baseUrl).post('/api/billing/alipay/notify').type('form').send(params);
  const refund = (c: Ctx, id: string) => request(c.baseUrl).post(`/api/billing/orders/${id}/refund`).set(auth(c));
  const count = () => ds!.getRepository(PurchaseOrder).count();
  const balance = async () => (await open.credit.getBalance(userId)).balance;
  const statusOf = async (id: string) => (await orderRow(ds!, id)).status;
  const webOrder = (o: PendingOrderOptions = {}) => insertOrder(ds!, userId, { outTradeNo: 'ap1web', amountCents: 500, credits: 600, platform: 'web', ...o });
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
  const overdue = { createdAt: minutesAgo(40), expiresAt: minutesAgo(10) };
  const alipaySays = (c: Ctx, state: 'paid' | 'not_exist') => vi.spyOn(c.alipay, 'queryTrade').mockResolvedValue({ state, outTradeNo: 'ap1web', tradeNo: 't1', totalAmountCents: 500 });

  describe('下单', () => {
    it('按套餐建一笔网页订单，回付款地址；请求里带的金额和点数不算数', async () => {
      const res = await create(open, { packageCode: 'standard', amountCents: 1, points: 999999, platform: 'ios' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'pending', amountCents: 1000, points: 1200 });
      expect(Object.keys(res.body).sort()).toEqual(['amountCents', 'expiresAt', 'orderId', 'outTradeNo', 'payUrl', 'points', 'status']);
      const q = new URL(res.body.payUrl).searchParams;
      expect([q.get('app_id'), q.get('return_url')]).toEqual([TEST_WEB_APP_ID, 'https://mysecretary.curryxu.com/billing']);
      expect(JSON.parse(q.get('biz_content')!)).toMatchObject({ out_trade_no: res.body.outTradeNo, total_amount: '10.00' });
      expect(await orderRow(ds!, res.body.orderId)).toMatchObject({ userId, platform: 'web', channel: 'alipay', amountCents: 1000, creditCount: 1200, status: 1 });
      expect(await balance()).toBe(0);
    });

    it.each([[{}], [{ packageCode: 'nope' }], [{ packageCode: '' }]])('套餐是 %j：400，不建订单', async (body) => {
      expect((await create(open, body)).status).toBe(400);
      expect(await count()).toBe(0);
    });

    it('没有登录：401，不建订单', async () => {
      expect((await create(open, { packageCode: 'standard' }, {})).status).toBe(401);
      expect(await count()).toBe(0);
    });

    it('还没开通：回固定的代码和说明，不建订单，不找支付宝', async () => {
      const res = await create(closed, { packageCode: 'standard' });
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ message: '网页充值还没开通，请先用安卓手机上的 App 充值', code: 'web_topup_unavailable' });
      const en = await create(closed, { packageCode: 'standard' }, { ...auth(closed), 'Accept-Language': 'en' });
      expect(en.body.message).toMatch(/^Top-up on the web isn't available yet/);
      expect(await count()).toBe(0);
    });

    it('手机下单的回复和以前一样，记成安卓；网页开没开通都不影响', async () => {
      for (const c of [open, closed]) {
        const res = await createInApp(c);
        expect(res.status).toBe(201);
        expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'orderId', 'orderStr', 'outTradeNo', 'status']);
        expect((await orderRow(ds!, res.body.orderId)).platform).toBe('android');
      }
      expect(Object.keys((await createInApp(dev)).body).sort()).toEqual(['expiresAt', 'message', 'orderId', 'outTradeNo', 'pointsAdded', 'status']);
    });

    it('本地开发：立即到账，没有付款地址', async () => {
      const res = await create(dev, { packageCode: 'standard' });
      expect(res.body).toMatchObject({ status: 'paid', amountCents: 1000, points: 1200 });
      expect(res.body.payUrl).toBeUndefined();
      expect(await balance()).toBe(1200);
    });
  });

  describe('支付宝的通知', () => {
    it('网页应用发的，充入一次；再发一遍不重复', async () => {
      const order = await webOrder();
      const params = webNotification({ out_trade_no: 'ap1web' });
      expect((await notify(open, params)).text).toBe('success');
      expect((await notify(open, params)).text).toBe('success');
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it.each([
      ['手机应用的通知，写着网页订单', 'web', () => successNotification({ out_trade_no: 'ap1web' })],
      ['网页应用的通知，写着手机订单', 'android', () => webNotification({ out_trade_no: 'ap1web' })],
      ['不认识的应用', 'web', () => webNotification({ out_trade_no: 'ap1web', app_id: '2021999999999999' })],
      ['金额对不上', 'web', () => webNotification({ out_trade_no: 'ap1web', total_amount: '0.01' })],
      ['别的商家', 'web', () => webNotification({ out_trade_no: 'ap1web', seller_id: '2088999999999999' })],
    ])('%s：回 fail，不入账', async (_name, platform, params) => {
      const order = await webOrder({ platform });
      expect((await notify(open, params())).text).toBe('fail');
      expect(await statusOf(order.id)).toBe(1);
      expect(await balance()).toBe(0);
    });

    it('在支付宝后台给网页订单全额退款，自动扣回点数', async () => {
      const order = await webOrder();
      await open.orders.settleOrder(order.id, 't1');
      expect((await notify(open, webNotification({ out_trade_no: 'ap1web', trade_status: 'TRADE_CLOSED', refund_fee: '5.00', gmt_refund: '2026-12-30 21:00:00' }))).text).toBe('success');
      expect(await statusOf(order.id)).toBe(4);
      expect(await balance()).toBe(0);
    });
  });

  describe('查订单状态', () => {
    it('按订单号查，和按标识查一样；待付的先用网页应用问支付宝', async () => {
      const order = await webOrder();
      const query = alipaySays(open, 'paid');
      const byNo = await status(open, 'ap1web');
      expect(byNo.body).toMatchObject({ orderId: order.id, status: 'paid', points: 600, amountCents: 500 });
      expect(query).toHaveBeenCalledWith('ap1web', 'web');
      expect((await status(open, order.id)).body).toEqual(byNo.body);
      expect(await balance()).toBe(600);
    });

    it('别人的订单号和不存在的一样，都是 404', async () => {
      await webOrder();
      const [other] = await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);
      const mine = await status(open, 'apnope');
      const theirs = await status(open, 'ap1web', String(other.id));
      expect([mine.status, theirs.status]).toEqual([404, 404]);
      expect(theirs.body).toEqual(mine.body);
    });
  });

  describe('每分钟对账', () => {
    it('通知丢了：用网页应用查到已付款，充入一次', async () => {
      const order = await webOrder({ createdAt: minutesAgo(5) });
      const query = alipaySays(open, 'paid');
      await open.orders.reconcilePending();
      await open.orders.reconcilePending();
      expect(query).toHaveBeenCalledWith('ap1web', 'web');
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
    });

    it('过了 30 分钟没付：用网页应用关掉', async () => {
      const order = await webOrder(overdue);
      alipaySays(open, 'not_exist');
      const close = vi.spyOn(open.alipay, 'closeTrade').mockResolvedValue('not_exist');
      await open.orders.reconcilePending();
      expect(close).toHaveBeenCalledWith('ap1web', 'web');
      expect(await statusOf(order.id)).toBe(3);
      expect(await balance()).toBe(0);
    });

    it('配置后来被去掉：网页订单一直待付，手机订单照常对账；填回来就查到了', async () => {
      const web = await webOrder(overdue);
      const phone = await insertOrder(ds!, userId, { outTradeNo: 'ap1app', ...overdue });
      const query = alipaySays(closed, 'not_exist');
      vi.spyOn(closed.alipay, 'closeTrade').mockResolvedValue('not_exist');
      await closed.orders.reconcilePending();
      expect(query.mock.calls).toEqual([['ap1app', 'android']]);
      expect((await status(closed, 'ap1web')).body.status).toBe('pending');
      expect([await statusOf(web.id), await statusOf(phone.id)]).toEqual([1, 3]);

      alipaySays(open, 'paid');
      await open.orders.reconcilePending();
      expect(await statusOf(web.id)).toBe(2);
      expect(await balance()).toBe(600);
    });
  });

  describe('退款', () => {
    const paidOrder = async () => {
      const order = await webOrder();
      await open.orders.settleOrder(order.id, 't1');
      return order;
    };

    it('用网页应用整笔退回，两边的记录都是已退款', async () => {
      const order = await paidOrder();
      const call = vi.spyOn(open.alipay, 'refundTrade').mockResolvedValue({ result: 'success' });
      expect((await refund(open, order.id)).body).toEqual({ status: 'refunded', amountCents: 500, points: 600 });
      expect(call.mock.calls).toEqual([[{ outTradeNo: 'ap1web', amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'web']]);
      expect(await balance()).toBe(0);
      const list = await request(open.baseUrl).get('/api/billing/orders').set(auth(open));
      expect(list.body.orders).toMatchObject([{ orderId: order.id, status: 'refunded' }]);
    });

    it('网页应用没配置：说暂时退不了，订单和点数都不变', async () => {
      const order = await paidOrder();
      const res = await refund(closed, order.id);
      expect([res.status, res.body.message]).toEqual([503, '暂时无法退款，请稍后再试']);
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it('结果不确定的，之后用网页应用接着查、接着退', async () => {
      const order = await paidOrder();
      const call = vi.spyOn(open.alipay, 'refundTrade').mockResolvedValueOnce({ result: 'unknown' }).mockResolvedValueOnce({ result: 'success' });
      expect((await refund(open, order.id)).body.status).toBe('refunding');
      await ds!.query(`UPDATE purchase_orders SET updated_at = now() - interval '5 minutes' WHERE id = $1`, [order.id]);
      const query = vi.spyOn(open.alipay, 'queryRefund').mockResolvedValue('not_found');
      await open.refunds.reconcileRefunding();
      expect(query).toHaveBeenCalledWith('ap1web', `rf-${order.id}`, 'web');
      expect(call.mock.calls.map((c) => c[1])).toEqual(['web', 'web']);
      expect(await statusOf(order.id)).toBe(4);
    });
  });

  it('日志里没有网页应用的私钥，也没有付款地址和通知里的签名', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    }
    const { body } = await create(open, { packageCode: 'standard' });
    const params = webNotification({ out_trade_no: body.outTradeNo, total_amount: '10.00' });
    await notify(open, { ...params, total_amount: '0.01' });
    await notify(open, params);
    vi.spyOn((open.alipay as unknown as { web: { exec: () => Promise<unknown> } }).web, 'exec').mockRejectedValue(new Error('network down'));
    await open.alipay.queryTrade(body.outTradeNo, 'web');
    const all = lines.join('\n');
    expect(all).toContain(body.outTradeNo);
    const sign = new URL(body.payUrl).searchParams.get('sign')!;
    for (const secret of [testKeys.webPrivate.slice(0, 40), testKeys.webPrivate.slice(-40), sign.slice(0, 40), encodeURIComponent(sign).slice(0, 40), params.sign.slice(0, 40)]) expect(all).not.toContain(secret);
  });
});
```

- [ ] **Step 2：看着它失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/billing/alipay/web-orders.http.spec.ts src/billing/alipay/alipay-orders.confirm.spec.ts src/billing/alipay/order-refund.service.spec.ts src/analytics/server-events.spec.ts
```

预期：4 个文件都有失败，22 条失败、149 条通过。

- [ ] **Step 3：放实现**

```diff
--- a/backend/src/analytics/events.json
+++ b/backend/src/analytics/events.json
@@ -209,21 +209,21 @@
       "fields": { "from": { "type": "enum", "values": ["banner", "settings"] } }
     },
     "order_created": {
-      "by": "server", "platforms": ["app"],
+      "by": "server", "platforms": ["app", "web"],
       "fields": {
         "package": { "type": "enum", "values": ["starter", "standard", "premium", "professional"] },
         "amount_cents": { "type": "int" }
       }
     },
     "order_paid": {
-      "by": "server", "platforms": ["app"],
+      "by": "server", "platforms": ["app", "web"],
       "fields": {
         "package": { "type": "enum", "values": ["starter", "standard", "premium", "professional"] },
         "amount_cents": { "type": "int" }
       }
     },
     "order_refunded": {
-      "by": "server", "platforms": ["app"],
+      "by": "server", "platforms": ["app", "web"],
       "fields": {
         "package": { "type": "enum", "values": ["starter", "standard", "premium", "professional"] },
         "amount_cents": { "type": "int" }
--- a/backend/src/billing/alipay/alipay-orders.service.ts
+++ b/backend/src/billing/alipay/alipay-orders.service.ts
@@ -1,11 +1,12 @@
-import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
+import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
 import { InjectRepository } from '@nestjs/typeorm';
 import { ConfigService } from '@nestjs/config';
 import { Cron, CronExpression } from '@nestjs/schedule';
 import { randomBytes } from 'crypto';
-import { DataSource, LessThan, Repository } from 'typeorm';
+import { DataSource, LessThan, Not, Repository } from 'typeorm';
 import { AnalyticsService } from '../../analytics/analytics.service';
 import type { ClientPlatform } from '../../analytics/client-context';
+import { t } from '../../i18n/messages';
 import { CreditPackage } from '../entities/credit-package.entity';
 import { PurchaseOrder } from '../entities/purchase-order.entity';
 import { CreditService } from '../credit.service';
@@ -32,6 +33,8 @@ export function logSafe(value: unknown, max = 64): string {
 
 export interface CreateOrderInput {
   packageCode?: string;
+  // 在哪下的单，不写就是手机 App
+  platform?: 'android' | 'web';
 }
 
 export interface CreateOrderResult {
@@ -41,6 +44,10 @@ export interface CreateOrderResult {
   expiresAt: Date;
   // 生产模式：手机支付宝 SDK 要用的签名串
   orderStr?: string;
+  // 网页下的单：付款地址（开发模式没有），和这一笔的金额、点数
+  payUrl?: string;
+  amountCents?: number;
+  points?: number;
   // 开发模式：订单直接到账
   pointsAdded?: number;
   message?: string;
@@ -97,6 +104,11 @@ export class AlipayOrdersService {
   async createOrder(userId: string, input: CreateOrderInput): Promise<CreateOrderResult> {
     const packageCode = typeof input.packageCode === 'string' ? input.packageCode : '';
     if (packageCode === '') throw new BadRequestException('请选择要购买的套餐');
+    const platform = input.platform ?? 'android';
+    const web = platform === 'web';
+    if (web && this.production && !this.alipay.canServe(platform)) {
+      throw new ServiceUnavailableException({ message: t('billing.webTopupUnavailable'), code: 'web_topup_unavailable' });
+    }
 
     const pkg = await this.packageRepo.findOne({ where: { code: packageCode, isActive: true } });
     if (!pkg) throw new BadRequestException('套餐不存在');
@@ -109,15 +121,14 @@ export class AlipayOrdersService {
     const expiresAt = new Date(Date.now() + ORDER_TTL_MS);
 
     // 先签名再落库：签名失败（比如配置不对）不会留下没人能付的待支付订单
-    const orderStr = this.production
-      ? this.alipay.createAppPayString({ outTradeNo, amountCents, subject: '我的秘书-点数充值', expiresAt })
-      : undefined;
+    const pay = { outTradeNo, amountCents, subject: '我的秘书-点数充值', expiresAt };
+    const signed = !this.production ? {} : web ? { payUrl: this.alipay.createWebPayUrl(pay) } : { orderStr: this.alipay.createAppPayString(pay) };
 
     const order = await this.orderRepo.save(
       this.orderRepo.create({
         userId,
         packageId,
-        platform: 'android',
+        platform,
         channel: 'alipay',
         channelOrderId: outTradeNo,
         idempotencyKey: outTradeNo,
@@ -128,14 +139,16 @@ export class AlipayOrdersService {
       }),
     );
 
-    void this.analytics.record(userId, 'order_created', { package: pkg.code, amount_cents: amountCents }, 'android');
+    void this.analytics.record(userId, 'order_created', { package: pkg.code, amount_cents: amountCents }, platform);
 
+    // 金额和点数只给网页：手机的回复和以前一字不差，装着旧版的也照常
+    const created = { orderId: order.id, outTradeNo, expiresAt, ...(web ? { amountCents, points } : {}) };
     if (!this.production) {
       // 开发模式：直接到账，不联系支付宝
       await this.settleOrder(order.id, `dev_${outTradeNo}`);
-      return { orderId: order.id, outTradeNo, status: 'paid', expiresAt, pointsAdded: points, message: '（开发模式：已直接到账）' };
+      return { ...created, status: 'paid', pointsAdded: points, message: '（开发模式：已直接到账）' };
     }
-    return { orderId: order.id, outTradeNo, status: 'pending', expiresAt, orderStr };
+    return { ...created, status: 'pending', ...signed };
   }
 
   // ---------------------------------------------------------------- 恰好一次入账
@@ -215,6 +228,10 @@ export class AlipayOrdersService {
       this.logger.warn(`通知对应的订单不存在 ${label}`);
       return 'success';
     }
+    if (!this.alipay.isAppOf(order.platform, params.app_id)) {
+      this.logger.warn(`通知不是这笔订单自己的应用发的 ${label} order=${order.id}`);
+      return 'fail';
+    }
     if (yuanStringToCents(params.total_amount) !== order.amountCents) {
       this.logger.warn(`通知的金额与订单不符 ${label} order=${order.id}`);
       return 'fail';
@@ -300,7 +317,7 @@ export class AlipayOrdersService {
       case 'not_exist':
         if (order.expiresAt && order.expiresAt.getTime() <= now.getTime()) {
           // 关单失败（比如买家正好在这一刻付了款）就保持待付，下一轮查到已付再入账
-          const result = await this.alipay.closeTrade(outTradeNo);
+          const result = await this.alipay.closeTrade(outTradeNo, order.platform);
           if (result !== 'failed') await this.markClosed(order.id);
         }
         return;
@@ -320,13 +337,19 @@ export class AlipayOrdersService {
     this.reconciling = true;
     try {
       const orders = await this.orderRepo.find({
-        where: { channel: 'alipay', status: ORDER_STATUS.PENDING, createdAt: LessThan(new Date(Date.now() - RECONCILE_MIN_AGE_MS)) },
+        where: {
+          channel: 'alipay',
+          status: ORDER_STATUS.PENDING,
+          createdAt: LessThan(new Date(Date.now() - RECONCILE_MIN_AGE_MS)),
+          // 网页应用没配置时查不了网页订单：先跳过，不然它们一直排在最前面，占掉手机订单的名额
+          ...(this.alipay.canServe('web') ? {} : { platform: Not('web') }),
+        },
         order: { id: 'ASC' },
         take: RECONCILE_BATCH,
       });
       for (const order of orders) {
         try {
-          await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string));
+          await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string, order.platform));
         } catch (err) {
           this.logger.error(`对账订单 ${order.id} 出错：${(err as Error).message}`);
         }
@@ -339,13 +362,15 @@ export class AlipayOrdersService {
 
   // ---------------------------------------------------------------- 订单状态
 
-  async getOrderStatus(userId: string, orderId: string): Promise<OrderStatusResult> {
-    const find = () => (/^\d+$/.test(orderId) ? this.orderRepo.findOne({ where: { id: orderId, userId, channel: 'alipay' } }) : Promise.resolve(null));
+  // 纯数字是订单标识，别的当订单号：从支付宝回到网页时，手上只有订单号。两种都只查本人的
+  async getOrderStatus(userId: string, idOrOutTradeNo: string): Promise<OrderStatusResult> {
+    const key = /^\d+$/.test(idOrOutTradeNo) ? { id: idOrOutTradeNo } : { channelOrderId: idOrOutTradeNo };
+    const find = () => this.orderRepo.findOne({ where: { ...key, userId, channel: 'alipay' } });
     let order = await find();
     if (!order) throw new NotFoundException('订单不存在');
 
-    if (order.status === ORDER_STATUS.PENDING && this.production && this.alipay.enabled && this.mayQueryNow(order.id)) {
-      await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string));
+    if (order.status === ORDER_STATUS.PENDING && this.production && this.alipay.canServe(order.platform) && this.mayQueryNow(order.id)) {
+      await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string, order.platform));
       order = (await find()) ?? order;
     }
     if (order.status !== ORDER_STATUS.PENDING) this.lastStatusQuery.delete(order.id);
--- a/backend/src/billing/alipay/order-refund.service.ts
+++ b/backend/src/billing/alipay/order-refund.service.ts
@@ -49,6 +49,7 @@ interface RefundTarget {
   outTradeNo: string;
   amountCents: number;
   points: number;
+  platform: string;
 }
 
 @Injectable()
@@ -132,23 +133,25 @@ export class OrderRefundService {
     const target = await this.dataSource.transaction(async (em): Promise<RefundTarget> => {
       // 和聊天扣点、充值入账串行：判定到扣点之间点数不会再变
       await em.query('SELECT 1 FROM user_credits WHERE user_id = $1 FOR UPDATE', [userId]);
-      const rows = await em.query(`SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count FROM purchase_orders WHERE id = $1 AND user_id = $2`, [orderId, userId]);
+      const rows = await em.query(`SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count, platform FROM purchase_orders WHERE id = $1 AND user_id = $2`, [orderId, userId]);
       if (rows.length === 0) throw new NotFoundException('订单不存在');
       const row = rows[0];
 
       const judgement = (await this.judge(em, userId)).get(String(row.id)) ?? { refundable: false, reason: 'not_paid' as const };
       if (!judgement.refundable) throw new ConflictException({ message: REASON_MESSAGE[judgement.reason!], reason: judgement.reason });
+      // 这笔订单的应用没配置，钱退不出去：要在扣点数之前拒绝
+      if (this.production && !this.alipay.canServe(String(row.platform))) throw new ServiceUnavailableException('暂时无法退款，请稍后再试');
 
       const moved = await em.query(`UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id`, [row.id, ORDER_STATUS.REFUNDING, ORDER_STATUS.PAID]);
       const claimed = (Array.isArray(moved[0]) ? moved[0] : moved) as unknown[];
       if (claimed.length === 0) throw new ConflictException({ message: REASON_MESSAGE.refunding, reason: 'refunding' });
 
       await this.credit.refund(userId, Number(row.credit_count), String(row.id), em);
-      return { id: String(row.id), userId: String(row.user_id), outTradeNo: String(row.channel_order_id), amountCents: Number(row.amount_cents), points: Number(row.credit_count) };
+      return { id: String(row.id), userId: String(row.user_id), outTradeNo: String(row.channel_order_id), amountCents: Number(row.amount_cents), points: Number(row.credit_count), platform: String(row.platform) };
     });
 
     // 开发模式没有连支付宝，直接算退款成功
-    const outcome: RefundOutcome = this.production ? await this.alipay.refundTrade(this.refundRequest(target)) : { result: 'success' };
+    const outcome: RefundOutcome = this.production ? await this.alipay.refundTrade(this.refundRequest(target), target.platform) : { result: 'success' };
     const settled = await this.settle(target, outcome);
     if (settled === 'rolled_back') throw new ServiceUnavailableException('暂时无法退款，请稍后再试');
     return { status: settled, amountCents: target.amountCents, points: target.points };
@@ -192,7 +195,7 @@ export class OrderRefundService {
     this.reconciling = true;
     try {
       const rows = await this.dataSource.query(
-        `SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count,
+        `SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count, platform,
                 EXTRACT(EPOCH FROM (now() - updated_at)) * 1000 AS age_ms
            FROM purchase_orders
           WHERE status = $1 AND channel = 'alipay' AND updated_at < now() - interval '${RECONCILE_MIN_AGE_SECONDS} seconds'
@@ -200,15 +203,15 @@ export class OrderRefundService {
         [ORDER_STATUS.REFUNDING],
       );
       for (const r of rows) {
-        const target: RefundTarget = { id: String(r.id), userId: String(r.user_id), outTradeNo: String(r.channel_order_id), amountCents: Number(r.amount_cents), points: Number(r.credit_count) };
+        const target: RefundTarget = { id: String(r.id), userId: String(r.user_id), outTradeNo: String(r.channel_order_id), amountCents: Number(r.amount_cents), points: Number(r.credit_count), platform: String(r.platform) };
         try {
           let state: 'refunded' | 'refunding' | 'rolled_back' = 'refunding';
-          const queried = await this.alipay.queryRefund(target.outTradeNo, `rf-${target.id}`);
+          const queried = await this.alipay.queryRefund(target.outTradeNo, `rf-${target.id}`, target.platform);
           if (queried === 'success') {
             await this.orders.completeRefund(target.id);
             state = 'refunded';
           } else if (queried === 'not_found') {
-            state = await this.settle(target, await this.alipay.refundTrade(this.refundRequest(target)));
+            state = await this.settle(target, await this.alipay.refundTrade(this.refundRequest(target), target.platform));
           }
           if (state === 'refunding' && Number(r.age_ms) > STUCK_AFTER_MS) {
             this.logger.error(`ALIPAY_REFUND_STUCK order=${target.id} 退款中已超过 ${Math.round(Number(r.age_ms) / 60000)} 分钟还没有了结，需要人工看一下`);
--- a/backend/src/billing/billing.controller.ts
+++ b/backend/src/billing/billing.controller.ts
@@ -50,6 +50,13 @@ export class BillingController {
     return this.alipayOrders.createOrder(user.id, { packageCode: dto.packageCode });
   }
 
+  @Post('alipay/web-orders')
+  @ApiBearerAuth()
+  @ApiOperation({ summary: '支付宝 - 网页按套餐创建订单（返回付款地址，浏览器打开就是支付宝的付款页）' })
+  async createAlipayWebOrder(@CurrentUser() user: User, @Body() dto: CreateAlipayOrderDto) {
+    return this.alipayOrders.createOrder(user.id, { packageCode: dto.packageCode, platform: 'web' });
+  }
+
   @Get('orders')
   @ApiBearerAuth()
   @ApiOperation({ summary: '最近 10 条充值记录（含已退款、退款中），每条带服务端判定的能否退款和原因' })
@@ -67,7 +74,7 @@ export class BillingController {
 
   @Get('alipay/orders/:id')
   @ApiBearerAuth()
-  @ApiOperation({ summary: '支付宝 - 查询自己的订单状态（待支付的订单会先向支付宝确认）' })
+  @ApiOperation({ summary: '支付宝 - 按订单标识或订单号查询自己的订单状态（待支付的订单会先向支付宝确认）' })
   async getAlipayOrder(@CurrentUser() user: User, @Param('id') id: string) {
     return this.alipayOrders.getOrderStatus(user.id, id);
   }
--- a/backend/src/billing/entities/purchase-order.entity.ts
+++ b/backend/src/billing/entities/purchase-order.entity.ts
@@ -31,7 +31,7 @@ export class PurchaseOrder {
   @JoinColumn({ name: 'package_id' })
   package: CreditPackage | null;
 
-  // ios | android
+  // 在哪下的单：ios | android | web。查单和退款按它挑支付宝应用
   @Column({ type: 'varchar', length: 16 })
   platform: string;
 
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -206,6 +206,12 @@ export const MESSAGES = {
     zh: '练习代号”{code}”在方案里不存在',
     en: 'Practice code “{code}” does not exist in the plan.',
   },
+  // 和支付宝签好网页收款之前，在网页上点了付款
+  'billing.webTopupUnavailable': {
+    zh: '网页充值还没开通，请先用安卓手机上的 App 充值',
+    en: "Top-up on the web isn't available yet. Use the app on an Android phone for now.",
+  },
+
   // ─── 自建插件：recipe.missing.* ────────────────────────────────────────────
   // recipe.* 都是给建插件的人看的，用大白话：不写内容池、提示词、记录本、插件页、模型这几个词（recipe-package.spec.ts 有检查）
   'recipe.missing.name': { zh: '还没写名字', en: 'Add a name' },
```

- [ ] **Step 4：看着它通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/billing src/analytics src/i18n src/users/account-purge.service.spec.ts && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
```

预期：31 个文件、655 条全过；类型检查没有输出。

- [ ] **Step 5：勾上 tasks.md 的 1.2 到 1.5，提交**

```bash
git add backend/src openspec/changes/add-web-topup/tasks.md
git commit -m "网页充值的下单、通知、查询和退款" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3：容器启动前检查网页那组配置（tasks.md 2.1）

**文件：**
- 改：`deploy/docker/entrypoint.js`
- 测试：`deploy/docker/entrypoint.test.js`

- [ ] **Step 1：放测试**（加在文件末尾）

```diff
--- a/deploy/docker/entrypoint.test.js
+++ b/deploy/docker/entrypoint.test.js
@@ -290,2 +290,23 @@ test('process: writes a private config.yaml, runs the command, and passes its ex
   assert.ok(!r.stdout.includes('sk-test-123') && !r.stderr.includes('sk-test-123'), 'secrets are not logged');
 });
+
+// ---- 网页支付宝应用（alipay.web）：整组可以不写，写了就要三项齐全 ----
+const withWebApp = (lines) => USER_YAML.replace(ALIPAY_YAML, `${ALIPAY_YAML}  web:\n${lines.map((l) => `    ${l}\n`).join('')}`);
+const WEB_APP = ['app_id: "2021000000000001"', 'app_private_key: FAKE-WEB-PRIVATE-KEY', 'alipay_public_key: FAKE-WEB-ALIPAY-PUBLIC-KEY'];
+const WEB_PLACEHOLDERS = ['app_id: "YOUR_ALIPAY_WEB_APP_ID"', 'app_private_key: YOUR_ALIPAY_WEB_APP_PRIVATE_KEY', 'alipay_public_key: YOUR_ALIPAY_WEB_PUBLIC_KEY'];
+
+test('网页那组整组不写、只有一个空的 web:、全是占位符，都照常启动', () => {
+  for (const yaml of [USER_YAML, withWebApp([]), withWebApp(WEB_PLACEHOLDERS)]) assert.deepEqual(buildConfig({ ...goodEnv(), APP_CONFIG_YAML: yaml }).problems, [], yaml);
+});
+
+test('网页那组三项齐全：原样写进配置', () => {
+  const { config, problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: withWebApp(WEB_APP) });
+  assert.deepEqual(problems, []);
+  assert.deepEqual(config.alipay.web, { app_id: '2021000000000001', app_private_key: 'FAKE-WEB-PRIVATE-KEY', alipay_public_key: 'FAKE-WEB-ALIPAY-PUBLIC-KEY' });
+  assert.equal(config.alipay.app_id, '2021000000000000');
+});
+
+test('网页那组只填了一部分：点名缺的，不带已经填的值', () => {
+  const { problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: withWebApp([WEB_APP[0], WEB_PLACEHOLDERS[1]]) });
+  assert.deepEqual(problems, ['alipay.web.app_private_key', 'alipay.web.alipay_public_key']);
+});
```

- [ ] **Step 2：看着它失败**：`node --test deploy/docker/entrypoint.test.js`，预期 28 条通过、1 条失败，失败的是「网页那组只填了一部分」。

- [ ] **Step 3：放实现**

```diff
--- a/deploy/docker/entrypoint.js
+++ b/deploy/docker/entrypoint.js
@@ -21,4 +21,6 @@ function loadYaml() {
 
 const ALIPAY_REQUIRED = ['app_id', 'app_private_key', 'alipay_public_key', 'seller_id', 'notify_url'];
+// 网页充值用的另一个支付宝应用，写在 alipay.web 下
+const ALIPAY_WEB = ['app_id', 'app_private_key', 'alipay_public_key'];
 
 const isBlank = (value) =>
@@ -70,4 +72,7 @@ function buildConfig(env, yaml = loadYaml()) {
   const alipay = base.alipay && typeof base.alipay === 'object' && !Array.isArray(base.alipay) ? base.alipay : {};
   for (const key of ALIPAY_REQUIRED) if (isBlank(alipay[key])) problems.push(`alipay.${key}`);
+  // 网页那组整组不填是网页充值还没开通，照常启动；只填一部分多半是漏了
+  const webMissing = ALIPAY_WEB.filter((key) => isBlank(alipay.web?.[key]));
+  if (webMissing.length < ALIPAY_WEB.length) problems.push(...webMissing.map((key) => `alipay.web.${key}`));
 
   // 下面这些是云端固定的设置，用户 YAML 里写了也会被覆盖
```

- [ ] **Step 4：看着它通过**：同一条命令，预期 29 条全过。

- [ ] **Step 5：勾上 tasks.md 的 2.1，提交**

```bash
git add deploy/docker openspec/changes/add-web-topup/tasks.md
git commit -m "容器启动前检查网页支付宝应用的配置" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4：网页的充值页和两个入口（tasks.md 3.1 到 3.5）

**文件：**
- 新建：`web/src/billing/lastOrder.ts`、`web/src/billing/useTopup.ts`、`web/src/pages/Billing.tsx`、`web/src/chat/NoCredits.tsx`
- 改：`web/src/App.tsx`、`web/src/pageTemplate.ts`、`web/src/pages/Settings.tsx`、`web/src/chat/Chat.tsx`、`web/src/chat/InlineChat.tsx`、`web/src/chat/store.tsx`、`web/src/analytics/events.ts`、`web/src/i18n.ts`、`web/src/theme.css`、`backend/src/analytics/events.json`（`billing_viewed` 加网页）
- 测试：`web/src/billing.test.tsx`（新）；改 `web/src/analytics/wiring.test.tsx`、`web/src/settings.test.tsx`、`web/src/comeback.test.tsx`、`web/src/pageTemplate.test.ts`、`web/src/sharedtexts.test.ts`、`web/src/calendar/Calendar.test.tsx`、`web/src/chat/Chat.test.tsx`、`web/src/chat/question.test.tsx`

**用到：** Task 2 的三个接口，和现成的 `GET /billing/quota`、`GET /billing/packages`、`GET /billing/orders`、`POST /billing/orders/:id/refund`。

**界面：** 对照 `mockups/billing.html` 编号 1 到 8（浅色、深色都看），和 `design.md` 里设置页、横幅那张线框的编号 1、2。底部付款按钮用现成的 `.builderpage`、`.stepfoot`，和新建插件页一样。

- [ ] **Step 1：放测试。** 旧测试先跟着改：

```diff
--- a/web/src/analytics/wiring.test.tsx
+++ b/web/src/analytics/wiring.test.tsx
@@ -15,4 +15,5 @@ const fetchMock = vi.fn();
 const sse = () => new Response('data: {"type":"done"}\n\n');
 let account: Record<string, unknown>;
+let points: number;
 const send = vi.fn(async (_body: string, _keepalive: boolean) => 204);
 
@@ -41,4 +42,5 @@ const chatRequest = () => fetchMock.mock.calls.find((c) => c[0] === '/api/chat/m
 beforeEach(() => {
   localStorage.clear();
+  points = 100;
   setLang('zh', false);
   account = {
@@ -53,5 +55,7 @@ beforeEach(() => {
     if (url === '/api/users/me') return json(account);
     if (url === '/api/users/me/settings') return json({ user: Object.assign(account, JSON.parse(init.body as string)) });
-    if (url === '/api/billing/quota') return json({ balance: 100 });
+    if (url === '/api/billing/quota') return json({ balance: points });
+    if (url === '/api/billing/packages') return json([]);
+    if (url === '/api/billing/orders') return json({ orders: [] });
     if (url === '/api/chat/messages' && method === 'POST') return sse();
     if (url.startsWith('/api/chat/messages')) return json([{ id: 's1', role: 2, content: '回复', createdAt: '2026-01-01T00:00:00Z' }]);
@@ -151,4 +155,14 @@ const triggers: Record<EventName, () => Promise<void>> = {
     expect(props('calendar_viewed')).toEqual([{ view: 'month' }, { view: 'month' }, { view: 'day' }]);
   },
+  billing_viewed: async () => {
+    await open('/settings');
+    await click(link(/^100 点/));
+    cleanup();
+    points = 0;
+    await open();
+    await click(link('点数不足，点击充值继续使用'));
+    expect(props('billing_viewed')).toEqual([{ from: 'settings' }, { from: 'banner' }]);
+    expect(props('screen_view').at(-1)).toEqual({ screen: '/billing', from: '/' });
+  },
 };
 
--- a/web/src/calendar/Calendar.test.tsx
+++ b/web/src/calendar/Calendar.test.tsx
@@ -399,5 +399,5 @@ describe('主页和聊天', () => {
       override = (url) => (url.startsWith('/api/billing') ? json({ balance: 0 }) : url.startsWith('/api/chat') ? json(history) : undefined);
       await openDay('24');
-      expect(screen.getByText('点数不足，请在手机 App 里充值')).toBeTruthy();
+      expect(screen.getByText('点数不足，点击充值继续使用')).toBeTruthy();
       expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
     });
--- a/web/src/chat/Chat.test.tsx
+++ b/web/src/chat/Chat.test.tsx
@@ -177,5 +177,5 @@ describe('聊天界面', () => {
     await waitFor(() => expect(input().disabled).toBe(true));
     expect(button().disabled).toBe(true);
-    expect(screen.getByText(t('noCreditsBanner'))).toBeTruthy();
+    expect(screen.getByText(t('chatNoCreditsBanner'))).toBeTruthy();
   });
 
--- a/web/src/chat/question.test.tsx
+++ b/web/src/chat/question.test.tsx
@@ -126,5 +126,5 @@ describe('插件在问的那句', () => {
     await reply({ type: 'error', code: 'insufficient_credits', message: '点数不足' });
     expect([lines().at(-1), document.querySelector('.msgs')!.scrollTop]).toEqual([Q, 1000]);
-    expect(document.body.textContent).toContain('点数不足，请在手机 App 里充值');
+    expect(document.body.textContent).toContain('点数不足，点击充值继续使用');
   });
 });
--- a/web/src/comeback.test.tsx
+++ b/web/src/comeback.test.tsx
@@ -353,5 +353,5 @@ describe('换回来就是最新的', () => {
     balance = 500;
     await comeBack();
-    expect(screen.queryByText(t('noCreditsBanner'))).toBeNull();
+    expect(screen.queryByText(t('chatNoCreditsBanner'))).toBeNull();
     expect(input().disabled).toBe(false);
   });
--- a/web/src/pageTemplate.test.ts
+++ b/web/src/pageTemplate.test.ts
@@ -11,5 +11,5 @@ describe('pageTemplate', () => {
   });
   it('固定页面原样', () => {
-    for (const p of ['/', '/settings', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new']) expect(pageTemplate(p)).toBe(p);
+    for (const p of ['/', '/settings', '/billing', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new']) expect(pageTemplate(p)).toBe(p);
     expect(pageTemplate('/settings/')).toBe('/settings');
   });
--- a/web/src/settings.test.tsx
+++ b/web/src/settings.test.tsx
@@ -86,5 +86,6 @@ describe('设置页', () => {
     expect(path()).toBe('/settings');
     expect(screen.getByText('128 点')).toBeTruthy();
-    expect(screen.getByText('充值请用手机 App')).toBeTruthy();
+    expect(screen.getByRole('link', { name: /128 点/ }).getAttribute('href')).toBe('/billing');
+    expect(document.body.textContent).not.toContain('手机 App');
     expect(document.body.textContent).not.toMatch(/语音|日历权限/);
     expect(screen.getByRole('link', { name: '用户协议' }).getAttribute('href')).toBe('https://curryxu.com/legal/terms');
--- a/web/src/sharedtexts.test.ts
+++ b/web/src/sharedtexts.test.ts
@@ -11,9 +11,10 @@ const shared = Object.keys(dict.zh).filter((k) => k in phone.zh) as (keyof typeo
 const different: string[] = [];
 
-it('复盘、新建插件的文字都在比', () => {
+it('复盘、新建插件、充值的文字都在比', () => {
   expect(Object.keys(builderZh).filter((k) => !(k in phone.zh)), '手机上改了名字或删掉的').toEqual([]);
   const missing = Object.keys(phone.zh).filter((k) => /^pluginBuilder/.test(k) && !(k in dict.zh));
   expect(missing).toEqual(['pluginBuilderScenePageNote']); // 怎么打开插件：网页的入口不一样，用自己的一句
   expect(shared.filter((k) => k.startsWith('review')).length).toBeGreaterThan(15);
+  expect(shared.filter((k) => /^(billing|refundRule)/.test(k)).length).toBeGreaterThan(40);
 });
 it.each(['zh', 'en'] as const)('%s：和手机一字不差', (lang) => {
```

新建 `web/src/billing.test.tsx`：

```tsx
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { setLang, t } from './i18n';
import { MemoryRouter } from './testRouter';
import { cookie, gone, LOGIN, resetSession, signIn } from './testSession';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const PAY = 'https://openapi.alipay.com/gateway.do?method=alipay.trade.page.pay';
// 支付宝跳回来的地址：订单号、金额、签名都是它自己加上的
const BACK = '/billing?charset=utf-8&out_trade_no=ap1web&method=alipay.trade.page.pay.return&total_amount=10.00&trade_no=2026123022001&sign=abc%2Bdef';
const CREATE = 'POST /api/billing/alipay/web-orders', ASK = 'GET /api/billing/alipay/orders/ap1web', REFUND = 'POST /api/billing/orders/9/refund';
const QUOTA = 'GET /api/billing/quota', PACKAGES = 'GET /api/billing/packages', RECORDS = 'GET /api/billing/orders';
const packages = [
  { code: 'starter', name: '入门包', points: 100, priceCents: 100 }, { code: 'standard', name: '标准包', points: 1200, priceCents: 1000 },
  { code: 'premium', name: '高级包', points: 3000, priceCents: 2500 }, { code: 'professional', name: '专业包', points: 5000, priceCents: 4000 },
];
const at = '2026-12-30T21:40:00'; // 不带时区：按这台电脑的时间写，测试在哪个时区跑都一样
const record = (over: object = {}) => ({ orderId: '9', packageName: '标准包', amountCents: 1000, points: 1200, paidAt: at, status: 'paid', refundable: true, reason: null, ...over });
const order = (status: string) => () => json({ orderId: '9', status, points: 1200, amountCents: 1000, paidAt: status === 'pending' ? null : at });
const me = {
  id: 'u1', isTestAccount: false, nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
};

let balance: number;
let records: ReturnType<typeof record>[];
let answers: Record<string, () => Response | Promise<Response>>; // 哪个请求换一种回答
const calls: string[] = [];
const count = (call: string) => calls.filter((c) => c === call).length;
const offline = () => { throw new TypeError('Failed to fetch'); };

const Probe = () => { const { pathname, search } = useLocation(); return <output data-testid="path">{pathname + search}</output>; };
const path = () => screen.getByTestId('path').textContent;
const wait = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const open = async (...where: string[]) => {
  render(<MemoryRouter initialEntries={where} initialIndex={where.length - 1}><App /><Probe /></MemoryRouter>);
  await wait();
};
const reopen = async (...where: string[]) => { cleanup(); await open(...where); };
const click = async (el: Element) => { fireEvent.click(el); await wait(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole('link', { name });
const pay = () => document.querySelector<HTMLButtonElement>('.stepfoot .primary')!;
const page = () => document.querySelector('.page')!.textContent!;
const told = () => screen.getByRole('alert').textContent;
// 按后退从支付宝回来：浏览器把离开时的页面原样恢复
const restored = async () => {
  await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
  await wait();
};
const comeBack = async () => { await wait(16_000); fireEvent.pointerMove(window); await wait(); };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  setLang('zh', true);
  balance = 128;
  records = [record()];
  answers = {};
  calls.length = 0;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url.startsWith(LOGIN)) return json({}, cookie.user ? 200 : 401);
    const call = `${init.method ?? 'GET'} ${new URL(url, 'http://x').pathname}`;
    calls.push(call);
    if (!cookie.user) return json({}, 401);
    if (answers[call]) return answers[call]();
    switch (call) {
      case 'GET /api/users/me': return json({ ...me, id: cookie.user });
      case QUOTA: return json({ balance, estimatedReplies: Math.floor(balance / 2) });
      case PACKAGES: return json(packages);
      case RECORDS: return json({ orders: records });
      case CREATE: return json({ orderId: '9', outTradeNo: 'ap1web', status: 'pending', amountCents: 1000, points: 1200, payUrl: PAY }, 201);
      case ASK: return order('pending')();
      case REFUND: return json({ status: 'refunded', amountCents: 1000, points: 1200 });
      case 'GET /api/tasks/7': return json({ id: '7', level: 4, title: '跑步', description: null, periodStart: '2026-12-30', periodEnd: '2026-12-30', status: 1, ancestors: [] });
      case 'GET /api/chat/messages': return json([{ id: 's1', role: 2, content: '早', createdAt: at }]);
      default: return json([]);
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('进入充值页', () => {
  it('Scenario 从横幅进来：再返回，回到主页', async () => {
    balance = 0;
    await open('/');
    await click(link('点数不足，点击充值继续使用'));
    expect(path()).toBe('/billing');
    await click(button('返回'));
    expect(path()).toBe('/');
  });

  it('Scenario 从设置页进来：再返回，回到设置页', async () => {
    await open('/settings');
    await click(link(/128 点/));
    expect(path()).toBe('/billing');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('Scenario 没有登录：先去登录，回来的地址就是这一页，支付宝带来的订单号也在里面', async () => {
    cookie.user = null;
    window.history.replaceState(null, '', BACK);
    await open(BACK);
    expect(gone).toHaveLength(1);
    expect(new URL(gone[0]).searchParams.get('next')).toBe(window.location.origin + BACK);
    signIn();
    await reopen(BACK);
    expect(page()).toContain('正在确认支付结果…');
  });

  it('Scenario 付完回来再点返回：回主页，不回支付宝；直接打开的也回主页', async () => {
    await open('/settings', BACK);
    await click(button('返回'));
    expect(path()).toBe('/');
    await reopen('/billing');
    await click(button('返回'));
    expect(path()).toBe('/');
  });
});

describe('余额、套餐和说明', () => {
  it('Scenario 刚打开', async () => {
    await open('/billing');
    expect(page()).toContain('128 点');
    expect(page()).toContain('≈ 64 条 AI 回复');
    expect(button(/标准包/).getAttribute('aria-pressed')).toBe('true');
    expect(button(/标准包/).textContent).toContain('推荐');
    expect(button(/专业包/).textContent).toContain('最划算');
    expect(pay().textContent).toBe('支付宝支付  ¥10（1200 点）');
    for (const k of ['billingExplainPoint1', 'billingExplainPoint3', 'refundRule1', 'refundRule4'] as const) expect(page()).toContain(t(k));
  });

  it('Scenario 换一个套餐：只是选中，不下单', async () => {
    await open('/billing');
    await click(button(/专业包/));
    expect(screen.getAllByRole('button', { pressed: true })).toEqual([button(/专业包/)]);
    expect(pay().textContent).toBe('支付宝支付  ¥40（5000 点）');
    expect(count(CREATE)).toBe(0);
  });

  it.each([
    ['套餐', PACKAGES, '套餐加载失败，点击重试'], ['余额', QUOTA, '余额加载失败，点击重试'], ['充值记录', RECORDS, '充值记录加载失败，点击重试'],
  ])('Scenario %s没取到：只在那一处说明，点一下只重取它', async (_name, call, text) => {
    answers[call] = () => json({ message: '服务器开小差了' }, 500);
    await open('/billing');
    expect(pay().disabled).toBe(call === PACKAGES);
    expect(screen.getAllByRole('button', { name: /加载失败/ })).toHaveLength(1);
    delete answers[call];
    const before = calls.length;
    await click(button(text));
    expect(calls.slice(before)).toEqual([call]);
    expect(page()).not.toContain('加载失败');
    expect(pay().disabled).toBe(false);
  });

  it('Scenario 刚在手机上充过：回来动一下鼠标，余额和记录更新，选好的套餐不变', async () => {
    records = [];
    await open('/billing');
    await click(button(/高级包/));
    balance = 1328;
    records = [record()];
    await comeBack();
    expect(page()).toContain('1328 点');
    expect(button('申请退款')).toBeTruthy();
    expect(button(/高级包/).getAttribute('aria-pressed')).toBe('true');
    answers[QUOTA] = offline;
    await comeBack();
    expect(page()).toContain('1328 点'); // 这次没取到：旧的留着，那一处能重试
    expect(button('余额加载失败，点击重试')).toBeTruthy();
  });

  it('英文界面', async () => {
    setLang('en', true);
    await open('/billing');
    expect(pay().textContent).toBe('Pay with Alipay  ¥10 (1200 points)');
    expect(page()).toContain('128 points');
    expect(page()).toContain('Refund policy');
  });
});

describe('去支付宝付款', () => {
  it('Scenario 扫码付款：按选中的套餐下单，在这个标签页打开支付宝', async () => {
    await open('/billing');
    await click(pay());
    expect(JSON.parse(fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')![1].body)).toEqual({ packageCode: 'standard' });
    expect(gone).toEqual([PAY]);
    expect([pay().disabled, pay().textContent]).toEqual([true, '正在打开支付宝…']);
    expect(button(/专业包/).disabled).toBe(true);
    expect(button('申请退款').disabled).toBe(true);
  });

  it('Scenario 连点两下：只生成一笔订单', async () => {
    await open('/billing');
    fireEvent.click(pay());
    fireEvent.click(pay());
    await wait();
    expect(count(CREATE)).toBe(1);
  });

  it('Scenario 断网时点付款：说没连上，留在这一页；网好了再点能去付', async () => {
    await open('/billing');
    await click(button(/专业包/));
    answers[CREATE] = offline;
    await click(pay());
    expect(told()).toBe('网络连接失败，请检查网络后重试');
    expect([path(), pay().textContent]).toEqual(['/billing', '支付宝支付  ¥40（5000 点）']);
    delete answers[CREATE];
    await click(pay());
    expect(gone).toEqual([PAY]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Scenario 还没开通：写服务端给的说明，不离开，记录照旧', async () => {
    answers[CREATE] = () => json({ message: '网页充值还没开通，请先用安卓手机上的 App 充值', code: 'web_topup_unavailable' }, 503);
    await open('/billing');
    await click(pay());
    expect(told()).toBe('网页充值还没开通，请先用安卓手机上的 App 充值');
    expect(gone).toEqual([]);
    expect(pay().disabled).toBe(false);
    expect(document.querySelectorAll('.tag.paid')).toHaveLength(1);
  });

  it('支付宝一直没打开（断网、按了停止）：10 秒后说一声，能再点', async () => {
    await open('/billing');
    await click(pay());
    await wait(9_000);
    expect(pay().disabled).toBe(true);
    await wait(1_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
    expect(pay().disabled).toBe(false);
  });

  it('下单还没回来就去了别的页面：不再把人带去付款', async () => {
    let answer!: (r: Response) => void;
    answers[CREATE] = () => new Promise((r) => { answer = r; });
    await open('/billing');
    await click(pay());
    await click(button('返回'));
    answer(json({ outTradeNo: 'ap1web', payUrl: PAY }, 201));
    await wait();
    expect([path(), gone]).toEqual(['/', []]);
  });

  it('本地开发没有付款页：已经到账了，直接写充值成功', async () => {
    answers[CREATE] = () => json({ orderId: '9', outTradeNo: 'ap1web', status: 'paid', amountCents: 1000, points: 1200 }, 201);
    answers[ASK] = order('paid');
    await open('/billing');
    await click(pay());
    expect(page()).toContain('充值成功，已获得 1200 点');
    expect([gone, pay().disabled]).toEqual([[], false]);
  });
});

describe('回来以后确认到账', () => {
  it('Scenario 付完回来：先写正在确认，确认到了写成功，余额和记录跟着更新', async () => {
    records = [];
    await open(BACK);
    expect(path()).toBe('/billing');
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    balance = 1328;
    records = [record()];
    await wait(2_000);
    expect(page()).toContain('充值成功，已获得 1200 点¥10.00 · 12-30 21:40');
    expect(page()).toContain('1328 点');
    expect(document.querySelectorAll('.tag.paid')).toHaveLength(1);
    const asked = count(ASK);
    await wait(60_000);
    expect(count(ASK)).toBe(asked);
  });

  it('Scenario 支付宝说成功但服务端没确认：不写充值成功，余额不变，每 2 秒问一次', async () => {
    await open(BACK);
    await wait(10_000);
    expect(count(ASK)).toBe(6);
    expect(page()).toContain('正在确认支付结果…');
    expect(page()).not.toContain('充值成功');
    expect(page()).toContain('128 点');
  });

  it('Scenario 一分钟还没确认到：写会自动到账，改成 10 秒问一次；确认到了写已到账', async () => {
    await open(BACK);
    await wait(58_000);
    expect(page()).toContain('正在确认支付结果…');
    await wait(2_000);
    expect(page()).toContain('支付结果还在确认中。如果你已经付款，点数会在确认后自动到账');
    const asked = count(ASK);
    await wait(120_000);
    expect(count(ASK) - asked).toBe(12);
    answers[ASK] = order('paid');
    await wait(10_000);
    expect(page()).toContain('点数已到账，已获得 1200 点');
  });

  it('一共问 11 分钟，还没有就不问了，说明留着', async () => {
    await open(BACK);
    await wait(665_000);
    const asked = count(ASK);
    await wait(60_000);
    expect(count(ASK)).toBe(asked);
    expect(page()).toContain('支付结果还在确认中');
  });

  it('中间没连上：接着问', async () => {
    answers[ASK] = offline;
    await open(BACK);
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功');
  });

  it('Scenario 刷新：看到成功以后再打开，是普通的充值页；还在确认时刷新，接着确认', async () => {
    await open(BACK);
    await reopen('/billing');
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功');
    await reopen('/billing');
    expect(page()).not.toContain('充值成功');
  });

  it('Scenario 回来时登录过期了：去登录，登录后接着确认这一笔', async () => {
    await open(BACK);
    cookie.user = null;
    await wait(2_000);
    expect(gone).toHaveLength(1);
    signIn();
    answers[ASK] = order('paid');
    await reopen('/billing');
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('还在确认时又去付一单：上一单的提示收起来，不再问', async () => {
    await open(BACK);
    await click(pay());
    expect(page()).not.toContain('正在确认');
    const asked = count(ASK);
    await wait(8_000);
    expect(count(ASK)).toBe(asked);
  });
});

describe('没付就回来', () => {
  const leave = async () => { await open('/billing'); await click(pay()); };

  it('Scenario 不想付了：按钮能再点，自己问一次，不写正在确认，也不说没能打开', async () => {
    await leave();
    await restored();
    await wait(30_000);
    expect(pay().disabled).toBe(false);
    expect(page()).not.toContain('正在确认');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(count(ASK)).toBe(1);
  });

  it('Scenario 付了款但按的是后退：写充值成功', async () => {
    await leave();
    answers[ASK] = order('paid');
    await restored();
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('浏览器重新打开这一页的，也问一次', async () => {
    await leave();
    answers[ASK] = order('paid');
    await reopen('/billing');
    expect(page()).toContain('充值成功');
  });

  it.each([['别人的或不存在的', () => json({ message: '订单不存在' }, 404)], ['关掉的', order('closed')], ['退款中的', order('refunding')], ['退过款的', order('refunded')]])(
    'Scenario 别人的订单号：%s，都是普通的充值页，不再问', async (_name, answer) => {
      answers[ASK] = answer;
      await open(BACK);
      expect(document.querySelector('[role=status]')!.textContent).toBe('');
      expect(page()).not.toContain('订单不存在');
      await reopen('/billing');
      expect(count(ASK)).toBe(1);
    });

  it('换了账号，或者退出登录又登录：不问上一个人的那一单', async () => {
    await leave();
    signIn('u2');
    await reopen('/billing');
    expect(count(ASK)).toBe(0);
    signIn();
    await reopen('/settings');
    await click(button(/退出登录/));
    await click(button('退出'));
    signIn();
    await reopen('/billing');
    expect(count(ASK)).toBe(0);
  });
});

describe('充值记录和申请退款', () => {
  const ask = async () => { await click(button('申请退款')); return within(screen.getByRole('dialog')); };

  it('每条写套餐、金额、点数、状态、时间；不能退的写原因', async () => {
    records = [
      record(), record({ orderId: '8', refundable: false, reason: 'used' }), record({ orderId: '7', refundable: false, reason: 'expired' }),
      record({ orderId: '6', refundable: false, reason: '新的原因' }), record({ orderId: '5', status: 'refunding', refundable: false, reason: 'refunding' }), record({ orderId: '4', status: 'refunded', refundable: false, reason: 'refunded' }),
    ];
    await open('/billing');
    const cards = [...document.querySelectorAll('.card')].map((c) => c.textContent!).filter((x) => x.startsWith('标准包'));
    const same = '¥10.00 · 1200 点12-30 21:40';
    expect(cards).toEqual([
      `标准包已付款${same}申请退款`, `标准包已付款${same}点数已被使用，不能退款`, `标准包已付款${same}已超过两个月，不能退款`,
      `标准包已付款${same}暂时不能退款`, `标准包退款中${same}`, `标准包已退款${same}`,
    ]);
  });

  it('Scenario 在网页上退手机上充的：确认框写清楚，确认后才退，退完重取', async () => {
    await open('/billing');
    const dialog = await ask();
    expect(screen.getByRole('dialog').textContent).toContain('退款 ¥10.00，款项退回你的原支付宝账户。将扣回这笔订单的 1200 点，退款后不能恢复。');
    expect(screen.getByRole('dialog').textContent).toContain(t('refundRule2'));
    expect(count(REFUND)).toBe(0);
    balance = 0;
    records = [record({ status: 'refunded', refundable: false, reason: 'refunded' })];
    await click(dialog.getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('退款成功：¥10.00 将退回你的支付宝账户');
    expect(count(REFUND)).toBe(1);
    expect(page()).toContain('当前余额0 点');
    expect(document.querySelectorAll('.tag.refunded')).toHaveLength(1);
  });

  it('Scenario 在确认框里改主意：不退', async () => {
    await open('/billing');
    await click((await ask()).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(count(REFUND)).toBe(0);
  });

  it('Scenario 支付宝没同意退：写原因，重取，还能再申请', async () => {
    answers[REFUND] = () => json({ message: '暂时无法退款，请稍后再试' }, 503);
    await open('/billing');
    const before = count(RECORDS);
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('暂时无法退款，请稍后再试');
    expect(count(RECORDS)).toBe(before + 1);
    expect(button('申请退款').disabled).toBe(false);
  });

  it('Scenario 退款结果还不确定：写正在处理', async () => {
    answers[REFUND] = () => json({ status: 'refunding', amountCents: 1000, points: 1200 });
    await open('/billing');
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('退款正在处理，到账后会更新记录');
  });

  it('退款没回来以前，不能付款，也不能退别的', async () => {
    records = [record(), record({ orderId: '8' })];
    let answer!: (r: Response) => void;
    answers[REFUND] = () => new Promise((r) => { answer = r; });
    await open('/billing');
    await click(screen.getAllByRole('button', { name: '申请退款' })[0]);
    await click(button('确认退款'));
    const buttons = () => [pay(), ...screen.getAllByRole('button', { name: '申请退款' })].map((b) => (b as HTMLButtonElement).disabled);
    expect(buttons()).toEqual([true, true, true]);
    answer(json({ status: 'refunded', amountCents: 1000, points: 1200 }));
    await wait();
    expect(buttons()).toEqual([false, false, false]);
  });

  it('Scenario 还没充过', async () => {
    records = [];
    await open('/billing');
    expect(page()).toContain('还没有充值记录');
  });
});

describe('充好以后，聊天的横幅', () => {
  it.each([['主页', '/'], ['任务详情', '/task/7']])('Scenario 从横幅去充值：回到%s，横幅没了，能直接输入', async (_name, where) => {
    balance = 0;
    await open(where);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
    await click(link('点数不足，点击充值继续使用'));
    await click(pay());
    answers[ASK] = order('paid');
    balance = 1200;
    await restored();
    await click(button('返回'));
    expect(path()).toBe(where);
    expect(screen.queryByRole('link', { name: /点数不足/ })).toBeNull();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(false);
  });
});
```

- [ ] **Step 2：看着它失败**

```bash
cd web && ./node_modules/.bin/vitest run src/billing.test.tsx src/analytics/wiring.test.tsx src/settings.test.tsx src/comeback.test.tsx src/pageTemplate.test.ts src/sharedtexts.test.ts src/calendar/Calendar.test.tsx src/chat/Chat.test.tsx src/chat/question.test.tsx
```

预期：9 个文件都有失败，52 条失败、197 条通过。

- [ ] **Step 3：放实现。** 四个新文件：

新建 `web/src/billing/lastOrder.ts`：

```ts
// 去支付宝付的是哪一单，留在这个标签页里，按账号分开：没付就按后退回来的，凭它问一次；登录过期去登录再回来，凭它接着问
const PREFIX = 'topup:';

// returned：已经从支付宝跳回来过，要一直问到有结果；没有的只问一次
export type LastOrder = { no: string; returned: boolean };

export function keepOrder(userId: string, order: LastOrder) {
  try {
    sessionStorage.setItem(PREFIX + userId, JSON.stringify(order));
  } catch { /* 存不下：按后退回来时没有提示，点数照样到账 */ }
}
export function keptOrder(userId: string): LastOrder | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(PREFIX + userId) ?? 'null') as LastOrder | null;
    return typeof kept?.no === 'string' ? kept : null;
  } catch {
    return null;
  }
}
// 只删问完的那一单：问的时候可能又下了一单
export const dropOrder = (userId: string, no: string) => { if (keptOrder(userId)?.no === no) sessionStorage.removeItem(PREFIX + userId); };
// 退出登录时全删
export const dropOrders = () => { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k); };
```

新建 `web/src/billing/useTopup.ts`：

```ts
// 付完款回来，这一单到没到账：只听服务端的，支付宝带回来的「成功」不看
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { dropOrder, keepOrder, keptOrder, LastOrder } from './lastOrder';

export type Order = { status: 'pending' | 'paid' | 'closed' | 'refunding' | 'refunded'; points: number; amountCents: number; paidAt: string | null };
// late：已经写过「还在确认中」，后来才确认到的
export type Topup = { is: 'confirming' | 'slow' } | { is: 'paid'; order: Order; late: boolean };

// 先每 2 秒问一次，满 1 分钟改成 10 秒一次，再问 10 分钟；还没有结果就不问了，到账不受影响
const FAST = 2_000, PATIENCE = 60_000, SLOW = 10_000, GIVE_UP = PATIENCE + 600_000;

export function useTopup(userId: string, onPaid: () => void) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const back = new URLSearchParams(search).get('out_trade_no'); // 支付宝跳回来时带的订单号
  // null 是没有要问的。每次都是新的一份，换了就重新问
  const [asking, setAsking] = useState<LastOrder | null>(() => (back ? { no: back, returned: true } : keptOrder(userId)));
  const [topup, setTopup] = useState<Topup | null>(() => (asking?.returned ? { is: 'confirming' } : null));
  const paid = useRef(onPaid);
  useEffect(() => { paid.current = onPaid; });

  // 订单号记下来，地址变回 /billing：刷新不会再来一遍，支付宝带来的金额和签名也不留在地址栏里
  useEffect(() => {
    if (!back) return;
    keepOrder(userId, { no: back, returned: true });
    navigate('/billing', { replace: true, state: { direct: true } }); // 上一页是支付宝，页头的返回要去主页
  }, [back, userId, navigate]);

  useEffect(() => {
    if (!asking) return;
    const { no, returned } = asking;
    const began = Date.now();
    let slow = false;
    let left = false;
    let timer: ReturnType<typeof setTimeout>;
    // 有结果了，这一单不用再问
    const settle = (next: Topup | null) => { dropOrder(userId, no); setTopup(next); };
    const ask = async () => {
      // 404 是别人的订单号，或者没有这一单；别的错当作还没问到
      const order = await api<Order>(`/billing/alipay/orders/${encodeURIComponent(no)}`).catch((e: ApiError) => (e.status === 404 ? null : undefined));
      if (left) return;
      if (order?.status === 'paid') {
        settle({ is: 'paid', order, late: slow });
        return paid.current();
      }
      if (order === null || (order && order.status !== 'pending')) return settle(null); // 关掉的、退过款的也当没这回事
      if (!returned) return; // 没付就回来的，问一次就够
      const spent = Date.now() - began;
      slow = spent >= PATIENCE;
      if (slow) setTopup({ is: 'slow' });
      if (spent < GIVE_UP) timer = setTimeout(() => void ask(), slow ? SLOW : FAST);
    };
    void ask();
    return () => { left = true; clearTimeout(timer); };
  }, [asking, userId]);

  return {
    topup,
    // 又去付了一单：上一单的提示收起来，不再问
    clear: () => { setAsking(null); setTopup(null); },
    // 按后退回来，浏览器原样恢复了这一页：再看看刚才去付的那一单
    again: () => {
      const kept = keptOrder(userId);
      setAsking(kept);
      setTopup(kept?.returned ? { is: 'confirming' } : null);
    },
  };
}
```

新建 `web/src/pages/Billing.tsx`：

```tsx
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, browser } from '../api';
import { keepOrder } from '../billing/lastOrder';
import { useTopup } from '../billing/useTopup';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { Dialog } from '../Dialog';
import { Key, t } from '../i18n';
import { useMounted } from '../useMounted';
import { PageHeader } from './PageHeader';

// 价格、点数、能不能退，都以服务端为准
type Package = { code: string; name: string; points: number; priceCents: number };
type Past = {
  orderId: string; packageName: string; amountCents: number; points: number; paidAt: string | null;
  status: 'paid' | 'refunding' | 'refunded'; refundable: boolean; reason: string | null;
};
const labels: Record<string, [Key, string]> = { standard: ['billingLabelRecommended', 'tag'], professional: ['billingLabelBestValue', 'tag value'] };
const statuses: Record<Past['status'], Key> = { paid: 'billingStatusPaid', refunding: 'billingStatusRefunding', refunded: 'billingStatusRefunded' };
const blocks: Record<string, Key> = { used: 'billingBlockUsed', expired: 'billingRefundExpired', unsupported_channel: 'billingBlockUnsupportedChannel' };
const points: Key[] = ['billingExplainPoint1', 'billingExplainPoint2', 'billingExplainPoint3'];
const rules: Key[] = ['refundRule1', 'refundRule2', 'refundRule3', 'refundRule4']; // 和用户协议第五条（五）一致
const yuan = (cents: number) => (cents / 100).toFixed(2);
const pad = (n: number) => String(n).padStart(2, '0');
function when(at: string | null) {
  if (!at) return '';
  const d = new Date(at);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const Lines = ({ of }: { of: Key[] }) => <ul className="rules">{of.map((k) => <li key={k}>{t(k)}</li>)}</ul>;

export function Billing({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { key, state } = useLocation();
  // 直接打开的、从支付宝回来的，没有可以回去的上一页
  const direct = key === 'default' || state?.direct === true;
  const quota = useLoad<{ balance: number; estimatedReplies: number }>('/billing/quota');
  const packages = useLoad<Package[]>('/billing/packages');
  const records = useLoad<{ orders: Past[] }>('/billing/orders');
  const { replies, loadQuota } = useChat();
  const reload = () => Promise.all([quota.reload(), records.reload(), loadQuota()]); // 最后一个：聊天那边「点数不足」的横幅也跟着变
  useComeback(reload);
  useChanged(replies, reload); // 主页那句回完了，点数才扣
  const { topup, clear, again } = useTopup(userId, () => void reload());

  const [picked, setPicked] = useState('standard');
  const list = packages.data ?? [];
  const chosen = list.find((p) => p.code === picked) ?? list[0];
  const [busy, setBusy] = useState<'pay' | 'refund' | null>(null); // 付款和退款，同一时间只做一件
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined); // 正在去支付宝，多久还没走成就算没打开
  const mounted = useMounted();
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  const [asking, setAsking] = useState<Past | null>(null);

  // 按后退从支付宝回来，浏览器会原样恢复离开时的样子：按钮要能再点
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      clearTimeout(leaving.current);
      setBusy(null);
      again();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  });

  useEffect(() => () => clearTimeout(leaving.current), []);

  const pay = async () => {
    setBusy('pay');
    setMessage(null);
    clear();
    try {
      const order = await api<{ outTradeNo: string; payUrl?: string }>('/billing/alipay/web-orders', 'POST', { packageCode: chosen.code });
      if (!mounted.current) return; // 等的时候人已经去了别的页面：不把他带走
      keepOrder(userId, { no: order.outTradeNo, returned: false });
      if (order.payUrl) {
        // 没走成的（断网、按了停止），人还在这一页：说一声，能再点
        leaving.current = setTimeout(() => {
          setBusy(null);
          setMessage({ text: t('billingOpenFailed'), failed: true });
        }, 10_000);
        return browser.go(order.payUrl);
      }
      again(); // 本地开发没有付款页，已经到账了
    } catch (e) {
      setMessage({ text: (e as ApiError).message, failed: true });
    }
    setBusy(null);
  };

  const refund = async (x: Past) => {
    setAsking(null);
    setBusy('refund');
    setMessage(null);
    try {
      const done = await api<{ status: string; amountCents: number }>(`/billing/orders/${x.orderId}/refund`, 'POST');
      setMessage({ text: done.status === 'refunded' ? t('billingRefundDone', { amount: yuan(done.amountCents) }) : t('billingRefundPending') });
    } catch (e) {
      setMessage({ text: (e as ApiError).message, failed: true });
    }
    await reload(); // 没退成也重取：可能是这一笔的点数刚被用掉
    setBusy(null);
  };

  // 哪一样没取到，就在它那一处说明，点一下只重取它；取到过的旧内容留着
  const part = (load: { data?: unknown; error?: string; reload: () => unknown }, failed: Key) =>
    load.error ? <button className="error" onClick={() => void load.reload()}>{t(failed)}</button> : load.data === undefined && <p className="weak">{t('loading')}</p>;

  return (
    <div className="page builderpage">
      <PageHeader title={t('billingPageTitle')} onBack={direct ? () => navigate('/', { replace: true }) : undefined} />
      <div className="topup grow">
        <div role="status">
          {topup && (
            <div className="card">
              {topup.is === 'paid' ? (
                <>
                  <div className="ok">{t(topup.late ? 'billingAdded' : 'billingTopUpSuccess', { points: topup.order.points })}</div>
                  <div className="weak">¥{yuan(topup.order.amountCents)} · {when(topup.order.paidAt)}</div>
                </>
              ) : t(topup.is === 'slow' ? 'billingPaymentPending' : 'billingConfirmingPayment')}
            </div>
          )}
        </div>
        <div className="card wallet">
          <div className="weak">{t('billingCurrentBalance')}</div>
          {quota.data && (
            <>
              <div className="big">{t('billingBalance', { balance: quota.data.balance })}</div>
              <div className="weak">{t('billingEstimatedReplies', { count: quota.data.estimatedReplies })}</div>
            </>
          )}
          {part(quota, 'billingBalanceFailedRetry')}
        </div>
        <div className="card row">
          <b className="alipay" aria-hidden>{t('billingAlipayIcon')}</b>
          <span className="grow">{t('billingPaymentMethod')}</span>
          <i aria-hidden>✓</i>
        </div>

        <h3>{t('billingSelectPackage')}</h3>
        {part(packages, 'billingPackagesFailedRetry')}
        <div className="packages">
          {list.map((p) => (
            <button key={p.code} aria-pressed={p === chosen} disabled={busy === 'pay'} onClick={() => setPicked(p.code)}>
              <span className="row between"><b>{p.name}</b>{labels[p.code] && <span className={labels[p.code][1]}>{t(labels[p.code][0])}</span>}</span>
              <span className="points">{t('billingPackagePoints', { points: p.points })}</span>
              <span className="weak">¥{p.priceCents / 100}</span>
            </button>
          ))}
        </div>

        <h3>{t('billingRecordsTitle')}</h3>
        <p className="weak">{t('billingRecordsSubtitle')}</p>
        {part(records, 'billingRecordsFailedRetry')}
        {records.data?.orders.length === 0 && <p className="weak">{t('billingRecordsEmpty')}</p>}
        {records.data?.orders.map((x) => (
          <div className="card" key={x.orderId}>
            <div className="row between"><b>{x.packageName}</b><span className={`tag ${x.status}`}>{t(statuses[x.status])}</span></div>
            <div className="small">{t('billingRecordLine', { amount: yuan(x.amountCents), points: x.points })}</div>
            <div className="weak">{when(x.paidAt)}</div>
            {x.status === 'paid' && (x.refundable
              ? <button className="refund" disabled={busy !== null} onClick={() => setAsking(x)}>{t('billingApplyRefund')}</button>
              : <div className="weak">{t(blocks[x.reason ?? ''] ?? 'billingBlockDefault')}</div>)}
          </div>
        ))}

        <div className="card explain">
          <b>{t('billingExplanationTitle')}</b>
          <Lines of={points} />
          <b>{t('billingRefundRulesTitle')}</b>
          <Lines of={rules} />
        </div>
      </div>
      <div className="stepfoot">
        {message && <p className={message.failed ? 'error' : undefined} role="alert">{message.text}</p>}
        <button className="primary pay" disabled={!chosen || busy !== null} onClick={() => void pay()}>
          {busy === 'pay' ? t('billingOpening') : chosen ? t('billingPayButtonWithPackage', { price: chosen.priceCents / 100, points: chosen.points }) : t('billingPayButton')}
        </button>
      </div>
      {asking && (
        <Dialog title={t('billingApplyRefund')} onClose={() => setAsking(null)}>
          <p>{t('billingRefundConfirmAmount', { amount: yuan(asking.amountCents) })}</p>
          <p>{t('billingRefundConfirmDeduct', { points: asking.points })}</p>
          <div className="weak">{t('billingRefundRulesTitle')}<Lines of={rules} /></div>
          <div className="actions">
            <button onClick={() => setAsking(null)} autoFocus>{t('cancel')}</button>
            <button className="error" onClick={() => void refund(asking)}>{t('billingConfirmRefund')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
```

新建 `web/src/chat/NoCredits.tsx`：

```tsx
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { t } from '../i18n';

// 点数用完时的横幅：点一下去充值
export const NoCredits = () => (
  <Link className="banner" to="/billing" onClick={() => record('billing_viewed', { from: 'banner' })}>{t('chatNoCreditsBanner')}</Link>
);
```

其余的改动：

```diff
--- a/backend/src/analytics/events.json
+++ b/backend/src/analytics/events.json
@@ -206,5 +206,5 @@
 
     "billing_viewed": {
-      "by": "client", "platforms": ["app"],
+      "by": "client", "platforms": ["app", "web"],
       "fields": { "from": { "type": "enum", "values": ["banner", "settings"] } }
     },
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -9,4 +9,5 @@ import { pageTemplate } from './pageTemplate';
 import { accountLanguage, afterSignIn } from './session';
 import { Settings as SettingsPatch, User } from './types';
+import { dropOrders } from './billing/lastOrder';
 import { ChatProvider } from './chat/store';
 import { Home } from './pages/Home';
@@ -17,4 +18,5 @@ import { Feedback } from './pages/Feedback';
 import { About } from './pages/About';
 import { Ask } from './pages/Ask';
+import { Billing } from './pages/Billing';
 import { PluginBuilder } from './pages/PluginBuilder';
 import { PluginDetail } from './pages/PluginDetail';
@@ -179,4 +181,5 @@ export function App() {
         if (userId.current === null) return;
         dropDrafts();
+        dropOrders();
         // 这个标签页睡着时错过的，醒来才收到：这期间可能又登录了，先问一声
         return void (Date.now() - Number(e.newValue) > 5000 ? comeBack() : signedOut());
@@ -217,5 +220,6 @@ export function App() {
   };
   const signOut = () => {
-    dropDrafts(); // 没保存的插件不留给下一个人
+    dropDrafts(); // 没保存的插件、去付过的那一单，都不留给下一个人
+    dropOrders();
     usage.tracker?.signingOut(); // 在退掉登录之前
     void logout().then(() => {
@@ -226,4 +230,5 @@ export function App() {
   const deleted = () => {
     dropDrafts();
+    dropOrders();
     usage.tracker?.forgetAll();
     testMode.leave();
@@ -281,4 +286,5 @@ export function App() {
         <Route path="/ask/:id" element={<Ask user={user} />} />
         <Route path="/review" element={<Review />} />
+        <Route path="/billing" element={<Billing userId={user.id} />} />
         <Route path="/plugins" element={<Plugins />} />
         <Route path="/plugins/new" element={<PluginBuilder userId={user.id} />} />
--- a/web/src/analytics/events.ts
+++ b/web/src/analytics/events.ts
@@ -22,4 +22,5 @@ export const EVENTS = {
   text_copied: { what: { type: 'enum', values: ['message', 'card', 'note', 'email'] } },
   calendar_viewed: { view: { type: 'enum', values: ['month', 'day'] } },
+  billing_viewed: { from: { type: 'enum', values: ['banner', 'settings'] } },
 } satisfies Record<string, Record<string, Field>>;
 
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -9,4 +9,5 @@ import { ReadAloud } from '../voice/ReadAloud';
 import { Composer } from './Composer';
 import { DraftState, NOTHING } from './draft';
+import { NoCredits } from './NoCredits';
 import { useChat } from './store';
 import { messageTime } from './time';
@@ -173,5 +174,5 @@ export function Messages({ user, home, taps = 0, question }: Pick<Props, 'user'
     <>
       <div className="row chatstate"><span className="weak grow">{chat.streaming ? chat.status || t('thinking') : t('idle')}</span><ReadAloud /></div>
-      {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
+      {chat.noCredits && <NoCredits />}
       <div className="msgs" ref={box} onScroll={(e) => {
         const el = e.currentTarget;
--- a/web/src/chat/InlineChat.tsx
+++ b/web/src/chat/InlineChat.tsx
@@ -5,4 +5,5 @@ import { Messages } from './Chat';
 import { Composer, keepFocus } from './Composer';
 import { DraftState } from './draft';
+import { NoCredits } from './NoCredits';
 import { useChat } from './store';
 
@@ -21,5 +22,5 @@ export function InlineChat({ context, hint, draft, user }: { context: Context; h
     <div className={open ? 'inlinechat open' : 'inlinechat'}>
       <button className="handle" aria-label={label} title={label} aria-expanded={open} onMouseDown={keepFocus} onClick={() => setOpen(!open)}>{open ? '▾' : '▴'}</button>
-      {open ? <Messages user={user} /> : noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
+      {open ? <Messages user={user} /> : noCredits && <NoCredits />}
       {/* 展开和收起都是同一个输入框：光标不跳走，手机键盘不收起来 */}
       <Composer context={context} hint={hint} draft={draft} />
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -278,5 +278,5 @@ function useChatState(reset: () => void) {
   }, [loadLatest, loadQuota, forgive, lastAnswered, append, update, answering, settled, recheck, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps
 
-  return { messages, hasMore, loading, placeRef, streaming, partial, status, failure, loadError, error: failure?.text || loadError, noCredits, replies, answered, draft, open, loadHistory, refresh, loadOlder, send, setVisible };
+  return { messages, hasMore, loading, placeRef, streaming, partial, status, failure, loadError, error: failure?.text || loadError, noCredits, replies, answered, draft, open, loadHistory, loadQuota, refresh, loadOlder, send, setVisible };
 }
 
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -12,5 +12,5 @@ const zh = {
   idle: '随时为您服务', thinking: '正在思考…', inputHint: '有什么想安排的…', hintDay: '跟秘书说说这一天…',
   hintTask: '跟秘书说说这条任务…', send: '发送', tooLong: '内容太长，请精简或分成几条说', noCreditsHint: '点数不足，请先充值',
-  noCreditsBanner: '点数不足，请在手机 App 里充值', smartGreeting: '智能问候',
+  smartGreeting: '智能问候',
   greetEvening: '好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。',
   greetEmpty: '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。',
@@ -23,5 +23,5 @@ const zh = {
   prevMonth: '上个月', nextMonth: '下个月', levelYear: '年', levelMonth: '月', levelWeek: '周',
   back: '返回', siteHome: 'curryxu.com 主页', termsTitle: '用户协议', privacyTitle: '隐私政策',
-  settingsTitle: '设置', defaultNickname: '用户', balance: '{balance} 点', topUpInApp: '充值请用手机 App',
+  settingsTitle: '设置', defaultNickname: '用户', balance: '{balance} 点',
   assistantAvatar: '秘书头像', assistantName: '秘书名字', changeNickname: '修改昵称', changeMyAvatar: '更换我的头像',
   pickMyAvatar: '选择我的头像', pickAssistantAvatar: '选择秘书头像', cancel: '取消', confirm: '确认', save: '保存', clear: '清除',
@@ -79,4 +79,15 @@ const zh = {
   aboutFeatureVoice: '语音交互', aboutFeatureVoiceHint: '语音输入与播报',
   pluginAskTitle: '提醒', pluginAskHint: '回一句就行', pluginAskGone: '没找到这个提醒，插件可能已经卸载或者改过了',
+  chatNoCreditsBanner: '点数不足，点击充值继续使用', billingPageTitle: '充值', billingSelectPackage: '选择套餐', billingPackagesFailedRetry: '套餐加载失败，点击重试', billingCurrentBalance: '当前余额', billingAlipayIcon: '支',
+  billingPaymentMethod: '支付方式：支付宝', billingPayButton: '支付宝支付', billingPayButtonWithPackage: '支付宝支付  ¥{price}（{points} 点）', billingBalance: '{balance} 点',
+  billingEstimatedReplies: '≈ {count} 条 AI 回复', billingRecordsTitle: '充值记录', billingRecordsSubtitle: '最近 10 条', billingRecordsFailedRetry: '充值记录加载失败，点击重试',
+  billingRecordsEmpty: '还没有充值记录', billingRecordLine: '¥{amount} · {points} 点', billingStatusPaid: '已付款', billingStatusRefunding: '退款中', billingStatusRefunded: '已退款',
+  billingBlockUsed: '点数已被使用，不能退款', billingRefundExpired: '已超过两个月，不能退款', billingBlockUnsupportedChannel: '这笔订单暂不支持退款', billingBlockDefault: '暂时不能退款',
+  billingExplanationTitle: '计费说明', billingExplainPoint1: '每次 AI 回复按实际内容自动扣点', billingExplainPoint2: '点数永久有效，不会过期', billingExplainPoint3: '新用户注册即赠 50 点',
+  billingRefundRulesTitle: '退款规则', billingConfirmingPayment: '正在确认支付结果…', billingAdded: '点数已到账，已获得 {points} 点', billingTopUpSuccess: '充值成功，已获得 {points} 点',
+  billingPaymentPending: '支付结果还在确认中。如果你已经付款，点数会在确认后自动到账', billingRefundDone: '退款成功：¥{amount} 将退回你的支付宝账户', billingRefundPending: '退款正在处理，到账后会更新记录',
+  billingApplyRefund: '申请退款', billingConfirmRefund: '确认退款', billingRefundConfirmAmount: '退款 ¥{amount}，款项退回你的原支付宝账户。',
+  billingRefundConfirmDeduct: '将扣回这笔订单的 {points} 点，退款后不能恢复。', billingLabelRecommended: '推荐', billingLabelBestValue: '最划算', billingPackagePoints: '{points} 点',
+  refundRule1: '付款后两个月内，且这笔充值的点数一点都没用过，才能整笔退款。', refundRule2: '退款金额为这笔订单的实际支付金额，退回原支付宝账户。', refundRule3: '赠送的点数不能退款，也不计入可退金额。', refundRule4: '点数先使用赠送的，再按充值时间由早到晚使用。',
   ...builderZh,
   // 只有网页才有的说明
@@ -89,4 +100,5 @@ const zh = {
   remindHereOn: '网页开着时，这台电脑也响。', remindHereOff: '这台电脑没有打开提醒。', remindHereGo: '去设置',
   pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
+  billingOpening: '正在打开支付宝…', billingOpenFailed: '没能打开支付宝，请检查网络后重试', billingBalanceFailedRetry: '余额加载失败，点击重试',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
 };
@@ -107,5 +119,5 @@ const en: Record<Key, string> = {
   hintDay: 'Tell your secretary about this day…', hintTask: 'Tell your secretary about this task…', send: 'Send',
   tooLong: "That's too long. Shorten it or split it into a few messages.", noCreditsHint: 'Not enough points. Top up first.',
-  noCreditsBanner: 'Out of points. Top up in the mobile app.', smartGreeting: 'Smart greeting',
+  smartGreeting: 'Smart greeting',
   greetEvening: 'How did today go? I can sum it up for you, and we can check what to prepare for tomorrow.',
   greetEmpty: "Good morning! Nothing planned for today yet. Tell me what you'd like to do and I'll plan it.",
@@ -119,5 +131,5 @@ const en: Record<Key, string> = {
   levelMonth: 'Month', levelWeek: 'Week',
   siteHome: 'curryxu.com home page', termsTitle: 'Terms of Service', privacyTitle: 'Privacy Policy',
-  settingsTitle: 'Settings', defaultNickname: 'User', balance: 'Points: {balance}', topUpInApp: 'Top up in the mobile app',
+  settingsTitle: 'Settings', defaultNickname: 'User', balance: 'Points: {balance}',
   assistantAvatar: 'Assistant avatar', assistantName: 'Assistant name', changeNickname: 'Change nickname',
   changeMyAvatar: 'Change my avatar', pickMyAvatar: 'Choose your avatar', pickAssistantAvatar: "Choose the assistant's avatar",
@@ -187,4 +199,25 @@ const en: Record<Key, string> = {
   aboutFeatureVoice: 'Voice', aboutFeatureVoiceHint: 'Voice input and replies',
   pluginAskTitle: 'Reminder', pluginAskHint: 'Just reply here', pluginAskGone: 'This reminder is gone. The plugin may have been removed or changed.',
+  chatNoCreditsBanner: 'Out of points. Tap to top up and keep going.', billingPageTitle: 'Top up', billingSelectPackage: 'Choose a package', billingPackagesFailedRetry: "Couldn't load packages. Tap to retry.",
+  billingCurrentBalance: 'Current balance', billingAlipayIcon: 'A', billingPaymentMethod: 'Payment method: Alipay', billingPayButton: 'Pay with Alipay',
+  billingPayButtonWithPackage: 'Pay with Alipay  ¥{price} ({points} points)', billingBalance: '{balance, plural, one{{balance} point} other{{balance} points}}',
+  billingEstimatedReplies: '≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}', billingRecordsTitle: 'Top-up history', billingRecordsSubtitle: 'Last 10',
+  billingRecordsFailedRetry: "Couldn't load history. Tap to retry.", billingRecordsEmpty: 'No top-up history yet', billingRecordLine: '¥{amount} · {points} points',
+  billingStatusPaid: 'Paid', billingStatusRefunding: 'Refunding', billingStatusRefunded: 'Refunded', billingBlockUsed: "Points have been used, so this can't be refunded",
+  billingRefundExpired: "More than two months have passed, so this can't be refunded", billingBlockUnsupportedChannel: "This order doesn't support refunds",
+  billingBlockDefault: "This can't be refunded right now", billingExplanationTitle: 'How billing works',
+  billingExplainPoint1: 'Points are deducted for each AI reply based on content', billingExplainPoint2: 'Points never expire',
+  billingExplainPoint3: 'New users get 50 free points on sign-up', billingRefundRulesTitle: 'Refund policy', billingConfirmingPayment: 'Confirming payment…',
+  billingAdded: 'Points added: +{points}', billingTopUpSuccess: 'Top-up successful: +{points} points',
+  billingPaymentPending: 'Payment is still being confirmed. If you paid, points will arrive once confirmed.',
+  billingRefundDone: 'Refund successful: ¥{amount} will go back to your Alipay account',
+  billingRefundPending: "Refund is being processed. The record will update when it's done.", billingApplyRefund: 'Request refund', billingConfirmRefund: 'Confirm refund',
+  billingRefundConfirmAmount: 'Refund ¥{amount}. The money goes back to your original Alipay account.',
+  billingRefundConfirmDeduct: "{points} points from this order will be deducted and can't be restored after the refund.", billingLabelRecommended: 'Best pick',
+  billingLabelBestValue: 'Best value', billingPackagePoints: '{points, plural, one{{points} point} other{{points} points}}',
+  refundRule1: 'A full refund is only possible within two months of payment, and only if none of the points from this top-up have been used.',
+  refundRule2: 'The refund equals the amount actually paid for the order and goes back to your original Alipay account.',
+  refundRule3: "Bonus points are not refundable and don't count toward the refund amount.",
+  refundRule4: 'Bonus points are used first, then purchased points from earliest to latest top-up.',
   ...builderEn,
   voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s', voiceRecordingNow: 'Recording',
@@ -196,4 +229,5 @@ const en: Record<Key, string> = {
   remindHereOn: 'This computer rings too while the site is open.', remindHereOff: "Reminders aren't turned on for this computer.", remindHereGo: 'Settings',
   pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
+  billingOpening: 'Opening Alipay…', billingOpenFailed: "Couldn't open Alipay. Check your connection and try again.", billingBalanceFailedRetry: "Couldn't load your balance. Tap to retry.",
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
   deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
--- a/web/src/pageTemplate.ts
+++ b/web/src/pageTemplate.ts
@@ -1,4 +1,4 @@
 // 把地址换成 App.tsx 里声明的路由模板，编号不出本机
-const FIXED = ['/', '/settings', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new'];
+const FIXED = ['/', '/settings', '/billing', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new'];
 
 export function pageTemplate(pathname: string): string {
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -1,4 +1,5 @@
 import { ReactNode, useEffect, useRef, useState } from 'react';
 import { Link } from 'react-router-dom';
+import { record } from '../analytics/usage';
 import { api, deleteAccount, LOGIN_URL } from '../api';
 import { AI_AVATARS, Avatar, AvatarKind, USER_AVATARS } from '../avatar';
@@ -95,11 +96,11 @@ export function Settings({ user, save, onLogout, onDeleted, onExpired, onSwitchT
       {notice && <p className="weak" role="status">{notice}</p>}
       <div className="card group">
-        <div className="kv">
+        <Link className="kv" to="/billing" onClick={() => record('billing_viewed', { from: 'settings' })}>
           <span>
             {quota.data ? t('balance', { balance: quota.data.balance }) : quota.error ?? t('loading')}
             {quota.data && <span className="weak hint">{t('settingsEstimatedReplies', { count: quota.data.estimatedReplies })}</span>}
           </span>
-          <span className="weak">{t('topUpInApp')}</span>
-        </div>
+          {chevron}
+        </Link>
       </div>
       <div className="card group">
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -1,8 +1,10 @@
 :root{--background:#F7F8F8;--card:#FFF;--subtle:#F3F4F5;--border:#E6E6E6;--text:#0F1011;--text2:#5B6068;--weak:#6B7078;
   --primary:#4F6AF0;--on-primary:#FFF;--danger:#EF4444;--warning-soft:#F59E0B1A;
-  --success:#10B981;--warning:#F59E0B;--primary-soft:#4F6AF01A;color-scheme:light dark}
+  --success:#10B981;--warning:#F59E0B;--primary-soft:#4F6AF01A;--success-soft:#10B9811A;
+  --ink:#0F1011;--on-ink:#FFF;--on-ink-weak:#FFFFFFB3;--alipay:#1677FF;--on-alipay:#FFF;color-scheme:light dark}
 @media (prefers-color-scheme:dark){:root{--background:#0F1011;--card:#191A1B;--subtle:#232427;--border:#23252A;--text:#F7F8F8;
   --text2:#D0D6E0;--weak:#8A8F98;--primary:#8296F7;--on-primary:#0F1011;--danger:#F87171;--warning-soft:#FBBF2429;
-  --success:#34D399;--warning:#FBBF24;--primary-soft:#8296F729}}
+  --success:#34D399;--warning:#FBBF24;--primary-soft:#8296F729;--success-soft:#34D39929;
+  --ink:#2A2C31;--on-ink:#F7F8F8;--on-ink-weak:#F7F8F8B3}}
 *{box-sizing:border-box}
 body{margin:0;background:var(--background);color:var(--text);font:400 15px/1.5 system-ui,"PingFang SC",sans-serif}
@@ -44,5 +46,5 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 /* 触屏上字小于 16 像素时，iPhone 一点输入框就把整页放大，「发送」跑到屏幕外，键盘收起来也不恢复 */
 @media (pointer:coarse){input,textarea,select,select.chip,.grower{font-size:16px}.grower,.grower textarea{max-height:122px}}
-.banner{background:var(--warning-soft);padding:8px 16px;font-size:13px}
+.banner{background:var(--warning-soft);padding:8px 16px;font-size:13px}a.banner{display:block;color:inherit}
 /* 测试模式：横条占掉顶部，页面用剩下的高度 */
 .testmode{height:100dvh;display:flex;flex-direction:column}
@@ -225,2 +227,16 @@ input[type=checkbox].switch{appearance:none;flex:none;position:relative;width:44
 .toast{max-width:480px;padding:8px 16px;border-radius:12px;background:var(--text);color:var(--card);font-size:13px}
 @media (prefers-color-scheme:dark){.toast{border:1px solid var(--border);background:var(--subtle);color:var(--text)}}
+/* 充值页。支付宝蓝是它的品牌色，深浅色一样 */
+.topup{padding:4px 16px 16px;overflow-wrap:anywhere}.topup b,.packages .points,.big{font-weight:600}.topup h3{margin:16px 0 0;font-size:17px}.topup>p{margin:4px 0}
+.topup .ok{font-size:inherit;font-weight:600}.topup .tag{margin:0;padding:2px 8px;border-radius:8px}
+.wallet{padding:20px;border-color:var(--ink);background:var(--ink);color:var(--on-ink)}.wallet .weak{color:var(--on-ink-weak)}.wallet button{padding:0;color:inherit;text-decoration:underline}
+.big{font-size:32px;line-height:1.2}
+.alipay{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:var(--alipay);color:var(--on-alipay)}.alipay~i{font-style:normal;color:var(--alipay)}
+.packages{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}.packages .weak{display:block}.packages .points{display:block;font-size:17px;line-height:1.3}
+.packages button{padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--card);color:var(--text);text-align:left}
+.packages button[aria-pressed=true]{border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary);background:var(--primary-soft)}
+.packages .tag{flex:none;background:var(--primary);color:var(--on-primary)}.packages .tag.value{background:var(--warning)}
+.topup .tag.paid{background:var(--success-soft);color:var(--success)}.topup .tag.refunding{background:var(--warning-soft);color:var(--warning)}
+.refund{display:block;margin:0 -8px 0 auto;color:var(--primary);font-weight:600}
+.explain{border:0;background:var(--subtle);color:var(--text2);font-size:13px}.explain b{color:var(--text);font-size:15px}.rules{margin:4px 0 12px;padding-left:18px}.rules:last-child{margin-bottom:0}
+.stepfoot button.pay{min-height:48px;background:var(--alipay);color:var(--on-alipay)}.stepfoot p{margin:0;font-size:13px}
```

- [ ] **Step 4：看着它通过**

```bash
cd web && ./node_modules/.bin/vitest run && ./node_modules/.bin/tsc -b --noEmit --force && ./node_modules/.bin/oxlint
cd ../backend && ./node_modules/.bin/vitest run src/analytics
```

预期：网页 46 个文件、1231 条全过；类型检查和 lint 没有输出；后端 `src/analytics` 9 个文件、261 条全过（它会拿网页的路由和事件对照清单）。

- [ ] **Step 5：勾上 tasks.md 的 3.1 到 3.5，提交**

```bash
git add web/src backend/src/analytics/events.json openspec/changes/add-web-topup/tasks.md
git commit -m "网页的充值页，横幅和设置页都能进去" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5：文档（tasks.md 2.2、4.1）

- [ ] **Step 1：照下面改。** 主线上的归档 PR #161 也改过 `openspec/prd.md`、`arch.md`、`design.md`；打不上的地方照意思改，不要把它改过的说法改回去。

````diff
--- a/README.md
+++ b/README.md
@@ -8,3 +8,3 @@
 
-电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。也能语音输入（点一下开始、再点一下结束）和朗读回复。电脑上开着网页时能到点弹通知（任务开始、插件到点），默认关，在设置里打开；关了网页就不响，手机照常响。充值还没有，写入系统日历只有手机能做。
+电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。也能语音输入（点一下开始、再点一下结束）和朗读回复。电脑上开着网页时能到点弹通知（任务开始、插件到点），默认关，在设置里打开；关了网页就不响，手机照常响。充值在支付宝自己的网页上付（要先和支付宝签好网页收款、填好配置）。写入系统日历只有手机能做。
 
@@ -54,3 +54,3 @@
 - 账号由独立的登录服务管理（curryxu 仓库）：秘书只用公钥校验它签发的令牌，不保存邮箱和密码。
-- 点数计费：按每次回复的输出量扣点，注册赠送 50 点；4 档充值套餐，Android 用支付宝 App 支付，付款由服务端验签后才入账。
+- 点数计费：按每次回复的输出量扣点，注册赠送 50 点；4 档充值套餐，Android 用支付宝 App 支付，网页在支付宝的付款页上付，付款由服务端验签后才入账。
 - 自助退款：付款后两个月内、该笔点数一点没用，可在充值页一键原路退回。
--- a/backend/SETUP.md
+++ b/backend/SETUP.md
@@ -82,3 +82,3 @@ deploy/release.sh       # 之后每次发版（本仓库合并到 main 后由 Gi
 
-## 8. 支付（支付宝 App 支付，仅 Android）
+## 8. 支付（支付宝：Android App 和网页）
 
@@ -98,4 +98,5 @@ App 下单后由后端向支付宝要一个签好名的支付串，手机上的
 
-- **接口**（都在 `/api` 下）：`GET /api/billing/packages`（套餐）、`POST /api/billing/alipay/orders`（下单，返回 `orderStr`）、`GET /api/billing/alipay/orders/:id`（查自己的订单）、`POST /api/billing/alipay/notify`（支付宝回调，不需要登录，靠验签保护）。订单 30 分钟内不付款就关闭；通知漏了也不要紧，后端每分钟会向支付宝查询还没结果的订单。
+- **接口**（都在 `/api` 下）：`GET /api/billing/packages`（套餐）、`POST /api/billing/alipay/orders`（手机下单，返回 `orderStr`）、`POST /api/billing/alipay/web-orders`（网页下单，返回付款地址 `payUrl`）、`GET /api/billing/alipay/orders/:id`（按订单标识或订单号查自己的订单）、`POST /api/billing/alipay/notify`（支付宝回调，不需要登录，靠验签保护）。订单 30 分钟内不付款就关闭；通知漏了也不要紧，后端每分钟会向支付宝查询还没结果的订单。
 - **退款**：用户在 App 充值页对符合条件的订单（付款后两个月内、点数一点没用）点「申请退款」，系统先扣点数再向支付宝退全款（接口 `GET /billing/orders`、`POST /billing/orders/:id/refund`）。你在支付宝商家平台手动全额退款也可以，支付宝的 `TRADE_CLOSED` 通知会让后端自动扣回点数；部分退款和通知没送达的情况，以及「退款中」「退款失败」的处理，见 `deploy/README.md` 的“退款”一节。
+- **网页**：用另一个支付宝应用，写在 `alipay.web` 下（`app_id`、`app_private_key`、`alipay_public_key`），商家号、网关、通知地址和上面共用。整组不写也能启动，网页下单会回「还没开通」；只写一部分拒绝启动。本地开发（`dev_test`）不用写，网页上点付款直接到账。
 - **手机端联调**：沙箱要用沙箱版支付宝和沙箱买家账号，并且用 `--dart-define=ALIPAY_SANDBOX=true` 构建 App（见 `frontend` 的 `AppConfig.alipaySandbox`）；正式包不要加这个参数。
--- a/backend/config.example.yaml
+++ b/backend/config.example.yaml
@@ -123,2 +123,7 @@ alipay:
   # gateway: "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
+  # 网页充值用的另一个支付宝应用，商家号、网关、通知地址和上面共用。整组不写是还没开通；要写就三项都写
+  # web:
+  #   app_id: "YOUR_ALIPAY_WEB_APP_ID"
+  #   app_private_key: "YOUR_ALIPAY_WEB_APP_PRIVATE_KEY"
+  #   alipay_public_key: "YOUR_ALIPAY_WEB_PUBLIC_KEY"
 
--- a/deploy/README.md
+++ b/deploy/README.md
@@ -641,5 +641,24 @@ deploy/restart.sh          # 容器启动时才读配置，所以要滚动重启
 
+**开通网页充值**（可选。没做以前，网页的充值页照常打开，点付款会说「网页充值还没开通」）：网页用支付宝的「AI 网页应用收款」，要单独签约、单独建一个应用，钱还是进同一个支付宝账号。
+
+1. 截三张图：首页（`https://mysecretary.curryxu.com`）、商品页（充值页里四个套餐那一段）、支付页（充值页里「支付方式：支付宝」和付款按钮，是等着付款的样子，不是付完以后的）。
+2. 在支付宝商家平台给收款的那个账号签「AI 网页应用收款」，交这三张图；用 `alipay-aipay` skill 办也行（对 Agent 说「开通 AI 网页应用收款」）。能不能通过、要不要补材料，由支付宝审核。
+3. 在开放平台新建一个网页应用，生成 RSA2 密钥、上传应用公钥、换回支付宝公钥，做法和手机应用一样。它的 `app_id` 不能和手机应用的相同。
+4. 把线上现在的配置拉下来当底稿，在 `alipay:` 下面加 `web:` 三项（样子见 `deploy/secrets.example.yaml`），再上传、重启。不要直接用本机的旧文件：上传是整份覆盖。
+
+   ```bash
+   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
+     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
+   # 编辑好以后：
+   deploy/deploy.sh secrets && deploy/restart.sh
+   ```
+
+   三项要么都填，要么都不填；只填了一部分，容器起不来，日志里点名缺哪一项。
+5. 用另一个支付宝账号在电脑上付 ¥1（自己付给自己会失败），看到点数到账，再在充值记录里申请退款，看到钱退回；手机浏览器里也试一次。
+
+停用：删掉 `web:` 那三项，上传、重启。付了款还没确认的网页订单会一直停在待支付，这期间也退不了网页上充的；填回来以后自动查到、入账。**有了网页订单以后，不要回滚到没有网页充值的版本**：那一版会拿手机应用去查网页的订单，查不到就把它关掉，付过的钱要靠支付宝的通知或手工才能对上。
+
 **沙箱与正式环境切换**：沙箱用的是另一套 `app_id`、私钥、支付宝公钥、`seller_id`，再加上 `gateway: https://openapi-sandbox.dl.alipaydev.com/gateway.do`；切回正式环境就换回正式那一套并删掉 `gateway` 这一行。每次切换都是上面两条命令。没有"同时支持两个环境"，一次只能是其中一个。
 
-**通知地址**：支付宝服务器会 POST 到 `notify_url`。这个接口不需要登录，靠验签保护；后端处理完才回纯文本 `success`，签名或订单信息对不上回 `fail`（支付宝会在之后大约一天里按递增的间隔重发）。所以防火墙 / 安全组必须允许公网访问 ALB 的 443（现状就是如此）。通知没送到也没关系：后端每分钟会主动向支付宝查询超过 1 分钟还没付款结果的订单，超过 30 分钟未付款的订单会先让支付宝关闭交易再关闭本地订单。
+**通知地址**：支付宝服务器会 POST 到 `notify_url`，手机和网页的付款都用这一个。这个接口不需要登录，靠验签保护；后端处理完才回纯文本 `success`，签名或订单信息对不上回 `fail`（支付宝会在之后大约一天里按递增的间隔重发）。所以防火墙 / 安全组必须允许公网访问 ALB 的 443（现状就是如此）。通知没送到也没关系：后端每分钟会主动向支付宝查询超过 1 分钟还没付款结果的订单，超过 30 分钟未付款的订单会先让支付宝关闭交易再关闭本地订单。
 
--- a/deploy/secrets.example.yaml
+++ b/deploy/secrets.example.yaml
@@ -33,2 +33,8 @@ alipay:
   # gateway: https://openapi-sandbox.dl.alipaydev.com/gateway.do
+  # 网页充值用的另一个支付宝应用，商家号、网关、通知地址和上面共用。整组不写是还没开通，照常启动；要写就三项都写。
+  # 怎么签约、怎么开通见 deploy/README.md 的"开通网页充值"。
+  # web:
+  #   app_id: "YOUR_ALIPAY_WEB_APP_ID"
+  #   app_private_key: YOUR_ALIPAY_WEB_APP_PRIVATE_KEY
+  #   alipay_public_key: YOUR_ALIPAY_WEB_PUBLIC_KEY
 
--- a/docs/alipay-integration.md
+++ b/docs/alipay-integration.md
@@ -17,2 +17,4 @@
 
+上面是手机的。网页充值用同一个支付宝账号下的另一个应用（AI 网页应用收款，接口 `alipay.trade.page.pay`，电脑和手机浏览器都用它），要另外签约；行为见 `billing/alipay-web-pay`（变更 [`add-web-topup`](../openspec/changes/add-web-topup/proposal.md)），怎么开通见 [`deploy/README.md`](../deploy/README.md) 的「开通网页充值」。
+
 ## 2. 官方资料
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -48,2 +48,3 @@ flowchart LR
   App -- "拉起支付" --> Pay
+  Browser -- "打开付款页" --> Alipay
   Alipay -- "异步通知" --> ALB
@@ -159,2 +160,3 @@ sequenceDiagram
 - **只认支付宝服务器的验签通知**（或后端主动向支付宝查询的结果），App 自己报告的「成功」不算数。
+- **网页**：`POST /billing/alipay/web-orders` 返回付款地址，浏览器在同一个标签页打开它，付完由支付宝带着订单号跳回 `/billing`，网页再按订单号查状态；支付宝带回来的「成功」同样不算数。网页用另一个支付宝应用（`alipay.web`），查单、退款、验通知都按订单的平台挑应用，没配置时网页下单返回「还没开通」。
 - 兜底：每分钟向支付宝查询超过 1 分钟还没结果的订单；订单 30 分钟未付款就先让支付宝关闭交易再关闭本地订单。
--- a/docs/configuration.md
+++ b/docs/configuration.md
@@ -47,2 +47,3 @@
 | `alipay.gateway` | 不写 | 不写 | 不写 = 正式环境；沙箱联调写 `https://openapi-sandbox.dl.alipaydev.com/gateway.do` |
+| `alipay.web.app_id`、`app_private_key`、`alipay_public_key` | 不写 | 和支付宝签好网页收款以后填 | 网页充值用的另一个支付宝应用，商家号、网关、通知地址和手机共用。整组不写 = 网页充值还没开通；只写一部分后端拒绝启动并点名缺哪项。步骤见 [`deploy/README.md`](../deploy/README.md) 的「开通网页充值」 |
 | `batch_compute.window_start_hour`、`window_end_hour` | 默认 2、5 | 默认 2、5 | 聊天暂停的窗口（小时，含起不含止）；两个值相同等于关掉它 |
@@ -116,2 +117,3 @@ keyPassword=……
 | `alipay.gateway` | 否 | 沙箱才写 |
+| `alipay.web.app_id`、`app_private_key`、`alipay_public_key` | 否 | 网页充值用，要写就三项都写；`app_id` 不能和上面的一样 |
 | `feishu.app_id` | 飞书笔记启用时必填 | 飞书开放平台企业自建应用的 App ID（`cli_` 开头） |
--- a/docs/database.md
+++ b/docs/database.md
@@ -131,3 +131,3 @@ erDiagram
 | `user_id`、`package_id` | 谁买的、买的哪个套餐（可空） |
-| `platform`、`channel` | `ios` / `android`；`apple_iap` / `alipay` |
+| `platform`、`channel` | `ios` / `android` / `web`（查单和退款按它挑支付宝应用）；`apple_iap` / `alipay` |
 | `channel_order_id` | 支付宝的商户订单号 `out_trade_no`（苹果是交易号） |
--- a/docs/local-development.md
+++ b/docs/local-development.md
@@ -165,3 +165,3 @@ adb install -r build/app/outputs/flutter-apk/app-release.apk
 | 聊天返回「系统正在为你计算今日安排，请稍后再试」 | 02:00–05:00 是夜间排期窗口，聊天暂停。本地调试可把 `batch_compute.window_start_hour` 和 `window_end_hour` 设成同一个值关掉它 |
-| 聊天提示余额不足（402） | 新用户赠 50 点；用完了就在 App 里充值（`dev_test` 直接到账） |
+| 聊天提示余额不足（402） | 新用户赠 50 点；用完了就在 App 或网页里充值（`dev_test` 直接到账） |
 | 充值页没有套餐 | 没执行上面「灌入充值套餐」的两个 SQL |
--- a/openspec/arch.md
+++ b/openspec/arch.md
@@ -20,2 +20,3 @@ flowchart LR
   App -- "拉起支付" --> Alipay["支付宝"]
+  Browser -- "打开付款页" --> Alipay
   Alipay -- "异步通知" --> ALB
@@ -47,3 +48,3 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 | `calendar-sync` | 记录客户端写系统日历的结果 | `/calendar-sync` | - |
-| `billing` | 点数账户和流水、套餐、订单；`alipay/` 下是支付宝下单、验签、对账、退款；Apple IAP 验证 | `/billing` | - |
+| `billing` | 点数账户和流水、套餐、订单；`alipay/` 下是支付宝下单、验签、对账、退款，手机和网页各用一个支付宝应用，按订单的平台挑；Apple IAP 验证 | `/billing` | - |
 | `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；账号连接服务（AES-256-GCM 加密存储凭证、PKCE OAuth）；`plugins/ai-news/` 是每日AI新闻；`plugins/feishu-notes/` 是飞书笔记；`plugins/goal-plans/` 是拆解方案（方案文件检查、`GoalPlanProvider` 生成、只读方案目录 `GoalPlanCatalog` 和「按方案填任务」纯函数，供聊天模块和夜间排期使用）；测试账户按主人名单派生可见的插件；`plugins/recipes/` 是用户自建插件（插件包检查、通用执行器 `RecipeProvider`、新建时的用途和例子 `recipe-purposes.ts`、到点提醒的写法和最近一次该响是哪天 `recipe-remind.ts`、预览和试写、记录本服务 `RecipeRecordsService`）；`PluginDirectory` 按请求聚合官方插件和当前用户的自建插件 | `/plugins` | `billing`、`test-account`（只读名单） |
@@ -73,3 +74,3 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
-单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件、插件的提问页）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`reminders/`（电脑上的到点提醒：什么时候响、定时、弹通知、开关）、`api.ts`（请求和令牌刷新）、`crash.ts`（崩溃上报，不带凭证）、`analytics/`（使用统计的队列、会话和发送）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
+单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件、插件的提问页、充值）、`billing/`（付完款回来怎么确认到账）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`reminders/`（电脑上的到点提醒：什么时候响、定时、弹通知、开关）、`api.ts`（请求和令牌刷新）、`crash.ts`（崩溃上报，不带凭证）、`analytics/`（使用统计的队列、会话和发送）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
 
@@ -131,3 +132,3 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 | Amazon Transcribe | 语音转写（`voice/`） | 未核实 |
-| 支付宝 | 下单、验签、对账、退款（`billing/alipay/`） | 生产模式缺任何一项会启动失败；开发测试模式可不填 |
+| 支付宝 | 下单、验签、对账、退款（`billing/alipay/`） | 手机应用的五项在生产模式缺任何一项会启动失败，开发测试模式可不填；网页应用的三项（`alipay.web`）可以整组不填，只填一部分会启动失败 |
 | GitHub | 错误分诊和反馈同步，经 Lambda 调用，令牌在 Secrets Manager | 可选，反馈同步未配置时只存库 |
--- a/openspec/config.yaml
+++ b/openspec/config.yaml
@@ -8,3 +8,3 @@ context: |
     - 服务端每晚（02:00 上海时区）批量排期；手机 App 在打开聊天页、每条 AI 回复结束、打开日历页、从后台切回来时（这一次只在给过日历权限时写，不弹窗），把今天起 30 天内有具体时间的日程同步到系统日历，并在 Android 和 iOS 上为这些任务安排到点的本地通知（不经过服务端）；用户勾选日级任务完成状态之后也会重新安排通知，但不重写系统日历；用户在页面上删除日级任务之后会做一次完整同步（重写系统日历、重排通知）；不做服务端推送。
-    - 计费按点数：按回复的输出 token 扣点；联网搜索（可选，配置了 Tavily 密钥才有）每次成功搜索另扣固定点数（快档 15、深档 30，可配置）；注册赠点，套餐充值（Android 用支付宝 App 支付；iOS 保留苹果内购代码，支付宝入口显示"暂未开放"）。
+    - 计费按点数：按回复的输出 token 扣点；联网搜索（可选，配置了 Tavily 密钥才有）每次成功搜索另扣固定点数（快档 15、深档 30，可配置）；注册赠点，套餐充值（Android 用支付宝 App 支付，网页在支付宝的付款页上付；iOS 保留苹果内购代码，支付宝入口显示"暂未开放"）。
 
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -11,3 +11,3 @@
 - **不让 Material 3 自己着色。** 不用 `fromSeed`，`ColorScheme` 全部显式指定，`surfaceTint` 一律透明（`app_theme.dart` 的 `_build`）。
-- **样式集中，页面不写裸色值。** 颜色用 `context.colors`、字号用 `AppText`、圆角用 `AppRadius`。现存的例外都是内容或品牌色：支付宝蓝（`pages/billing/billing_page.dart`）、协议页 WebView 的浅色白底（`pages/legal/legal_page.dart`），以及若干 `Colors.transparent`。
+- **样式集中，页面不写裸色值。** 颜色用 `context.colors`、字号用 `AppText`、圆角用 `AppRadius`。现存的例外都是内容或品牌色：支付宝蓝（`pages/billing/billing_page.dart`，网页是 `web/src/theme.css` 的 `--alipay`）、协议页 WebView 的浅色白底（`pages/legal/legal_page.dart`），以及若干 `Colors.transparent`。
 - **跟随手机系统的深浅色，没有手动开关。** `themeMode` 固定为 `ThemeMode.system`（`main.dart`），整个 `frontend/lib` 里没有别的 `ThemeMode` 用法。深色规则见 `user/appearance`。
@@ -129,2 +129,3 @@
 - **删除日级任务**：当天任务行和详情页顶栏各有「删除」按钮，没有左滑手势。
+- **充值 `/billing`**：入口是点数不足的横幅和设置页的余额那一行。内容和顺序照手机的充值页，单列，付款按钮固定在底部，说明写在按钮上方。点了在同一个标签页打开支付宝；回来以后页面上方写到没到账，不盖遮罩、不弹提示条（`web/src/pages/Billing.tsx`、`web/src/billing/`）。
 - **账号页面**：`/settings`（设置，退出在这里；「使用数据统计」开关和语言在同一组，测试账户下不显示；设置页的开关都是同一种滑动样式）、`/onboarding`（注册后的两步引导：问候时间、睡眠和工作时段）、`/feedback`、`/about`、`/review`（按月复盘，入口在设置页点数下面，见第 4d 节）（`web/src/pages/`）。预置头像和手机端是同一套（`web/src/avatar.tsx`）。
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -34,3 +34,3 @@
 | `auth` | 账号由登录服务管理；秘书校验它的令牌、按需建资料、接收注销通知；App 有自己的登录页；作者自用的测试账户 | `session-guard`、`local-profile`、`account-events`、`app-sign-in`、`test-account` |
-| `billing` | 点数账户、套餐充值（Android 用支付宝）、整笔订单自助退款 | `topup`、`credit-account`、`alipay-app-pay`、`order-refund` |
+| `billing` | 点数账户、套餐充值（Android 和网页用支付宝）、整笔订单自助退款 | `topup`、`credit-account`、`alipay-app-pay`、`alipay-web-pay`、`order-refund` |
 | `calendar` | 打开 App 或每次对话结束后，把近期有具体时间的日程写进手机系统日历 | `sync` |
@@ -78,3 +78,3 @@
 | 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 同上；点通知打开提问页，回一句就记好，打字、说话都行 |
-| 支付宝充值 | 有 | 入口提示「暂未开放」（`frontend/lib/providers/billing_provider.dart` 只在 Android 上视为支持支付） | 无 |
+| 支付宝充值 | 有 | 入口提示「暂未开放」（`frontend/lib/providers/billing_provider.dart` 只在 Android 上视为支持支付） | 有：在支付宝自己的网页上付（`web/billing`、`billing/alipay-web-pay`，变更 `add-web-topup`）；和支付宝签好网页收款、填好配置以前，点付款会说还没开通 |
 | 苹果内购 | 无 | 后端 `POST /billing/iap/verify` 和前端调用封装还在，前端没有引入内购组件，实际用不了 | 无 |
````

- [ ] **Step 2：检查**

```bash
openspec validate add-web-topup --strict
grep -rnE "充值还没有|充值请用手机|请在手机 App 里充值" README.md docs openspec/*.md web/src backend/src
```

预期：第一条通过；第二条没有输出。

- [ ] **Step 3：勾上 tasks.md 的 2.2、4.1，提交**

```bash
git add README.md backend/SETUP.md backend/config.example.yaml deploy docs openspec/prd.md openspec/arch.md openspec/design.md openspec/config.yaml openspec/changes/add-web-topup/tasks.md
git commit -m "文档：网页充值怎么用、怎么开通" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### 评审以后改的

每个任务单独评审，最后整个分支再审一遍。上面各个任务里的代码是第一版，下面这些以仓库为准：

- **按后退回来，不留过时的「没能打开支付宝」。** 支付宝 10 秒以后才打开的，付完款回来那句话还在。
- **一次查询卡住，不拖住后面的。** 10 秒没有回应就当没问到，接着问；满 1 分钟照样写会自动到账。
- **页面被浏览器原样恢复以后，之前没回来的下单作废。** 不然付过第一单的人，按后退会被带去付第二单。
- **下单 10 秒没回应，也说没能打开、能再点。** 晚到的回答不理。
- **先确认还是同一个账号，再下单、退款、问上一单。**
- **订单号格式不对的，直接回 404**，不去查数据库：以前会报 500，错误日志会被整理成公开的 Issue。
- **网页应用没配置时，退款对账把网页的排到最后**，不挡手机的，也不漏掉卡住的告警。
- **支付宝的回答验签失败时，日志只记固定的一句话**：SDK 的报错里带着整段回答，里面可能有付款人打了码的账号。
- **文档**：停用、沙箱切换、回滚三处原来写得不对或者不全，照代码核实以后重写。

### Task 6：收尾检查（tasks.md 3.6、5.1，主会话做）

- [x] **Step 1：** 整个分支审一遍，改掉查出来的问题。
- [x] **Step 2：** 接上 `origin/main`（用变基，不用合并提交），再核对 `web/account`「设置页」、`web/chat`「点数不足」两条是照主规格现在的版本改的。
- [x] **Step 3：** `bash deploy/ci/changes.sh "$(git merge-base origin/main HEAD)" HEAD` 看会跑哪几组，每组在本机跑一遍（`events.json` 改了，四组都会跑）。
- [x] **Step 4：** 真的后端加真的浏览器再走一遍，看截图。
- [x] **Step 5：** 推送，开 PR，等自动检查变绿。不合并，由主人合并。
