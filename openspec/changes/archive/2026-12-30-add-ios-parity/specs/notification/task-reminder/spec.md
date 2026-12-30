## MODIFIED Requirements

### Requirement: 通知使用独立的「任务提醒」渠道

在 Android 上，通知 SHALL 使用名为「任务提醒」的系统通知渠道，默认以会弹出横幅并带提示音的重要程度发出，用户 SHALL 能在系统设置里单独调整该渠道的声音和横幅，而不影响其他通知。iOS 没有通知渠道：在 iOS 上，通知 SHALL 默认带横幅和提示音，用户 SHALL 能在系统设置里本 App 的通知页单独调整横幅、声音和锁屏显示。

#### Scenario: 在系统设置里看到渠道

- **WHEN** 用户在 Android 系统设置里查看本 App 的通知类别
- **THEN** SHALL 能看到「任务提醒」渠道，并可单独关闭或调整

#### Scenario: 在 iOS 系统设置里调整通知

- **WHEN** 用户在 iOS 系统设置里打开本 App 的通知页
- **THEN** SHALL 能单独开关通知，并调整横幅、声音和锁屏显示

### Requirement: 精确闹钟未授予时降级并提示

在 Android 上，任务通知 SHALL 优先按精确时间发出。系统没有授予精确闹钟能力时，客户端 SHALL 仍然安排通知，但改为非精确方式（可能比开始时刻晚几分钟），并 SHALL 在「我的」页的「任务提醒」行显示「精确提醒未开启，通知可能晚几分钟」，同时提供跳转系统「闹钟和提醒」设置的入口。精确闹钟能力可用时，该提示 SHALL NOT 出现。iOS 没有精确闹钟的概念，通知总是按开始时刻发出：在 iOS 上，「我的」页和引导页 SHALL NOT 显示精确提醒的提示和跳转入口。

#### Scenario: 没有精确闹钟权限时仍有通知

- **WHEN** Android 上通知权限已授予、精确闹钟未授予，有一条今天 15:00 开始的任务
- **THEN** 系统 SHALL 仍为它安排通知，「我的」页 SHALL 显示精确提醒未开启的提示和跳转入口

#### Scenario: 授予精确闹钟后提示消失

- **WHEN** 用户从提示进入系统设置并授予了精确闹钟，然后回到 App
- **THEN** 提示 SHALL 消失，之后的调度 SHALL 按精确时间安排

#### Scenario: iOS 上没有精确提醒提示

- **WHEN** 在 iOS 上开启「任务提醒」并授予了通知权限，然后打开「我的」页和引导页
- **THEN** 页面上 SHALL NOT 出现「精确提醒未开启」的提示和跳转入口

## ADDED Requirements

### Requirement: 任务通知在 Android 和 iOS 上提供

任务通知和「任务提醒」入口 SHALL 在 Android 和 iOS 上都提供，两个平台的通知条件、开关、引导页授权卡片、权限状态提示、退出登录和注销时的清除 SHALL 一致。在 iOS 上，客户端 SHALL 只在用户打开「任务提醒」开关或点击引导页的「开启任务提醒」时申请通知权限，SHALL NOT 在 App 启动或其他时机弹出通知权限窗口。iOS 用户拒绝通知权限后系统不会再次弹窗，此时 SHALL 按「我的」页已有的规则给出说明并提供跳转系统设置的入口。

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

### Requirement: iOS 上 App 在前台时也显示任务通知

在 iOS 上，App 在前台时到点的任务通知 SHALL 同样弹出横幅并带提示音，与 Android 一致，点击后 SHALL 打开该任务的详情页。

#### Scenario: 前台时到点通知

- **WHEN** iOS 上 App 正在前台，一条任务开始时刻到了
- **THEN** 屏幕上方 SHALL 弹出该任务标题的横幅

### Requirement: iOS 上待发通知最多安排 64 条

iOS 系统最多保留 64 条待发的本地通知，超出时只保留最近设置的 64 条。因此在 iOS 上，每次调度 SHALL 最多为开始时刻最早的 64 条符合条件的任务安排通知；其余符合条件的任务 SHALL 在之后的调度里，等前面的通知已发出或任务被完成、取消、删除、改期后，再依次进入这 64 条。Android SHALL NOT 受这个上限影响。

#### Scenario: 7 天内任务超过 64 条

- **WHEN** iOS 上 7 天内有 70 条符合条件的任务，触发一次调度
- **THEN** SHALL 只为开始时刻最早的 64 条安排通知，后面的 6 条 SHALL NOT 安排

#### Scenario: 前面的通知发出后补上后面的任务

- **WHEN** 上述 70 条任务里最早的 3 条已经到点发出，用户随后打开 App 触发了调度
- **THEN** 待发通知 SHALL 为剩下 67 条里开始最早的 64 条

#### Scenario: Android 不受上限影响

- **WHEN** Android 上 7 天内有 70 条符合条件的任务，触发一次调度
- **THEN** SHALL 为全部 70 条安排通知

## REMOVED Requirements

### Requirement: 只在 Android 上提供任务通知

**Reason**: 目标改为 iPhone 和 Android 在主功能上一致，iOS 上提供任务通知。

**Migration**: 由「任务通知在 Android 和 iOS 上提供」取代；iOS 的差异（权限申请时机、前台显示、数量上限、没有渠道和精确闹钟）由上面几条要求规定。
