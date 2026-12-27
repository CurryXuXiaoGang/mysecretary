## ADDED Requirements

### Requirement: 电脑上能回到 curryxu.com 主页
视口宽度不小于 900 像素时，秘书主页的顶栏 SHALL 有「curryxu.com」链接，在当前标签页打开 `https://curryxu.com`。更窄时（手机浏览器）SHALL NOT 显示。

#### Scenario: 在电脑上回主页
- **WHEN** 用户在电脑上打开秘书主页，点顶栏的「curryxu.com」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 手机浏览器
- **WHEN** 用户在手机浏览器里打开秘书主页
- **THEN** 顶栏 SHALL 和原来一样，没有这个链接
