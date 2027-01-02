## REMOVED Requirements

### Requirement: 能回到 curryxu.com 主页
**Reason**: 主页顶栏去掉了，回主站和去别的网站都由第一行导航栏完成。
**Migration**: 见「每一页顶上有和 curryxu.com 一样的页眉」。

## ADDED Requirements

### Requirement: 每一页顶上有和 curryxu.com 一样的页眉
网页登录后的每一页 SHALL 在顶上显示一行页眉，文字、间距、展开收起、键盘操作和读屏名 SHALL 与 curryxu.com 的页眉一致：左边「curryxu」，右边「博客」「我的秘书」「每日 AI 新闻」「下载」（下拉）「账号」和语言按钮；窄于 768 像素时导航收进菜单按钮。「我的秘书」SHALL 标成当前（加粗、`aria-current`），点了 SHALL 回秘书主页且不整页刷新；其余链接 SHALL 在当前标签页打开对应的网站。「账号」SHALL 直接写「账号」，SHALL NOT 为此多发请求。语言按钮 SHALL 和设置页的「语言」是同一件事：立即生效并写进账号，写失败时保持刚选的语言、说明保存失败。取登录状态中、登录失效和出错页 SHALL NOT 显示页眉。手机 App 里 SHALL NOT 有它。

#### Scenario: 回 curryxu.com
- **WHEN** 用户点页眉左边的「curryxu」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 在插件页点「我的秘书」
- **WHEN** 用户在插件列表点页眉的「我的秘书」
- **THEN** SHALL 显示秘书主页，页面 SHALL NOT 整页刷新，聊天里没发出的草稿 SHALL 还在

#### Scenario: 手机浏览器里打开菜单
- **WHEN** 用户在 390 像素宽的浏览器里点菜单按钮，再按 Esc
- **THEN** 菜单 SHALL 列出各个链接，按 Esc 后 SHALL 收起，焦点 SHALL 回到菜单按钮

#### Scenario: 在页眉换语言
- **WHEN** 中文界面的用户点「English」
- **THEN** 页面 SHALL 立即变成英文，账号的语言 SHALL 写成英文

### Requirement: 第二行是秘书自己的页面
页眉下面 SHALL 有第二行导航（新用户引导页除外）：左边秘书头像和名字，右边「聊天与日历」「目标与复盘」「插件」「设置」，当前所在的 SHALL 用主色加下划线并带 `aria-current`；插件详情、插件页、新建和编辑插件 SHALL 算「插件」，充值、反馈、关于 SHALL 算「设置」，任务详情 SHALL 算「聊天与日历」。窄于 900 像素时 SHALL NOT 显示头像和名字，项目是「聊天」「日历」「目标与复盘」「插件」「设置」一行，主页 SHALL NOT 另有聊天和日历的标签；放不下时 SHALL 能横着滑，当前那个 SHALL 看得见，SHALL NOT 换行或截断。

#### Scenario: 手机浏览器里切到日历
- **WHEN** 用户在 390 像素宽的浏览器里点「日历」，进设置页，再点「日历」
- **THEN** 两次 SHALL 都显示月历，「日历」SHALL 标成当前

#### Scenario: 任务详情算在聊天与日历下
- **WHEN** 电脑上的用户打开一条任务的详情
- **THEN** 「聊天与日历」SHALL 标成当前

### Requirement: 从导航栏离开和点返回一样
新建或编辑插件的页面上有没保存的改动时，点页眉或第二行里任何会离开这一页的链接 SHALL 先问，规则同 `web/plugin-builder` 的「后退是上一步，填过的不会白填」。按住修饰键在新标签页打开的 SHALL NOT 问。

#### Scenario: 填了一半点「插件」
- **WHEN** 用户新建插件填了名字，点第二行的「插件」
- **THEN** SHALL 先问要不要离开，选「留下」SHALL 什么都不变

#### Scenario: 填了一半点「博客」
- **WHEN** 用户新建插件填了名字，点页眉的「博客」，在问的那一句里选「留下」
- **THEN** SHALL 留在原页面，填过的内容 SHALL 还在

### Requirement: 子页面的面包屑写着什么就去什么
子页面左上角 SHALL 在内容区写「栏目名 › 标题」，读屏名是「返回」。点它 SHALL 去写着的那一页：上一页正是那一页的 SHALL 后退回去（滚动位置、搜索的字都在），从别处进来的（聊天卡片、提醒、第三方授权回来、直接打开）SHALL 打开那一页。任务详情从复盘进来的 SHALL 写「目标与复盘」，从另一条任务进来的 SHALL 写「任务详情」，其余写「聊天与日历」。浏览器后退 SHALL 不受影响。新建插件过了第一步 SHALL 只画「‹」，仍是上一步。

#### Scenario: 从市场进详情再回列表
- **WHEN** 用户在市场里搜了一个词，点开一个插件，再点「插件 ›」
- **THEN** SHALL 回到市场，搜的词 SHALL 还在

#### Scenario: 从聊天卡片进插件页
- **WHEN** 用户点聊天卡片上的「打开插件」，再点「插件 ›」
- **THEN** SHALL 显示插件列表；按浏览器后退 SHALL 回到插件页
