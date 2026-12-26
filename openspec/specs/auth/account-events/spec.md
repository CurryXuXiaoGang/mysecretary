# auth/account-events Specification

## Purpose
规定秘书怎样接收登录服务发来的账号注销通知并清除自己的数据。秘书和登录服务分库，只靠用户编号对应；账号本身的删除在登录服务完成，不在这里规定。

## Requirements

### Requirement: 只接受登录服务签名的通知
系统 SHALL 提供 `POST /api/internal/account-events`，请求体为空。该接口 SHALL 只认 `Authorization: Bearer` 里由登录服务签名的事件令牌：和访问令牌用同样的算法（RS256）和同一组公钥、按密钥编号选公钥，签发方为配置里登录服务的地址、受众为 `mysecretary-events`、`type` 为 `account.deleted`、带 `sub` 和 `jti`、未过期（判断时间时最多容忍 30 秒误差）。用户访问令牌和 Cookie SHALL NOT 被接受。校验不通过 SHALL 返回 401 且不改任何数据；取不到公钥 SHALL 返回 503。令牌 SHALL NOT 出现在日志里。

#### Scenario: 签名不对或已过期
- **WHEN** 事件令牌签名错误，或过期超过 30 秒
- **THEN** 系统 SHALL 返回 401，数据不变

#### Scenario: 用户令牌不能用
- **WHEN** 请求带某个用户受众为 `curryxu` 的有效访问令牌
- **THEN** 系统 SHALL 返回 401

#### Scenario: 取不到公钥
- **WHEN** 公钥没有缓存且取不到
- **THEN** 系统 SHALL 返回 503，登录服务重试后 SHALL 可以成功

### Requirement: 收到注销通知后清除个人数据
收到有效通知时，系统 SHALL 在一个事务里把 `sub` 对应的资料置为已注销并清除其个人数据（范围见 `user/profile-settings`），成功后返回 2xx。同一 `jti` 重复到达（每次重新签名）SHALL 返回 2xx 且无副作用。该编号在秘书里还没有资料时，系统 SHALL 记下它已注销并返回 2xx，之后带它旧令牌的请求 SHALL NOT 建出新资料。清除失败 SHALL 返回非 2xx 且不留下半清的数据。`sub` 是测试账户编号时 SHALL 返回 2xx 且不清任何数据。

#### Scenario: 注销
- **WHEN** 通知里是一个有聊天和任务的用户
- **THEN** 这些数据 SHALL 被清除，该用户未过期的令牌再访问 SHALL 得到 401

#### Scenario: 重复通知
- **WHEN** 同一 `jti` 的通知到达两次
- **THEN** 两次都 SHALL 返回 2xx

#### Scenario: 没进过秘书就注销
- **WHEN** 通知里的编号在秘书里没有资料，之后带它的旧令牌访问
- **THEN** 系统 SHALL 返回 401，SHALL NOT 建资料或赠点

#### Scenario: 清除中途失败
- **WHEN** 清除过程中任一步失败
- **THEN** 系统 SHALL 返回非 2xx，数据保持原样，重试 SHALL 可以成功
