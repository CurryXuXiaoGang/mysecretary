## MODIFIED Requirements

### Requirement: 只对名单里的账户可见

「有道云笔记」（编号 `youdao-notes`）SHALL 只对名单里的账户可见；名单里写 `"*"` 就对所有人开放；名单为空或加密主密钥没配时 SHALL 对所有人不可见。各账户连自己的密钥，密钥、选的文件夹、笔记 SHALL NOT 被别的账户看到或用到。

#### Scenario: 不在名单里
- **WHEN** 名单里没有 `"*"`，名单外的用户取插件列表
- **THEN** 列表 SHALL NOT 含这个插件

#### Scenario: 名单里写了星号
- **WHEN** 名单里有 `"*"`，一个没单独列出的账户打开插件列表
- **THEN** 它 SHALL 看得到、能安装、能连自己的密钥

#### Scenario: 两个账户
- **WHEN** 两个账户各连各的密钥，其中一个选了文件夹、记了一条
- **THEN** 另一个 SHALL 看不到那个文件夹和那条笔记

## ADDED Requirements

### Requirement: 取密钥的步骤

插件详情页的取密钥步骤 SHALL 让第一次接触的人照着做完：先说要给有道云笔记账号绑手机号，再说用同一个手机号登录开放平台、创建并复制 API Key、回来点哪个按钮，中英文都有。

#### Scenario: 用微信注册、没绑手机号的人
- **WHEN** 他打开插件详情页
- **THEN** 第一步 SHALL 让他先绑手机号
