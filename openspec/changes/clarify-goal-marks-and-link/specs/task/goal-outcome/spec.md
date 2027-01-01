## MODIFIED Requirements

### Requirement: 在页面上记结果

手机和网页 SHALL 在复盘页列出的每个目标和目标详情页上提供三选一：「进行中」（目标的到期日早于今天时写「还没确认」）、「达成了」「没做到」，并 SHALL 标出当前是哪一个。选「没做到」SHALL 可以写一句原因（可不写）。点已经选中的那个 SHALL NOT 改动任何东西。还没到期的目标 SHALL 同样可以记。页面上的操作 SHALL NOT 能取消或删除目标。记「没做到」会一起删掉没练的练习时（照练习计划排的目标），页面 SHALL 先写明并让用户确认。

#### Scenario: 在页面上标达成
- **WHEN** 用户在复盘页对「读 2 本书」点「达成了」
- **THEN** 这个目标 SHALL 变成已完成，这一块的个数 SHALL 立即更新

#### Scenario: 改回进行中
- **WHEN** 一个还没到期、已标「达成了」的目标，用户点「进行中」
- **THEN** 目标 SHALL 回到未完成，「进行中」SHALL 是选中的

#### Scenario: 过期的改回去
- **WHEN** 一个到期日早于今天、已标「没做到」的目标，用户点「还没确认」
- **THEN** 目标 SHALL 回到未完成，原因 SHALL 清空

#### Scenario: 点已经选中的
- **WHEN** 用户再点一次已选中的「达成了」
- **THEN** SHALL NOT 发请求，目标保持已完成

#### Scenario: 失败
- **WHEN** 请求没成功
- **THEN** 页面 SHALL 说明原因，选中状态 SHALL 保持原样

#### Scenario: 日级任务
- **WHEN** 请求对一条日级任务记结果
- **THEN** 系统 SHALL 返回错误、什么都不改
