## Why

按周练习 2026-12-31 上线当天，主人建好插件以后问："插件没给我建立任务呢，怎么使用？"。建好插件只是存下计划，要去聊天里说开始的那句话、再回"行"才会排进日程，可是保存以后停在详情页，最大的按钮是"打开"，打开也只有一行"你可以说……"，下一步该做什么没有写在按钮上。

## What Changes

- 建了练习计划的自建插件，装着时，详情页标题下面多一个主按钮"开始练"（英文 Start practicing）。点了回到聊天，把这份计划开始时说的那句话写进输入框，由用户自己点发送；后面照旧：秘书先给看怎么排，说"行"才排。
- 页面上只留一个主按钮：有"开始练"时，"打开"改成次要样式。
- 输入框里有写到一半的字时留着，开始的那句接在下一行。
- 手机 App（Android、iPhone）和网页（电脑、手机浏览器）一起做，位置、文字、行为一样。网页多两处：回到主页时停在"聊天"这一栏、日历回到今天；用键盘的设备上光标放进输入框，按回车就能发。
- `GET /api/plugins/:id` 多返回一项：开始时说的那句话。
- 不做：点了直接发出去；从详情页看出"已经在练"（点了以后秘书会说已经在练、练到第几段）；官方的拆解方案（它没有开始那句话，要先答几个问题）；插件自己的页面（"打开"以后那一页）。
- 不新增使用统计的事件、字段和取值，不改设备上存的东西：填好的字和自己写到一半的一样，只在内存里，关掉 App、刷新网页就没了。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `plugin/catalog`：插件详情多返回开始时说的那句话；手机详情页的"开始练"。
- `web/plugins`：网页详情页的"开始练"，和按钮的位置。

## Impact

- 后端：`plugins` 模块的登记内容和详情接口。没有数据库改动。
- 手机：`pages/plugins/plugin_detail_page.dart`、`providers/chat_draft_provider.dart`、`pages/chat/widgets/chat_composer.dart`、`models/plugin.dart`、两份 ARB。
- 网页：`pages/PluginDetail.tsx`、`pages/Home.tsx`、`chat/draft.ts`、`chat/Composer.tsx`、`plugins/types.ts`、`i18n.ts`。
- 基线：`openspec/design.md` 里插件详情页的两处说明要更新；`prd.md`、`arch.md` 不变。
- 兼容：旧版 App 不认识新的一项，照旧；新版 App 碰到旧后端没有这一项，不显示按钮。
- 归档要排在 `add-weekly-practice` 后面：开始的那句话是它加的，两份都改了 `web/plugins`「插件详情和装卸」。
