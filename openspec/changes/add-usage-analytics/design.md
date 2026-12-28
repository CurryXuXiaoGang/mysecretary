## Context

- 客户端没有任何统计。后端已有若干可当事实来源的表（`chat_messages`、`tasks`、`credit_transactions`、订单），但注销即删、且不记界面动作。
- 数据库是和别的站共用的 RDS PostgreSQL（`db.t4g.micro`，20 GB，备份 7 天），在新加坡。
- 按用户归属的表列在 `PERSONAL_TABLES`，注销和测试账户清空都按它删。
- 生产库只能用一次性任务跑 SQL（`deploy/admin-run-sql.sh`）。
- 事件清单见 `events.md`。

## Goals / Non-Goals

**Goals:** 两端同一份清单；能看日活、留存、功能量、漏斗、时段、单人路径；不增加常驻服务。
**Non-Goals:** 见 proposal「不做什么」。

## Decisions

### D1 存在现有 PostgreSQL 的单独两张表

`usage_events`（`event_id` 唯一、`subject`、`name`、`occurred_at`、`received_at`、`platform`、`app_version`、`language`、`session_id`、`seq`、`props` JSONB）和 `usage_daily`（日期、事件名、平台、次数、人数，以及日活/留存的汇总行）。

| 方案 | 说明 | 结论 |
|---|---|---|
| 现有 PostgreSQL | 零新增服务，SQL 直接出报表 | 选 |
| S3 + Athena | 量大更省，但要加管道和权限，查单人路径别扭 | 日活上万再考虑 |
| 自部署 PostHog | 要单独的 4 核 16 GB 机器，官方标明自部署不提供支持 | 不选 |
| CloudWatch 日志 | 保留和查询都不适合做留存 | 不选 |

量级：按每个日活用户每天 100 条、每条连索引约 0.5 KB 估（假设值，上线后实测修正），1 人是每天 50 KB、180 天约 9 MB；1 万日活是每天 100 万条、约 500 MB、180 天约 90 GB，超过现在的盘和实例，也会拖累同库的别的站。到约 500 日活（180 天约 5 GB）就该换方案。

### D2 一处产生

以服务端结果为准的事件由后端在业务事务提交后记（失败只打 WARN，不回滚业务）；界面事件由客户端记。客户端请求带 `X-Session-Id`，后端事件据此归到同一会话；夜间排期等没有请求的记 `session_id` 为空。
放弃：全部客户端记（聊天里建任务客户端看不全、会丢会重）；从业务表反推（注销即删、没有界面动作、两套口径）。

### D3 清单是代码

`events.json` 放 `backend/src/analytics/`。后端按它校验；App 和网页版的事件常量由测试对照它检查（名字、字段、取值一致），多一个少一个测试就红。
放弃：代码生成（多一步构建，三端各一套模板，现在不值得）。

### D4 去标识化

`subject = HMAC-SHA256(密钥, 用户编号)`，密钥在 Secrets Manager。这是去标识化不是匿名化：我们有密钥就能对回去（查单人路径正是靠它），所以仍按个人信息对待，注销和关开关时删。
放弃：直接存用户编号（库被导出即可对人）；随机设备编号（跨端对不上一个用户，路径会断）。

### D5 客户端发送

本机队列按账号分开存（键带账号编号），只发当前登录账号自己的那份，退出登录时清空当前账号的队列、注销时一并删除；超过 7 天没发出的下次打开时删除。上报接口要登录，不分开存的话上一个账号剩下的记录会算到下一个账号上。攒够 20 条、切到后台、或每 30 秒发一次；一批最多 100 条；`event_id` 由客户端生成，插入时冲突忽略。`occurred_at` 用设备时间，服务端同时记 `received_at`，两者差超过 7 天的按接收时间算。接口要登录，按用户每分钟限 60 次。

### D6 开关

用户表加一列，默认开。判断放在后端唯一的写入口，客户端另外停止入队。关闭时删该 `subject` 的原始事件；已经进按天汇总的不含标识，保留。

默认打开（主人 2026-12-28 决定），用户可随时关闭。

### D7 报表

`deploy/stats.sh <报表> [起] [止]`，内部是几份固定 SQL，走 `admin-run-sql.sh`。每天一次定时任务做汇总和过期删除。单人路径按账号编号查：另加一个容器内的管理脚本（放 `deploy/docker/admin/`），读配置里的密钥算出 `subject` 再查，密钥不出容器。查询用 `run_oneoff_task` 起的一次性任务，输出进 `/ecs/mysecretary` 日志组，保留 14 天（`deploy/cfn/app.yaml`），里面没有内容和账号编号以外的信息。
放弃：后台看板网页（要做鉴权和界面，第一版不值得）。需要图时再加。

### D8 注销和测试账户

`usage_events` 不是按 `user_id` 归属，不进 `PERSONAL_TABLES`，在 `AccountPurgeService.purgeUser` 里按 `subject` 单独删，补扫任务同样处理。测试账户在写入口直接丢。

## 图

```mermaid
flowchart LR
  App["Flutter App"]:::chg -- "批量事件" --> EP["analytics 接口和写入口"]:::add
  Web["网页版"]:::chg -- "批量事件" --> EP
  Biz["chat / tasks / plugins / billing"]:::chg -- "结果事件" --> EP
  EP --> DB[("usage_events / usage_daily")]:::add
  Users["users：开关、注销清除"]:::chg --> EP
  Cron["每日汇总和过期删除"]:::add --> DB
  Stats["deploy/stats.sh"]:::add --> DB
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
```

```mermaid
sequenceDiagram
  participant C as 客户端
  participant B as 业务接口
  participant A as 写入口
  rect rgba(250, 204, 21, 0.3)
  C->>A: POST /api/events（界面事件）
  C->>B: 业务请求（带 X-Session-Id）
  B->>B: 事务提交
  B->>A: 记结果事件
  A->>A: 查开关和测试账户，算 subject，按清单校验，入库
  end
```

| 改动点（位置） | 改什么 | 任务 |
|---|---|---|
| analytics 接口和写入口（新增） | 校验、去标识、入库 | 1 |
| 两张表、定时任务、stats.sh（新增） | 存储、汇总、报表 | 1、5 |
| chat / tasks / plugins / billing | 记结果事件 | 2 |
| users | 开关、注销清除 | 1 |
| Flutter App、网页版 | 队列、界面事件、开关 | 3、4 |

### 设置页（前端小改）

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| 系统
|   语言                简体中文 >
|   系统日历权限               >
|   任务提醒               [开]
| 关于
</pre></td><td><pre>
| 系统
|   语言                简体中文 >
|   系统日历权限               >
|   任务提醒               [开]
|   [1 使用数据统计        [开] ]
|   [2 记录用了哪些功能，不记内容 ]
| 关于
</pre></td></tr>
</table>

1 新增开关（网页版放在语言所在的那组）。2 新增副标题，测试账户下不显示这一行。

## Risks / Trade-offs

- [后端业务代码里加调用点多，容易漏] → 任务 2 逐事件写测试；清单测试查每个「服」事件有记录点。
- [和线上业务抢一个小库] → 批量插入、只建必要索引、180 天删除；到 D1 的阈值换方案。
- [事件里混进内容] → 字段只允许枚举和整数，清单校验时拒绝自由字符串。
- [现在只有 1 个用户，留存和漏斗没有统计意义] → 先把口径定对，数据从接上那天起攒。

## Migration Plan

上线顺序不能换：
1. 隐私政策发布。
2. 合并代码：流水线执行迁移、部署后端和网页、发布 APK。此时没配摘要密钥，整个功能关闭（不记任何事件，开关照常显示和保存）。
3. 确认带开关的网页版已上线、带开关的 App 已装到手机上。
4. 这之后才配摘要密钥（Secrets Manager 的应用配置里加 `analytics.subject_key`，重启）。密钥一配上就开始记录，而政策写的是从提供开关时起才记录。

回滚：应用配置里把 `analytics.enabled` 设成 false 并重启，即停止记录；密钥和表都保留。不要清空或更换密钥：注销和关开关靠它算摘要，没有它旧事件删不掉，只能等 180 天到期。

密钥至少 32 个字符，不到的当作没配，启动时打一条 WARN。
