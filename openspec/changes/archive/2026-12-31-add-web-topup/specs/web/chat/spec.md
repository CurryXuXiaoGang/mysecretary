## MODIFIED Requirements

### Requirement: 点数不足
点数余额为零时输入框 SHALL 禁用并显示点数不足的横幅。横幅 SHALL 写「点数不足，点击充值继续使用」，点一下 SHALL 进充值页（见 `web/billing`）；窄屏「日历」标签底部的聊天框上那条横幅也 SHALL 一样。充好以后回到网页，输入框 SHALL 恢复可用，SHALL NOT 需要刷新。

#### Scenario: 余额为零
- **WHEN** 余额为零的用户打开主页
- **THEN** 输入框 SHALL 禁用，横幅 SHALL 写「点数不足，点击充值继续使用」

#### Scenario: 从横幅去充值
- **WHEN** 余额为零的用户点横幅，在充值页充了 1200 点，再回到主页
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入

#### Scenario: 在手机上充好了
- **WHEN** 用户在手机上充值成功，回来动一下电脑的鼠标
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入
