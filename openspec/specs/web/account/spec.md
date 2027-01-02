# web/account Specification

## Purpose

规定网页版上的账号设置：资料和偏好、头像、习惯文字、意见反馈、关于页、注销账号，以及消息和卡片的复制。

## Requirements

### Requirement: 设置页
已登录用户点第二行导航的「设置」SHALL 进入 `/settings`。页面 SHALL 显示点数余额和大约还能聊几条（这一行的行尾 SHALL 显示「充值」，英文 SHALL 显示「Top up」，点这一行任何位置都打开充值页 `/billing`，见 `web/billing`）、昵称、秘书名字、两种头像、习惯文字、六项时间偏好、语言、意见反馈、关于、两份协议、退出和注销。「目标与复盘」和「插件」在导航栏里，设置页 SHALL NOT 再列。语音回复开关、日历权限 SHALL NOT 出现。视口宽度不小于 900 像素时 SHALL 分两栏：左边点数、秘书头像名字习惯、反馈关于协议，右边时间和语言、提醒、退出和注销；更窄时单栏，顺序是先左后右。

#### Scenario: 进入和离开
- **WHEN** 用户点「设置」，再点「聊天与日历」或按浏览器后退
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 还能聊多少
- **WHEN** 余额是 128 点的用户打开设置页
- **THEN** SHALL 看到「128 点」和「≈ 64 条 AI 回复」

#### Scenario: 从余额进充值页
- **WHEN** 用户在设置页点余额那一行，再点返回
- **THEN** SHALL 先显示充值页，再回到设置页

#### Scenario: 看得出能充值
- **WHEN** 用户在电脑浏览器或手机浏览器打开设置页
- **THEN** 点数那一行的行尾 SHALL 有带浅主色底的「充值」，英文界面 SHALL 是「Top up」

#### Scenario: 设置页里没有插件
- **WHEN** 用户在设置页要去插件列表
- **THEN** 设置页里 SHALL NOT 有「插件」这一行，点第二行的「插件」SHALL 显示插件列表

### Requirement: 修改资料和偏好
昵称和秘书名字的规则和失败处理 SHALL 与 `user/profile-settings` 一致：不合格不发请求并说明原因，失败保留原值。时间偏好改完 SHALL 立即保存，失败 SHALL 提示并恢复原值。语言选择 SHALL 立即生效并写进账号（`accountLanguage`）；写失败时页面保持刚选的语言、不补写，下次取到资料时以账号为准。

#### Scenario: 改昵称
- **WHEN** 用户把昵称改成「小红」并保存
- **THEN** 设置页 SHALL 显示「小红」

#### Scenario: 时间保存失败
- **WHEN** 改晨间问候时间时网络失败
- **THEN** SHALL 提示失败并显示原来的时间

#### Scenario: 在网页设置里换语言
- **WHEN** 用户在设置页把语言选成 English
- **THEN** 页面 SHALL 立即变英文，账号语言 SHALL 变为 `en`

### Requirement: 头像
网页 SHALL 提供与 App 相同的 20 个秘书头像和 12 个用户头像，选中并确认后生效，显示在聊天气泡、第二行导航（秘书头像，电脑宽度）、设置页和关于页。选择 SHALL 保存在账号上、与手机一致（见 `user/profile-settings` 的「头像选择跨设备同步」），保存失败 SHALL 提示并保留原头像；SHALL NOT 提供上传图片。

#### Scenario: 换秘书头像
- **WHEN** 用户选一个秘书头像并确认，刷新页面
- **THEN** 聊天里助手消息旁 SHALL 仍是这个头像

#### Scenario: 没选过
- **WHEN** 账号从没选过头像
- **THEN** SHALL 显示默认的第 1 个头像

### Requirement: 助手记住的习惯
设置页 SHALL 能查看和清除习惯文字，清除前 SHALL 确认；没有内容时 SHALL 说明还没有记住任何习惯；清除失败 SHALL 保留原内容并提示。

#### Scenario: 清除
- **WHEN** 用户确认清除
- **THEN** 再次打开 SHALL 显示没有记住任何习惯

### Requirement: 意见反馈
`/feedback` SHALL 按 `feedback/submit` 的规则提交：分类默认「问题」，内容为空时不能提交，公开提示常驻，失败保留内容，每天上限时说明原因。成功 SHALL 回设置页并提示已收到。

#### Scenario: 提交成功
- **WHEN** 用户填写内容后提交
- **THEN** SHALL 回到设置页并显示「已收到，感谢反馈」

### Requirement: 关于页
`/about` SHALL 介绍产品，只列网页上可用的功能，联系邮箱 SHALL 与用户协议里的一致，旁边 SHALL 有「复制」。

#### Scenario: 打开关于页
- **WHEN** 用户打开 `/about`
- **THEN** SHALL 看到产品介绍和 `support@curryxu.com`，点「复制」SHALL 得到这个邮箱

### Requirement: 注销账号
设置页的注销 SHALL 先弹确认，写明不可逆、清除什么、订单匿名保留；清除的内容 SHALL 包括博客上的点赞、收藏和评论，并 SHALL 写明博客作者的文章和图片也会全部删除、想保留文章要先在博客退出写作。确认后网页 SHALL 直接调登录服务的注销接口（凭登录服务自己的刷新 Cookie，不是访问令牌），成功后跳登录页；返回 401 时 SHALL 先说明账号没有注销、要重新登录后再试，用户确认后跳登录页；其他失败 SHALL 提示并保持登录。

#### Scenario: 取消
- **WHEN** 在确认框点取消
- **THEN** SHALL NOT 发任何请求

#### Scenario: 登录已失效时注销
- **WHEN** 注销接口返回 401
- **THEN** SHALL 说明登录已失效、账号还没有注销，用户点「去登录」后 SHALL 跳登录页，账号 SHALL 仍然存在

#### Scenario: 确认注销
- **WHEN** 用户确认
- **THEN** SHALL 到登录页，原邮箱和密码 SHALL 无法登录

#### Scenario: 提示博客内容
- **WHEN** 打开注销确认框
- **THEN** SHALL 写明博客的点赞、收藏和评论会删除，作者的文章和图片也会删除，并说明想保留文章要先在博客退出写作

### Requirement: 复制
聊天气泡、插件卡片和任务备注 SHALL 有「复制」按钮（指针设备悬停时显示，触屏常显）。复制内容与 App 一致：气泡是原文；卡片优先用专供复制的全文，否则标题、正文、链接各一行；备注是整段原文。正在输出的回复 SHALL NOT 提供复制。成功 SHALL 提示「已复制」。

#### Scenario: 复制回复
- **WHEN** 用户点一条助手消息的复制
- **THEN** 剪贴板 SHALL 是消息原文，不含时间
