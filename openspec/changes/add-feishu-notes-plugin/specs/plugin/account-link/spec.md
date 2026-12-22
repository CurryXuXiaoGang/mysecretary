## Purpose

规定"需要连接账号"的插件怎么连上用户在第三方的账号：连接前的单独同意、用系统浏览器授权、授权结果回到我们的服务器、钥匙的加密保存与续期、连接状态在各处的显示、断开与重新连接，以及卸载插件和注销账号时删除钥匙。

## ADDED Requirements

### Requirement: 连接前单独同意

需要连接账号的插件，在未安装或未连接时，详情页 SHALL 在"数据存在哪""它会""它碰不到"三块说明下方，用"同意并连接<服务名>"按钮代替"安装"按钮。用户点击这个按钮，才算对"把内容交给该第三方"作出单独同意；系统 SHALL 在连接成功时记录同意时间。用户没有点这个按钮，系统 SHALL NOT 发起授权，也 SHALL NOT 把任何内容发给该第三方。还没安装时，点击这个按钮 SHALL 先安装再发起授权。

#### Scenario: 同意并连接

- **WHEN** 用户在「飞书笔记」详情页点击"同意并连接飞书"，随后授权成功
- **THEN** 该连接 SHALL 记有同意时间，插件 SHALL 处于已安装、已连接状态

#### Scenario: 只看不点

- **WHEN** 用户打开「飞书笔记」详情页后直接返回
- **THEN** 系统 SHALL NOT 发起授权，SHALL NOT 向飞书发送任何请求

### Requirement: 用系统浏览器发起授权

`POST /api/plugins/:id/connection/start` SHALL 为当前用户生成一个一次性的授权标识（10 分钟内有效，只能用一次），并返回第三方授权页的地址。App SHALL 用系统浏览器打开这个地址，SHALL NOT 在 App 内的网页视图里打开，用户的第三方账号密码 SHALL 只输入在第三方自己的页面上。插件不需要连接账号、对当前用户不可用时，接口 SHALL 返回 HTTP 404。

#### Scenario: 打开飞书授权页

- **WHEN** 用户点击"同意并连接飞书"
- **THEN** App SHALL 调用发起接口，并用系统浏览器打开返回的飞书授权页地址

### Requirement: 授权回调与跳回 App

第三方授权完成后会回到我们服务器的授权回调地址。这个地址 SHALL 不需要登录，系统 SHALL 只凭一次性授权标识确定是哪个用户和哪个插件。标识不存在、已过期、已用过，或与插件不匹配时，系统 SHALL NOT 保存任何钥匙，SHALL 显示"链接已失效，请回到 App 重新连接"。标识有效时，系统 SHALL：用授权码向第三方换取钥匙，加密保存，把连接记为已连接，让插件完成首次连接时的准备（例如在飞书里建表），然后显示一个页面，自动跳回 App 的 `mysecretary://plugins/<插件编号>/connected`；页面上 SHALL 同时有"返回我的秘书"按钮，供浏览器没有自动跳转时手动点击。用户在第三方页面拒绝授权，或者换取钥匙、首次准备失败时，系统 SHALL 跳回 `mysecretary://plugins/<插件编号>/connect-failed`，并带上一句原因；首次准备失败时 SHALL NOT 保留这次换到的钥匙。

#### Scenario: 授权成功

- **WHEN** 用户在飞书页面点击授权，飞书带着授权码回到回调地址
- **THEN** 系统 SHALL 保存加密后的钥匙，在用户的飞书里建好「我的秘书笔记」表，浏览器 SHALL 跳回 App 的 connected 地址

#### Scenario: 用户拒绝

- **WHEN** 用户在飞书页面点击拒绝
- **THEN** 浏览器 SHALL 跳回 App 的 connect-failed 地址，系统 SHALL NOT 保存任何钥匙

#### Scenario: 重复使用授权标识

- **WHEN** 同一个回调地址被第二次访问
- **THEN** 系统 SHALL 显示"链接已失效，请回到 App 重新连接"，SHALL NOT 再次换取钥匙

### Requirement: App 处理跳回链接

App SHALL 接住 `mysecretary://plugins/<插件编号>/connected` 和 `.../connect-failed` 两种链接，无论 App 在前台、后台还是没有运行。收到 connected 时，App SHALL 刷新插件状态，打开该插件的插件页，并提示"已连接<服务名>"；收到 connect-failed 时，App SHALL 提示失败原因，插件 SHALL 保持未连接。用户未登录时，App SHALL 沿用现有的登录检查，SHALL NOT 绕过登录。

#### Scenario: 连接成功后回到 App

- **WHEN** 浏览器跳转到 `mysecretary://plugins/feishu-notes/connected`
- **THEN** App SHALL 打开「飞书笔记」插件页，并提示"已连接飞书"

### Requirement: 钥匙的保存与续期

第三方返回的访问凭证和续期凭证 SHALL 只保存在我们的数据库里，并且用不在数据库里的主密钥加密；任何接口的返回、日志、客户端 SHALL NOT 出现这些凭证。访问凭证在 5 分钟内就要到期时，系统 SHALL 在使用前先续期；同一连接同时有多个请求需要续期时，SHALL 只续期一次。续期失败（续期凭证已过期或被撤销）时，系统 SHALL 把连接标记为"需要重新连接"，SHALL NOT 删除用户在第三方的数据。

#### Scenario: 凭证快到期

- **WHEN** 用户记一条笔记时，访问凭证还有 3 分钟到期
- **THEN** 系统 SHALL 先续期再写入，笔记 SHALL 正常保存

#### Scenario: 续期失败

- **WHEN** 用户在飞书里撤销了授权，之后记一条笔记
- **THEN** 连接 SHALL 被标记为"需要重新连接"，这次记录 SHALL 失败，秘书 SHALL 告诉用户需要重新连接飞书

#### Scenario: 凭证不出现在接口里

- **WHEN** 用户请求任何插件接口
- **THEN** 返回内容 SHALL NOT 包含访问凭证或续期凭证

### Requirement: 连接状态的显示

`GET /api/plugins` 和 `GET /api/plugins/:id` SHALL 对需要连接账号的插件返回连接状态：未连接、已连接、需要重新连接。抽屉、插件列表和详情页 SHALL 显示这个状态，"需要重新连接"用警示色显示。插件页在未连接或需要重新连接时 SHALL 显示一条提示和"连接<服务名>"按钮；点击这个按钮 SHALL 打开该插件的详情页，由用户在那里看过三块说明后点击"同意并连接<服务名>"，SHALL NOT 绕过详情页直接发起授权。

#### Scenario: 需要重新连接

- **WHEN** 用户的飞书连接已失效，打开抽屉
- **THEN** 「飞书笔记」一行 SHALL 用警示色显示"需要重新连接"，点开插件页 SHALL 看到提示和"连接飞书"按钮，点击按钮 SHALL 打开「飞书笔记」详情页

### Requirement: 断开连接

`DELETE /api/plugins/:id/connection` SHALL 删除当前用户在该插件上的钥匙，连接状态变为未连接，插件仍然保持已安装；重复调用 SHALL 成功且没有副作用。断开 SHALL NOT 删除用户在第三方的数据（例如飞书里的笔记表）。"我的"页"插件"分区 SHALL 有"已连接的账号"一项，打开后列出每个连接的插件名、服务名和状态，每个都可以断开；断开前 SHALL 弹出确认，说明"断开后秘书不能再读写你在<服务名>里的内容，已经存进去的不会被删除。要彻底取消授权，请到<服务名>里操作"。

#### Scenario: 断开飞书

- **WHEN** 用户在"已连接的账号"里断开飞书并确认
- **THEN** 系统 SHALL 删除钥匙，「飞书笔记」SHALL 显示未连接，用户飞书里的「我的秘书笔记」表 SHALL 保持原样

### Requirement: 卸载和注销时删除钥匙

卸载需要连接账号的插件时，系统 SHALL 同时删除该用户在这个插件上的钥匙和未完成的授权标识。注销账号时，系统 SHALL 删除该用户的全部连接和授权标识。两种情况下都 SHALL NOT 删除用户在第三方的数据。

#### Scenario: 卸载飞书笔记

- **WHEN** 已连接飞书的用户卸载「飞书笔记」
- **THEN** 该用户的飞书连接 SHALL 不存在，重新安装后 SHALL 需要再次同意并连接

### Requirement: 没连接时调用能力

需要连接账号的插件在未连接或需要重新连接时被秘书调用，交给模型的工具结果 SHALL 带 `error`，说明需要先在插件页连接<服务名>；秘书 SHALL 如实转告用户，SHALL NOT 声称已经办好，系统 SHALL NOT 向第三方发出请求。

#### Scenario: 没连接就让秘书记笔记

- **WHEN** 装了「飞书笔记」但还没连接飞书的用户说"记一下：王老师推荐的书是《置身事内》"
- **THEN** 秘书 SHALL 回复需要先连接飞书，SHALL NOT 声称已经记下
