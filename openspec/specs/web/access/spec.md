# web/access Specification

## Purpose

规定用户在浏览器里怎样进入「我的秘书」：访问地址、登录注册、登录状态的保持与结束、协议确认，以及网页的语言和外观。

## Requirements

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
在 curryxu.com 登录后打开秘书 SHALL 直接是已登录状态。访问令牌过期时网页 SHALL 自动续期并继续原操作；续期被拒 SHALL 跳登录页并带 `next`，网页自己在后台取数据时被拒的除外：SHALL NOT 离开正在看的页面，用户回到网页时再跳；续期成功、重发后仍 401 SHALL 显示错误、不跳转；网络错误和 503 SHALL NOT 导致退出。主页 SHALL 提供「退出」，退出 SHALL 结束三个子域共用的登录；同一个浏览器里别的秘书标签页 SHALL 也去登录页，没保存的插件 SHALL 一起清掉，注销账号也一样。网页调登录服务时 SHALL 带凭证，除 `Content-Type` 和 `Accept-Language` 外 SHALL NOT 带别的请求头，任何 2xx SHALL 视为成功。网页脚本 SHALL NOT 能读到令牌，本地存储里 SHALL NOT 有令牌。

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

#### Scenario: 开着几个标签页时退出
- **WHEN** 开着两个秘书的标签页，在其中一个里点「退出」
- **THEN** 另一个 SHALL 也去登录页

#### Scenario: 网页在后台时登录过期
- **WHEN** 用户在反馈页写到一半去忙别的，网页自己去取数据时续期被拒
- **THEN** SHALL 停在这一页，写的内容 SHALL 还在；用户回来以后 SHALL 跳到登录页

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
网页 SHALL 支持简体中文和英文，规则与 `user/language` 一致：账号选过语言时用账号的；否则依次用浏览器里记着的语言、秘书记录的语言、浏览器语言；打开网页和标签页重新可见时取到的资料 SHALL 立即应用；每个接口请求 SHALL 带当前语言。网页 SHALL 跟随系统深浅色，不提供手动开关。

#### Scenario: 英文浏览器首次进入
- **WHEN** 浏览器为英文、新账号第一次进入
- **THEN** 页面 SHALL 为英文

#### Scenario: 系统切到深色
- **WHEN** 打开期间系统切为深色
- **THEN** 页面 SHALL 立即变深色，已输入内容不丢

#### Scenario: 标签页切回来时跟上账号
- **WHEN** 秘书网页开着中文，用户在另一个标签页的主页选了 English，再切回秘书
- **THEN** 网页 SHALL 变为英文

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

### Requirement: 能回到 curryxu.com 主页
秘书网页主页的顶栏 SHALL 有回 `https://curryxu.com` 的链接，在当前标签页打开。视口宽度不小于 900 像素时 SHALL 显示为文字「curryxu.com」；更窄时（手机浏览器）SHALL 显示为小房子图标，读屏名跟界面语言，是「curryxu.com 主页」或「curryxu.com home page」。手机 App 里 SHALL NOT 有这个入口。

#### Scenario: 在电脑上回主页
- **WHEN** 用户在电脑上打开秘书主页，点顶栏的「curryxu.com」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 在手机浏览器里回主页
- **WHEN** 用户在手机浏览器里打开秘书主页，点顶栏的小房子图标
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

### Requirement: 浏览器恢复页面时核对账户
用户离开本站再后退回来时（例如从第三方的授权页），浏览器可能原样恢复之前的页面。恢复后网页 SHALL 核对现在登录的是不是同一个账户：换了账户 SHALL 改为显示现在这个账户的主页，已经退出 SHALL 回到登录页，没有变 SHALL 保持原样。

#### Scenario: 离开期间换了账户
- **WHEN** 用户在一个标签页去了飞书的授权页，又在另一个标签页切到测试账户，再回到前一个标签页按后退
- **THEN** SHALL 显示测试账户的主页，SHALL NOT 显示原来账户的内容

### Requirement: 标签页的标题和图标
浏览器标签页的标题 SHALL 是界面语言对应的产品名（中文「我的秘书」，英文 mysecretary），切换语言后 SHALL 跟着变；SHALL 有自己的图标，和手机 App 的一样。

#### Scenario: 换成英文
- **WHEN** 用户在设置页把语言换成 English
- **THEN** 标签页标题 SHALL 变成 mysecretary

### Requirement: 手机浏览器里点输入框不放大页面
在只有触屏的设备上点输入框、下拉框，页面 SHALL NOT 自己放大；键盘收起以后，页面 SHALL 和点之前一样宽。

#### Scenario: 在 iPhone 上聊天
- **WHEN** 用户用 iPhone 的 Safari 打开主页，点聊天输入框，发一句，再收起键盘
- **THEN** 「发送」SHALL 一直整个在屏幕里，页面 SHALL 和点之前一样宽
