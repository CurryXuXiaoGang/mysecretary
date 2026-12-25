# web/access Specification

## Purpose

规定用户在浏览器里怎样进入「我的秘书」：访问地址、登录注册、登录状态的保持与结束、协议确认，以及网页的语言和外观。

## Requirements

### Requirement: 网页地址
系统 SHALL 在服务域名上提供网页：`/login` 是登录页，`/` 是主页。在任一网页地址上直接打开或刷新 SHALL 得到对应页面。`/api` 下的接口和 `/health` 的行为 SHALL NOT 因此改变；`/api` 下不存在的路径 SHALL 仍返回 404，SHALL NOT 返回网页。

#### Scenario: 未登录访问主页
- **WHEN** 未登录的浏览器打开 `/`
- **THEN** 地址 SHALL 变为 `/login` 并显示登录页

#### Scenario: 已登录访问登录页
- **WHEN** 已登录的浏览器打开 `/login`
- **THEN** 地址 SHALL 变为 `/`

#### Scenario: 刷新任务详情
- **WHEN** 已登录用户在 `/task/123` 按刷新
- **THEN** SHALL 仍显示这条任务

#### Scenario: 不存在的接口
- **WHEN** 客户端请求 `GET /api/no-such-path`
- **THEN** 系统 SHALL 返回 404，响应 SHALL NOT 是网页

### Requirement: 邮箱登录
网页 SHALL 用邮箱和密码登录，账号与手机 App 相同。邮箱格式无效或密码为空时 SHALL NOT 发请求并说明原因；服务端拒绝时 SHALL 显示服务端给出的原因。

#### Scenario: 登录成功
- **WHEN** 用户用 App 里注册的邮箱和密码在网页登录
- **THEN** SHALL 进入主页，看到同一份聊天记录和日程

#### Scenario: 密码错误
- **WHEN** 密码错误
- **THEN** 页面 SHALL 停留在登录页并显示「邮箱或密码错误」

### Requirement: 注册和找回密码
网页 SHALL 提供注册页 `/register` 和找回密码页 `/forgot-password`，字段、密码规则、昵称规则、验证码和协议勾选要求与 App 相同（见 `auth/email-registration`、`auth/password-reset`）。重置成功后 SHALL 回到登录页，不自动登录。

#### Scenario: 网页注册
- **WHEN** 用户勾选协议，填写有效邮箱、验证码、昵称和密码后提交
- **THEN** SHALL 创建账户并进入主页

#### Scenario: 未勾选协议
- **WHEN** 未勾选协议就点「获取验证码」或提交
- **THEN** SHALL NOT 发请求，并提示先勾选同意

### Requirement: 保持与结束登录
关闭浏览器再打开后 SHALL 保持登录。访问令牌过期时网页 SHALL 自动续期并继续原操作，用户无感知；续期被拒绝时 SHALL 清除本机登录信息并回到登录页；网络错误 SHALL NOT 导致退出。主页 SHALL 提供「退出」。同一浏览器开多个标签页时，一处退出，其他标签页下一次操作 SHALL 回到登录页。

#### Scenario: 隔天回来
- **WHEN** 登录后关闭浏览器，一天后再打开 `/`
- **THEN** SHALL 直接显示主页

#### Scenario: 别处改了密码
- **WHEN** 用户在手机上重置了密码，随后在网页上操作
- **THEN** 网页 SHALL 回到登录页

#### Scenario: 退出
- **WHEN** 用户点「退出」
- **THEN** SHALL 回到登录页，再打开 `/` 仍是登录页

### Requirement: 协议查阅与重新确认
网页 SHALL 在 `/legal/terms` 和 `/legal/privacy` 显示当前语言的协议，未登录也能打开。已登录用户在本浏览器确认过的协议版本与当前版本不同时（包括从未确认过），SHALL 先显示 `/legal/reconfirm`，勾选并确认后才能进主页。协议内容里的脚本 SHALL NOT 执行。

#### Scenario: 新浏览器首次登录
- **WHEN** 老用户第一次在某个浏览器登录
- **THEN** SHALL 先显示协议确认页，确认后进入主页

#### Scenario: 本浏览器注册
- **WHEN** 用户在网页勾选协议并注册成功
- **THEN** SHALL NOT 再要求确认一次

### Requirement: 语言与外观
网页 SHALL 支持简体中文和英文，规则与 `user/language` 一致：没有明确选择时，已登录用账号记录的语言，否则用浏览器语言（中文系用中文，其余英文）；登录页 SHALL 提供语言入口；每个接口请求 SHALL 带当前语言。网页 SHALL 跟随系统深浅色，不提供手动开关。

#### Scenario: 英文浏览器首次访问
- **WHEN** 浏览器语言为英文且没有选择过
- **THEN** 登录页 SHALL 为英文

#### Scenario: 系统切到深色
- **WHEN** 网页打开期间系统切为深色
- **THEN** 页面 SHALL 立即变为深色，已输入的内容不丢

### Requirement: 时区同步
每次登录或打开网页恢复登录后，若浏览器时区与账号记录的时区不同，网页 SHALL 把账号时区更新为浏览器时区（与 `user/profile-settings` 的「时区自动同步」一致）。

#### Scenario: 网页注册的新用户
- **WHEN** 时区为 Europe/London 的浏览器里注册成功
- **THEN** 账号时区 SHALL 记为 Europe/London

### Requirement: 网页注册后先做基础设置
在网页注册成功后 SHALL 先进入 `/onboarding`，依次设置问候时间、睡眠和工作时段，默认值与手机端相同；完成后 SHALL 保存并进入主页。保存失败 SHALL 提示并停留。时区沿用浏览器时区，SHALL NOT 在引导页询问。登录已有账号 SHALL NOT 进入引导页。

#### Scenario: 新用户
- **WHEN** 用户在网页注册成功
- **THEN** SHALL 显示引导页，完成后进入主页

#### Scenario: 老用户登录
- **WHEN** 已有账号在网页登录
- **THEN** SHALL 直接进入主页
