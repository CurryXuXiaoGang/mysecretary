## ADDED Requirements

### Requirement: 能回到 curryxu.com 主页
网页 SHALL 有回 curryxu.com 主页的入口：视口宽度不小于 900 像素时在秘书主页的顶栏；任何宽度下设置页都有一行。两处都 SHALL 在当前标签页打开 `https://curryxu.com`。

#### Scenario: 在电脑上回主页
- **WHEN** 用户在电脑上打开秘书主页，点顶栏的「curryxu.com」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 在手机浏览器里回主页
- **WHEN** 用户在手机浏览器里打开设置页，点「curryxu.com 主页」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 窄屏的顶栏
- **WHEN** 视口宽度小于 900 像素，用户打开秘书主页
- **THEN** 顶栏 SHALL 和原来一样，没有这个链接
