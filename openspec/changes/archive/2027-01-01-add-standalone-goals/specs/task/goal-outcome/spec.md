## MODIFIED Requirements

### Requirement: 目标可以记成没做到，并写下原因

年、季、月、周目标除了未完成、已完成、已取消，还 SHALL 可以记成「没做到」（status=4），并 SHALL 可以带一句原因，最多 200 个字符，超过时截断。只有「没做到」的目标 SHALL 带原因；改成其他状态时原因 SHALL 清空。日级任务 SHALL NOT 能记成「没做到」。给不是「没做到」的任务只写原因、或者没说要改什么时，SHALL NOT 改动任何内容，也 SHALL NOT 算改成功。「没做到」和「已取消」SHALL 是两回事：前者是想做没做成，算进复盘；后者是不做了，不算进复盘。

结果 SHALL 能经聊天记下，也能由用户在页面上记（见「在页面上记结果」）。两种方式记下的 SHALL 都能用「撤销上一次修改」整批还原，状态和原因都回到之前。

#### Scenario: 说没做到和原因

- **WHEN** 用户说「12 月的跑步目标没做到，加班太多」
- **THEN** 那个目标 SHALL 变成没做到，原因 SHALL 记为用户说的意思，回复 SHALL 简短告知已经记下

#### Scenario: 说达成了

- **WHEN** 用户说「读完两本书那个目标达成了」
- **THEN** 那个目标 SHALL 变成已完成，SHALL NOT 带原因

#### Scenario: 说不做了

- **WHEN** 用户说「学游泳那个目标不做了」
- **THEN** 那个目标 SHALL 变成已取消，SHALL NOT 变成没做到

#### Scenario: 日级任务说没做到

- **WHEN** 用户说「昨天的跑步没跑成」，对应的是一条日级任务
- **THEN** 这条任务 SHALL 保持未完成，SHALL NOT 变成没做到

#### Scenario: 没有真的记下

- **WHEN** 秘书只写了原因、没有把目标记成没做到，就想回复「记下了」
- **THEN** 目标 SHALL 保持原样，这句回复 SHALL NOT 发给用户

#### Scenario: 再说一次没做到，没说原因

- **WHEN** 目标已经是没做到、原因是「加班太多」，用户又说了一次「跑步没做到」
- **THEN** 原来的原因 SHALL 还在

#### Scenario: 说错了要改

- **WHEN** 用户接着说「不对，跑步其实达成了」
- **THEN** 那个目标 SHALL 变成已完成，原因 SHALL 清空

#### Scenario: 撤销

- **WHEN** 用户刚把一个未完成的目标记成没做到，接着说「撤销刚才的修改」
- **THEN** 那个目标 SHALL 回到未完成，原因 SHALL 为空

## ADDED Requirements

### Requirement: 在页面上记结果

手机和网页 SHALL 在复盘页列出的每个目标和目标详情页上提供「达成了」「没做到」两个选择，选「没做到」SHALL 可以写一句原因（可不写）；再点一次已选的 SHALL 回到未确认。还没到期的目标 SHALL 同样可以记。页面上的操作 SHALL NOT 能取消或删除目标。记「没做到」会一起删掉没练的练习时（照练习计划排的目标），页面 SHALL 先写明并让用户确认。

#### Scenario: 在页面上标达成
- **WHEN** 用户在复盘页对「读 2 本书」点「达成了」
- **THEN** 这个目标 SHALL 变成已完成，这一块的个数 SHALL 立即更新

#### Scenario: 点错了
- **WHEN** 用户再点一次已选中的「达成了」
- **THEN** 目标 SHALL 回到未确认（到期的）或进行中

#### Scenario: 失败
- **WHEN** 请求没成功
- **THEN** 页面 SHALL 说明原因，选中状态 SHALL 保持原样

#### Scenario: 日级任务
- **WHEN** 请求对一条日级任务记结果
- **THEN** 系统 SHALL 返回错误、什么都不改
