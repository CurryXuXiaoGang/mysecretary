## MODIFIED Requirements

### Requirement: iOS 日历写入机制

在 iOS 上，客户端 SHALL 通过 EventKit 框架（EKEventStore）操作系统日历：自动查找或创建名为"我的秘书"的 EKCalendar；事件 SHALL 写入该专属日历，描述字段格式为 `<任务描述>\n[mysecretary:<taskId>]`；删除旧事件时 SHALL 只匹配该专属日历里描述带 `[mysecretary:` 标记的事件，SHALL NOT 触碰其他日历和其他事件。

日历授权：同步需要读取并删除本 App 此前写入的事件，所以 iOS 上 SHALL 申请完整访问权限，而不是「仅添加」权限。用户尚未决定时，同步 SHALL 弹出系统权限请求；iOS 17 及以上申请完整访问，iOS 16 及以下申请日历访问。当前授权只是「仅添加」时，同步 SHALL 再申请一次完整访问；用户仍不给完整访问的，同步 SHALL 按拒绝处理，SHALL NOT 在只能写入、不能删除的状态下继续写入，否则每次同步都会留下重复事件。

专属日历：创建时 SHALL 依次尝试当前默认日历所在的账户、设备本地账户，以第一个创建成功的为准。都创建失败时，同步 SHALL 以失败结束且不写入任何事件，SHALL NOT 返回成功。单条事件写入失败的，SHALL NOT 计入本次写入的事件数。

#### Scenario: 首次使用自动创建专属日历

- **WHEN** iOS 设备上从未同步过，系统日历中不存在名为"我的秘书"的日历，用户已授予完整访问
- **THEN** 同步流程 SHALL 自动创建该日历并将事件写入其中

#### Scenario: iOS 17 首次同步弹出完整访问请求

- **WHEN** iOS 17 及以上设备上用户尚未决定日历授权，首次触发同步
- **THEN** SHALL 弹出日历权限请求；用户允许完整访问后，同步 SHALL 继续并把事件写入专属日历

#### Scenario: iOS 权限被拒绝时同步终止

- **WHEN** 用户在 iOS 上拒绝日历访问权限
- **THEN** 客户端 SHALL 收到 `PERMISSION_DENIED` 错误，同步 SHALL 返回失败，不写入任何事件

#### Scenario: 授权只是仅添加时不写入

- **WHEN** iOS 17 及以上设备上当前授权是「仅添加」，同步时再次申请完整访问，用户仍然拒绝
- **THEN** 同步 SHALL 以 `PERMISSION_DENIED` 失败，SHALL NOT 写入任何事件

#### Scenario: 连续同步两次不产生重复事件

- **WHEN** iOS 上同一组任务被连续同步两次
- **THEN** 专属日历里该时间窗口内 SHALL 只有一份任务事件

#### Scenario: 没有可用的日历账户

- **WHEN** iOS 设备上默认日历账户和本地账户都创建不出专属日历（例如设备上没有可写的日历账户）
- **THEN** 同步 SHALL 以失败结束，SHALL NOT 写入任何事件，SHALL NOT 返回成功

## ADDED Requirements

### Requirement: 引导页的日历授权在 iOS 上申请完整访问

在 iOS 上，引导页权限步骤里的日历授权入口 SHALL 申请完整访问权限，与同步所需的权限一致，SHALL NOT 申请「仅添加」权限。用户拒绝或跳过时，引导 SHALL 照常完成，同步 SHALL 在之后触发时再次按需申请授权。

#### Scenario: 引导页授权后同步不再弹窗

- **WHEN** iOS 新用户在引导页点击「授权日历权限」并允许完整访问，随后触发第一次同步
- **THEN** 同步 SHALL 直接写入事件，SHALL NOT 再弹出日历权限请求

#### Scenario: 引导页跳过日历授权

- **WHEN** iOS 新用户在引导页没有授权日历就完成了引导，之后触发第一次同步
- **THEN** 同步 SHALL 弹出日历权限请求，不因为引导页跳过而直接失败
