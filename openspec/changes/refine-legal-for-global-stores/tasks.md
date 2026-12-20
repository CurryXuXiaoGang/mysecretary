## 1. 前置核对

- [ ] 1.1 确认 `add-ui-i18n-language` 已归档，再开始改协议文件；验证：`openspec list` 不再列出它，`openspec/specs/legal/consent/spec.md` 里能搜到「请求的语言还没有文档时回退到中文」
- [ ] 1.2 （2026-12-20 公司网络两次连不上 `cdn.deepseek.com`，需要本人在别的网络核对，或把原文贴给我）对照 DeepSeek 官方隐私政策最新文本，确认「聊天内容在中国境内处理」的说法和它的数据保留说明；验证：在 `legal-review.md` 的 DeepSeek 一条里写明核对日期和依据链接，说法有出入就先改 `design.md` 决策 9 再动文本
- [ ] 1.3 （审核指南 5.1.1、5.1.2、3.1.1 已对原文核实；EULA 最低条款在开发者计划许可协议 Exhibit B / D，抓取时被截断，还没核对）对照 Apple 公布的自定义 EULA 最低条款和最新审核指南里关于第三方 AI 共享个人数据的条目，列出协议必须含的条目；验证：核对结果写进 `legal-review.md`，用户协议的商店条款逐条覆盖这些条目
- [ ] 1.4 与本人确认联系邮箱最终写 `support@curryxu.com`、英文名拼写为 `Xiaogang Xu`；验证：对话里得到明确答复，再写入四份文档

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
- [ ] 4.3 （没做：需要完整后端配置和模拟器，而重新确认流程的代码本次没改；部署后在手机上用旧版本账号验证）在本地 App 里用一个已同意旧版本的账号重新进入；验证：被带到重新确认页，WebView 能显示新版中文和英文协议，勾选确认后进入聊天页

## 5. 清单和运维文档

- [x] 5.1 在本 change 目录新增 `legal-review.md`，列出必须由律师确认的点：争议解决对境外用户是否有效、聊天内容发往 DeepSeek 在中国境内处理、数据出境到新加坡和中国和美国、面向欧盟却没有代表和标准合同条款、最低年龄 16 周岁、商店条款、退款到支付宝的可行性，以及 1.2、1.3 的核对结果；验证：每一条都写明条款位置、为什么要确认、采用的写法
- [x] 5.2 在 `deploy/README.md` 增加一条协议核对项：改 `llm.provider`、日志或备份保留期、新增或更换第三方服务时同步改协议并升版本；验证：该文件能搜到这条，并指向 `backend/src/legal/legal.seed.ts`
- [x] 5.3 检查根目录 `README.md` 和 `docs/` 里有没有引用旧主体名、旧产品名「智能日程助手」或协议内容；验证：`grep -rn "智能日程助手\|工作室" README.md docs/` 的结果逐条处理或确认与协议无关

## 6. 验证和归档

- [x] 6.1 （合并主分支后重装依赖再跑：75 个文件通过、1 个跳过，1024 个测试通过；lint 只有旧代码里已有的提示，协议相关文件没有）运行 `cd backend && npm test` 和后端 lint；验证：全部通过，没有新增失败
- [x] 6.2 （2026-12-20 通过）运行 `openspec validate refine-legal-for-global-stores --strict`；验证：无错误
- [x] 6.3 （逐条核对过；退款「已消耗」含搜索扣点、限流计数在内存里、注销清除范围不小于承诺，都对照了代码）逐条对照 `specs/legal/consent/spec.md` 的每个场景检查四份文档；验证：每个场景都能指出文档里对应的原文，对不上的要么改文档要么改规格
- [ ] 6.4 用 `/opsx:verify` 检查实现与 change 一致，再用 `/opsx:archive` 归档；验证：`openspec/specs/legal/consent/spec.md` 里出现新增的要求，`openspec list` 不再列出本 change

## 7. 合入主分支（2026-12-20 主分支已有语音 V1.4 和联网搜索归档，本分支基于更早的 #57）

- [x] 7.1 （2026-12-20：快进到 origin/main 后把我的改动放回去，四份协议和 `legal.seed.spec.ts` 冲突，全部以本 change 为准；主分支新增的 `privacy-voice.spec.ts` 并进 `legal.content.spec.ts` 后删除）把 `origin/main` 合入本分支，解决 `legal.seed.ts`、`legal.seed.spec.ts`、四份协议 HTML、`deploy/README.md` 的冲突，协议文本以本 change 为准；验证：`git status` 无冲突标记，`cd backend && npx vitest run src/legal` 全部通过，其中包含主分支新增的 `privacy-voice.spec.ts`（要么改成适配新文本，要么并进 `legal.content.spec.ts` 后删除）
- [x] 7.2 （`2026-12-21`；主分支 V1.4 占用了 `2026-12-20`）把 `LEGAL_CURRENT_VERSION` 改成比主分支更晚的日期并同步四份文档的「生效日期」：主分支的 V1.4 已经占用了 `2026-12-20`，同一个版本号不会重新发布，已经部署过 V1.4 的环境就拿不到本次的新文本；验证：`LEGAL_CURRENT_VERSION` 不等于主分支上的值，`legal.seed.spec.ts` 里「升级后只有一个生效版本」仍通过
- [x] 7.3 （按主分支已上线的实现改写，不再用条件句）按主分支语音的真实实现改写语音一段：按住说话由后端转给 Amazon Transcribe（语言跟随 App 界面语言，新加坡区域），不再写成「使用语音输入时可能由系统识别」的条件句，同时保留「键盘自带的听写由系统厂商处理」的说明；验证：中英文四份文档的语音说明与 `deploy/README.md` 的「语音识别」一节一致，`legal.content.spec.ts` 里语音的断言同步更新并通过
- [x] 7.4 （用户 2026-12-20 答复：Tavily 只写「用于改进其服务」，不加「训练模型」；以本 change 的文本为准）与用户确认 Tavily 披露的归属：用户在另一个 worktree 也在改协议里的 Tavily 披露，两边改的是同几句话；验证：只保留一个落地来源，另一边的相同改动撤掉或以本 change 为准，不会合并出重复或冲突的 Tavily 文字
