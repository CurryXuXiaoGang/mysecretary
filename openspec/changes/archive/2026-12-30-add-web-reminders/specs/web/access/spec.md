## MODIFIED Requirements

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
