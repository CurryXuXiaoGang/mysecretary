## ADDED Requirements

### Requirement: 双击删除只删一条
在日历里点任务的「删除」后，这一条立刻消失，下一条会顶到同一个位置。用户双击时 SHALL 只删除第一条，SHALL NOT 连带删除顶上来的那条；过一会儿再点 SHALL 照常删除。

#### Scenario: 双击第一条的删除
- **WHEN** 当天有三条任务，用户双击第一条的「删除」
- **THEN** SHALL 只删掉第一条，另外两条 SHALL 还在
