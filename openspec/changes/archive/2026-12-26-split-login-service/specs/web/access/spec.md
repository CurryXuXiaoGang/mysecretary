## ADDED Requirements

### Requirement: 网页地址不含登录页
系统 SHALL 在服务域名上提供网页，`/` 是主页，直接打开或刷新任一网页地址 SHALL 得到对应页面。秘书 SHALL NOT 提供登录、注册、找回密码页；访问 `/login`、`/register`、`/forgot-password` SHALL 按主页处理。`/api` 下的接口和 `/health` 的行为 SHALL NOT 因此改变，`/api` 下不存在的路径 SHALL 返回 404。

#### Scenario: 未登录访问主页
- **WHEN** 未登录的浏览器打开 `/`
- **THEN** SHALL 跳到登录服务的 `/login`（线上是 `https://curryxu.com/login`），`next` 带回秘书的原网址

#### Scenario: 旧的登录地址
- **WHEN** 已登录的浏览器打开 `/login`
- **THEN** SHALL 显示主页

#### Scenario: 刷新任务详情
- **WHEN** 已登录用户刷新 `/task/123`
- **THEN** SHALL 仍显示这条任务

#### Scenario: 不存在的接口
- **WHEN** 请求 `GET /api/no-such-path`
- **THEN** SHALL 返回 404，不是网页

### Requirement: 网页用共享登录保持与结束登录
在 curryxu.com 登录后打开秘书 SHALL 直接是已登录状态。访问令牌过期时网页 SHALL 自动续期并继续原操作；续期被拒 SHALL 跳登录页并带 `next`；续期成功、重发后仍 401 SHALL 显示错误、不跳转；网络错误和 503 SHALL NOT 导致退出。主页 SHALL 提供「退出」，退出 SHALL 结束三个子域共用的登录。网页调登录服务时 SHALL 带凭证，除 `Content-Type` 和 `Accept-Language` 外 SHALL NOT 带别的请求头，任何 2xx SHALL 视为成功。网页脚本 SHALL NOT 能读到令牌，本地存储里 SHALL NOT 有令牌。

#### Scenario: 从博客或主页过来
- **WHEN** 已在 curryxu.com 登录，打开秘书
- **THEN** SHALL 直接显示主页

#### Scenario: 登录后跳回
- **WHEN** 未登录打开 `/task/123`，在 curryxu.com 登录成功
- **THEN** SHALL 回到 `/task/123`

#### Scenario: 别处改了密码
- **WHEN** 用户改了密码，旧访问令牌到期后在网页操作
- **THEN** SHALL 跳到登录页

#### Scenario: 退出
- **WHEN** 点「退出」
- **THEN** SHALL 到登录页，再打开秘书仍要求登录

#### Scenario: 测试模式下续期
- **WHEN** 测试模式下网页向登录服务续期
- **THEN** 请求 SHALL NOT 带测试账户头，SHALL 成功

#### Scenario: 协议版本更新
- **WHEN** 协议出了新版本而用户还没同意，网页续期被拒
- **THEN** SHALL 跳登录页，确认后跳回原页面、不用重输密码

#### Scenario: 关掉浏览器再来
- **WHEN** 刷新令牌仍有效时隔天打开秘书
- **THEN** SHALL 直接显示主页

### Requirement: 网页的语言与外观
网页 SHALL 支持简体中文和英文，规则与 `user/language` 一致：没有明确选择时，已登录用账号记录的语言，否则用浏览器语言；每个接口请求 SHALL 带当前语言。网页 SHALL 跟随系统深浅色，不提供手动开关。

#### Scenario: 英文浏览器首次进入
- **WHEN** 浏览器为英文、新账号第一次进入
- **THEN** 页面 SHALL 为英文

#### Scenario: 系统切到深色
- **WHEN** 打开期间系统切为深色
- **THEN** 页面 SHALL 立即变深色，已输入内容不丢

### Requirement: 网页打开时同步时区
每次打开网页恢复登录后，若浏览器时区与账号记录不同，网页 SHALL 更新账号时区。

#### Scenario: 新账号
- **WHEN** Europe/London 浏览器里的新账号第一次进入
- **THEN** 账号时区 SHALL 记为 Europe/London

### Requirement: 网页首次进入先做基础设置
`needsOnboarding` 为真时网页 SHALL 先进入 `/onboarding`，依次设置问候时间、睡眠和工作时段，默认值与手机端相同；保存成功后进入主页，失败 SHALL 提示并停留。引导页 SHALL NOT 询问时区。

#### Scenario: 新账号
- **WHEN** 新账号第一次进入网页
- **THEN** SHALL 显示引导页

#### Scenario: 老账号
- **WHEN** 已完成过设置的账号进入
- **THEN** SHALL 直接进入主页

### Requirement: 秘书网页的协议链接指向主站
秘书网页里的《用户协议》和《隐私政策》入口 SHALL 打开 curryxu.com 上的页面。秘书 SHALL NOT 自己提供协议页或重新确认页。

#### Scenario: 从设置页查看协议
- **WHEN** 用户在设置页点《隐私政策》
- **THEN** SHALL 打开 curryxu.com 的隐私政策

## REMOVED Requirements

### Requirement: 邮箱登录
**Reason**: 网页登录页移到 curryxu.com。
**Migration**: 没登录时跳 `https://curryxu.com/login?next=...`。

### Requirement: 注册和找回密码
**Reason**: 同上。
**Migration**: 在 curryxu.com 注册和找回密码。

### Requirement: 网页地址
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「网页地址不含登录页」取代。

### Requirement: 保持与结束登录
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「网页用共享登录保持与结束登录」取代。

### Requirement: 协议查阅与重新确认
**Reason**: 协议和同意记录归登录服务，秘书网页不再展示协议页，也不检查版本。
**Migration**: 协议页和重新确认由 curryxu.com 提供；秘书网页的协议链接指向那里。

### Requirement: 语言与外观
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「网页的语言与外观」取代。

### Requirement: 时区同步
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「网页打开时同步时区」取代。

### Requirement: 网页注册后先做基础设置
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「网页首次进入先做基础设置」取代。
