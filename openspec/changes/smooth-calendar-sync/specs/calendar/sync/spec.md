## MODIFIED Requirements

### Requirement: 幂等性——删旧写新

每次同步 SHALL 先读出系统日历里本 App 在同步时间窗口内写入的事件（按事件描述里的标记 `[mysecretary:<taskId>]` 识别），和要写的逐项比对标题、起止时间、描述和时区。完全一致时 SHALL NOT 改动系统日历；有任何不一致（多、少、改过）时 SHALL 删掉这些旧事件、写入当前全量任务事件。比对 SHALL 以系统日历里实际有的为准，SHALL NOT 依赖本机另存的记录。

#### Scenario: 重复同步不产生重复日历事件
- **WHEN** 同一组任务被同步两次
- **THEN** 系统日历中该时间窗口内 SHALL 仅存在一份任务事件，第二次 SHALL NOT 删除或写入任何事件

#### Scenario: 任务删除后同步清理日历
- **WHEN** 一条已同步到日历的任务被 AI 删除，随后触发一次同步
- **THEN** 该任务对应的日历事件 SHALL 从系统日历中消失

#### Scenario: 改了一条
- **WHEN** 一条任务改了标题或时间，随后触发同步
- **THEN** 系统日历 SHALL 是改后的内容，仍然每条任务一份

#### Scenario: 专属日历被删掉了
- **WHEN** 用户在系统日历里删掉了本 App 写的日程或整个专属日历，任务没变，随后触发同步
- **THEN** 事件 SHALL 重新写回

#### Scenario: 换账号
- **WHEN** 同一台手机换另一个账号登录后同步
- **THEN** 窗口内带标记的事件 SHALL 只有新账号的任务

## ADDED Requirements

### Requirement: 同步不卡界面

读写系统日历 SHALL 在界面线程以外进行；权限申请 SHALL 仍在界面线程。多次同步挨得很近时 SHALL 一个做完再做下一个，结束后系统日历 SHALL 是最后一次的内容，每条任务一份。用户自己的日程（不带标记的）SHALL NOT 被改动。日历页 SHALL 先取回并显示这一页的内容，再开始同步。

#### Scenario: 打开日历页就滑动
- **WHEN** 有 150 条要同步的日程，用户打开日历页
- **THEN** 页面 SHALL 在同步进行时照常滑动

#### Scenario: 两次同步挨得很近
- **WHEN** 聊天回复完成和页面删除几乎同时触发同步
- **THEN** 系统日历里 SHALL 没有重复、没有缺少，用户自己的日程 SHALL 原样
