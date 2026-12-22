> 备注：2026-12-21 已合并上线（PR #78）：自动化测试和 CI 通过，两个迁移已由流水线在生产执行（清昵称 `UPDATE 1`），后端和 Android 新版已发布。没做的验证：3.4 真实模型人工验证（开发机没有真实 DeepSeek 密钥）、6.3 手机上的上线后核对、6.4 通知博客侧、上线后「昵称等于邮箱前缀」残留行数的核对（待你确认后用一次性任务只读查）。4.3 协议文字：PR 合并视为确认，但隐私政策第三条（五）出境说明的个人信息清单是否加入昵称和秘书名字，尚未答复。

依赖顺序：1 → 2 → 3、4 可并行 → 5 → 6。后端（1 到 4）合并并上线之前，不要发布带昵称输入框的客户端；`add-ui-i18n-language` 归档之前不要归档本变更（见 design.md 的「归档顺序」）。

测试命令：后端 `cd backend && npm test`，前端 `cd frontend && flutter test`。

## 1. 数据库

- [x] 1.1 新增迁移 `backend/migrations/2026-12-20-assistant-name.sql`：`ALTER TABLE users ADD COLUMN IF NOT EXISTS assistant_name varchar(64)`，`User` 实体加 `assistantName`（可空）；验证：参照 `user-language.migration.spec.ts` 新增迁移测试，在测试库上连续执行两次都成功，文件小于 5000 字节，老用户行的 `assistant_name` 为空
- [x] 1.2 新增迁移 `backend/migrations/2026-12-20-clear-auto-nicknames.sql`：只把 `email IS NOT NULL` 且昵称等于 `left(split_part(email,'@',1),64)` 的行置空；验证：迁移测试覆盖四种行——昵称等于邮箱前缀的被清空、用户改过的不同昵称保持不变、邮箱为空的旧微信账号保持不变、已注销账号保持不变——并且连续执行两次结果一致，文件小于 5000 字节
- [x] 1.3 把两个迁移登记到 `docs/database.md` 的迁移表，在 `users` 表描述里补 `assistant_name`，在注销清除清单里补秘书名字；验证：`grep` 能找到两个文件名、`assistant_name`，注销那段列出了秘书名字

## 2. 后端：名字规则、注册、设置

- [x] 2.1 新增名字校验函数（去首尾空白、按码点数计 1 到 20、拒绝控制字符和行/段分隔符），并在 `backend/src/i18n/messages.ts` 加中英文报错文案；验证：单元测试覆盖——首尾空白被去掉、中间空格保留、恰好 20 个字符通过、21 个字符被拒、纯空白被拒、含换行被拒、含 U+2028 被拒、一个表情符号算 1 个字符，`messages.spec.ts` 的中英文占位符和无汉字检查通过
- [x] 2.2 `POST /auth/register` 加必填 `nickname`，去掉 `auth.service.ts` 里取邮箱前缀的写法，昵称和密码的校验先于验证码消耗；验证：`auth.service.spec.ts` 和 `auth.controller.spec.ts` 新增用例——填昵称注册后账号昵称等于去空白后的昵称、昵称不是邮箱前缀、缺昵称返回 400 且未创建账号、昵称无效返回 400 且验证码仍可用（用同一个验证码补上昵称重试成功）、两个账号可以用同一个昵称注册
- [x] 2.3 `PATCH /users/me/settings` 接受 `nickname` 和 `assistantName` 并校验，`nickname: null` 返回 400，不合格时同一请求里的其他字段也不修改；`GET /users/me` 和登录、注册响应里的用户对象返回 `assistantName`（设置过的名字，否则按请求语言取默认名「小白」或 `Xiaobai`）；验证：新增 HTTP 用例（照 `users.language.spec.ts` 和 `language.http.spec.ts` 的写法）覆盖规格里的全部场景——更新昵称、不合格昵称且其他字段不变、`null` 昵称、更新秘书名字、空秘书名字、中英文默认名、设置过的名字不随语言变化、老账号昵称为 `null`
- [x] 2.4 `account-purge.service.ts` 注销时一并清空 `assistant_name`（补扫用的同一条语句也要带上）；验证：`account-purge.service.spec.ts` 和 `users.delete-account.http.spec.ts` 新增断言——设置过秘书名字的用户注销后该列为空，其他用户的秘书名字不变；补扫重复执行没有副作用

## 3. 后端：助手提示词

- [x] 3.1 中英文系统提示词在身份句之后加名字段落：秘书名字总是有，用户昵称有才有，附一句「偶尔称呼、不要每句都叫」的约束；名字进提示词前再去一遍控制字符；聊天请求把两个名字传进提示词；验证：`system-prompt.spec.ts` 新增用例覆盖规格里的场景——默认名「小白」和 `Xiaobai`、自定义名字、有昵称、老账号无昵称时提示词里没有用户名字相关的任何文字也没有邮箱、含「忽略以上所有规则」的昵称被原样放在名字位置且其余规则段落不变
- [x] 3.2 更新黄金文件（目前只有中文的 `system-prompt.zh.txt` 和 `system-prompt.zh.search.txt`；英文提示词没有黄金文件，靠 3.1 的断言保护），评审时只应看到名字相关的新增行；验证：`git diff` 的黄金文件差异只有名字段落，黄金文件相关测试通过
- [x] 3.3 夜间排期提示词保持不带名字，联网搜索词不放名字的规则保持不变；验证：`schedule-prompt.spec.ts` 新增用例——给定昵称和自定义秘书名字的用户，排期提示词里两者都不出现；`llm.service.search.spec.ts` 里搜索词不含个人信息的用例仍然通过
- [ ] 3.4 用真实模型人工验证：中文和英文各发十来条日常对话（安排日程、闲聊、问「你叫什么」、问天气走联网），检查助手能报出自己的名字、不会每条回复都叫用户名字、联网搜索词里没有昵称；验证：把观察结果（每类对话是否合格、有没有过度称呼）写进 PR 描述

## 4. 隐私政策与版本号

- [x] 4.1 修改 `backend/src/legal/seeds/privacy.zh.html` 和 `privacy.en.html`：账号信息一条里昵称改为「注册时由您自己填写」，DeepSeek 一行的「涉及的个人信息」加上「您设置的昵称和秘书名字」，文末更新说明加一段本次变化；验证：`legal.seed.spec.ts` 或新增的种子内容测试断言——两份新文本里不再出现「默认取邮箱”@”前的部分」（英文版对应的 derive 说法）、DeepSeek 一行含昵称和秘书名字的字样
- [x] 4.2 把 `LEGAL_CURRENT_VERSION` 升到发布当天的日期；验证：`legal.seed.spec.ts` 通过——启动时旧版本记录失效、中英文各插入一条新的有效记录；`GET /legal/version` 返回新版本号
- [ ] 4.3 由用户确认中英文政策的最终文字；验证：PR 里贴出两份文字的改动，用户回复确认之后才合并（英文版只是忠实译文，不构成法律意见）

## 5. 前端

- [x] 5.1 `AppUser` 加 `assistantName`（缺省为空字符串），`copyWith` 补上昵称和秘书名字；`auth_provider.dart` 的 `updateSettings` 里拼用户对象的那段带上 `assistantName`；验证：单元测试覆盖——`AppUser.fromJson` 解析 `assistantName`、缺字段时为空；`copyWith` 能改昵称和秘书名字；调用 `updateSettings({'nickname': 'x'})` 之后用户对象的 `assistantName` 没有丢（即使随后刷新失败）；`flutter test` 全部通过
- [x] 5.2 新增名字校验函数（规则同 2.1，按码点数计）和通用的「修改名字」对话框（保存动作由调用方传入，参照 `habit_dialog.dart` 的写法），新增中英文 ARB 文案；验证：widget 测试覆盖——预填当前名字、留空或只有空白时不调用保存并提示「请输入名字」、超过 20 个字符时提示、保存成功后关闭、保存失败时提示「保存失败，请稍后重试」且保持打开；`l10n_parity_test` 和 `no_hardcoded_cjk_test` 通过
- [x] 5.3 注册：`api_service.dart` 的注册请求和 `AuthNotifier.register` 多传 `nickname`；注册页在验证码和密码之间加昵称输入框，提交时按规则校验（「请输入昵称」「昵称最多 20 个字符」），「获取验证码」不要求昵称；验证：新增测试断言注册请求体里有 `nickname`；`auth_pages_test.dart` 同步更新测试替身后新增用例——昵称为空或过长时点「注册并登录」不发请求并提示、只填邮箱点「获取验证码」照常发请求、其他输入有效且昵称合格时交给 `register` 的昵称是去掉首尾空白后的值；英文渲染下页面没有汉字
- [x] 5.4 「我的」页顶部的名字可点击（昵称为空显示「用户」，旁边有修改图标），「助手设置」加「秘书名字」入口（副标题显示当前名字）；验证：widget 测试覆盖规格里设置页的全部场景——改昵称、老账号第一次取昵称、改秘书名字、输入不合格不发请求、保存失败保留原名；原有的设置页测试（`settings_reminder_test.dart`、`settings_feedback_entry_test.dart`）仍通过
- [x] 5.5 聊天页顶部显示秘书名字，`assistantName` 为空时回退到 App 名；验证：widget 测试——默认显示「小白」、改名后返回聊天页显示新名字、`assistantName` 为空时显示 App 名
- [x] 5.6 核对语言切换流程：切换语言并写到服务端之后，客户端必须重新拉取 `GET /users/me`，没改过秘书名字的用户顶部的名字才会跟着换；验证：测试覆盖——没改过名字的用户从中文切到英文后，聊天页顶部和「助手设置」里显示 `Xiaobai`；改过名字的用户切换语言后名字不变

## 6. 文档与上线

- [x] 6.1 更新 `deploy/README.md`：写明「发布完成后用 `deploy/admin-run-sql.sh backend/migrations/2026-12-20-clear-auto-nicknames.sql` 再手工执行一次，并核对昵称等于邮箱前缀的行数为 0」的上线步骤，以及「合并后端到新 App 发布之间新用户无法注册」的提醒；`docs/local-development.md` 的注册 curl 示例和 `docs/architecture.md` 的注册时序图加上 `nickname`；验证：`grep -rn "auth/register" docs` 的每一处示例都带 `nickname`，`grep -rn "邮箱前缀\|@ 前" docs README.md deploy/README.md` 里没有残留的旧说法
- [x] 6.2 全量回归；验证：`cd backend && npm test && npm run lint`、`cd frontend && flutter analyze && flutter test` 全部通过；`openspec validate add-profile-names` 通过
- [ ] 6.3 上线后核对（需要用户在手机上操作）：发布完成后手工重跑清空语句；用一次性只读任务确认库里没有昵称等于邮箱前缀的行；在手机上用新邮箱完整走一遍注册（填昵称）、修改昵称、修改秘书名字、聊天里问「你叫什么」「我叫什么」、切换英文后秘书名字变成 `Xiaobai`、重新同意新版协议；验证：每一步的结果写进 PR 或发布说明
- [ ] 6.4 通知博客侧：注册请求要带 `nickname`；验证：在发布说明里写明，并确认博客侧是否已经接入注册接口
