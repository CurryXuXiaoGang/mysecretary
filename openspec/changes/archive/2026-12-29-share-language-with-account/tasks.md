## 0. 开工与合并条件

2026-12-29 主人决定先写代码、开 PR；0.2 到 0.4 是合并前的条件。

- [x] 0.1 主人同意本规划，并定下退出登录后的语言。验证：design.md 里写上结论。（2026-12-29：同意，退出后保留最后一次的语言）
- [x] 0.2 开着的 PR #143、#144、#150 全部合并，本分支已并上最新 main。验证：`gh pr view` 三个都是 MERGED。（#143、#144、#150 均已合并，#155 变基后合并）
- [x] 0.3 登录服务和约定已上线。验证：curryxu 仓库 `docs/contracts/login.md` 有 `language/sync` 和 `language_rev`，且和 proposal.md 的要点一致（不一致先改本规划）；curryxu 侧确认已发布。（约定第 7 版已核对过一致，发布待确认）（2026-12-29 22:11 登录服务上线，约定以 curryxu 仓库 main 第 7 版为准）
- [x] 0.4 `keep-goal-plans-across-language` 已合并（#154）。验证：部署记录。

上线顺序：登录服务 → 秘书后端和网页 → App 新版。

## 1. 数据和同步（每项先写失败的测试）

- [x] 1.1 新增迁移 `backend/migrations/<开工日期>-language-rev.sql`（`users.language_rev int not null default 0`，可重复执行），`User` 实体加 `languageRev`。验证：迁移测试在旧表结构上执行两次都成功，老资料次数为 0、语言不变。
- [x] 1.2 `session/` 里加语言同步：调 `language/sync` 和"次数更大才写"。验证：用假请求函数覆盖 200、`applied: false`、400、401、5xx、超时、看不懂的响应；连真库覆盖次数更小或相等不写、已注销不写。

## 2. 会话解析（每项先写失败的测试）

- [x] 2.1 跟随账号语言，建资料时按 `language_rev` 取语言；适配语音握手。验证：走真守卫覆盖 `auth/local-profile` 增量规格每个场景，另测并发请求、没带 `language_rev`、不记 `setting_changed`。
- [x] 2.2 测试账户抄主人语言，`Session.languageAccount`。验证：覆盖 `auth/test-account` 增量规格每个场景；测试账户里 `Session.account` 仍然没有。

## 3. 接口（先写失败的测试）

- [x] 3.1 `PATCH /users/me/settings` 加 `accountLanguage`，旧 `language` 只在 `language_rev = 0` 时写；资料返回 `languageRev`；503 中英文案。验证：HTTP 测试覆盖 `user/profile-settings` 增量规格每个场景，含旧字段零外调、超时时同请求字段不变、测试账户里写主人。

## 4. App（先写失败的测试）

- [x] 4.1 `language_provider.dart` 改取值顺序和缓存、删 `syncIfNeeded`、点选发 `accountLanguage`、记见过的次数；`models/user.dart` 和 `auth_provider.dart` 带上 `languageRev`。验证：测试覆盖 `user/language` 增量规格每个场景；`dart analyze` 通过。

## 5. 网页（先写失败的测试）

- [x] 5.1 `session.ts` 删语言写回，`App.tsx` 在每次取到资料时应用账号语言，`Settings.tsx` 发 `accountLanguage`。验证：测试覆盖 `web/access`、`web/account` 增量规格场景，含标签页重新可见。

## 6. 文档和收尾

- [x] 6.1 更新 `openspec/prd.md`、`openspec/arch.md`、`docs/architecture.md`、`docs/database.md`、`deploy/README.md`（迁移表和上线顺序）。验证：逐条对照代码。
- [x] 6.2 整体检查。验证：后端测试、`tsc --noEmit -p tsconfig.build.json`、lint、网页测试、App 测试全部通过（前后端不同时跑）。（#155 变基后本地和流水线全部通过）

## 7. 发布和验收

- [x] 7.1 合并部署后端和网页。验证：健康检查通过，迁移已执行。（#155 合并为 d8ebe624，后端部署流水线成功）
- [x] 7.2 App 发新版，手机上的旧版换掉（装了几个就换几个）。验证：主人确认。（app-v1.0.0-d8ebe624 发版成功；主人 2026-12-29 确认已装）
- [x] 7.3 主人真机验收：主页选 English → 秘书网页和 App 变英文；App 里切回中文 → 主页变中文；测试账户里切语言 → 主人账号跟着变；退出登录后的语言符合 0.1 的结论。（主人 2026-12-29 真机确认四项都正常：主页选 English 后秘书网页和 App 变英文、回复也是英文；手机切回中文后主页跟着变；测试账户切语言，主页和本人账户都跟着变；退出后登录页保持最后的语言）
- [x] 7.4 归档。验证：归档后 `openspec validate --all` 通过。（2026-12-29 归档）
