## Why

项目现在有 36 份规格（约 5500 行，分 14 个领域）、`openspec/config.yaml` 里的项目背景、根目录 README 和 7 份 `docs/` 概览，但没有一份回答这几个问题的总览：产品到底是什么、边界在哪、界面靠什么保持一致、架构有哪些不能碰的红线。新增变更时没有统一的基线可以对照，只能在规格堆里自己拼。

两件旧事让这个缺口更明显：

- 2026-12-02 的清理（归档变更 `baseline-existing-capabilities`）删掉了 `openspec/prd.md`、`design.md`、`arch.md`，原因是它们是通用模板、内容大多已过期，不是因为不需要基线。同一变更的 D4 决定暂不写界面设计规范，理由是当时代码里没有集中的设计常量；这个前提已经变了，`frontend/lib/theme/app_theme.dart` 现在集中定义了 `AppColors`、`AppText`、`AppRadius`。
- `user/appearance` 和 `user/language` 两份规格都写着「具体色值和实现方式见设计文档」，但这份设计文档并不存在。

现在做，是因为用户明确要求补上基线，而且联网搜索、流式语音、中英文双语这几项都是最近才加的，拖得越久越难补准。

## What Changes

- 新增三份基线，放在 `openspec/` 根目录，只写已对照代码或规格核实过的现状：
  - `openspec/prd.md`：产品定位、能力地图（按领域链接到规格）、核心原则、明确不做的事。
  - `openspec/design.md`：界面设计规范，含设计原则、颜色/字号/圆角令牌、导航与页面清单、聊天界面和双语文案的约定。
  - `openspec/arch.md`：系统总览、技术栈、模块边界、架构红线、关键决策及理由、部署拓扑摘要。
- 分层规则：基线管「是什么」（产品范围、设计规范、架构决策），规格管「怎么做」（每项能力的具体行为）。基线里不抄规格中的具体数字（点数、限流、时长、价格），只链接过去，数字只在一处维护。
- 更新 `openspec/config.yaml`：
  - `context` 里的「文档分工」改写，说明基线与规格的分层和冲突时谁说了算，并提示创建任何 OpenSpec 文档前先读这三份。
  - `context` 里界面那一段删掉具体色值和尺寸数字，改为指向 `openspec/design.md`，让色值只在一处维护。
  - `rules.proposal` 增加一条：Impact 必须写明是否改变 prd/design/arch，改变就在同一个变更里同步更新。这是防止基线再次过期的机制。
- `docs/architecture.md`、`docs/agent-architecture.md` 开头各加一行，指向 `openspec/arch.md`；根目录 `README.md` 的文档表加一行指向三份基线。其余内容不动。
- 两份规格里的「见设计文档」不改文字，有了 `openspec/design.md` 之后自然成立。

**不做什么：**

- 不改任何运行代码、接口、数据库、部署，也不改 36 份规格。
- 不写路线图、成功指标、用户量、人物画像：这些无法从代码或规格核实，`config.yaml` 要求「只写已核实的事实」。
- 不重写 `docs/` 里已有的架构导览，它们继续做细节导览，和基线冲突时以基线、规格和代码为准。
- 不加自动检查基线是否过期的 CI 或脚本，先靠 `rules.proposal` 这条规则约束；以后证明不够再单独提。
- 发现的代码与规格不一致只记录在本变更的 design.md，不顺手改。

## Capabilities

### New Capabilities

无。三份基线是仓库文档，不是产品行为。

### Modified Capabilities

无。没有任何需求发生变化，`.openspec.yaml` 已设置 `skip_specs: true`。

## Impact

- 新增文件：`openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`。
- 修改文件：`openspec/config.yaml`（`context` 的文档分工段落和界面段落、`rules.proposal` 一条）、`docs/architecture.md`、`docs/agent-architecture.md`（各一行指引）、`README.md`（文档表一行）。
- 对运行代码、接口、数据库、部署、测试没有影响。
- 对以后的流程有影响：每个变更的 proposal 都要回答「是否影响基线」，基线成为 OpenSpec 变更要同步维护的第二处权威来源。
