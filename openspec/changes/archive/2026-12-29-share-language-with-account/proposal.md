## Why

秘书现在的语言是自己存的一份，和 curryxu.com 账号的界面语言（主页、博客在用）各管各的：在主页点了 English，秘书还是中文。账号侧已经有这项设置，昵称也已经共用，语言该同样合成一份。主页（登录服务）一侧已同意按秘书的估算写约定并实现。

现在只写规划：代码要等主人同意、登录服务和约定上线之后再写。

## What Changes

- 账号选过语言时，账号的语言盖过一切：秘书库、手机和网页本机记的、系统语言。
- 账号没选过时，谁也不往上推；用户在任何一处主动选一次才写进账号。
- 用户在秘书里选语言，写进账号；断网时的选择不补写。
- 测试账户跟主人的语言，在测试账户里选语言写到主人账号（和昵称不同）。
- **BREAKING** 客户端用新字段 `accountLanguage` 表示"用户点的"。旧字段 `language` 只存秘书，账号选过时忽略——旧版 App 盖不掉账号。
- App 和网页删掉"本机选择和服务端不一样就写回去"。
- 退出登录后 App 保留最后一次的语言（**待主人拍板**，见 design.md）。

不做什么：
- 不做昵称那样的首次对齐：秘书库里的 `zh` 分不清是选过还是默认值。
- 断网时的选择不排队补写。
- 不为旧版 App 做过渡兼容（只有主人一个用户），只做上面那条保护。
- 不翻译已有的任务标题、聊天记录；回前台时不强制续期令牌，别处的改动最多晚约 15 分钟到 App。
- 拆解方案在切语言后消失的问题不在这里修，见排在前面的 `keep-goal-plans-across-language`。
- 不改使用统计的事件清单。

## 接口约定要点（登录服务已确认）

- 访问令牌带 `language`（没选过就不带）和 `language_rev`（总是带；0 表示没选过；每写成功一次加 1）。`language_rev` 为 0 一律按没选过处理，不管带没带 `language`。
- 以 curryxu 仓库 `docs/contracts/login.md` 第 7 版定稿（3.2 节、第 4 节）为准。
- 登录服务退回旧版时令牌不带 `language_rev`：只用本地语言；用手里旧令牌调 `language/sync` 会得到 403 或 404，按"暂时存不了"处理。退回期间改的语言不加次数，重新发布后要用户再点一次才跟上。
- `POST /api/auth/language/sync`，Bearer 认证，请求体 `{language, ifRev?}`，返回 `{applied, language, languageRev}`；检查顺序和错误码同 `nickname/sync`。
- 登录服务加 `language_rev` 列，已经有语言的账号迁移成 1；现有网页接口也加 1；主页保存语言后续期一次。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `user/language`：取值顺序、写入时机、和账号的关系。
- `user/profile-settings`：资料带 `languageRev`；`PATCH` 加 `accountLanguage`。
- `auth/local-profile`：建资料和会话解析时跟随账号语言。
- `auth/test-account`：测试账户的语言跟主人。
- `web/access`、`web/account`：网页的取值顺序和写入。

## Impact

- 后端：`session/`、`users/`、一条迁移（`users.language_rev`）。App：语言 provider、用户模型、登录态。网页：`i18n.ts`、`session.ts`、`App.tsx`、`Settings.tsx`。
- 发布：登录服务先上线；秘书合并部署后端和网页；App 发新版（手机上的旧版换掉）。没有新密钥和权限。
- 依赖（curryxu 仓库做）：上面的接口约定；隐私政策"您登录后在网页上选过的界面语言"改成包括 App。
- 前置：开着的 PR #143、#144、#150 合并（都改 `web/src/App.tsx`）。
- 基线：`openspec/prd.md` 改（`user` 能力行和账号共用的说法）；`openspec/arch.md` 改（系统总览、`session` 和 `users` 模块、外部依赖）；`openspec/design.md` 不改。
