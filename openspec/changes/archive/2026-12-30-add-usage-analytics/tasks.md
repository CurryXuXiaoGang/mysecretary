## 1. 后端底座

- [x] 1.1 迁移 SQL 建 `usage_events`、`usage_daily`，用户表加开关列；迁移测试通过并写进 deploy/README.md
- [x] 1.2 `events.json` 和写入口（校验、去标识、开关、测试账户、失败不抛）；测试覆盖清单外事件、自由字符串、开关关闭、写库失败
- [x] 1.3 `POST /api/events`（登录、批量、按用户限流、`event_id` 去重）；HTTP 测试覆盖重复批次只存一份
- [x] 1.4 设置接口读写开关，关闭时删原始事件；注销清除和补扫删事件；测试核对行数

## 2. 后端结果事件

- [x] 2.1 聊天类（`message_sent`、`reply_finished`、`reply_blocked`、`tool_used`、`credits_charged`），聊天请求增加入口字段；每个事件一条测试
- [x] 2.2 任务类和日历同步；测试覆盖聊天、页面、夜间、插件四种来源
- [x] 2.3 插件、订单、账号、设置、反馈类；重复支付通知只记一次
- [x] 2.4 清单测试：标「服」的事件都有记录点

## 3. App

- [x] 3.1 埋点服务（会话、序号、队列、批量发送、开关、只在发布版）；单元测试覆盖离线、上限、30 分钟新会话、关闭后清队列
- [x] 3.2 路由监听和各界面事件、请求带 `X-Session-Id`、语音发送带 `input`；测试对照 `events.json`
- [x] 3.3 设置页开关，对照 design.md「设置页」线框核对编号 1、2，中英文文案；`flutter test`、`dart analyze` 通过

## 4. 网页版

- [x] 4.1 同 3.1、3.2；测试对照 `events.json`，`npm test`、`npm run lint`、`npm run build` 通过
- [x] 4.2 设置页开关，对照同一张线框核对编号 1、2

## 5. 报表

- [x] 5.1 每日汇总和 180 天删除的定时任务；测试覆盖跨天和补跑
- [x] 5.2 `deploy/stats.sh`（活跃、留存、事件量、漏斗、时段、单人路径）；用造数在测试库上核对结果，`deploy/tests` 通过

## 6. 上线

- [x] 6.1 （主人做，上线后核对）curryxu 仓库隐私政策上线后再开启；线上接口返回新版本
  - 隐私政策 2026-12-29 版已发布。
- [x] 6.2 （主人做）带开关的网页版和 App 都发布并装到手机上之后，才在应用配置里加 `analytics.subject_key` 并重启；之前一直不配
  - 2026-12-29 带开关的网页版和 App 发布之后才配上密钥。
- [x] 6.3 更新 prd.md、arch.md、design.md、config.yaml、docs/database.md、docs/architecture.md、docs/configuration.md、deploy/README.md；对照代码核对
- [ ] 6.4 （主人做，真机和线上验收）配好密钥之后，手机和网页各走一遍「打开、发消息、勾任务、进复盘」，用 `deploy/stats.sh path 账号编号` 查到完整路径且字段里没有内容
  - 未做。主人 2026-12-30 决定先通过，真机验收以后再做，步骤见 crash-acceptance.md（不在仓库里）。网页部分和手机部分的完整路径都没有用 `stats.sh path` 核对过。
- [x] 6.5 （主人做）配好密钥的第二天，`deploy/stats.sh active` 有前一天的数，确认线上的定时汇总跑过
  - 2026-12-30 核对过：`stats.sh active` 有 12-29 的日活。
