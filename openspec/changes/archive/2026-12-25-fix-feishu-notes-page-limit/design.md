## Context

动机和范围见 `proposal.md`，行为要求见 `specs/plugin/feishu-notes/spec.md`。以下是已对照代码核实的现状：

- 页面构建（`backend/src/plugins/feishu-notes/feishu-notes.page.ts` 的 `buildHomePage`）：有笔记时，页面是「写一条」输入框 1 块，加上每个日期分组各 2 块——一个分组标题（`section`）、一个卡片列表（`card_list`）。分组由 `groupNotesByDate` 做：按用户时区取日期，日期新的在前，记录时间未知的笔记单独一组放最后（标题「未知日期」）。
- 服务端检查（`backend/src/plugins/plugin-output.ts`）：整页积木数 `PLUGIN_LIMITS.pageBlocks` 为 60，页面用 zod 的 `.max(60)` 检查；这个常量所有插件（官方的和用户自建的）共用。
- 笔记来源：插件页用 `recentNotes(…, 30)` 取最近 30 条（飞书那边已按记录时间从新到旧排好），「写一条」提交后重新取一遍再用同一个 `buildHomePage` 建页面（`feishu-notes.provider.ts` 的 `handleAction`），所以两处走的是同一个函数。
- 实测（2026-12-25，用临时测试量的）：30 条笔记落在 29 个不同日期是 59 块、通过；落在 30 个不同日期是 61 块、不通过，错误是 `Too big: expected array to have <=60 items`；落在 15 个不同日期是 31 块、通过。
- 页面不合格时用户看到的是 HTTP 502 加 `plugin.badOutput`（「插件返回的内容有问题，暂时打不开」，`plugins/plugin-errors.ts`、`i18n/messages.ts`）。
- 中文里记录时间未知的笔记组标题是「未知日期」（`formatDateSection`，只有这一处写在代码里、没走 `messages.ts`），英文是「Unknown date」。

## Goals / Non-Goals

**Goals:**

- 任何一份最近 30 条笔记都能建出合格的页面，笔记一条不丢。
- 分组不多时页面和现在完全一样。

**Non-Goals:**

- 不改全局积木上限、不改积木格式、不改前端、不改聊天卡片、不改飞书查询的条数（理由见 `proposal.md`）。

## 前端界面

前端没有改动：「更早」只是服务端下发的一个普通分组标题（和「12月21日」「未知日期」同一种），App 照常画，所以不画线框，也不放 HTML 原型。

## 后端影响范围

模块名用 `openspec/arch.md` 里的。

```mermaid
flowchart LR
  App["Flutter App<br/>照常画分组标题"]:::same
  subgraph plugins["plugins 模块"]
    Page["feishu-notes/feishu-notes.page.ts<br/>buildHomePage：分组封顶"]:::chg
    Provider["feishu-notes/feishu-notes.provider.ts<br/>getPage 和「写一条」都调用 buildHomePage"]:::same
    Output["plugin-output.ts<br/>一页最多 60 块"]:::same
  end
  I18n["i18n/messages.ts<br/>新增「更早」"]:::chg
  Feishu["飞书开放平台<br/>最近 30 条笔记"]:::same
  Feishu --> Provider
  Provider --> Page
  Page -- "组标题文字" --> I18n
  Page --> Output
  Output -- "合格的页面" --> App
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

**改动点清单**

| 位置 | 改什么 | 对应任务 |
|---|---|---|
| `i18n/messages.ts` | 新增 `plugin.feishuNotes.earlier`（中文「更早」，英文「Earlier」） | 1.1 |
| `plugins/feishu-notes/feishu-notes.page.ts` | 分组之后、组装页面之前，把超出上限的较早分组并成「更早」一组 | 1.2 |
| `plugins/feishu-notes/feishu-notes.page.spec.ts` | 「写一条」之后刷新的页面在 30 个日期下也合格（`feishu-notes.provider.ts` 本身不用改） | 1.3 |

`plugin-output.ts`、`feishu-notes.provider.ts`、前端、数据库都不用改。

**页面怎么分组**（处理流程变了，所以画流程图）：

```mermaid
flowchart TD
  A["最近 30 条笔记<br/>飞书已按时间从新到旧排好"] --> B["按日期分组<br/>日期新的在前，未知日期在最后"]:::same
  B --> C{"分组数 > 上限？<br/>上限 = (积木上限 − 1) ÷ 2 向下取整 = 29"}:::add
  C -- "否" --> E["每组：标题 + 卡片列表"]:::same
  C -- "是" --> D["保留最新的 上限 − 1 组<br/>其余所有笔记并成一组「更早」，仍按最新在前"]:::add
  D --> E
  E --> F["检查：整页积木 ≤ 60"]:::same
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

## Decisions

### D1：在飞书笔记页自己封顶，不动全局上限

60 块的上限在 `plugin-output.ts`，所有插件共用，包括用户自建的插件（`add-plugin-recipes`）。为飞书笔记这一个边界去放宽它，会让所有插件的页面都能更大，把风险摊给不相干的人。飞书笔记页自己知道自己的积木是怎么数出来的，就在自己这里把分组数控制在上限内。

### D2：超出的并成「更早」一组，不丢笔记

放弃的方案：
- 只显示最近 28 个日期：长期记笔记的人会觉得老笔记「不见了」，而这类人恰恰是最爱用的。
- 把「日期标题」和「卡片列表」合成一个积木（每个日期只占 1 块，30 个日期 = 31 块）：要改页面积木格式，前后端和 `plugin/page` 规格都要一起改，影响面比这个边界大得多。
- 提高 `pageBlocks`：见 D1。

「更早」一组里的笔记还是按最新在前排，所以用户在页面上仍能从上往下顺着时间读。

### D3：上限从积木上限算出来，不写死 29

分组数上限 = `⌊(PLUGIN_LIMITS.pageBlocks − 1) ÷ 2⌋`，其中 1 是「写一条」输入框，2 是每组的标题和卡片列表。以后全局上限变了，这里自动跟着变，不会又悄悄超限。算出来目前是 29；超过时保留最新 28 组、合并出 1 组「更早」，合起来正好 29 组、59 块。

### D4：记录时间未知的笔记并进「更早」，不再单独成组

超限时，「未知日期」组本来就排在最后，自然落进合并的那一组；只有在分组不超过上限时它才保持原样单独显示。放弃的方案：未知日期一直单独保留一组、日期组只留 27 个——会让规则变成两层，没有必要。

### D5：新增文案走 `messages.ts`

「更早 / Earlier」放进 `i18n/messages.ts`（`plugin.feishuNotes.earlier`），和这个插件的其他文案一样。已有的「未知日期」写在 `feishu-notes.page.ts` 里，不借这次顺手挪，免得扩大改动。

## Risks / Trade-offs

- [「更早」里可能混着很多天的笔记，没有逐日的标题] → 只在最近 30 条落在 30 个不同日期时才出现，那 2 条本来就是最老的；笔记卡片上有每条自己的记录时间，不会看不出是哪天。
- [飞书那边将来把「最近」的条数从 30 改多，分组数上限仍是 29，「更早」会装更多笔记] → 卡片列表上限 50 张（`PLUGIN_LIMITS.cardsPerList`），目前 30 条装得下；改条数时要同时看这个上限，写在测试里。
- [页面整体字节数] → 并成一组不会增加笔记总数，字节数不会比 30 个不同日期时更大；任务 1.2 用 30 条长笔记的最坏情况再过一遍 `validatePage`。

## Migration Plan

没有数据迁移，没有新接口，前端不用发版：

- 发布：只发后端；老 App 看到的只是一个普通的分组标题。
- 回滚：直接 revert，页面回到「30 个不同日期就打不开」的状态，没有数据要处理。

**归档**：本变更的规格往 `plugin/feishu-notes` 加一条要求，而这个规格还在没归档的 `add-feishu-notes-plugin` 里（28/35 个任务）。两个变更谁先归档都行：本变更的 Purpose 与那边逐字相同，先归档的会建出主规格，后归档的往里加要求。

## 已知遗留

- 页面上「未知日期」的标题还是写在代码里的，没走 `messages.ts`，这次不动。
- 没有办法在线上手机上复现（要 30 天的笔记），验证靠测试加部署后确认插件页仍能正常打开。

## 与旧文档的关系

没有与 `openspec/design.md`、`prd.md`、`arch.md` 现有内容冲突的地方，三份基线都不用改。
