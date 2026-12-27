## MODIFIED Requirements

### Requirement: 通知只放任务标题，点击打开任务详情页

通知的内容 SHALL 只有该任务的标题，SHALL NOT 包含时间、描述或备注。用户点击通知 SHALL 打开该任务的详情页，无论 App 在前台、后台还是没有运行；点开时用户尚未登录的，SHALL 沿用 App 现有的登录检查，SHALL NOT 绕过登录直接显示任务内容，登录以后 SHALL 接着打开这条任务；停在重新同意协议的页面时也一样，同意以后再打开。若该任务已不存在，详情页 SHALL 显示现有的「任务不存在」。

#### Scenario: App 没有运行时点击通知

- **WHEN** App 已被完全退出，用户点击一条标题为「开会」的任务通知
- **THEN** App SHALL 启动并直接打开「开会」这条任务的详情页

#### Scenario: App 在后台时点击通知

- **WHEN** App 在后台，用户点击一条任务通知
- **THEN** App SHALL 回到前台并打开该任务的详情页

#### Scenario: 点击时任务已被删除

- **WHEN** 用户点击一条通知，而该任务在通知弹出后已被删除
- **THEN** 详情页 SHALL 显示「任务不存在」，App SHALL NOT 崩溃

#### Scenario: 没有登录时点击通知

- **WHEN** 用户的登录已经失效，点击一条任务通知
- **THEN** App SHALL 显示登录页，返回键 SHALL NOT 退到另一个登录页；用户登录以后 App SHALL 打开这条任务的详情页，返回 SHALL 到聊天页

### Requirement: iOS 上待发通知最多安排 64 条

iOS 系统最多保留 64 条待发的本地通知，超出时只保留最近设置的 64 条。这 64 条由任务通知和插件提醒（`notification/plugin-reminder`）合用，插件提醒先占，最多 40 条。因此在 iOS 上，每次调度 SHALL 最多为开始时刻最早的若干条符合条件的任务安排通知，条数是 64 减去插件提醒占的；插件提醒占的条数变了，SHALL 按新的条数重新安排；其余符合条件的任务 SHALL 在之后的调度里，等前面的通知已发出或任务被完成、取消、删除、改期后，再依次进入。Android SHALL NOT 受这个上限影响。

#### Scenario: 7 天内任务超过 64 条

- **WHEN** iOS 上没有插件提醒，7 天内有 70 条符合条件的任务，触发一次调度
- **THEN** SHALL 只为开始时刻最早的 64 条安排通知，后面的 6 条 SHALL NOT 安排

#### Scenario: 前面的通知发出后补上后面的任务

- **WHEN** 上述 70 条任务里最早的 3 条已经到点发出，用户随后打开 App 触发了调度
- **THEN** 待发通知 SHALL 为剩下 67 条里开始最早的 64 条

#### Scenario: Android 不受上限影响

- **WHEN** Android 上 7 天内有 70 条符合条件的任务，触发一次调度
- **THEN** SHALL 为全部 70 条安排通知

#### Scenario: 和插件提醒合用

- **WHEN** iOS 上插件提醒占了 10 条，7 天内有 70 条符合条件的任务，触发一次调度
- **THEN** SHALL 只为开始时刻最早的 54 条任务安排通知，插件提醒 SHALL 都还在

### Requirement: 任务通知在 Android 和 iOS 上提供

任务通知和「任务提醒」入口 SHALL 在 Android 和 iOS 上都提供，两个平台的通知条件、开关、引导页授权卡片、权限状态提示、退出登录和注销时的清除 SHALL 一致。在 iOS 上，客户端 SHALL 只在用户打开「任务提醒」开关、点击引导页的「开启任务提醒」，或者给插件开提醒时（见 `notification/plugin-reminder`「没有通知权限时说清楚」）申请通知权限，SHALL NOT 在 App 启动或其他时机弹出通知权限窗口。iOS 用户拒绝通知权限后系统不会再次弹窗，此时 SHALL 按「我的」页已有的规则给出说明并提供跳转系统设置的入口。

#### Scenario: iOS 上有任务提醒入口

- **WHEN** 在 iOS 设备上打开「我的」页和引导页的权限步骤
- **THEN** 页面上 SHALL 有「任务提醒」开关和授权卡片，行为与 Android 一致

#### Scenario: iOS 启动时不弹通知权限

- **WHEN** 用户首次在 iOS 上启动 App 并完成登录，没有打开「任务提醒」
- **THEN** App SHALL NOT 弹出通知权限窗口

#### Scenario: iOS 用户在引导页授权

- **WHEN** iOS 新用户在引导页点击「开启任务提醒」并在系统弹窗里允许通知
- **THEN** 按钮 SHALL 显示已开启，「任务提醒」开关 SHALL 变为开启

#### Scenario: iOS 用户拒绝过通知权限

- **WHEN** iOS 用户此前在系统弹窗里拒绝了通知权限，之后在「我的」页打开「任务提醒」
- **THEN** 开关 SHALL 保持关闭，并 SHALL 给出说明和跳转系统设置的入口
