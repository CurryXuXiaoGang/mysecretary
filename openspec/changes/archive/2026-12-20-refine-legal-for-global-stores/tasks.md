## 1. 前置核对

- [x] 1.1 （2026-12-20：主分支 #67 已归档，`openspec list` 里没有它了，主规格里能搜到该场景）确认 `add-ui-i18n-language` 已归档，再开始改协议文件；验证：`openspec list` 不再列出它，`openspec/specs/legal/consent/spec.md` 里能搜到「请求的语言还没有文档时回退到中文」
- （1.2 DeepSeek 存储地点核对：这次没做，已移到第 8 节遗留项 8.1。）
- [x] 1.3 （用户没看懂 Apple 自定义协议是什么，2026-12-20 由我定：上架时不填自定义 EULA，用 Apple 标准 EULA；审核指南条目已对原文核实，见 `legal-review.md` 第三、四条；不再需要对照 Exhibit B / D）（审核指南 5.1.1、5.1.2、3.1.1 已对原文核实；EULA 最低条款在开发者计划许可协议 Exhibit B / D，抓取时被截断，还没核对）对照 Apple 公布的自定义 EULA 最低条款和最新审核指南里关于第三方 AI 共享个人数据的条目，列出协议必须含的条目；验证：核对结果写进 `legal-review.md`，用户协议的商店条款逐条覆盖这些条目
- [x] 1.4 （用户 2026-12-20 答复：就用提议的 `support@curryxu.com` 和 `Xiaogang Xu`）与本人确认联系邮箱最终写 `support@curryxu.com`、英文名拼写为 `Xiaogang Xu`；验证：对话里得到明确答复，再写入四份文档

## 2. 测试先行

- [x] 2.1 从 `backend/src/legal/legal.seed.spec.ts` 删除对旧文本的断言（该文件只保留数据库发布版本的测试），把内容断言挪到新文件 `backend/src/legal/legal.content.spec.ts`，并为 `specs/legal/consent/spec.md` 的主体、未实现功能、最低年龄三条要求写断言（含四份文档共用同一联系邮箱、英文版不含汉字、中英文结构一一对应）；验证：`cd backend && npx vitest run src/legal/legal.content.spec.ts` 这几条先失败（2026-12-20 对旧文本跑出 32 个失败、5 个通过）
- [x] 2.2 为接收方表格、反馈公开、语音、保存期限、权利和 30 天答复四条要求写断言（含表格里每个接收方各一行且有所在地、保存期限里的 24 小时 / 14 天 / 30 天 / 7 天）；验证：同样先失败
- [x] 2.3 为法律适用、商店条款、支付渠道与退款三条要求写断言（含不含「被告住所地」「15 个工作日」，退款条款含两个月和「赠送的点数（目前仅有新用户注册赠送）」）；验证：同样先失败

## 3. 重写协议文本

- [x] 3.1 重写 `backend/src/legal/seeds/privacy.zh.html`：主体、数据清单、接收方表格、出境说明、反馈公开、语音条件句、保存期限、权利、最低年龄、联系方式、版本记录；验证：2.1 和 2.2 中针对中文隐私政策的断言通过
- [x] 3.2 重写 `backend/src/legal/seeds/terms.zh.html`：主体、最低年龄、AI 说明、计费（按渠道）、退款、商店条款、数据授权、行为规范、免责、法律适用、联系方式、版本记录；验证：2.1 到 2.3 中针对中文用户协议的断言通过
- [x] 3.3 重写 `backend/src/legal/seeds/privacy.en.html`，章节编号与中文版一一对应，不含汉字；验证：英文隐私政策的断言通过，并逐节与 3.1 对照一遍确认没有只出现在一边的内容
- [x] 3.4 重写 `backend/src/legal/seeds/terms.en.html`，条款编号与中文版一一对应，不含汉字；验证：英文用户协议的断言通过，并逐条与 3.2 对照一遍
- [x] 3.5 在浏览器里依次打开四份 HTML，检查表格、加粗和页脚排版；验证：四份都显示正常，没有多余的占位符或乱码
- [x] 3.6 按用户补充的要求更新 Tavily 的披露：写明运营方 AlphaAI Technologies Inc.、位于美国、关键词可能被保存并用于改进其服务、保存期限以对方隐私政策为准，附官方隐私政策链接和隐私咨询邮箱（已对 https://tavily.com/privacy 核实）；验证：`legal.content.spec.ts` 里先加的 Tavily 披露断言先失败、改完通过，规格里新增对应场景

## 4. 版本发布

- [x] 4.1 把 `backend/src/legal/legal.seed.ts` 的 `LEGAL_CURRENT_VERSION` 改成实施当天的日期，并把文档页脚和「生效日期」同步成同一天、标记 V2.0；验证：`npx vitest run src/legal` 全部通过，其中「升级后只有一个生效版本」「中英文版本号相同」的既有测试仍通过
- [x] 4.2 （用进程内的 HTTP 测试代替整个后端：真实 Postgres + 线上同款的 `setupApp` + supertest，核对完已删除这个临时测试）在本地起后端和数据库，调用 `GET /legal/terms`、`GET /legal/privacy`，分别带 `Accept-Language: en` 和不带；验证：返回的 `version` 是新值，中文版含「徐小刚」，英文版含 `Xiaogang Xu`，且 `language` 字段对应正确
- （4.3 部署后在手机上验证重新确认页：这次没做，已移到第 8 节遗留项 8.2。）

## 5. 清单和运维文档

- [x] 5.1 在本 change 目录新增 `legal-review.md`，列出必须由律师确认的点：争议解决对境外用户是否有效、聊天内容发往 DeepSeek 在中国境内处理、数据出境到新加坡和中国和美国、面向欧盟却没有代表和标准合同条款、最低年龄 16 周岁、商店条款、退款到支付宝的可行性，以及 1.2、1.3 的核对结果；验证：每一条都写明条款位置、为什么要确认、采用的写法
- [x] 5.2 在 `deploy/README.md` 增加一条协议核对项：改 `llm.provider`、日志或备份保留期、新增或更换第三方服务时同步改协议并升版本；验证：该文件能搜到这条，并指向 `backend/src/legal/legal.seed.ts`
- [x] 5.3 检查根目录 `README.md` 和 `docs/` 里有没有引用旧主体名、旧产品名「智能日程助手」或协议内容；验证：`grep -rn "智能日程助手\|工作室" README.md docs/` 的结果逐条处理或确认与协议无关

## 6. 验证和归档

- [x] 6.1 （合并主分支后重装依赖再跑：75 个文件通过、1 个跳过，1024 个测试通过；lint 只有旧代码里已有的提示，协议相关文件没有）运行 `cd backend && npm test` 和后端 lint；验证：全部通过，没有新增失败
- [x] 6.2 （2026-12-20 通过）运行 `openspec validate refine-legal-for-global-stores --strict`；验证：无错误
- [x] 6.3 （逐条核对过；退款「已消耗」含搜索扣点、限流计数在内存里、注销清除范围不小于承诺，都对照了代码）逐条对照 `specs/legal/consent/spec.md` 的每个场景检查四份文档；验证：每个场景都能指出文档里对应的原文，对不上的要么改文档要么改规格
- [x] 6.4 （2026-12-20：PR #73 已合并，后端部署成功，法律相关测试 59 个全过；本次归档即这一步）用 `/opsx:verify` 检查实现与 change 一致，再用 `/opsx:archive` 归档；验证：`openspec/specs/legal/consent/spec.md` 里出现新增的要求，`openspec list` 不再列出本 change

## 7. 合入主分支（2026-12-20 主分支已有语音 V1.4 和联网搜索归档，本分支基于更早的 #57）

- [x] 7.1 （2026-12-20：快进到 origin/main 后把我的改动放回去，四份协议和 `legal.seed.spec.ts` 冲突，全部以本 change 为准；主分支新增的 `privacy-voice.spec.ts` 并进 `legal.content.spec.ts` 后删除）把 `origin/main` 合入本分支，解决 `legal.seed.ts`、`legal.seed.spec.ts`、四份协议 HTML、`deploy/README.md` 的冲突，协议文本以本 change 为准；验证：`git status` 无冲突标记，`cd backend && npx vitest run src/legal` 全部通过，其中包含主分支新增的 `privacy-voice.spec.ts`（要么改成适配新文本，要么并进 `legal.content.spec.ts` 后删除）
- [x] 7.2 （`2026-12-21`；主分支 V1.4 占用了 `2026-12-20`）把 `LEGAL_CURRENT_VERSION` 改成比主分支更晚的日期并同步四份文档的「生效日期」：主分支的 V1.4 已经占用了 `2026-12-20`，同一个版本号不会重新发布，已经部署过 V1.4 的环境就拿不到本次的新文本；验证：`LEGAL_CURRENT_VERSION` 不等于主分支上的值，`legal.seed.spec.ts` 里「升级后只有一个生效版本」仍通过
- [x] 7.3 （按主分支已上线的实现改写，不再用条件句）按主分支语音的真实实现改写语音一段：按住说话由后端转给 Amazon Transcribe（语言跟随 App 界面语言，新加坡区域），不再写成「使用语音输入时可能由系统识别」的条件句，同时保留「键盘自带的听写由系统厂商处理」的说明；验证：中英文四份文档的语音说明与 `deploy/README.md` 的「语音识别」一节一致，`legal.content.spec.ts` 里语音的断言同步更新并通过
- [x] 7.4 （用户 2026-12-20 答复：Tavily 只写「用于改进其服务」，不加「训练模型」；以本 change 的文本为准）与用户确认 Tavily 披露的归属：用户在另一个 worktree 也在改协议里的 Tavily 披露，两边改的是同几句话；验证：只保留一个落地来源，另一边的相同改动撤掉或以本 change 为准，不会合并出重复或冲突的 Tavily 文字
- [x] 7.5 按用户同意的建议，在隐私政策「日志和网络信息」里补一句：服务日志带用户编号和每次语音识别的时长、音频大小、识别字数，不含音频和识别出的文字（对应主分支 #68 新增的语音日志）；验证：`legal.content.spec.ts` 里新增的断言先失败、改完通过，规格新增对应场景

## 8. 遗留项（将来做，不阻塞合并本 change）

**本 change 没做完的：**

- [ ] 8.1 （原 1.2）核对 DeepSeek 官方隐私政策里的数据存储地点：2026-12-20 公司网络连不上它的页面（`cdn.deepseek.com`），协议里「聊天内容在中国境内处理」是凭印象写的。在别的网络打开 https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html（中文版把 `en-US` 换成 `zh-CN`），找写存储国家的那一句和写输入内容保留、是否用于训练的那一段；验证：把原话和核对日期写进 `legal-review.md` 事实核对表第 1 项，说法有出入就先改 `design.md` 决策 9 再改四份协议并升版本
- [ ] 8.2 （原 4.3）部署后用一个已同意旧版本的账号在手机上重新进入；验证：被带到重新确认页，WebView 能显示新版中文和英文协议，勾选确认后进入聊天页
- [ ] 8.3 配好 `support@curryxu.com` 的收信和转发，并让回信显示这个地址而不是个人邮箱（运维操作，推荐免费转发服务加 SES SMTP 回信）；验证：从外部邮箱给它发一封信，个人邮箱收到；回信时对方看到的发件人是 `support@curryxu.com`
- [ ] 8.4 上架前把 `legal-review.md` 交给有执业资质的律师审阅；验证：每一条都有「已确认」或「已改」的记录

**范围之外、会卡上架的事（各自另开 OpenSpec change）：**

- [ ] 8.5 支付改用商店内购：Apple 审核指南 3.1.1 和 Google Play 都要求点数这类数字商品走商店内购，现在 Android 只有支付宝、iOS 没有充值入口；做完后协议第五条的渠道说明和隐私政策接收方表格里 Apple 一行要同步改，并升版本
- [ ] 8.6 隐私政策和账号删除的公开网页：商店后台要填能直接打开的网址，现在协议只通过 `GET /legal/*` 以 JSON 返回；Google Play 还要求账号删除有一个公开的申请网址
- [ ] 8.7 注册页补一行对第三方 AI 的明确许可提示：Apple 审核指南 5.1.2(i) 要求「明确披露并取得明确许可」，现在注册页只有一句「我已阅读并同意《用户协议》和《隐私政策》」
- [ ] 8.8 「关于」页里的旧占位邮箱 `feedback@mysecretary.app`、`business@mysecretary.app` 换成能收信的地址
- [ ] 8.9 商店后台的填写要与协议一致：年龄分级问卷对应「16 周岁以上」；App Store Connect 不填自定义 EULA（决策 13）；Android 清单里的录音和日历权限要在商店后台说明用途；是否把欧盟和英国列入发行地区（`legal-review.md` 第二条）由本人决定
- [ ] 8.10 退款提示文案 `refundRule3` 写「赠送的点数」，协议写「赠送的点数（目前仅有新用户注册赠送）」，效果一致，找机会统一措辞

**依赖别的 change：**

- [x] 8.11 （2026-12-20：主分支 #72 已归档 `add-streaming-voice-input`，`voice/input` 主规格里已经没有「音频不上传」「后端不提供转写接口」）`voice/input` 主规格里「音频不上传、后端无转写接口」已和实现不一致，由进行中的 `add-streaming-voice-input` 在归档时修改；验证：该 change 归档后主规格不再含这两句
- [ ] 8.12 将来给联网搜索加备用供应商时（`deploy/README.md`「Tavily 额度用完怎么办」），备用供应商同样会收到用户的搜索词，要先走 OpenSpec，并同步改隐私政策接收方表格后升版本
