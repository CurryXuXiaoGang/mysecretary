# 我的秘书（mysecretary）

一个用说话就能管日程的 AI 私人秘书 App，界面和助手支持中文和英文。你只管用自然语言说「今年要健身 50 次」「明天下午三点开会」「刚送完娃回来」，秘书会记下目标；要安排时把它拆成日级任务排进日历、自动同步到手机系统日历，并在每天凌晨把新进入 30 天窗口的日子排好，已经排好的日子不会再被改动。忘了勾选的过期任务会被挪到后面的日子，标题前标出原来的日期。

任务内容的编辑只走聊天：不用学任何表单，也不会有「手动改了一半又被 AI 覆盖」的困扰。日历页、任务详情页和复盘页的底部也有聊天框，看着哪一天、哪条任务、哪一期复盘，直接对秘书说就行。页面上能直接动手的只有四件事：日级任务的勾选框（做完一件事顺手点掉）；删除日级任务（日历页向左滑，或在详情页点右上角的垃圾桶）；给目标点「达成了」「没做到」；给日级任务勾选算在哪几个目标里。删错、点错了，除了勾选框，都可以对秘书说「撤销刚才的修改」恢复。

## 网页版

电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、目标与复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。也能语音输入（点一下开始、再点一下结束）和朗读回复。电脑上开着网页时能到点弹通知（任务开始、插件到点），默认关，在设置里打开；关了网页就不响，手机照常响。充值在支付宝自己的网页上付。写入系统日历只有手机能做。

## 下载安装（Android）

| 文件 | 系统要求 |
|---|---|
| [`mysecretary.apk`](https://github.com/CurryXuXiaoGang/mysecretary/releases/latest/download/mysecretary.apk)（[Releases 页面](https://github.com/CurryXuXiaoGang/mysecretary/releases/latest)） | Android 8.0（API 26）及以上 |

- 安装包发布在 GitHub Releases，不放在仓库里（避免每个版本都让 git 历史变大）；每次前端改动合并后由流水线自动构建并发布，上面的链接始终指向最新的一个。
- 包名 `com.curryxu.mysecretary`，已用发布密钥签名，直接安装即可（需要允许「安装未知来源应用」）。
- 版本号、大小和 SHA-256 写在每个 release 的说明里，下载后可用 `shasum -a 256 mysecretary.apk` 核对。
- 这个安装包连接的是作者自己部署的云端 `https://mysecretary.curryxu.com/api`，是个人运营的服务，不承诺长期可用。想连自己的后端，请按 [本地开发](docs/local-development.md) 或 [AWS 部署](docs/aws-deployment.md) 自己构建安装包。
- 首次使用：用邮箱注册 curryxu.com 账号（会收到验证码邮件），第一次进入秘书赠 50 点数。

## 功能

**对话排期**
- 用自然语言新增、修改、删除、完成任务，秘书真正调用工具改数据库后才会说「排好了」，不会只在嘴上答应（见 [Agent 架构](docs/agent-architecture.md)）。
- 联网搜索（可选）：秘书自己判断要不要上网查（天气、开票时间、考试日期……），查完总结并回到你的问题；每次搜索额外扣点（快档 15 点、深档 30 点），失败不收费（见 [Agent 架构](docs/agent-architecture.md) 2.8）。
- 撤销上一次修改：说一句「撤销刚才的修改」，就把上一轮对话里改动过的多个任务整批恢复到改动前。
- 年 / 季 / 月 / 周目标：可以只定下来（「明年读 24 本书」），不建任务，到期自己评达成没有。要秘书安排（「帮我排进日程」「每周跑 3 次」）时，才拆成最近 30 天的日级任务，并估好每件事要多久。以后可以改主意；改成不拆时，拆出来的、今天起还没打勾的任务会删掉。
- 一件事可以同时算在几个目标里（从目标拆出来的也能改）：在任务详情页勾选，或说一声「周六爬山算减肥目标的」；目标详情列出归到它的事。
- 语义理解：说「送娃」能对上「送小孩上学」；说「刚送完娃回来」会自动把对应任务标记完成。
- 记得你的习惯：作息、饮食、接送孩子等信息会被记下，之后排期会参考；可在设置页随时查看、清除。
- 排期避开你设置的睡眠时段，自动任务避开工作时段。

**每晚自动排期**
- 每天 02:00（Asia/Shanghai）为所有活跃用户补上未来 30 天里还没有排期的日子：只为要拆、还没过期的目标排期。某一天只要夜间排期已经为你安排了任务，这一天整天不动；其余日子（包括你在聊天里创建或拆解出任务的日子）照常补，不碰你已有的时间安排。补上的都是系统生成的任务，不会覆盖你手动安排的任何一条。另外，最近 7 天里日期已过、还没勾选完成的任务，会被挪到今天起后面的日子（尽量保持原来的钟点，7 天内找不到空位就落在今天、不带钟点），标题前加上 `[原日期未完成]`，所以忘了勾选也不会丢；这是夜间排期唯一会改动你已有任务的地方，只改日期、钟点和标题，并在后台记一次延期。
- 02:00–05:00 聊天暂停，提示「系统正在为你计算今日安排」。

**日历与系统集成**
- 月视图打点、日程详情、任务到上级目标的完整链路。
- 目标与复盘：在「我的」页（网页是设置页）点「目标与复盘」，按周、月、季、年看安排和打勾了多少、早上下午晚上哪个时段最容易做完、哪些任务延期最多；没做完、被挪到后面的任务仍算在最初定的那一期。这一期到期的目标列在这里，点「达成了」「没做到」就记下，没做到可以写原因；看当前这一期时，还列出之前到期没确认和以后到期的同级目标。点一下还能让秘书按这一期的数据写几条建议（按输出扣点，通常 1 点，写好存下来再看不扣）。
- 打开 App，或者在 App 里每次对话结束后，把今天起 30 天内有具体时间的日程写进手机系统日历（和日历里已有的一样就不动，不一样才删旧写新，不会重复）。
- 任务到点通知：任务开始的那一刻，App 自己给系统发一条通知，只显示任务标题，点开直接看这条任务；聊天里改了任务，通知跟着变。需要通知权限；Android 还要精确闹钟（Android 13 起安装即授予；拿不到时通知可能晚几分钟，「我的」页会提示）。新用户在引导页开启，老用户升级后默认关闭，到「我的」页打开「任务提醒」。夜间补上的新任务和挪到后面的过期任务，要等下次打开 App 才会有通知。部分国产手机可能需要允许 App 自启动、关闭电池优化，否则定时通知可能被系统拦住（目前只在荣耀 MagicOS 10 上试过，详见 [frontend/SETUP.md](frontend/SETUP.md)）。
- 语音：iOS 和 Android 都支持按住说话，边说边出字；原地松开文字留在输入框里（不要了点框里的「✕」），上滑松开直接发送，下滑松开弹键盘改字；识别由后端转给 Amazon Transcribe，不看界面语言，中文和英文都能识别，一句话里中英混着说也行，不保存录音。秘书的回复可以语音朗读，随时可关。
- 主动问候：晨间、日间进展、晚间总结三种，由 App 本地生成，不调用大模型、不扣点数。

**插件**
- 官方插件目录：可查看插件详情（数据存在哪、它会做什么、它碰不到什么），安装或卸载；卸载时插件为你保存的数据会被删除。
- 每日AI新闻：装了之后每天第一次打开聊天页会收到一张"今日 AI 新闻"卡片；在聊天里问"今天有什么 AI 新闻"同样触发；按输出 token 扣点，通常约 1 点。
- 自己建插件（白名单用户）：先选想让它做什么——记东西回头看、每天给我一条、帮我写东西、先存着回头再安排、到点叫我、按周练习，再改几处就能用；记过的数字和打卡自动画成图。
- 插件到点提醒：给自己建的插件设几点、哪几天、说什么（比如每天 21:00 "今天体重多少？"），到点手机弹一条通知（需要通知权限），点开回一句"62.4"就记好（和平常聊天一样按回复扣点）。由手机自己发，几天没打开 App 也照样响（Android 还没在真机上试过）；有些手机的省电设置会拦掉，不能漏的事别靠它。电脑上开着网页时也能响，见上面「网页版」。
- 聊天页左上角插件抽屉：列出已安装的插件，快速打开插件页；"我的"页也可以查看和卸载已安装的插件。

**账号与计费**
- 账号由独立的登录服务管理（curryxu 仓库）：秘书只用公钥校验它签发的令牌，不保存邮箱和密码。
- 点数计费：按每次回复的输出量扣点，注册赠送 50 点；4 档充值套餐，Android 用支付宝 App 支付，网页在支付宝的付款页上付，付款由服务端验签后才入账。
- 自助退款：付款后两个月内、该笔点数一点没用，可在充值页一键原路退回。
- 账号注销：立即清除个人数据，订单与流水匿名保留。
- 用户协议、隐私政策版本化，后端发布新版本后 App 会要求重新确认。

**暂未接入**
- 机器人底盘、机械臂、摄像头控制：源码保留在 `backend/src/robot|arm|camera`，今后放到独立容器，目前不向模型开放。
- iOS：工程在仓库里，官方不提供安装包，要自己用 Xcode 装到 iPhone；日历同步、任务到点通知和插件到点提醒已按 Android 的行为实现，模拟器验收还在进行；支付宝入口提示「暂未开放」，苹果内购只保留了代码。

## 架构一览

```mermaid
flowchart LR
  App["Flutter App<br/>(Android / iOS)"] -- "HTTPS + SSE" --> ALB["AWS ALB"]
  Browser["浏览器（网页版）"] -- "HTTPS + SSE" --> ALB
  ALB --> API["NestJS 后端<br/>ECS Fargate"]
  API --> DB[("PostgreSQL<br/>RDS")]
  API -- "工具调用" --> LLM["DeepSeek / Claude"]
  API -- "联网搜索（可选）" --> Search["Tavily"]
  API -- "取公钥校验令牌" --> Login["curryxu.com 登录服务"]
  Alipay["支付宝"] -- "异步通知" --> ALB
  App -- "拉起支付" --> Alipay
```

后端是一个 NestJS 单体：聊天 Agent（LangChain.js 工具调用）和夜间排期 Agent（LangGraph.js 四节点流程）共用同一个模型；数据放 PostgreSQL；云端用 CloudFormation + bash 脚本部署到 AWS 新加坡区。详见 [技术与部署架构](docs/architecture.md)。

## 支付宝集成

Android 上的充值走**支付宝 App 支付**；网页上的充值走支付宝的**网页应用收款**（`alipay.trade.page.pay`），用另一个支付宝应用，要单独签约，怎么开通见 [deploy/README.md](deploy/README.md) 的「开通网页充值」。手机这边是用支付宝官方的 [`alipay-aipay`](https://aipay.alipay.com) skill 接进来的：skill 负责产品选型、接口契约、沙箱和商家开通，服务端、客户端的业务代码是按自己的规则写的。官方文档参考：[支付宝开放平台文档中心](https://opendocs.alipay.com/common/0j01km)、[AI 移动应用收款接入指南](https://aipay.alipay.com/docs/vibe-pay/mobile-app-pay/app-pay-integration-guide-new.md)。

接入过程（手机这一边）：

1. **选型**：Vibe Pay · AI 移动应用收款（`alipay.trade.app.pay`），个人支付宝账号，只做 Android。
2. **定应用标识**：先定包名 `com.curryxu.mysecretary` 并建发布密钥库，支付宝登记应用要用包名和签名 MD5，之后改包名就是新应用。
3. **服务端**（NestJS + `alipay-sdk`）：价格只由服务端按套餐决定；点数只在验签通知或服务端查单确认付款后入账，同一订单恰好入账一次；每分钟对账兜底通知丢失。
4. **客户端**（Flutter + `tobias`）：拉起支付宝后只当提示，一律向服务端确认结果。
5. **沙箱联调**：skill 的快速沙箱 + 沙箱版支付宝，覆盖付款、取消、结果未知和漏通知。
6. **商家开通上线**：通过 skill 签约 App 支付、创建应用并提审，换成正式配置，真实付一笔小额验证。
7. **退款**：用户可在 App 内整单自助退款，商家后台全额退款也会自动扣回点数。

完整过程、官方要点对照和踩过的坑见 [docs/alipay-integration.md](docs/alipay-integration.md)。

## 文档

| 想了解 | 看这里 |
|---|---|
| 怎么用 alipay-aipay skill 接入支付宝、踩过的坑 | [docs/alipay-integration.md](docs/alipay-integration.md) |
| 整体技术架构、模块划分、部署架构、支付与登录流程 | [docs/architecture.md](docs/architecture.md) |
| 秘书是怎么「动手」的：工具、系统提示词、防编造护栏、夜间排期 | [docs/agent-architecture.md](docs/agent-architecture.md) |
| 表结构、字段含义、状态枚举、迁移脚本 | [docs/database.md](docs/database.md) |
| 在自己电脑上跑起后端和 App、自己打 APK | [docs/local-development.md](docs/local-development.md) |
| 部署到自己的 AWS 账号 | [docs/aws-deployment.md](docs/aws-deployment.md) |
| 所有配置文件和参数速查（要建哪些文件、填什么） | [docs/configuration.md](docs/configuration.md) |
| 产品范围、界面设计规范、架构决策与红线 | [openspec/prd.md](openspec/prd.md)、[design.md](openspec/design.md)、[arch.md](openspec/arch.md) |
| 需求与设计的权威来源（每项能力的规格） | [openspec/specs/](openspec/specs/) |
| 运维手册 | [backend/SETUP.md](backend/SETUP.md)、[frontend/SETUP.md](frontend/SETUP.md)、[deploy/README.md](deploy/README.md) |

需求、行为与设计决策以 `openspec/` 为准；`docs/` 只做概览和上手指引，两者不一致时以 `openspec/` 和代码为准。

## 仓库结构

```
mysecretary/
├── backend/                   NestJS 后端（TypeScript）
│   ├── src/                   auth / users / chat / tasks / billing / batch-compute / ...
│   ├── migrations/            生产库的迁移 SQL（合并后由流水线自动执行新增的文件）
│   ├── config.example.yaml    配置模板（复制为 config.yaml）
│   └── Dockerfile
├── frontend/                  Flutter App（Android + iOS 同一套代码）
│   └── lib/                   pages / providers / services / models
├── web/                       网页版（React + Vite），打包后由后端提供
├── deploy/                    AWS 部署：bash 脚本 + CloudFormation 模板
│   ├── cfn/                   site.yaml（秘书自己的）/ app.yaml（应用）/ ops.yaml（错误分诊，可选）
│   ├── lambda/error-triage/   错误分诊：把 ERROR 日志变成 GitHub Issue；也接收用户反馈
│   └── tests/                 部署脚本和分诊程序的离线测试
├── openspec/                  需求与设计（规格、已归档的变更）
└── docs/                      本 README 引用的概览文档
```

## 快速开始

**只想试用**：装上面的 APK，注册即可。

**在本机跑一遍**（后端 + App，不花钱，充值直接到账，登录服务要另外在本机跑起来）：

```bash
createdb mysecretary
cd backend && cp config.example.yaml config.yaml    # 填 database.url、deepseek.api_key
npm install --legacy-peer-deps && npm run start:dev
```

网页版另开一个终端：`cd web && npm ci && npm run dev`。

完整步骤、App 怎么连本机后端见 [docs/local-development.md](docs/local-development.md)。

**部署到自己的 AWS**（约 20 分钟，约 71 美元/月）：

```bash
cp deploy/deploy.example.env deploy/deploy.local.env        # 填邮箱、域名等
cp deploy/secrets.example.yaml deploy/secrets.local.yaml    # 填 DeepSeek key 和支付宝配置
deploy/deploy.sh all
```

前置条件、要改哪些配置、支付宝怎么申请见 [docs/aws-deployment.md](docs/aws-deployment.md)。

## 测试

```bash
cd backend && npm test          # 后端（需要 Node 24；部分用例连本机 PostgreSQL，连不上会跳过）
cd frontend && flutter test     # 前端
cd web && npm test              # 网页
deploy/tests/run.sh             # 部署脚本（用假的 aws/docker 命令，不碰真实 AWS）
```

## 许可证

本项目以 [MIT 许可证](LICENSE) 发布。
