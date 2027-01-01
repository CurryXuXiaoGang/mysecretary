## 现状

Flutter 在两个平台上界面线程和平台线程是同一个。`MainActivity.doSyncEvents` 和 `AppDelegate.doSyncEvents` 在这条线程上读、删、逐条写，写完之前界面动不了。

## 决定

1. **后台单线程队列**（安卓 `newSingleThreadExecutor`，iOS 串行 `DispatchQueue`），结果回界面线程。串行本身就保证两次同步不交错。放弃在 Dart 侧排队：权限弹框挂着的调用会把后面的全堵住。
2. **和系统日历实际内容比对**，不存摘要。注销、换账号、日历被删、用户改过，都自然落到“不一样就重写”。放弃存摘要：要管删除时机，还发现不了日历被删。代价是每次多读一次，在后台。平台若改写了某个字段，结果只是照旧重写，不会漏。
3. **安卓分批 `applyBatch`**，每批 100 个操作：日历存储一批超过 500 个没让步点会拒绝，一次跨进程传输也有大小上限。某批失败返回 -1，下次比对不一致自然补齐。安卓读旧事件要排除已标记删除的行。
4. **iOS 写事件时写明时区**，比对时一起看。
5. **日历页 `init` 改成先取当天和圆点，再同步。**
6. 提醒不动（见 proposal）。

## 流程

```mermaid
flowchart TD
  page[日历页 取当天和圆点] --> sync[同步]
  sync --> perm{有权限}
  perm --> q[后台串行队列]
  q --> read[读带标记的旧事件]
  read --> same{一致}
  same -->|是| done[什么都不做]
  same -->|否| write[删旧写新 批量]
  write --> back[回界面线程返回条数]
  done --> back
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class page,write,back chg
  class q,read,same add
  class perm,sync,done same
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 日历页取数 | 先内容后同步 | 1.1 |
| 后台队列、比对、批量 | 两个原生文件 | 2.1 2.2 |

界面没有改动，无线框。
