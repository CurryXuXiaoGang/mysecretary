## MODIFIED Requirements

### Requirement: 主页布局
窗口宽度不小于 900 像素时主页 SHALL 左侧显示月历和当天任务、右侧显示聊天；更窄时 SHALL 分「聊天」「日历」两个标签（第二行导航里的两项，见 `web/access`），默认聊天，「日历」标签底部 SHALL 有一个聊天输入框。任务内容的创建和修改 SHALL 只能通过聊天。

#### Scenario: 宽屏
- **WHEN** 在 1280 像素宽的窗口打开主页
- **THEN** 日历和聊天 SHALL 同时可见

#### Scenario: 窄屏
- **WHEN** 在手机浏览器打开主页
- **THEN** SHALL 只显示聊天，可切到日历，页面 SHALL NOT 出现横向滚动

#### Scenario: 在日历标签里说话
- **WHEN** 用户在手机浏览器的「日历」标签选中 12 月 30 日，在底部输入「加一个 19 点的健身」并发送
- **THEN** 对话 SHALL 在输入框上方展开，占内容区的一半，可以收起；任务 SHALL 建在 12 月 30 日

## ADDED Requirements

### Requirement: 任务详情页宽屏分两栏
视口宽度不小于 900 像素时，任务详情页 SHALL 左边显示任务信息、右边显示聊天，两边各自滚动，输入框在右边底部。更窄时 SHALL 上下排，和原来一样。

#### Scenario: 电脑上看任务
- **WHEN** 用户在 1440 像素宽的浏览器里打开一条任务
- **THEN** 任务信息 SHALL 在左边，聊天和输入框 SHALL 在右边
