## MODIFIED Requirements

### Requirement: 清空之后飞书笔记照常写进原来的表

测试账户按原办法连接的飞书，清空之后连接和笔记表位置仍在（见 `user/test-account-reset`）。用户重新安装飞书笔记后 SHALL 不需要重新授权，之后记的笔记 SHALL 写进清空之前使用的那张表，SHALL NOT 新建表。用自己的应用连接的飞书，清空时 SHALL 删除连接、应用密钥和笔记表位置。

#### Scenario: 清空后重新安装并记笔记

- **WHEN** 按原办法连接的测试账户清空后，用户重新安装飞书笔记并记一条笔记
- **THEN** 插件 SHALL 显示已连接，笔记 SHALL 写进原来的表，飞书里 SHALL NOT 多出新的笔记表

#### Scenario: 用自己的应用连接的
- **WHEN** 用自己的应用连接过的测试账户被清空
- **THEN** 库里 SHALL NOT 再有它的飞书连接数据，重新安装后 SHALL 需要重新连接
