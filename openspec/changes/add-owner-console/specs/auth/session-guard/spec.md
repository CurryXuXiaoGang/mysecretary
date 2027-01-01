## MODIFIED Requirements

### Requirement: 秘书的公开路由
以下端点 SHALL 无需用户令牌：`POST /billing/alipay/notify`、`GET /plugins/oauth/callback`、`POST /internal/account-events`（另认登录服务签名的事件令牌，见 `auth/account-events`）、`POST /client-errors`（见 `ops/client-crash-reporting`）、`GET /internal/owner/todo`（另认登录服务签名的后台取数令牌，见 `ops/owner-console`）、`GET /health`。`/api/auth/*` 和 `/api/legal/*` SHALL 不再存在。

#### Scenario: 支付宝通知
- **WHEN** 支付宝发来不带用户令牌的通知
- **THEN** 系统 SHALL 正常处理

#### Scenario: 旧的登录和协议接口
- **WHEN** 客户端调用 `POST /api/auth/login` 或 `GET /api/legal/terms`
- **THEN** 系统 SHALL 返回 404

#### Scenario: 未登录上报错误
- **WHEN** 客户端不带令牌发 `POST /api/client-errors`，内容格式正确
- **THEN** 系统 SHALL 接受，SHALL NOT 返回 401
