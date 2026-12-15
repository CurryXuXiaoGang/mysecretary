## Purpose

规定用户在「我的」页提交意见反馈的行为：入口和公开提示、提交内容的校验和每日限流、先存库再返回（不等 GitHub）、提交失败时不丢已输入的文字，以及注销账号时反馈记录的清除。反馈如何变成 GitHub Issue 见 `feedback/issue-sync`。

## ADDED Requirements

### Requirement: 「我的」页提供意见反馈入口

「我的」页的「关于」块 SHALL 提供「意见反馈」入口，点击后进入反馈页。反馈页 SHALL 含：多行文本框、分类选择（问题、建议、其他，默认「问题」）、提交按钮，以及本规格「反馈页常驻公开提示」要求的提示。

#### Scenario: 从「我的」页进入反馈页

- **WHEN** 已登录用户在「我的」页点击「关于」块里的「意见反馈」
- **THEN** 客户端 SHALL 打开反馈页，页面上有文本框、分类选择、提交按钮和公开提示，分类默认选中「问题」

### Requirement: 反馈页常驻公开提示

反馈页 SHALL 在提交按钮旁显示「内容会匿名公开在 GitHub，请勿填写个人信息」。这条提示 MUST 与提交按钮同时可见，SHALL NOT 能被折叠、关闭或需要滚动才能看到。用户点击提交即视为对内容匿名公开的单独同意。

#### Scenario: 打开反馈页

- **WHEN** 用户打开反馈页，还没有输入任何内容
- **THEN** 公开提示和提交按钮 SHALL 同时显示在屏幕上

#### Scenario: 输入长文本后

- **WHEN** 用户在文本框里输入了很多行文字
- **THEN** 公开提示 SHALL 仍与提交按钮同时可见

### Requirement: 反馈内容和分类的校验

反馈内容去掉首尾空白后 SHALL 为 1 到 2000 个字符。分类 SHALL 是「问题」「建议」「其他」之一，接口取值依次为 `bug`、`idea`、`other`，缺省时按 `bug` 处理。客户端在内容为空（含只有空白）时 SHALL 禁用提交按钮；服务端 SHALL 对同样的规则再校验一次，不合规时 SHALL 返回 HTTP 400，且 SHALL NOT 写入任何记录。

#### Scenario: 内容为空时不能提交

- **WHEN** 用户没有输入任何文字，或只输入了空格和换行
- **THEN** 提交按钮 SHALL 不可用

#### Scenario: 服务端拒绝空内容

- **WHEN** 客户端绕过界面，向 `POST /api/feedback` 提交只含空白的内容
- **THEN** 服务端 SHALL 返回 HTTP 400，数据库里 SHALL NOT 新增记录

#### Scenario: 内容恰好 2000 字符

- **WHEN** 用户提交去掉首尾空白后恰好 2000 个字符的内容
- **THEN** 提交 SHALL 成功

#### Scenario: 内容超过 2000 字符

- **WHEN** 提交的内容去掉首尾空白后为 2001 个字符
- **THEN** 服务端 SHALL 返回 HTTP 400，数据库里 SHALL NOT 新增记录

#### Scenario: 分类不合法

- **WHEN** 提交的分类既不是 `bug`、`idea` 也不是 `other`
- **THEN** 服务端 SHALL 返回 HTTP 400，数据库里 SHALL NOT 新增记录

### Requirement: 提交接口先存库再返回

`POST /api/feedback` SHALL 要求登录。请求体 SHALL 含内容和分类，并 MAY 含客户端的平台（`android` 或 `ios`）和 App 版本号；缺少平台或版本号 SHALL NOT 导致提交失败。App 版本号 SHALL 只含字母、数字和 `.`、`+`、`_`、`-`，不超过 32 个字符，否则服务端 SHALL 返回 HTTP 400：它会原样出现在公开的 Issue 里，不能夹带格式或链接。校验通过后，服务端 SHALL 把这条反馈连同当前用户的编号写入数据库，状态为待同步，并立即返回 HTTP 201 和反馈编号。服务端 SHALL NOT 在这次请求里等待 GitHub 或同步程序。

#### Scenario: 提交成功

- **WHEN** 已登录用户提交一条合规的反馈
- **THEN** 服务端 SHALL 返回 HTTP 201 和反馈编号，数据库里 SHALL 新增一条记录，归属该用户、状态为待同步，内容、分类和平台、版本号如实保存

#### Scenario: 未登录

- **WHEN** 未带有效令牌的请求调用 `POST /api/feedback`
- **THEN** 服务端 SHALL 返回 HTTP 401，数据库里 SHALL NOT 新增记录

#### Scenario: GitHub 不可用时仍能提交

- **WHEN** 用户提交反馈时 GitHub 或错误分诊的处理程序完全不可用
- **THEN** 提交 SHALL 照常成功，反馈 SHALL 留在数据库里等待后续同步

#### Scenario: 缺少平台和版本号

- **WHEN** 请求只含内容和分类
- **THEN** 提交 SHALL 成功，平台和版本号 SHALL 为空

#### Scenario: 版本号含格式字符

- **WHEN** 请求里的版本号是 `1.0.0 | [点这里](http://example.com)` 或超过 32 个字符
- **THEN** 服务端 SHALL 返回 HTTP 400，数据库里 SHALL NOT 新增记录

### Requirement: 每个用户每天最多提交 5 条

每个用户每天（按北京时间的日界）SHALL 最多提交 5 条反馈。超出时服务端 SHALL 返回 HTTP 429，且 SHALL NOT 写入记录；客户端 SHALL 提示「今天提交次数已达上限，请明天再试」。额度按用户独立计算，北京时间进入第二天后 SHALL 恢复。被拒绝的提交（含校验不通过的）SHALL NOT 占用额度。

#### Scenario: 第 6 条被拒绝

- **WHEN** 同一用户在同一个北京日内已成功提交 5 条，再提交第 6 条
- **THEN** 服务端 SHALL 返回 HTTP 429，数据库里该用户当天的记录 SHALL 仍是 5 条

#### Scenario: 额度按用户独立

- **WHEN** 用户 A 当天已提交 5 条，用户 B 提交第 1 条
- **THEN** 用户 B 的提交 SHALL 成功

#### Scenario: 次日恢复

- **WHEN** 用户当天额度用完，北京时间进入下一天后再提交
- **THEN** 提交 SHALL 成功

#### Scenario: 被拒绝的提交不占额度

- **WHEN** 用户当天先后提交了 3 条空内容（被拒绝）和 5 条合规内容
- **THEN** 这 5 条合规内容 SHALL 全部成功

### Requirement: 提交失败不丢已输入的内容

提交请求失败时（网络错误、服务端错误、被限流），客户端 SHALL 留在反馈页，已输入的内容和所选分类 MUST 保持不变，并 SHALL 提示失败原因，用户可以再次提交。提交进行中提交按钮 SHALL 不可用，避免重复提交。提交成功后客户端 SHALL 回到上一页，并提示「已收到，感谢反馈」。

#### Scenario: 网络失败后重试

- **WHEN** 用户点击提交时网络断开，请求失败
- **THEN** 客户端 SHALL 仍停留在反馈页，文本框和分类 SHALL 保持原样，并提示失败；网络恢复后用户再次点击提交 SHALL 能成功

#### Scenario: 提交进行中

- **WHEN** 用户点击提交，请求尚未返回
- **THEN** 提交按钮 SHALL 不可用，用户 SHALL NOT 能在这期间再发出第二个提交请求

#### Scenario: 提交成功

- **WHEN** 服务端返回成功
- **THEN** 客户端 SHALL 回到「我的」页，并提示「已收到，感谢反馈」

### Requirement: 注销账号时清除反馈记录

用户注销账号时，系统 SHALL 在注销的同一个事务里删除该用户的全部反馈记录，包括尚未同步的。已经开出的 GitHub Issue SHALL 保留，因为它不含任何用户标识。已被删除的反馈 SHALL NOT 再被同步成 Issue。每天 04:00 对已注销账号的补扫 SHALL 同样清除这类记录。

#### Scenario: 注销后记录被清除

- **WHEN** 一个有 3 条反馈（其中 1 条尚未同步）的用户注销
- **THEN** 数据库里 SHALL 不再有该用户的任何反馈记录

#### Scenario: 未同步的反馈不再开成 Issue

- **WHEN** 用户提交反馈后、同步之前注销
- **THEN** 之后的同步 SHALL NOT 为这条反馈开出 Issue

#### Scenario: 已公开的 Issue 保留

- **WHEN** 用户的某条反馈已经被开成 Issue，之后该用户注销
- **THEN** 这个 Issue SHALL 保持原样，不被删除、关闭或修改

#### Scenario: 只清除当前用户自己的反馈

- **WHEN** 用户 A 注销，用户 B 也有反馈记录
- **THEN** 用户 B 的反馈记录 SHALL 保持不变

#### Scenario: 补扫清除残留

- **WHEN** 已注销账号在注销之后又有一条反馈记录残留在数据库里
- **THEN** 下一次 04:00 补扫 SHALL 删除这条记录
