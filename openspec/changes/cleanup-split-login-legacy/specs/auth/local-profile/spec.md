## ADDED Requirements

### Requirement: 秘书库不保存登录身份数据
秘书库 SHALL NOT 保存邮箱、密码摘要、登录失败计数和锁定时间、第三方登录编号、协议同意记录、验证码和协议文本。用户编号 SHALL 只来自访问令牌，数据库 SHALL NOT 自动分配。删除这些旧数据的迁移 SHALL 可以重复执行，且 SHALL NOT 改动秘书资料和用户的其他数据。

#### Scenario: 迁移后检查表结构
- **WHEN** 在切换过的秘书库上执行迁移
- **THEN** `users` 表 SHALL 没有上述字段和编号默认值，库里 SHALL 没有验证码表和协议表，已有资料的其余字段 SHALL 不变

#### Scenario: 重复执行迁移
- **WHEN** 同一个迁移再执行一次
- **THEN** SHALL 成功且不改变任何数据

#### Scenario: 不带编号插入资料
- **WHEN** 向 `users` 插入一行而不给编号
- **THEN** 数据库 SHALL 拒绝
