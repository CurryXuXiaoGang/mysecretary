## ADDED Requirements

### Requirement: 用自己的应用连接飞书
新的飞书连接 SHALL 分两步：第 1 步在用户自己的飞书里创建一个名为「我的秘书」、只申请读写多维表格和保持登录的应用，第 2 步授权。第 1 步成功的那次查询 SHALL 一起给出第 2 步的链接。用户没点「同意并连接飞书」，系统 SHALL NOT 向飞书发任何请求。应用密钥、设备码和令牌 SHALL 加密保存，SHALL NOT 出现在日志和接口返回里。给两端的链接 SHALL 是 https 且在 feishu.cn 下。发布前已有的连接 SHALL 继续按原办法使用，断开后再连 SHALL 走两步。

点这个按钮之前，页面 SHALL 说明三件事：会在用户的飞书里建一个应用、我们加密保存它的密钥、断开以后那个应用要用户自己删。设备码、应用密钥和令牌 SHALL NOT 出现在我们自己接口的网址（路径和查询参数）里。

#### Scenario: 连接前看到的说明
- **WHEN** 没连过的用户打开详情页
- **THEN** 按钮上方 SHALL 写着这三件事

#### Scenario: 两步连上
- **WHEN** 用户点「同意并连接飞书」，在飞书里确认建应用，再点同意
- **THEN** SHALL 显示已连接，用户飞书里有笔记表

#### Scenario: 已有的连接
- **WHEN** 发布前已连接的用户记一条笔记
- **THEN** SHALL 照常记下，SHALL NOT 要求重新连接

#### Scenario: 需要重新连接
- **WHEN** 走两步连上的用户授权失效后重新授权
- **THEN** SHALL 只有授权一步，SHALL NOT 再建应用；飞书说应用不存在时 SHALL 回到第 1 步

### Requirement: 连接进行中的状态
进行到哪一步 SHALL 由服务端保存，切走再回来、换一个服务实例都 SHALL 接得上。手机 App 和网页在页面可见时 SHALL 按服务端给的间隔查询，回到前台 SHALL 立即查一次；同时打开几个页面，问飞书的次数 SHALL NOT 因此变多。第 2 步链接过期时页面还开着 SHALL 自动换新链接，最多 5 次。开始连接 SHALL 按用户限频。别的用户 SHALL NOT 看到或推进它。开始 7 天仍没连上的 SHALL 在夜里删掉。

#### Scenario: 两个标签页
- **WHEN** 两个标签页同时查询
- **THEN** 同一个间隔内 SHALL 只问飞书一次

#### Scenario: 手机 App 切回来
- **WHEN** 用户在飞书里点完确认切回 App
- **THEN** App SHALL 立即查询并显示下一步

### Requirement: 连不上时说明原因
连接没成时 SHALL 用请求语言说明原因和怎么办，并给一个按钮：链接过期、用户拒绝、飞书安全策略拦截、等公司管理员批准、Lark 国际版、没给权限、连不上飞书、建表失败。建表失败后再试 SHALL 用已经建好的应用，SHALL NOT 再建一个。

#### Scenario: 账号被飞书拦截
- **WHEN** 飞书以 21001 拒绝
- **THEN** SHALL 说明换一个飞书账号或免费建一个团队再试

### Requirement: 旧版 App 提示更新
走两步连接的用户在旧版手机 App 里点连接时（没连上或需要重新连接），SHALL 看到「请把 App 更新到最新版本，再连接飞书」，英文界面 SHALL 是对应的英文。

#### Scenario: 旧版点连接
- **WHEN** 旧版 App 点「同意并连接飞书」
- **THEN** SHALL 显示这句话，SHALL NOT 打开授权页

### Requirement: 飞书授权自动续期
系统 SHALL 每天给续期凭证剩 4 天以内、已连接且装着插件的飞书连接续期，新凭证 SHALL 先保存。多个实例同时执行 SHALL 只续一次。网络错误、超时、服务器错误 SHALL NOT 清除凭证或改变连接状态；飞书明确说凭证失效才 SHALL 标为需要重新连接。

#### Scenario: 续期时网络不通
- **WHEN** 夜里续期超时
- **THEN** 连接 SHALL 仍是已连接，第二天再试

### Requirement: 飞书应用的清理和提醒
走两步连接的插件，断开 SHALL 删除令牌和应用密钥并尽力向飞书撤销（撤销失败也 SHALL 断开）；卸载、注销、清空测试账户 SHALL 删除应用编号、密钥和没连完的设备码在内的全部连接数据（清空测试账户时按原办法连接的除外）；用户被移出开放名单后 SHALL 仍能断开和卸载并删干净。通知飞书撤销可能失败，断开确认框 SHALL 照实说明。手机 App 和网页的断开确认框 SHALL 说明飞书里的应用要自己删；为用户建过应用时，卸载确认框也 SHALL 说明。

#### Scenario: 做完第 1 步就卸载
- **WHEN** 用户只做完第 1 步就卸载插件
- **THEN** 确认框 SHALL 说明飞书里的应用要自己删，卸载后 SHALL NOT 留任何连接数据

### Requirement: 手机 App 上的两步连接
手机 App（Android、iPhone）的详情页 SHALL 按服务端给的内容显示说明、步骤卡片和按钮，「打开飞书」SHALL 在系统浏览器或飞书里打开，SHALL NOT 用 App 内网页视图。

#### Scenario: 打开飞书
- **WHEN** 用户在步骤卡片点「打开飞书」
- **THEN** SHALL 跳出 App 打开该链接
