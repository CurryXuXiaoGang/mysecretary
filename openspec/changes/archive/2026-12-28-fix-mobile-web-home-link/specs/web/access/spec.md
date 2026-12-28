## RENAMED Requirements

- FROM: `### Requirement: 电脑上能回到 curryxu.com 主页`
- TO: `### Requirement: 能回到 curryxu.com 主页`

## MODIFIED Requirements

### Requirement: 能回到 curryxu.com 主页
秘书网页主页的顶栏 SHALL 有回 `https://curryxu.com` 的链接，在当前标签页打开。视口宽度不小于 900 像素时 SHALL 显示为文字「curryxu.com」；更窄时（手机浏览器）SHALL 显示为小房子图标，读屏名跟界面语言，是「curryxu.com 主页」或「curryxu.com home page」。手机 App 里 SHALL NOT 有这个入口。

#### Scenario: 在电脑上回主页
- **WHEN** 用户在电脑上打开秘书主页，点顶栏的「curryxu.com」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 在手机浏览器里回主页
- **WHEN** 用户在手机浏览器里打开秘书主页，点顶栏的小房子图标
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页
