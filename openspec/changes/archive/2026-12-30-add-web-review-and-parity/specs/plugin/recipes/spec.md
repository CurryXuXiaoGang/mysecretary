## MODIFIED Requirements

### Requirement: 由插件包生成详情页文字

系统 SHALL 由插件包生成这个插件在插件目录里的登记内容：名字、图标、一句话简介取自插件包；类别为 `recipe`；不需要连接账号；有每日卡片当且仅当插件包有每日卡片。生成的登记内容 SHALL 通过和官方插件相同的登记检查。下面这些文字由系统按积木生成，跟随查看者的界面语言；用户自己写的文字原样保留：

- "它会"：每项本事一行，每日卡片一行，到点提醒一行。有例句时用例句写，没有时用"什么时候用"写。
  - 记一条：`你说"{例句}"，它就记一条`（英文 `Say "{example}" and it saves a record`）；没有例句时 `{什么时候用}：记一条`（英文 `{when}: saves a record`）
  - 看最近：`你问"{例句}"，它告诉你最近记了什么`（英文 `Ask "{example}" and it tells you what you saved recently`）；没有例句时 `{什么时候用}：告诉你最近记了什么`（英文 `{when}: tells you what you saved recently`）
  - 让模型写：`你说"{例句}"，它按你的要求写`（英文 `Say "{example}" and it writes what you asked for`）；没有例句时 `{什么时候用}：按你的要求写`（英文 `{when}: writes what you asked for`）
  - 建议任务：`你说"{例句}"，它整理出几条任务，你同意后才建`（英文 `Say "{example}" and it suggests tasks, created only after you agree`）；没有例句时 `{什么时候用}：整理出几条任务，你同意后才建`（英文 `{when}: suggests tasks, created only after you agree`）
  - 每日卡片：`每天第一次打开聊天时，给你一张卡片`（英文 `Shows you a card the first time you open the chat each day`）
  - 到点提醒：`{哪几天} {几点} 手机提醒你："{说的话}"`（英文 `Your phone reminds you {days} at {times}: "{text}"`）。哪几天：七天都选写"每天"，周一到周五写"工作日"，周六和周日写"周末"，其他逐个写，比如"周一、周三"；几个时间用"、"隔开；说的话有几行时连成一行
- "它碰不到"：总是有 `你的任务和聊天记录`（英文 `Your tasks and chat history`）；有"建议任务"时再加 `不经你同意不会建任何任务`（英文 `It never creates a task without your agreement`）。
- "数据存在哪"：有记录本时为 `你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。`（英文 `What you record in this plugin is stored in your account and deleted along with the plugin.`）；没有记录本时为 `这个插件不保存你的数据。`（英文 `This plugin doesn't store any of your data.`）。
- 详细说明：一句话简介；用到模型（让模型写、建议任务、模型写的每日卡片）时后面另起一段 `让 AI 写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。`（英文 `What AI writes is charged by usage, the same as chat. Saving and viewing records is free.`）。

#### Scenario: 生成"它会"

- **WHEN** 插件包有一项"记一条"（例句是"刚喝了两杯水"）和一张用内容池的每日卡片
- **THEN** 详情页"它会" SHALL 是两行：`你说"刚喝了两杯水"，它就记一条` 和 `每天第一次打开聊天时，给你一张卡片`，详细说明 SHALL NOT 有扣点那一段

#### Scenario: 用到模型时写明扣点

- **WHEN** 插件包有一项"让模型写"
- **THEN** 详细说明 SHALL 在简介后面写明"让 AI 写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。"

#### Scenario: 没有例句的旧插件

- **WHEN** 一项"记一条"没有例句，"什么时候用"写的是"用户说喝了水时"
- **THEN** 详情页"它会" SHALL 有一行 `用户说喝了水时：记一条`

#### Scenario: 写明几点提醒

- **WHEN** 体重插件设了每天 21:00 说"今天体重多少？"
- **THEN** 详情页"它会"SHALL 有一行 `每天 21:00 手机提醒你："今天体重多少？"`

#### Scenario: 工作日提醒两次

- **WHEN** 插件设了周一到周五的 10:00 和 15:00 说"起来走走"
- **THEN** 详情页"它会"SHALL 有一行 `工作日 10:00、15:00 手机提醒你："起来走走"`

### Requirement: 自建插件的插件页

自建插件的插件页 SHALL 只用插件页积木，最上面是一句话简介，本事有例句时接着写一行可以怎么跟秘书说，有到点提醒时再写一行几点提醒（写法和详情页"它会"里的一样），下面按插件包显示：
- 最近的记录：有能画的内容时先放图（见「记过的内容自动画成图」），下面是最近 50 条（新的在前），每条显示日期和各字段的值（要记的只有一个文字字段时不写字段名）。点一条记录 SHALL 先在这一条的下面出现"删除这条记录？"的确认和"删除""取消"两个按钮，图和别的记录留在原处；点的是屏幕最下面的一条时，页面 SHALL 往下滚到问的话和两个按钮都看得见、不压在手机底部的系统导航栏下面，本来就看得见时 SHALL NOT 滚动。确认后才删除；删除或取消以后回到记录列表，仍在原来的位置。还没有记录时 SHALL 写明说哪句话就会记在这里。
- 内容池：列出全部内容。
- 一段说明：显示用户写的文字。

#### Scenario: 删除一条记录要确认

- **WHEN** 用户在插件页点了一条记录
- **THEN** 页面 SHALL 先显示"删除这条记录？"和"删除""取消"，用户点"删除"之后这条记录才 SHALL 被删除

#### Scenario: 还没有记录

- **WHEN** 用户刚建好"喝水记录"（例句"刚喝了两杯水"），还没记过，打开它的插件页
- **THEN** 页面 SHALL 说明还没有记录，并写明对秘书说"刚喝了两杯水"就会记在这里

#### Scenario: 点很靠下的一条

- **WHEN** 用户往下翻到第 30 条记录，点了它
- **THEN** "删除这条记录？"和两个按钮 SHALL 出现在第 30 条和第 31 条之间，不用往回翻就看得到

#### Scenario: 点屏幕最下面的一条

- **WHEN** 用户点了屏幕最下面露出来的那一条记录
- **THEN** 页面 SHALL 往下滚一点，"删除这条记录？"和"删除""取消"两个按钮 SHALL 都看得见

#### Scenario: 图在记录上面

- **WHEN** 用户记过几天喝水，打开喝水插件
- **THEN** 简介和"你可以说"下面 SHALL 先是柱子图，再是一条一条的记录

#### Scenario: 只提醒的插件

- **WHEN** 用户打开"起来走走"这个只有到点提醒的插件
- **THEN** 插件页 SHALL 显示简介和 `工作日 10:00、15:00 手机提醒你："起来走走"`，SHALL NOT 显示还没有记录
