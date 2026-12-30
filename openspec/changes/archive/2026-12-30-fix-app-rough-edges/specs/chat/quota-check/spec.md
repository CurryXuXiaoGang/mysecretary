## ADDED Requirements

### Requirement: 点数刚用完就停用输入框
每次回复结束以后（正常结束、出错都算），以及从后台切回来时，手机 App SHALL 重取一次点数余额。余额是零的，SHALL 马上显示点数不足的横幅并停用输入框，SHALL NOT 等用户再发一句失败了才显示。重取到余额大于零的，横幅 SHALL 消失，输入框 SHALL 恢复可用。余额取不到时 SHALL 保持原样。

#### Scenario: 答完这句正好用完
- **WHEN** 用户还剩 1 点，发了一句话，秘书回完以后余额是 0
- **THEN** 回复显示完整以后横幅 SHALL 马上出现，输入框 SHALL 停用并写「点数不足，请先充值」

#### Scenario: 别处加了点数
- **WHEN** 手机上横幅显示着，点数在别处加上了，用户把 App 从后台切回来
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入
