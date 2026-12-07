## 1. 准备

- [x] 1.1 备份所有待删旧文档到仓库外；验证：压缩包内文件数等于待备份文件数（95 个）
  - 实际：`~/mysecretary-旧文档备份-2026-12-02.tar.gz`，95 对 95。英文规格另备份到 `~/mysecretary-英文规格备份-2026-12-02.tar.gz`（12 个）。
- [x] 1.2 写 `openspec/config.yaml` 的中文 `context` 和 `rules`；验证：`openspec instructions` 能读到 context 和 rules，每条事实都对照过代码或配置（技术栈取自 `package.json`、`pubspec.yaml`，公开路由取自代码里的 `@Public()` 清单，界面基调取自 `main.dart`）

## 2. 补写 11 个基线规格

- [x] 2.1 `task/hierarchy`（8 条要求）：验证：每条要求在 design.md 核对表里有代码出处
- [x] 2.2 `chat/streaming-reply`（7 条）
- [x] 2.3 `chat/llm-tools`（5 条）
- [x] 2.4 `chat/assistant-behavior`（8 条）
- [x] 2.5 `planning/nightly-batch`（5 条）
- [x] 2.6 `calendar/sync`（6 条）
- [x] 2.7 `voice/input`（6 条）
- [x] 2.8 `legal/consent`（6 条）
- [x] 2.9 `user/profile-settings`（5 条）
- [x] 2.10 `auth/session-guard`（6 条）
- [x] 2.11 `robot/control`（6 条）
- [x] 2.12 审阅并去掉规格里不必要的内部类名和函数名；验证：全文搜索 `JwtAuthGuard`、`isSessionRevoked`、`LlmService`、`APP_GUARD` 等为 0 处，`openspec validate baseline-existing-capabilities --strict` 通过

## 3. 现有 12 个英文规格译成中文

- [x] 3.1 译完 `auth`（4）、`billing`（3）、`chat`（2）、`deploy`（2）、`ops`（1）；验证：每个文件的 `### Requirement:` 和 `#### Scenario:` 数量与备份一致，点数统一叫「点数」，`openspec validate --specs` 全过
  - 实际：12 个文件的要求数和场景数与备份逐个一致（共 70 条要求 / 156 个场景），翻译器统一把「points」译成了「积分」，我改回产品里一直用的「点数」（共 115 处）；校验 12 项全过。

## 4. 归档

- [x] 4.1 `openspec validate`、同步进主规格并归档；验证：`openspec list` 无遗留变更，`openspec validate --specs` 23 项全过
  - 实际：变更校验（严格模式）通过；11 个新能力同步进主规格，每个能力的要求数与变更里的增量规格一致；`openspec validate --specs` 23 项全过；变更已归档到 `changes/archive/2026-12-02-baseline-existing-capabilities`。

## 5. 清理旧文档（归档之后做，做完回来勾选）

- [x] 5.1 删除 `.zread/`、`CODEMAP.md`、`docs/`、`需求及设计文档/`、`sdd_reference/`、`.superpowers/`、`openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`、`backend/README.md`、`frontend/README.md`、`.claude/skills/codemap-skills/`，并去掉 `.gitignore` 里的 `docs/superpowers/`；验证：`find` 列出的剩余文档只有 `openspec/`、三份运维手册、`deploy/ses/use-case.txt`、`legal` 种子 html、`.claude` 命令、`alipay-aipay` 技能和 iOS 自带的 README
  - 实际：删除前再核对一次，待删文件 95 个、备份 95 个；删除后 `find` 列出的剩余文档只有 `frontend/SETUP.md`、`backend/SETUP.md`、`deploy/README.md`、`deploy/ses/use-case.txt`、两份 `legal` 种子 html 和 iOS 自带的 README（`openspec/`、`.claude` 命令和 `alipay-aipay` 技能不算），`.gitignore` 里 `docs/superpowers/` 一行已去掉。
- [x] 5.2 重写 `frontend/SETUP.md`（去掉微信登录、微信支付，改成邮箱登录、支付宝、API 地址、权限、最低版本）；验证：文档里没有「微信」，每条配置都能在代码里找到对应项
  - 实际：重写成 7 节（后端地址、登录、支付、打正式包、权限、最低版本、测试）；iOS 最低版本原文写 17.0，实际是 15.0，Android 26 对；原来的微信登录和微信支付两段整段去掉。每条都对过代码：`app_config.dart`、`AndroidManifest.xml`、`Info.plist`、`build.gradle.kts`、Xcode 工程。
- [x] 5.3 修掉指向已删文件的引用，在 `backend/SETUP.md` 开头说明「需求和设计以 `openspec/` 为准」；验证：全仓搜索 `docs/`、`.zread`、`CODEMAP`、`需求及设计文档`、`sdd_reference`、`superpowers` 没有指向已删文件的引用
  - 实际：全仓搜索只剩 `deploy/README.md` 的合法引用（该文件保留）；`backend/SETUP.md` 开头加了一句「需求和设计以 `openspec/` 为准」。
- [x] 5.4 后端 `vitest` 全量、前端 `flutter test` 各跑一遍；验证：全部通过（本次没改代码，只是保险）
  - 实际：后端 25 个文件 337 个用例全过，前端 59 个用例全过。
