## ADDED Requirements

### Requirement: 任务详情页的备注链接

任务详情页显示备注时，备注里以 `https://` 开头的地址 SHALL 显示为可以点击的链接，点击后 SHALL 用系统浏览器打开；打不开时 SHALL 提示打不开，SHALL NOT 让 App 卡住。备注里其他文字 SHALL 原样显示；以 `http://` 开头或其他形式的地址 SHALL 按普通文字显示，SHALL NOT 可以点击。

#### Scenario: 点开方案里的参考链接

- **WHEN** 用户打开一条按《表达力 12 周》生成的任务的详情页，备注里有 `https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen`
- **THEN** 这个地址 SHALL 显示为链接，点击后 SHALL 在系统浏览器里打开这个地址

#### Scenario: http 地址不可点

- **WHEN** 一条任务的备注里有 `http://example.com`
- **THEN** 这个地址 SHALL 按普通文字显示，点击 SHALL 没有反应
