## 1. 前置验证

- [x] 1.1 探针：在生产网关用不存在的订单号调 `alipay.trade.refund`；验证：返回 `ACQ.TRADE_NOT_EXIST`（有权限），没有无权限类错误码
  - 实际：返回 `{"code":"40004","msg":"Business Failed","subCode":"ACQ.TRADE_NOT_EXIST","subMsg":"交易不存在"}`，没动任何钱。账户余额够不够退没有验证，留到第 6 组用真实订单验证。

## 2. 先写失败的后端测试

- [x] 2.1 判定的纯函数和数据库测试：消耗顺序、一点没用的判定（含规格里的例子）、两个月边界、已退款/退款中/苹果内购/未付款；验证：实现前失败
  - 实际：`refund-eligibility.spec.ts` 15 个用例（消耗顺序、赠送/边界、已退款和退款中不参与归属、超期、苹果内购）；另有 `order-refund.service.spec.ts` 的列表用例（含两个月边界：45 天可退、两个月零一天不可退）。实现前失败。
- [x] 2.2 退款流程测试（真实临时库，假的支付宝服务）：成功、不符合资格、事务内重判（申请时点数被花掉）、10 路并发和两个实例只退一次、明确失败加回点数并写 `ALIPAY_REFUND_FAILED`、超时保持退款中、不确定时再次申请被拒；验证：实现前失败
  - 实际：`order-refund.service.spec.ts` 的申请退款用例（成功、4 种不符合资格、未付款/关闭/苹果内购、别人的订单、明确拒绝加回点数并写 `ALIPAY_REFUND_FAILED`、超时保持退款中、10 路并发、两个实例同时、申请前点数被用掉、申请与聊天扣点同时发生、判定之后扣点之前有人花点数由账户锁挡住、扣点失败整体回滚、开发模式）。
- [x] 2.3 对账测试：退款中订单用同一个请求号重发——成功标已退款不再扣点数、被拒绝加回恢复已付款、仍不确定保持；超过一小时写 `ALIPAY_REFUND_STUCK`；验证：实现前失败
  - 实际：对账用例（查到成功、查不到则同一请求号重发成功/被拒/仍不确定、查询也不确定时不重发、不到一分钟不碰、超过一小时写 `ALIPAY_REFUND_STUCK`、只处理退款中、非生产模式不运行）。
- [x] 2.4 通知配合测试：退款中收到关闭通知标已退款不再扣点数、已退款忽略、已付款沿用既有手动退款扣点；验证：实现前失败
  - 实际：HTTP 层的通知用例（退款中收到关闭通知标已退款且不再扣点、已退款重复通知不改、已付款手动退款沿用旧行为）。
- [x] 2.5 HTTP 测试（真实登录守卫）：`GET /billing/orders`（最近 10 条、含已退款、不含待付和关闭、只含自己、401）和 `POST /billing/orders/:id/refund`（成功、拒绝、他人订单、401）；验证：实现前失败
  - 实际：`order-refund.http.spec.ts` 13 个用例（真实登录守卫）：列表（排序、状态、空、401）、退款（成功、409 带原因和说明、他人订单 404、401、503 余额不足、退款中 200、5 路快速重复点击只退一次）、通知配合 3 个。

## 3. 实现后端

- [x] 3.1 `order-status.ts` 增加退款中（5）；`AlipayService` 增加 `refundTrade`（全额、固定请求号、区分成功、明确拒绝、不确定）和 `queryRefund`；验证：2.x 里相关测试通过
  - 实际：`order-status.ts` 增加 REFUNDING=5；`AlipayService.refundTrade`（只有 fund_change=Y 算成功；业务失败码为明确拒绝；20000 系统错误、超时、验签异常为不确定）和 `queryRefund`，`alipay.service.refund.spec.ts` 13 个用例。
- [x] 3.2 退款服务（判定、锁账户、扣点数、调支付宝、收尾和回滚）、`GET /billing/orders`、`POST /billing/orders/:id/refund`；`CreditService` 增加冲回（`refund_reversal`）；验证：2.1、2.2、2.5 通过
  - 实际：`OrderRefundService`（判定、锁 `user_credits` 行、状态条件更新 2→5、先扣点数、提交后才调支付宝、收尾和回滚）、`GET /billing/orders`、`POST /billing/orders/:id/refund`；`CreditService.reverseRefund`（`refund_reversal` 流水）。不改表结构。
- [x] 3.3 定时对账增加退款中订单，通知处理增加退款中分支；验证：2.3、2.4 通过
  - 实际：每分钟对账退款中订单（`@Cron`），通知处理新增退款中分支（`completeRefund`，只改状态不再扣点）。
- [x] 3.4 变异检查：去掉事务内重判、去掉订单状态的条件更新、先退钱后扣点数、失败不加回、对账不用固定请求号、判定忽略赠送点数或订单顺序、两个月改成固定天数边界，对应用例都变红；验证：恢复后全绿
  - 实际：11 个变异（事务内不重判、两个月改一个月、不计赠送、拒绝时不加回、对账换请求号、请求号不固定、去掉通知分支、列表正序、开发模式也调支付宝、去掉超一小时日志、去掉锁账户）；前期 2 个存活（对账换请求号只换了查询、去掉锁），补了两个测试后全部被杀死；恢复后全绿。

- [x] 3.5 退款告警（你要求加）：`app.yaml` 新增 `RefundProblemMetricFilter` 和 `RefundProblemAlarm`，`test_alert_keywords.sh` 检查关键字；验证：`cfn-lint` 通过，`deploy/tests/run.sh` 全部通过，shellcheck 通过，改错模板里的关键字会让新测试变红
  - 实际：告警 `mysecretary-alipay-refund-problem`（5 分钟内出现一次就告警，恢复也发邮件），部署随后端一起发布（`release.sh` 会更新应用栈）。

## 4. 协议

- [x] 4.1 按设计 D1 改写 `terms.html` 第五条（需要你先审阅措辞），`LEGAL_CURRENT_VERSION` 升版本，更新 `legal.seed.spec.ts`；验证：测试通过，变异检查（把旧措辞写回会变红）
  - 实际：按设计 D1 的措辞（你确认过）改写 `terms.html` 第五条（五），用户协议和隐私政策显示版本升到 V1.2、生效日期 2026 年 12 月 3 日，`LEGAL_CURRENT_VERSION` 升到 `2026-12-03`；`legal.seed.spec.ts` 新增 3 个用例（退款条款逐项核对、旧的按比例退款和 15 日审核措辞不能再出现、V1.2 更新说明），写回旧措辞和去掉两个月的变异都会变红。隐私政策的个人信息处理规则没有变化，只随协议同步升版本。

## 5. 客户端

- [x] 5.1 模型（订单记录、状态、退款判定）和 `ApiService`（列表、退款）；验证：单元测试
  - 实际：`order_record.dart`（记录、状态、不能退的原因、退款结果）和 `ApiService.getOrders` / `refundOrder`；`order_record_test.dart` 5 个用例。
- [x] 5.2 充值页：购买记录列表（含状态标签）、「申请退款」按钮和不可退原因、确认框、成功和失败处理、计费说明里的公示规则；验证：Flutter 测试覆盖列表、按钮状态、确认框取消和确认、成功刷新、失败保留原样，变异检查通过
  - 实际：充值页的「充值记录」（默认展开，显示最近 10 条、状态标签、「申请退款」按钮或不能退的原因）、确认框（金额、扣回点数、退回原支付宝账户、规则）、成功/失败/处理中提示、进行中不能重复提交、付款成功和退款后刷新；计费说明里公示同一份规则（`refund_rules.dart`）；`billing_records_test.dart` 15 个用例，8 个变异（含一个因断言太松而存活的「成功提示不写金额」，已加强断言）都变红。`flutter test` 全量 93 个通过。

## 6. 联调和真实验证

- [x] 6.1 沙箱联调（决定不做，改由 6.2 的真实 ¥5 订单覆盖）：沙箱买家付款、退款成功、余额不足等失败路径（沙箱能模拟的部分）；验证：订单状态和点数与预期一致
  - 实际：没有做沙箱联调，改由 6.2 的真实订单覆盖（真实路径覆盖更多，而且付款再退款净额为零）。
- [x] 6.2 真实验证：你付一笔 ¥5 入门包、在 App 里退款；验证：钱退回、订单已退款、点数扣回、没有重复流水，也验证账户余额足够退款（不够就在这里发现）
  - 实际：真实验证做了两轮，发现并处理了两件事。
    1. 第一笔订单 39：付款时撞上了「服务任务连不上支付宝网关、支付宝通知也没到」的老问题（负载均衡日志里 14:10–14:25 没有任何发给通知地址的请求）；你批准后用 `deploy/restart.sh` 换了服务任务，约 1 分钟内对账把订单 39 入账一次。
    2. 退款：14:41、14:42、14:43 三次都被支付宝拒绝，错误码 `ACQ.SELLER_BALANCE_NOT_ENOUGH`（收款的支付宝账户余额不够退）。每次都按设计回滚：点数加回、订单恢复已付款，账本里是三组 `refund` 加 `refund_reversal`，净额为零；日志有 `ALIPAY_REFUND_FAILED`，告警 `mysecretary-alipay-refund-problem` 变成 ALARM 并发了邮件。你给账户补了余额之后，14:46 退款成功：订单 39 变成已退款，点数扣回。
    3. 第二笔订单 40（14:55 付款，通知正常到达并入账）也在 28 秒内退款成功。
    最终两笔订单账本净额都是零（订单 39：购买 +500，四次扣点、三次冲回，净 0；订单 40：购买 +500、退款 −500），没有停在「退款中」的订单。这也验证了「账户余额够不够退」这个之前没验证的点：余额不足的路径按设计工作。

## 7. 文档、发布和归档

- [x] 7.1 更新 `deploy/README.md` 的退款一节（自助退款、「退款中」订单的处理、新的日志关键字）和 `backend/SETUP.md`；验证：文档里的命令和接口与实际一致
  - 实际：`deploy/README.md` 的退款一节重写（自助退款、退款失败和退款中怎么处理、新告警、列出退款中订单的 SQL、手动退款路径保留）并更新订单状态说明，`backend/SETUP.md` 同步。
- [x] 7.2 后端、前端全量测试，类型检查，`openspec validate refund-recharge-orders --strict`；验证：全部通过
  - 实际：后端 35 个文件 485 个用例全过（连跑三次；另有一次整套并行时 `startup-without-zeromq` 偶发失败、单独跑和再跑都通过，没有定位到原因，记为偶发），生产代码类型检查通过；前端 93 个用例全过；`deploy/tests/run.sh` 全部通过；`cfn-lint`、`shellcheck` 通过；`openspec validate refund-recharge-orders --strict` 通过。
- [x] 7.3 发布（需要你确认）；验证：滚动完成、`/health` 200、新接口不带令牌 401
  - 实际：已发布（你确认后执行），镜像 `e5583a3e-dirty-ce1d57ec`，运行 1/期望 1，滚动完成；`/health` 200；不带令牌访问 `GET /api/billing/orders`、`POST /api/billing/orders/1/refund` 都是 401；`/api/legal/version` 返回 `2026-12-03`（协议 V1.2 已生效，用户下次打开会被要求重新确认）；告警 `mysecretary-alipay-refund-problem` 已创建，状态 OK，已挂到告警主题；指标过滤器的关键字和后端日志一致。
- [x] 7.4 归档（同步进 `billing/order-refund`、`billing/topup`、`billing/alipay-app-pay`）；验证：`openspec validate --specs` 通过
  - 实际：新能力 `billing/order-refund`（6 条要求）同步进主规格，`billing/topup` 的「充值历史」和 `billing/alipay-app-pay` 的「已登录用户的订单状态」已更新；`openspec validate --specs` 24 项全过；变更已归档。
- [x] 7.5 记录：客户端需要重新打包安装才可见
  - 实际：已打好正式签名的安装包 `frontend/build/app/outputs/flutter-apk/app-release.apk`（56.5 MB，包名 `com.curryxu.mysecretary`，签名是正式密钥库；包含这一天所有客户端改动：退款界面、新的注销确认框和习惯入口、刷新令牌修复、Android 日历清理范围修复）。没有安装到手机，等你确认。
