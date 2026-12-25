## ADDED Requirements

### Requirement: 头像选择跨设备同步
账号 SHALL 记录选中的秘书头像和用户头像（预置头像的编号）。`GET /users/me` 和登录、注册、切换测试账户的响应 SHALL 带 `assistantAvatar` 和 `userAvatar`，没选过为 `null`；`PATCH /users/me/settings` SHALL 接受这两个字段，不是预置编号时返回 HTTP 400 且不修改任何字段。App 在登录、启动和回到前台时，网页在打开和标签页重新可见时，SHALL 取账号上的选择。上传失败时手机 SHALL 保留本机选择并在下次同步时重试。账号上没有记录而手机本机有升级前的选择时，App SHALL 把它上传一次；测试账户 SHALL NOT 接收这种上传。

#### Scenario: 手机改，电脑同步
- **WHEN** 用户在手机上换了秘书头像，之后打开网页
- **THEN** 网页 SHALL 显示新头像

#### Scenario: 电脑改，手机同步
- **WHEN** 用户在网页上换了自己的头像，之后手机 App 回到前台
- **THEN** App SHALL 显示新头像

#### Scenario: 升级前选过头像
- **WHEN** 手机上早已选过头像、账号上没有记录，用户升级 App 后打开
- **THEN** 账号 SHALL 记下手机上的选择，网页随后显示它

#### Scenario: 断网时更换
- **WHEN** 手机断网时换头像，之后恢复联网并回到前台
- **THEN** 账号 SHALL 记下这个选择，SHALL NOT 被账号上的旧值覆盖

#### Scenario: 测试账户不串头像
- **WHEN** 从自己的账户切到测试账户
- **THEN** SHALL 显示测试账户自己的头像（没选过为默认），测试账户 SHALL NOT 被写入我的选择

#### Scenario: 不认识的编号
- **WHEN** 请求把 `userAvatar` 设为 `abc`
- **THEN** 系统 SHALL 返回 HTTP 400

### Requirement: 关于页的联系邮箱
「关于」页的联系方式 SHALL 只列 `support@curryxu.com`，与用户协议一致，SHALL NOT 出现 `mysecretary.app` 域名的邮箱。

#### Scenario: 打开关于页
- **WHEN** 用户打开关于页
- **THEN** SHALL 看到 `support@curryxu.com`，SHALL NOT 看到 `feedback@mysecretary.app` 或 `business@mysecretary.app`

## MODIFIED Requirements

### Requirement: 秘书头像

App SHALL 在「我的」页的「助手设置」分组里提供「秘书头像」入口，点开后以每行 4 个的网格列出 20 个预置头像：8 个西装款人像、4 个线条款人像、8 个中性款（3 个西装人像、1 个 App 品牌图标、4 个办公图标）。每个头像 SHALL 带名称，名称随当前界面语言显示中文或英文。用户选中某个头像并点「确认」后才生效；不点「确认」就关闭选择器，头像 SHALL 保持不变。

预置头像 SHALL 全部随 App 一起发布，显示和选择时 MUST NOT 联网下载，App SHALL NOT 提供上传、拍照或从相册选择自己图片的入口，断网时选择器同样可用。选择结果 SHALL 保存在账号上并在各设备间同步（见「头像选择跨设备同步」），断网时 SHALL 仍能选择并在本机立即生效；它 SHALL NOT 改变 `GET /users/me` 返回的 `avatarUrl`。

用户选中的头像 SHALL 在聊天页顶部、聊天里每条助手消息旁、「关于」页和「我的」页的「秘书头像」入口行同时显示，各处 SHALL 保持一致。用户从未选过时，App SHALL 显示默认头像，即第 1 个西装款人像。更换秘书头像 SHALL NOT 影响用户自己的头像。

#### Scenario: 全新安装显示默认头像

- **WHEN** 用户首次安装并登录，打开聊天页
- **THEN** 聊天页顶部和助手消息旁 SHALL 显示默认的第 1 个西装款人像，SHALL NOT 显示任何 emoji 形象的秘书头像

#### Scenario: 升级前选过旧头像的用户

- **WHEN** 一个升级前把秘书头像选成旧的 emoji（例如 🚀）的用户，升级后第一次打开 App
- **THEN** 各处 SHALL 显示默认头像，而不是任何旧 emoji；用户可以在「我的」页重新选择

#### Scenario: 选择并确认

- **WHEN** 用户在选择器里选中第 13 个头像并点「确认」
- **THEN** 聊天页顶部、助手消息旁、「关于」页和「我的」页入口行 SHALL 同时显示该头像，重启 App 后 SHALL 仍然是它

#### Scenario: 选中后不确认就关闭

- **WHEN** 用户在选择器里选中另一个头像，但没有点「确认」就关闭选择器
- **THEN** 秘书头像 SHALL 保持原来的样子

#### Scenario: 没有上传入口，断网也能选

- **WHEN** 手机处于断网状态，用户打开「秘书头像」选择器
- **THEN** 20 个头像 SHALL 全部正常显示并可选择，选择器里 SHALL NOT 出现上传、拍照或相册入口

#### Scenario: 名称随界面语言

- **WHEN** 用户把界面语言切换为英文，打开「秘书头像」选择器
- **THEN** 每个头像下方的名称 SHALL 为英文，且 SHALL NOT 含汉字；切回中文后 SHALL 显示中文名称

#### Scenario: 不影响用户自己的头像

- **WHEN** 用户更换秘书头像
- **THEN** 用户自己的头像（「我的」页顶部和用户消息旁）SHALL 保持不变

### Requirement: 用户头像

App SHALL 在「我的」页顶部显示用户自己的头像，点击后以每行 4 个的网格列出 12 个预置头像：4 个黑西装人像、4 个换了西装颜色的人像、4 个戴墨镜的人像，全部为圆形显示，背景全部是深色，和秘书头像的浅色底一眼能分开。每个头像 SHALL 带名称，名称随当前界面语言显示中文或英文。用户选中某个头像并点「确认」后才生效；不点「确认」就关闭选择器，头像 SHALL 保持不变。

预置头像 SHALL 全部随 App 一起发布，显示和选择时 MUST NOT 联网下载，App SHALL NOT 提供上传、拍照或从相册选择自己图片的入口，断网时选择器同样可用。选择结果 SHALL 保存在账号上并在各设备间同步（见「头像选择跨设备同步」），断网时 SHALL 仍能选择并在本机立即生效；它 SHALL NOT 改变 `GET /users/me` 返回的 `avatarUrl`。

用户选中的头像 SHALL 在「我的」页顶部和聊天里每条用户自己的消息旁同时显示，两处 SHALL 保持一致。用户从未选过时，App SHALL 显示默认头像，即第 1 个。更换用户头像 SHALL NOT 影响秘书头像。

#### Scenario: 全新安装显示默认头像

- **WHEN** 用户首次安装并登录，在聊天里发出一条消息
- **THEN** 「我的」页顶部和这条消息旁 SHALL 显示默认的第 1 个头像，SHALL NOT 显示任何 emoji 形象的用户头像

#### Scenario: 升级前选过旧头像的用户

- **WHEN** 一个升级前把自己的头像选成旧的 emoji（例如 🦊）的用户，升级后第一次打开 App
- **THEN** 各处 SHALL 显示默认头像，而不是任何旧 emoji；用户可以在「我的」页重新选择

#### Scenario: 选择并确认

- **WHEN** 用户在选择器里选中第 9 个头像并点「确认」
- **THEN** 「我的」页顶部和聊天里用户自己的消息旁 SHALL 同时显示该头像，重启 App 后 SHALL 仍然是它

#### Scenario: 选中后不确认就关闭

- **WHEN** 用户在选择器里选中另一个头像，但没有点「确认」就关闭选择器
- **THEN** 用户头像 SHALL 保持原来的样子

#### Scenario: 没有上传入口，断网也能选

- **WHEN** 手机处于断网状态，用户点开「我的」页顶部的头像
- **THEN** 12 个头像 SHALL 全部正常显示并可选择，选择器里 SHALL NOT 出现上传、拍照或相册入口

#### Scenario: 名称随界面语言

- **WHEN** 用户把界面语言切换为英文，打开用户头像选择器
- **THEN** 每个头像下方的名称 SHALL 为英文，且 SHALL NOT 含汉字；切回中文后 SHALL 显示中文名称

#### Scenario: 背景是深色

- **WHEN** 用户打开用户头像选择器
- **THEN** 12 个头像的背景 SHALL 全部是深色，不出现秘书头像那样的浅色粉彩底

#### Scenario: 不影响秘书头像

- **WHEN** 用户更换自己的头像
- **THEN** 秘书头像（聊天页顶部、助手消息旁、「关于」页和「我的」页的「秘书头像」入口行）SHALL 保持不变
