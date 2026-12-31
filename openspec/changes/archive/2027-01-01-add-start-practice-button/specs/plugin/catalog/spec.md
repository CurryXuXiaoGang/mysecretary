## ADDED Requirements

### Requirement: 从详情页开始练

手机 App 的插件详情页上，有练习计划的自建插件装着时，标题下面 SHALL 有一个占满一行的主按钮"开始练"（英文 "Start practicing"）；这时"打开" SHALL 改成次要样式，页面上只有一个主按钮。没装、没有练习计划、或者没有开始那句话的（官方的拆解方案）SHALL NOT 有这个按钮，"打开"的样子 SHALL 不变。正在装卸时 SHALL NOT 能点。

点了以后 SHALL 回到聊天页，把这份计划开始时说的那句话写进输入框，SHALL NOT 自动发出：由用户自己点发送，发之前能接着改。输入框里有写到一半的字时 SHALL 留着，开始的那句接在下一行；已经有一行就是这句的 SHALL NOT 再加一遍。键盘 SHALL NOT 弹出来。发出去以后和用户自己打的一样处理（见 `plugin/goal-plans`「先给看怎么排，说行才排进日程」）。

写好的字和用户自己写到一半的字是同一份（见 `chat/app-conversation`「没发出去的字留着」）。SHALL NOT 为这个按钮新增使用统计的事件、字段或取值，SHALL NOT 在设备上多存东西。

#### Scenario: 建好以后开始练

- **WHEN** 用户在 App 里建好"俯卧撑"（开始时说"开始练俯卧撑"），保存后停在详情页，点"开始练"
- **THEN** SHALL 回到聊天页，输入框里 SHALL 是"开始练俯卧撑"，对话里 SHALL NOT 多出消息；用户点发送以后，秘书 SHALL 给看怎么排

#### Scenario: 发之前加一句

- **WHEN** 接着上一条，用户在后面补上"，我只有周二周四有空"再发送
- **THEN** 发出去的 SHALL 是"开始练俯卧撑，我只有周二周四有空"

#### Scenario: 聊天里写到一半

- **WHEN** 用户在聊天页写了"后天下午跟"还没发，从抽屉进到俯卧撑的详情页，点"开始练"
- **THEN** 输入框里 SHALL 是两行："后天下午跟"和"开始练俯卧撑"；再去详情页点一次，SHALL 还是这两行

#### Scenario: 从日历页进来的

- **WHEN** 俯卧撑卸载以后，用户在日历页的聊天框里翻到以前那张俯卧撑的卡片，点"打开插件"进到详情页，装回来，再点"开始练"
- **THEN** SHALL 切到聊天页，输入框里 SHALL 是"开始练俯卧撑"

#### Scenario: 没装的和官方方案没有这个按钮

- **WHEN** 用户打开卸载了的"俯卧撑"，或者装着的《表达力 12 周》的详情页
- **THEN** 两处都 SHALL NOT 有"开始练"

## MODIFIED Requirements

### Requirement: 插件详情

`GET /api/plugins/:id` SHALL 返回该插件的完整登记表和当前用户的安装状态。有练习计划的自建插件，SHALL 另外返回这份计划开始时说的那句话；别的插件（包括官方的拆解方案）这一项 SHALL 为空。插件列表 SHALL NOT 返回这一项。插件编号不存在，或者该插件对当前用户不可用时，系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`。

#### Scenario: 查看每日AI新闻详情

- **WHEN** 用户请求 `GET /api/plugins/ai-news`
- **THEN** 系统 SHALL 返回名字「每日AI新闻」、"数据存在哪"、"它会"和"它碰不到"的内容，以及该用户是否已安装

#### Scenario: 不存在的插件

- **WHEN** 用户请求 `GET /api/plugins/not-a-plugin`
- **THEN** 系统 SHALL 返回 HTTP 404，`message` 为 `插件不存在`

#### Scenario: 开始时说的那句话

- **WHEN** 用户请求自己建的"俯卧撑"（开始时说"开始练俯卧撑"）、自己建的"喝水"（没有练习计划）和官方《表达力 12 周》的详情
- **THEN** 第一个 SHALL 带着"开始练俯卧撑"，后两个这一项 SHALL 为空
