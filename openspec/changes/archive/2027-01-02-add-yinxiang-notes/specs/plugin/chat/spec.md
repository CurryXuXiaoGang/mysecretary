## MODIFIED Requirements

### Requirement: 装了多个笔记插件时记到哪里

用户让秘书记笔记时：点名了某一家 SHALL 记到那一家；只装了一个笔记插件 SHALL 用它；装了多个又没点名 SHALL 先问一次记到哪里，SHALL NOT 自己挑，也 SHALL NOT 每家各记一份。笔记插件指飞书笔记、有道云笔记、印象笔记。

#### Scenario: 装了两个没点名
- **WHEN** 装了飞书笔记和有道云笔记的用户说"记一下：王老师推荐《置身事内》"
- **THEN** 秘书 SHALL 问记到飞书笔记还是有道云笔记，SHALL NOT 调用任何记笔记能力
