## 0. 前置：依赖与飞书接口核对

- [ ] 0.1 确认 `add-plugin-framework` 已经实现并合并（本变更直接在它的插件方接口、运行时、详情页、插件页上加东西）。验证：`git log --oneline main | grep 插件` 能看到框架的合并记录，`cd backend && npx vitest run src/plugins` 全部通过
- [ ] 0.2 在飞书开放平台核对 `design.md`「飞书接口事实与核实状态」表里的每一条：授权页地址和参数、换取与续期接口、两种凭证的有效期和续期凭证是否一次性、`offline_access` 是否需要、多维表格的四个接口和 `client_token`、需要的权限名、各类错误码，以及企业自建应用能否让企业外用户授权。需要用户在能访问飞书文档的网络下操作，或者贴出文档内容。验证：表里每一行的状态都改成"已核实"或写明更正后的内容；如果有更正，同步改 `design.md` 第 7 节，规格不受影响
- [ ] 0.3 用户在自己的飞书企业里建企业自建应用：开通 0.2 确认的权限，在安全设置里加回调地址 `https://mysecretary.curryxu.com/api/plugins/oauth/callback`（本地联调再加一个本地地址），发布版本并通过企业管理员审批。验证：用户提供 `app_id`，确认 `app_secret` 已经放进 `deploy/secrets.local.yaml`，不贴到聊天或代码里

## 1. 后端：表结构与钥匙加密

- [ ] 1.1 新增迁移 `backend/migrations/<日期>-plugin-connections.sql`：建 `plugin_connections`（主键 `(user_id, plugin_id)`，`status` 只能是 `connected` 或 `needs_reauth`）、`plugin_oauth_states`（主键 `state`）、`plugin_feishu_notes_targets`（主键 `user_id`）；补实体并注册。验证：`cd backend && npx vitest run src/plugins/plugin-connections.migration.spec.ts` 通过——列、主键、约束都对，连续执行两次不报错，文件小于 5 KB
- [ ] 1.2 钥匙加密：AES-256-GCM，密文带版本前缀，按版本解密，缺少主密钥时报"未配置"而不是让后端启动失败。验证：`npx vitest run src/plugins/token-crypto.spec.ts` 通过——加解密往返一致；同一明文两次加密密文不同；篡改密文、tag 或版本号时解密失败；旧版本密钥加密的内容在切换当前版本后仍能解密；没有主密钥时抛出可识别的错误

## 2. 后端：账号连接（通用）

- [ ] 2.1 插件方接口增加 `account` 连接器，登记表和 `GET /api/plugins`、`GET /api/plugins/:id` 返回 `needsAccount`、服务名和连接状态（未连接、已连接、需要重新连接），任何返回里都没有凭证。验证：`npx vitest run src/plugins/plugins.catalog.http.spec.ts` 新增用例通过；响应体序列化后不包含 `token` 字样的字段
- [ ] 2.2 `POST /api/plugins/:id/connection/start`：生成 32 字节随机 `state` 和 PKCE 参数，存入 `plugin_oauth_states`（10 分钟过期，记同意时间），顺手删掉过期超过一天的记录，返回授权地址；不需要连接账号的插件或对当前用户不可用时返回 404。验证：`npx vitest run src/plugins/plugin-connection.start.http.spec.ts` 通过——授权地址带 `state`、`code_challenge`、`redirect_uri`；同一用户连续发起两次得到两个不同的 `state`；`ai-news` 返回 404
- [ ] 2.3 `GET /api/plugins/oauth/callback`（`@Public()`，挂 `ThrottlerGuard`）：抢占 `state`（只能用一次、未过期），换取钥匙、加密保存、调用 `onConnected`，返回带自动跳转和"返回我的秘书"按钮的 HTML；拒绝授权、换取失败、首次准备失败、`state` 无效时分别给出固定原因，首次准备失败时不保留钥匙。验证：`npx vitest run src/plugins/plugin-connection.callback.http.spec.ts` 通过（连接器用假实现）——成功时有加密后的连接、跳转地址为 `mysecretary://plugins/<id>/connected`；第二次访问同一回调显示"链接已失效，请回到 App 重新连接"且没有第二次换取；过期的 `state` 被拒；用户拒绝时跳到 connect-failed 且没有连接；`onConnected` 抛错时没有连接；HTML 带 CSP 头，页面和跳转地址里都没有凭证
- [ ] 2.4 取访问凭证：离到期 5 分钟以上直接用；否则在行锁里再判断一次，再续期；续期失败标记 `needs_reauth` 并清空密文；未连接或需要重新连接时，运行时不调用插件方，直接返回"需要先连接"。验证：`npx vitest run src/plugins/plugin-connection.access.spec.ts` 通过（真实数据库）——两个并发请求只续期一次；续期失败后状态为 `needs_reauth`、密文为空；未连接时插件方的能力没有被调用、工具结果带 `error`
- [ ] 2.5 `DELETE /api/plugins/:id/connection`：删除钥匙，插件仍保持已安装，重复调用成功；卸载时一并删除连接和未完成的 `state`。验证：`npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts` 通过——断开后状态为未连接、安装记录还在、`plugin_feishu_notes_targets` 还在；卸载后连接、`state` 和表位置记录都不在
- [ ] 2.6 注销清理：`PERSONAL_TABLES` 加三张新表，`purge-entities.ts` 加实体。验证：`npx vitest run src/users/account-purge.service.spec.ts src/users/users.delete-account.http.spec.ts` 新增用例通过——注销后该用户的连接、`state` 和表位置记录都不存在，其他用户的不受影响

## 3. 后端：飞书笔记

- [ ] 3.1 飞书客户端 `feishu.client.ts`：授权地址、换取、续期、建多维表格和数据表、新增记录（带 `client_token`）、搜索记录；每次调用 10 秒超时；把错误归成四类：凭证失效、限流或暂时不可用、表不存在、其他；日志里不出现请求头和凭证。验证：`npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts` 通过（拦截 HTTP，按 0.2 核对过的请求和响应格式造样例）——每个接口的地址、方法、请求体正确，四类错误归类正确，记日志的内容里没有 `Bearer`
- [ ] 3.2 连接器：`onConnected` 建「我的秘书笔记」（五列），保存表位置；断开后重连复用已有的表位置，不新建。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts` 通过——首次连接建表的请求里有五列且列类型正确；已有表位置时不调用建表
- [ ] 3.3 插件方：登记表（文案与规格逐字一致，白名单判断，配置为空时对谁都不可用）；三项能力：记一条（没标题取内容前 20 字，来源"聊天"，卡片带"在飞书打开"）、搜笔记（标题或内容包含，最多 10 条）、看最近（缺省 7 天、最大 30 天，最多 20 条）；结果只带规格列出的字段，没有结果时如实返回。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts` 通过，所有卡片都能通过框架的说明书检查
- [ ] 3.4 插件页：搜索框、"写一条"输入框（提交按钮"记下"，来源"插件页"，提交后提示"已记到飞书"）、按日期分组的最近 30 条、搜索后只显示结果并有"清除搜索"、空状态文案、未连接和需要重新连接时只显示提示和动作为 `app:open_detail` 的"连接飞书"按钮。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts` 通过，文案与规格逐字一致
- [ ] 3.5 出错处理：写入时表不存在就新建再写，并说明"原来的笔记表找不到了，已经新建了一张"；列表和搜索时表不存在只提示；限流和超时提示"飞书暂时不可用，请稍后再试"，不重复写入；凭证失效走续期，续不上提示"飞书连接已失效，请重新连接"。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.errors.spec.ts` 通过，覆盖每一种情况，并断言超时时新增记录只被调用一次
- [ ] 3.6 配置：`feishu`（`app_id`、`app_secret`、`base_url` 缺省 `https://open.feishu.cn`）、`plugins.oauth_redirect_url`、`plugins.token_keys`、`plugins.token_key_current`、`feishu_notes.allowed_user_ids` 写进 `backend/config.example.yaml`（只放占位值），在插件模块里注册飞书笔记。验证：`npx vitest run src/plugins/plugins.module.spec.ts` 新增用例通过——缺少飞书配置或主密钥时后端照常启动、飞书笔记对所有人不可用；`git diff backend/config.example.yaml` 里没有真实密钥
- [ ] 3.7 后端整体通过。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功

## 4. 前端

- [ ] 4.1 新增 `app_links`；`ios/Runner/Info.plist` 加 `CFBundleURLTypes`（scheme `mysecretary`）；`AndroidManifest.xml` 的 `MainActivity` 加 `VIEW`、`BROWSABLE`、`DEFAULT` 的 intent-filter（`scheme="mysecretary" host="plugins"`）。验证：`flutter pub get` 成功；`grep -n "mysecretary" ios/Runner/Info.plist android/app/src/main/AndroidManifest.xml` 各有结果；`flutter build apk --debug` 成功
- [ ] 4.2 跳回链接处理：冷启动和运行中都能接住 connected 和 connect-failed，已登录时刷新插件状态、打开插件页并提示"已连接飞书"，失败时提示原因，未登录时交给现有的登录重定向。验证：`flutter test test/plugin_deep_link_test.dart` 通过（注入假的链接流），覆盖四种情况
- [ ] 4.3 详情页：需要连接账号的插件未安装或未连接时显示"同意并连接<服务名>"，点击后按顺序先安装（如需要）、再发起授权、再用系统浏览器打开授权地址；任一步失败都提示原因，并保持原状态。验证：`flutter test test/plugin_connect_flow_test.dart` 通过——请求顺序正确、用的是 `externalApplication`、失败时按钮不变
- [ ] 4.4 连接状态显示：抽屉、列表、详情页显示未连接、已连接、需要重新连接，"需要重新连接"用 `context.colors.danger`。验证：`flutter test test/plugin_connection_status_test.dart` 通过
- [ ] 4.5 "我的"页"插件"分区加"已连接的账号"（`/settings/plugins/connections`）：列出插件名、服务名和状态，断开前确认（文案与规格一致），取消不发请求。验证：`flutter test test/settings_plugin_connections_test.dart` 通过
- [ ] 4.6 前端整体通过。验证：`cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test` 全部成功

## 5. 文档、校验与上线

- [ ] 5.1 同步文档：`docs/architecture.md`（账号连接、新的公开回调接口）、`docs/database.md`（三张新表）、`docs/configuration.md`（新配置项）、`deploy/README.md`（飞书应用的建法、主密钥的生成和保管、回调地址、迁移文件）、`frontend/SETUP.md`（URL scheme 和真机测试跳回的方法）。验证：`grep -n "plugin_connections" docs/database.md`、`grep -n "oauth/callback" deploy/README.md`、`grep -n "mysecretary://" frontend/SETUP.md` 都有结果
- [ ] 5.2 变更文档校验。验证：`openspec validate add-feishu-notes-plugin --strict` 通过
- [ ] 5.3 上线：先把 `feishu`、`plugins.*`、`feishu_notes.allowed_user_ids` 写进 Secrets Manager 并重启，再合并后端（迁移自动执行），最后发客户端。推送、开 PR 之前征得用户同意。验证：线上 `GET /api/plugins` 只在开发者本人的账号下出现「飞书笔记」
- [ ] 5.4 真机验证（需要用户配合）：同意并连接、飞书授权、跳回 App、聊天里"记一下……"、在飞书里看到这一行、搜到它、插件页写一条、断开、重新连接后仍写入原来的表、在飞书里删掉表后再记一条会自动新建。验证：用户逐条确认
- [ ] 5.5 归档：必须在 `add-plugin-framework` 归档之后再归档本变更（两者都修改了 `user/profile-settings` 的「账户注销」，本变更的版本以框架的版本为基础）。验证：`ls openspec/changes/archive | grep add-plugin-framework` 有结果之后才执行归档
