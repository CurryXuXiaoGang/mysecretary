## Why

当余额不足时，后端在 HTTP 握手阶段即返回 402，SSE 流根本未建立，导致前端 `sendMessage()` 直接抛出异常而非收到 `{type:'error'}` chunk，`errorCode` 始终未被设置，余额不足 Banner 永远不出现，用户发出消息后得不到任何反馈。

## What Changes

- `api_service.dart` 的 `sendMessage()` 捕获 `DioException`，当 `statusCode == 402` 时 yield `{type: 'error', code: 'INSUFFICIENT_CREDITS'}` 后正常退出，不再 rethrow

## Capabilities

### New Capabilities

### Modified Capabilities

- `chat/quota-check`: 余额不足时的错误传递方式由未捕获异常改为统一的 SSE error chunk，使前端 Banner 能正常触发

## Impact

- `frontend/lib/services/api_service.dart`（修改 `sendMessage()` 的异常处理）
