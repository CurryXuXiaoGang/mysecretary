## ADDED Requirements

### Requirement: 任务备注里的链接能点
任务详情页显示备注时，以 `https://` 开头的地址 SHALL 显示为链接，在新标签页打开；链接 SHALL 在空白或中文标点前结束。其他文字，包括 `http://` 开头的地址，SHALL 原样显示、不能点。「复制」的内容 SHALL 仍是整段原文。

#### Scenario: 方案任务的参考链接
- **WHEN** 任务备注是「先听一遍 https://example.com/a，再跟读」
- **THEN** 只有 `https://example.com/a` SHALL 能点，点了 SHALL 在新标签页打开

#### Scenario: 不安全的地址
- **WHEN** 备注里有 `javascript:alert(1)` 或 `http://` 开头的地址
- **THEN** SHALL 显示成普通文字，SHALL NOT 能点
