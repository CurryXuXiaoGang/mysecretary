## ADDED Requirements

### Requirement: 起草计划时走开

在网页上让 AI 起草练习计划时，按浏览器的后退、左上角的返回、刷新或关掉页面，SHALL 停止起草，SHALL NOT 扣点；没离开新建插件的，写的那段话 SHALL 还在。起草好的计划和其他填过的内容一样留在这个标签页里：刷新后 SHALL 还在第 3 步，改过的每一段 SHALL 都还在。离开前先问的规则不变（见「后退是上一步，填过的不会白填」）。

#### Scenario: 起草到一半按后退

- **WHEN** 用户点了"让 AI 起草计划"，没等写完按了浏览器的后退
- **THEN** SHALL 回到"你想让它帮你做什么？"，再选"按周练习"那段话 SHALL 还在，SHALL NOT 扣点

#### Scenario: 改到一半刷新

- **WHEN** 用户把第二段改成每周 4 次，刷新页面
- **THEN** SHALL 仍在第 3 步，第二段 SHALL 是每周 4 次，SHALL NOT 重新起草

#### Scenario: 用键盘改一段

- **WHEN** 用户只用键盘，把焦点移到"第 5–8 周 · 上强度"那张卡，按回车
- **THEN** 这张卡 SHALL 展开，焦点 SHALL 在它的第一个输入框里
