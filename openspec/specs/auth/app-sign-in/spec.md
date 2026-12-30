# auth/app-sign-in Specification

## Purpose
规定手机 App 自己的登录、注册和找回密码页面怎样用登录服务完成账号操作。账号规则（密码、验证码、锁定、限流）由登录服务规定，这里只管 App 的行为。

## Requirements

### Requirement: App 用登录服务登录
App SHALL 保留登录、注册和找回密码页面，这些请求和续期、退出、注销 SHALL 发给 `curryxu.com` 的登录服务并带 `X-Client: app`，SHALL NOT 发给秘书，SHALL NOT 读写 Cookie，并 SHALL 带当前语言。任何 2xx 响应 SHALL 视为成功。成功后 SHALL 保存返回的访问令牌和刷新令牌，再从秘书取资料；`needsOnboarding` 为真时先走基础设置。退出登录时 SHALL 把刷新令牌交给登录服务使它失效。登录页 SHALL NOT 有微信或自动登录选项。服务端拒绝时 SHALL 显示服务端给出的原因。

#### Scenario: 登录成功
- **WHEN** 用户输入正确的邮箱和密码
- **THEN** App SHALL 保存两个令牌并进入主页

#### Scenario: 退出登录
- **WHEN** 用户点「退出登录」
- **THEN** App SHALL 带刷新令牌调登录服务的退出接口并清除本机令牌

#### Scenario: 退出时断网
- **WHEN** 退出接口调用失败
- **THEN** App SHALL 仍然清除本机令牌并回到登录页

#### Scenario: 升级前的登录状态
- **WHEN** 升级前已登录的 App 更新后打开
- **THEN** SHALL 显示登录页，重新登录后看到原有数据

#### Scenario: 秘书暂时不可用
- **WHEN** 登录成功但取秘书资料失败
- **THEN** SHALL 提示错误，令牌 SHALL 保留，重试 SHALL 可以进入

### Requirement: App 照常显示登录服务的限制提示
登录服务拒绝请求时 App SHALL 显示它返回的提示，账号状态和已输入的内容 SHALL 保持不变。被限流（429）且响应带 `retryAfterSeconds` 时，发验证码按钮 SHALL 按这个秒数倒计时。

#### Scenario: 请求太频繁
- **WHEN** 获取验证码返回 429、提示「请求太频繁，请稍后再试」、`retryAfterSeconds` 为 40
- **THEN** SHALL 显示该提示，按钮 SHALL 倒计时 40 秒

#### Scenario: 当天验证码邮件发完
- **WHEN** 获取验证码返回 503
- **THEN** SHALL 显示返回的提示，按钮 SHALL 可以再次点击

### Requirement: App 注册时确认协议
勾选同意《用户协议》和《隐私政策》之前，App SHALL NOT 请求验证码或提交注册。注册请求 SHALL 带 `termsVersion`（当前版本），由登录服务记录同意；秘书 SHALL NOT 记录。版本已过时被拒（400）时 SHALL 显示原因并让用户看新版本后重试。

#### Scenario: 未勾选协议
- **WHEN** 未勾选就点「获取验证码」或提交
- **THEN** SHALL NOT 发请求，并提示先勾选

#### Scenario: 注册成功
- **WHEN** 勾选后注册成功
- **THEN** SHALL NOT 再要求确认一次

#### Scenario: 版本过时
- **WHEN** 注册时带的协议版本已不是当前版本
- **THEN** SHALL 显示登录服务给出的原因，不创建账户

### Requirement: App 的协议和重新确认走登录服务
App 里查看的用户协议和隐私政策 SHALL 取自登录服务，按当前语言显示，外观跟随系统。协议版本更新后，已登录的用户 SHALL 在进入其他页面前重新确认，确认记录发给登录服务。重新确认页 SHALL NOT 能跳过：返回手势无效，没有勾选同意时「确认并继续」SHALL 置灰且点不动、不发任何请求。是否要确认按本机的同意记录判断：本机记的版本和当前版本不同、或本机根本没有记录时 SHALL 要求确认；取不到当前版本时 SHALL NOT 拦。切换语言 SHALL NOT 触发重新确认。协议页取不到内容时 SHALL 用当前界面语言显示失败提示和「重试」按钮。协议内容里的脚本 SHALL NOT 执行。

#### Scenario: 版本更新
- **WHEN** 协议版本变了，已登录用户打开 App
- **THEN** SHALL 先显示重新确认页，勾选确认后进入

#### Scenario: 没勾选就点确认
- **WHEN** 重新确认页上没有勾选同意，用户点「确认并继续」
- **THEN** 按钮 SHALL 是置灰的，SHALL NOT 发请求，页面不变

#### Scenario: 换手机或重装
- **WHEN** 账号早已同意过当前版本，在新装的 App 上登录，本机没有同意记录
- **THEN** SHALL 要求在本机确认一次

#### Scenario: 切换后首次使用
- **WHEN** 切换后老账号第一次在 App 登录
- **THEN** SHALL 要求重新同意一次

#### Scenario: 切换语言
- **WHEN** 确认过当前版本后切换语言
- **THEN** SHALL NOT 要求再次确认

#### Scenario: 协议取不到
- **WHEN** 打开协议页时网络失败
- **THEN** SHALL 显示「加载失败，请检查网络连接」和「重试」，英文界面下为对应英文

### Requirement: App 在发请求前指出缺失或无效的输入
输入缺失或无效时 App SHALL NOT 发请求，并 SHALL 按邮箱、验证码、昵称、密码的顺序指出第一个问题；密码为 8 到 64 个字符且含字母和数字；昵称去首尾空白后 1 到 20 个字符；获取验证码 SHALL NOT 要求先填昵称。

#### Scenario: 昵称为空
- **WHEN** 其他输入有效、昵称为空时提交注册
- **THEN** SHALL 显示「请输入昵称」且不发请求

#### Scenario: 重置成功
- **WHEN** 找回密码提交成功
- **THEN** SHALL 回到登录页，不自动登录

### Requirement: App 支持两步验证登录
登录请求被拒且响应是 401、`mfaRequired` 为 `true` 时，登录页 SHALL 显示 6 位数字的验证码输入框，邮箱和密码保留；App SHALL 只按这个字段判断，SHALL NOT 比对提示文字。输入框显示后提交 SHALL 在 `code` 字段带上验证码，不足 6 位时 SHALL NOT 发请求。改邮箱 SHALL 收起输入框。没有收到过 `mfaRequired` 时登录页 SHALL NOT 显示输入框，请求 SHALL NOT 带 `code`。

#### Scenario: 账号开启了两步验证
- **WHEN** 用户输入正确的邮箱和密码登录，响应是 401 且 `mfaRequired` 为 `true`
- **THEN** SHALL 显示验证码输入框和 App 自己的说明「请输入验证器里的 6 位验证码」，SHALL NOT 显示这次响应的提示（它是写给没有输入框的旧版 App 的）

#### Scenario: 带验证码登录成功
- **WHEN** 用户填 6 位验证码后提交
- **THEN** 请求 SHALL 带邮箱、密码和 `code`，成功后和普通登录一样进入主页

#### Scenario: 验证码错误或过期
- **WHEN** 带 `code` 提交后返回 401 且 `mfaRequired` 为 `true`
- **THEN** SHALL 显示服务端的提示，输入框保留，再输入即替换原来的验证码

#### Scenario: 验证码不足 6 位
- **WHEN** 输入框已显示、验证码不足 6 位时点登录
- **THEN** SHALL 提示输入 6 位验证码且不发请求

#### Scenario: 没开两步验证
- **WHEN** 账号没开启两步验证
- **THEN** SHALL NOT 出现验证码输入框，登录流程不变

### Requirement: App 登录被限流时写明等待时间
登录返回 429 且带 `retryAfterSeconds` 时 App SHALL 显示服务端的提示，并在后面按这个字段写明还要等多久（不足 1 分钟按秒，不足 1 小时按分钟，否则按小时和分钟，向上取整），已输入的内容 SHALL 保留。

#### Scenario: 验证码错误次数用满
- **WHEN** 登录返回 429、`retryAfterSeconds` 为 18000
- **THEN** SHALL 显示服务端的提示和「约 5 小时后可重试」

### Requirement: 没连上网时打开 App 不当成退出登录
本机还留着登录、但启动时连不上服务（没有网、超时、服务端出错、续期没能完成）的，App SHALL 显示「连不上」页：写明原因、登录还在，并有「重试」；SHALL NOT 显示登录页，SHALL NOT 清掉本机的登录。点「重试」，或者把 App 从后台切回来时（上一次还没有结果的也一样），SHALL 再连；连上以后 SHALL 照常进入 App，从通知打开的 SHALL 接着打开那条任务或那个提问。登录服务明确答复登录已失效的，仍 SHALL 到登录页。用着用着断了网的 SHALL NOT 被带到这一页；从测试账户切回自己的账户时正好没连上的例外，那时还不知道自己是谁。登录服务自己出错的，SHALL NOT 说成没有网。已经安排好的任务和插件通知 SHALL NOT 因此清掉。

#### Scenario: 开着飞行模式打开
- **WHEN** 用户登录过，手机开着飞行模式，完全关掉 App 再打开
- **THEN** SHALL 看到「暂时连不上」和「重试」，SHALL NOT 看到登录页

#### Scenario: 连上以后
- **WHEN** 上面的情形里用户关掉飞行模式，切回 App
- **THEN** SHALL 自己连上并进入聊天页，SHALL NOT 要求重新登录

#### Scenario: 点通知打开时没网
- **WHEN** 手机没有网，用户点了一条「开会」的通知，App 从关着的状态打开；之后连上网点「重试」
- **THEN** SHALL 打开「开会」的详情页

#### Scenario: 登录真的失效了
- **WHEN** 用户在别处改了密码，本机的登录已失效，有网时打开 App
- **THEN** SHALL 到登录页

#### Scenario: 服务端正在出错
- **WHEN** 启动时服务端返回 503
- **THEN** SHALL 显示「连不上」页，登录 SHALL 留着
