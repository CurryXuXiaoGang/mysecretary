## Why

当前系统按「聊天次数」计费，长对话（复杂任务拆解）与短对话（简单问答）扣同等次数，用户感知不公平，深度用户 ARPU 偏低。改为按 AI output token 计费，多用多花、少用少花，同时通过新用户赠点降低首次付费门槛。

## What Changes

- **BREAKING**：移除每日免费次数配额（Redis daily_free）和次数包（purchase_orders creditCount 扣减）
- 新增点数余额账户（user_credits 表，毫点精度存储）
- 新增点数流水记录（credit_transactions 表）
- AI 回复完成后按 ⌈output_tokens / 4500⌉ 原子扣点
- 新用户注册自动赠 50 点（幂等）
- 充值页支持固定套餐（4 档）+ 自定义金额（¥1–¥200，1元=100点）
- 余额不足时在聊天页展示 Banner，引导跳转充值页
- `GET /billing/quota` 响应格式由 `{freeRemaining, purchasedTotal}` 改为 `{balance, estimatedReplies}`
- 新增 `POST /billing/topup` 自定义充值接口

## Capabilities

### New Capabilities

- `billing/credit-account`: 点数余额账户管理——充值、扣点、赠点、余额查询
- `billing/topup`: 充值流程——固定套餐与自定义金额购买

### Modified Capabilities

- `chat/quota-check`: 配额检查行为从「次数扣减」改为「余额预检 + 事后扣点」

## Impact

- **后端**：`quota.service.ts`（重写）、`chat.service.ts`（preCheck + consumeAfterReply）、`llm.service.ts`（提取 output token）、`billing.service.ts`（新增 topup）、`auth.service.ts`（新用户赠点）
- **数据库**：新增 `user_credits`、`credit_transactions` 两张表
- **前端**：`billing_page.dart`（全页重建）、`api_service.dart`（新接口）、`chat_page.dart`（余额不足 Banner）、`settings_page.dart`（余额展示）
- **API 兼容性破坏**：`GET /billing/quota` 响应字段变更，前端同步升级
