## Why

拆解方案插件（如《表达力 12 周》）现在只对界面语言和它相同的用户可用（`backend/src/plugins/goal-plans/goal-plan.provider.ts` 的 `isAvailableTo`、`goal-plan.catalog.ts` 的 `usableFor`）。用户正在用中文方案时把语言切成 English，方案会从插件列表消失，聊天里按普通目标拆，夜间排期也不再按它排，而且没有任何提示。

今天在秘书里切语言就会这样。语言和 curryxu.com 账号合并（变更 `share-language-with-account`）以后，在主页或博客点一下 English 就会触发，更难发现。所以要先修这一条。

单独开一个变更、排在语言合并前面，原因：
- 它修的是现在就有的问题，不依赖登录服务和约定上线；
- 只改后端，不用发新版 App，合并部署后立刻生效；
- 语言合并有外部依赖，可能等很久，不该让这条修复跟着等。

## What Changes

- 用过的方案（现在装着，或有任务记着它）不管界面换成什么语言都继续可用：插件列表里还在、能打开、聊天和夜间排期照常按它来。
- 内容保持方案原来的语言，不翻译。
- 界面语言只决定没用过的人能看到哪些方案。

不做什么：
- 不翻译方案，不做双语方案。
- 不改飞书笔记和自建插件的可见规则。
- 切语言时不弹提示（修好以后不会再丢东西）。
- 不改客户端。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `plugin/goal-plans`：可见范围加上"用过的人"；界面语言改变不再按卸载处理。规格目前在未归档的变更 `add-goal-plans` 里。
- `plugin/catalog`：「插件文字的语言」里方案插件的例外随之改。

## Impact

- 代码：`backend/src/plugins/` 下的 `plugin.types.ts`、`plugin-directory.ts`、`goal-plans/`。没有迁移、没有配置、没有新接口。
- 基线：`openspec/prd.md` 改（「插件」那一段和 `plugin` 能力行里"只对界面语言相同的用户可见"）；`design.md`、`arch.md` 不改。
- 归档顺序：必须排在 `add-goal-plans` 归档之后，因为这里改的要求还没进主规格。
