## 1. 后端

- [x] 1.1 `AlipayService` 装手机和网页两个应用：查单、关单、退款、退款查询按订单平台挑应用；网页应用没配置时分别回 `unknown`、`failed`；两个 `app_id` 相同拒绝启动；新增生成网页付款地址（`page.pay`、GET）。验证：`alipay.service*.spec.ts` 新增用例覆盖付款地址里的 `method`、`product_code`、`time_expire`、`return_url`、`notify_url`，以及没配置时的返回值。
- [x] 1.2 网页下单接口 `POST /billing/alipay/web-orders`：订单记 `web`，开发模式直接到账且不带链接，没配置回固定错误代码和说明（中英文）且不建订单。验证：`billing/alipay-web-pay` 规格「网页下单」「还没配置」的场景各有 HTTP 测试；手机下单的现有测试不改、全过。
- [x] 1.3 验通知按 `app_id` 挑公钥，并核对是订单该用的应用。验证：测试覆盖网页订单通知入账、两个应用互相冒充都回 `fail`、未知 `app_id` 回 `fail`。
- [x] 1.4 订单状态接口支持按订单号查；网页应用没配置时退网页订单直接拒绝、不扣点，每分钟对账跳过网页订单。验证：测试覆盖按订单号查自己和别人的订单、拒绝退款后订单和余额不变、网页订单对账和退款走网页应用。
- [x] 1.5 `events.json` 里后端记的三个订单事件加 `web`，网页下的单事件平台为网页（`billing_viewed` 在 3.1 和网页一起加）。验证：`event-manifest.spec.ts`、`server-events.spec.ts` 通过。

## 2. 部署配置

- [x] 2.1 `deploy/docker/entrypoint.js`：`alipay.web` 三项全填或全不填，报缺少的名字。验证：`node --test deploy/docker/entrypoint.test.js` 覆盖全空、全填、填一半。
- [x] 2.2 `deploy/secrets.example.yaml`、`backend/config.example.yaml` 加注释掉的网页那组；`deploy/README.md` 写签约、建应用、填配置、实测、回滚限制。验证：照 README 能说出每一步在哪个页面做、填哪个键。

## 3. 网页

- [x] 3.1 路由 `/billing`、页面模板、两端统计清单里的 `billing_viewed`。验证：`manifest.test.ts`、`pageTemplate.test.ts`、后端页面清单测试通过。
- [x] 3.2 `pages/Billing.tsx`：余额、套餐、付款、说明、分块重试、回来重取。对照 `mockups/billing.html` 核对编号 1、3、4、5、7、8。验证：`web/billing` 规格「余额、套餐和说明」「去支付宝付款」的场景有测试。
- [x] 3.3 确认到账和没付就回来（design.md 决策 4 的表）。对照 mockups 编号 2。验证：用假时钟测 2 秒和 10 秒两段、超时文案、地址换回 `/billing`、按后退后按钮可点、别人的订单号、刷新和重新登录后接着确认、换了账号不问。
- [x] 3.4 充值记录和申请退款。对照 mockups 编号 6。验证：规格「充值记录和申请退款」的场景有测试。
- [x] 3.5 设置页余额行、两处点数不足横幅、中英文文案。对照 design.md 线框编号 1、2。验证：`settings.test.tsx`、`Chat.test.tsx` 更新后通过；`i18n.test.ts` 通过。
- [x] 3.6 真的后端、真的浏览器，配本机的假支付宝走一遍付款、回来、退款，看浅色、深色、窄屏、宽屏、中英文。验证：和 mockups 逐个编号对过，逐项记录，截图留给用户看。2026-12-31 走过 30 项，全部符合：横幅进来、同一个标签页打开付款页、没付按后退、在付款页停 11 秒再退、付完跳回、刷新、网页上退款、通知没来靠自己去问、付了款但按的是后退、支付宝 12 秒才打开、又点一次付款时先付了第一单、查询一直没有回应、拿别人的订单号打开、手机下单照旧、还没开通；1280 和 390 宽、浅色深色、中英文都没有横向滚动；mockups 编号 1 到 8 都对得上。真的支付宝还没连过，见 5.3

## 4. 文档和协议

- [x] 4.1 改 `openspec/prd.md`、`arch.md`、`design.md`、`config.yaml`，`README.md`、`backend/SETUP.md` 和 `docs/` 里提到充值平台、支付宝配置的几处。验证：`grep -rn "支付宝" openspec/*.md docs/` 没有「网页不支持充值」的说法。
- [ ] 4.2 政策和协议改动由 curryxu 仓库负责，开通付款前要先上线。验证：写明网页充值的版本已经上线，早于 5.3 填配置。

## 5. 上线和验收

- [ ] 5.1 跑全部相关检查（`deploy/ci/changes.sh` 列出的组，含 `tsc --noEmit -p tsconfig.build.json`），开 PR。验证：CI 全绿。
- [ ] 5.2 用户合并后盯部署。验证：服务健康、无错误日志、手机下单接口照常。
- [ ] 5.3 用户签约、建网页应用、填配置后实测：电脑付 ¥1 并退掉，手机浏览器再试一次。验证：订单记 `web`、点数到账、退款到账；手机浏览器结果记在这里。
- [ ] 5.4 归档排在 `add-web-review-and-parity` 之后。验证：`openspec validate` 通过。
