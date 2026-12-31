## Context

动机见 proposal.md。和做法有关的现状：

- `AlipayService` 只装一个支付宝应用（`alipay.app_id` 等五项），查单、关单、退款、验通知都用它。
- 下单接口 `POST /billing/alipay/orders` 写死 `platform: 'android'`，回的是给手机 SDK 的 `orderStr`。
- 订单状态接口只认订单标识（纯数字）；订单号 `out_trade_no` 以 `ap` 开头。
- 用的 `alipay-sdk` 4.14.0 有 `pageExecute(method, 'GET', params)`，直接返回带签名的网关地址。
- 支付宝官方文档：电脑网页用 `alipay.trade.page.pay`，`product_code` 固定 `FAST_INSTANT_TRADE_PAY`，支持 `return_url`、`time_expire`。
- 网页的登录靠同域 Cookie；登录过期时带着完整地址（含查询串）去登录页，登录后回到原地址。
- `purchase_orders.platform` 是 `varchar(16)`，没有取值约束。

## Goals / Non-Goals

**Goals:**
- 网页能下单、付款、确认到账、看记录、退款。
- 网页应用没配置时，手机充值一点不受影响。
- 手机接口的请求和回复不变。

**Non-Goals:**
- 不为手机浏览器单做 `alipay.trade.wap.pay`：官方写明这个产品电脑和手机浏览器都用 `alipay.trade.page.pay`。
- 不把服务端原有的中文提示翻成英文（退款失败的原因、套餐名字，手机上现在也是中文）。

## Decisions

### 1. 网页单开一个下单接口

`POST /api/billing/alipay/web-orders`，收 `{ packageCode }`，回 `{ orderId, outTradeNo, status, amountCents, points, expiresAt, payUrl }`。和手机接口共用 `createOrder`，多传一个来源参数。

放弃的做法：在原接口上加 `platform` 字段。两端回复的内容不同，分开后手机接口一个字不用改。

### 2. 付款链接用 GET 地址

服务端用 `pageExecute('alipay.trade.page.pay', 'GET', …)` 生成地址，网页 `browser.go(payUrl)`。

放弃的做法：回 POST 表单 HTML，网页插进页面再提交。要往页面里写 HTML，而且跑脚本。

`return_url` 就是 `<app.public_url>/billing`，不加自己的参数：支付宝的示例代码写明这个地址「不能加 ?id=123 这类自定义参数」。跳回来时支付宝自己会加上 `out_trade_no`、金额和签名，网页只读 `out_trade_no`，读完立刻把地址换回 `/billing`。订单状态接口改成纯数字按订单标识查、其余按订单号查，两种都带 `user_id`。

### 3. 一个 `AlipayService` 装两个应用，按订单挑

- 配置加 `alipay.web.{app_id, app_private_key, alipay_public_key}`；商家号、网关、通知地址共用。
- `queryTrade`、`closeTrade`、`refundTrade`、`queryRefund` 多一个参数：订单的 `platform`，`web` 用网页应用，其余用手机应用。
- 还是 `YOUR_` 开头的占位符算没填，和容器入口一样。以前本机照抄模板、留着占位符，开发模式也启动不了，顺手修好。
- 验通知：先按通知里的 `app_id` 找应用（找不到就 `fail`），用它的公钥验签；查到订单后再核对这个应用就是订单该用的那个。
- 网页应用没配置时，对网页订单的查单、退款查询回 `unknown`，关单回 `failed`。这些都是现有的「先别动，下次再说」的结果，订单自然保持原状。这时没有真的发请求，不能算「连上了支付宝」，不然会把手机那边连不上的计数清零、漏掉告警。
- 网页应用没配置时，每分钟对账跳过网页订单：一批只取最早的 50 笔，查不了的一直占着位置，手机订单会轮不到。
- 申请退款时，在扣点数的事务里先看这笔订单的应用配没配，没配直接拒绝。否则会先扣点数再发现退不了。
- 网页的 `app_id` 和手机的相同就拒绝启动：两个分不开。

放弃的做法：做两个 `AlipayService` 实例。调用方每处都要自己挑实例，「连不上支付宝」的计数也会分成两份。

### 4. 网页怎么知道该问哪一笔

下单成功后把订单号存进 `sessionStorage`，再离开页面。按账号分开存，退出登录时删掉。支付宝跳回来以后也记下「已经付过、回来了」，这样刷新、或者登录过期去登录再回来，都能接着确认。

| 怎么回到充值页 | 订单号从哪来 | 做什么 |
|---|---|---|
| 支付宝跳回来 | 地址里的 `out_trade_no` | 显示「正在确认」，2 秒一次、最多 1 分钟，之后 10 秒一次、最多 10 分钟 |
| 按后退，或重新打开这一页 | `sessionStorage` | 静默问一次，已付款才提示；还在确认的那一单接着确认 |

服务端给出确定结果（已付款、已关闭、退款中、已退款，或 404）就删掉存的订单号；没连上则留着。浏览器原样恢复页面时（`pageshow` 且 `persisted`），按钮恢复可点。点了付款 10 秒还在这一页，就说没能打开支付宝；从付款页退回来的不算。

放弃的做法：后退时不问，只靠余额刷新。用户付了钱却看不到任何提示。

```mermaid
sequenceDiagram
  participant W as 网页充值页
  participant B as 后端 billing
  participant A as 支付宝
  rect rgba(250, 204, 21, 0.3)
  W->>B: 网页下单（套餐）
  B->>B: 网页应用没配置就拒绝；建订单，platform=web
  B-->>W: 订单号和付款链接
  W->>A: 同一个标签页打开付款链接
  A-->>W: 付完跳回 /billing，带着订单号
  end
  A->>B: 异步通知（网页应用签名）
  rect rgba(250, 204, 21, 0.3)
  B->>B: 按 app_id 验签，并核对是订单该用的应用
  W->>B: 按订单号查状态
  B->>A: 还是待付就用网页应用查单
  end
  B-->>W: 已付款（点数只入账一次）
```

### 5. 使用统计

`events.json` 里 `billing_viewed`、`order_created`、`order_paid`、`order_refunded` 的 `platforms` 加 `web`；网页记 `billing_viewed`（`from` 为 `banner` 或 `settings`）。页面模板 `/billing` 清单里已经有了。

## 影响范围

```mermaid
flowchart LR
  Web["网页 web/"]:::chg --> Billing["billing"]:::chg
  App["手机 App"]:::same --> Billing
  Billing --> Alipay["支付宝（多一个网页应用）"]:::add
  Billing --> PG[("purchase_orders")]:::same
  Billing --> Analytics["analytics"]:::chg
  Deploy["部署配置 entrypoint.js"]:::chg --> Billing
  Web --> Page["充值页 /billing"]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 网页 web/ | 路由、横幅、设置页入口、页面模板、统计 | 3.1、3.5 |
| 充值页 /billing | 新页面 | 3.2 到 3.4 |
| billing | 网页下单、两个应用、按订单号查、退款前检查 | 1.1 到 1.4 |
| 支付宝 | 多一个网页应用和 `page.pay` | 1.1、1.2、5.3 |
| analytics | 四个事件加网页 | 1.5、3.1 |
| 部署配置 entrypoint.js | 网页那组「全填或全不填」 | 2.1、2.2 |

## 界面

新页面 `/billing`：原型见 [mockups/billing.html](mockups/billing.html)。编号：

1. 新增：页头（返回、「充值」）
2. 新增：回来以后的状态条（正在确认、成功、还在确认）
3. 新增：余额卡
4. 新增：支付方式
5. 新增：四个套餐
6. 新增：最近 10 条充值记录和申请退款
7. 新增：计费说明和退款规则
8. 新增：固定在底部的付款按钮，出错说明写在按钮上方

内容和顺序照手机充值页（`frontend/lib/pages/billing/billing_page.dart`）。和手机不同的两处：确认中不盖遮罩、改用状态条（人已经离开过页面，没有可挡的重复点击）；结果不用弹出条，写在状态条里。退款确认沿用网页现有的 `Confirm`。

### 设置页余额行、点数不足横幅

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
┌────────────────
│ 128 点      充值请用手机 App
│ ≈ 64 条 AI 回复
└────────────────
┌────────────────
│ [2 点数不足，请在手机 App 里充值]
└────────────────
</pre></td><td><pre>
┌────────────────
│ 128 点               [1 ›]
│ ≈ 64 条 AI 回复
└────────────────
┌────────────────
│ [2 点数不足，点击充值继续使用]
└────────────────
</pre></td></tr></table>

1. 修改：整行可点，进充值页；右边的说明换成箭头。
2. 修改：横幅换文案，变成链接。主页聊天和窄屏「日历」标签的两处一样。

## Risks / Trade-offs

- [支付宝不批网页产品] → 页面照常可用，付款一直回「还没开通」，不影响手机。
- [支付宝返回时拼在地址上的金额、交易号会进负载均衡器访问日志] → 都不是密钥，拿着也改不了订单；不处理。
- [网页应用的配置被去掉期间，网页订单停在待付、停在退款中] → 对账跳过待付的网页订单，手机的照常；配回来自动接着处理。退款中超过一小时的照样告警。
- [手机浏览器里付款没有真的试过] → 官方写明支持，上线后实测（5.3）。
- [换了账号或换了标签页回来] → 查不到别人的订单（404），显示普通充值页。

## Migration Plan

1. 合并部署代码。不改数据库，不改 CloudFormation，线上配置不用动。
2. 政策和协议改动由 curryxu 仓库负责，开通付款前要先上线。
3. 用户截图签约，建网页应用，把三项填进线上配置（以线上现值为底稿），换一次任务。
4. 回滚：去掉 `alipay.web` 即停用网页下单。已经产生网页订单后不要回滚到旧代码：旧代码不认网页应用的通知，一律回 `fail`、不入账，到期的网页订单还可能被它关掉。真回滚了，尽快换回新版本，支付宝大约一天内会反复重发通知，新版本收到就补上。

## 与旧文档不一致

`openspec/prd.md` 平台表写网页没有支付宝充值，`openspec/design.md` 写支付宝蓝只用于手机充值页。本变更一起改（4.1）。
