## Why

隐私政策写着：注销账号时，设备上没发出的使用记录，以及为使用统计保存的用户编号和权限结果都会删掉。现在只有注销时正在用的那台设备会删；别的设备发现登录失效后只清登录态。要赶在隐私政策 V3.4 发布（最早 2026-12-30）之前上线。

## What Changes

- App 和网页版在续期被登录服务以 401 拒绝时，清掉本机使用统计数据（全部账号没发出的记录、网页版记的用户编号、App 记的权限结果），不区分原因。
- 行为变化：普通过期、改密等导致的登录失效，没发出的记录也不再保留到下次登录。
- 不做什么：不改登录服务，不区分「已注销」和「过期」；不改事件清单和上报字段；退出和注销的行为不变；断网、超时、5xx 不清。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ops/usage-analytics`：增加「续期被拒后清掉本机使用统计数据」。这项能力还在未归档的 `add-usage-analytics` 里，所以本变更用 ADDED。

## Impact

- `frontend/lib/providers/auth_provider.dart`、`web/src/App.tsx` 及两端测试。
- `openspec/changes/add-usage-analytics/design.md` D5 的一句话。
- 不改 openspec/prd.md、design.md、arch.md。
