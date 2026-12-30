## ADDED Requirements

### Requirement: 续期被拒后清掉本机使用统计数据
登录续期被拒绝（401）时，App 和网页版 SHALL 删掉本机为使用统计保存的全部数据：全部账号没发出的记录、记下的用户编号和权限结果。SHALL NOT 区分被拒的原因。续期因断网、超时或服务端错误失败时 SHALL NOT 删除。账号在别处注销的，这台设备在下次发现登录失效时删除。

#### Scenario: 账号已在别的设备注销
- **WHEN** 这台设备续期被 401 拒绝
- **THEN** 本机 SHALL NOT 留下没发出的使用记录、用户编号和权限结果

#### Scenario: 再次登录
- **WHEN** 清掉之后同一账号重新登录
- **THEN** SHALL 照常记录，权限结果 SHALL 重新记一次

#### Scenario: 续期时断网
- **WHEN** 续期请求因断网失败
- **THEN** 没发出的记录 SHALL 保留
