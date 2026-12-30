# 第一阶段（最小连通版）

## 0. 前置：依赖与飞书接口核对

- [x] 0.1 依赖确认：`add-plugin-framework` 已经实现并合并（已在 PR #58 合入 main）。验证：`git log --oneline main | grep 插件骨架` 能看到框架合并记录，`cd backend && npx vitest run src/plugins` 全部通过
- [x] 0.2 飞书接口核对：从 larksuite 官方 SDK 源码（lark-openapi-mcp、node-sdk、oapi-sdk-go、oapi-sdk-python）核实 `design.md`「飞书接口事实与核实状态」表里的接口细节。已核实：授权 URL（`open.feishu.cn`，非 `accounts.feishu.cn`）、`client_id` 参数名、v2 token 端点平铺响应（无 `data` 外层）、字段类型整数常量、写入字段格式、读回文本字段格式、错误响应两种格式、续期凭证轮换行为。**仍需控制台核对**：`offline_access` 是否必须、Bitable 具体权限名（`bitable:app` 等）、凭证失效码 99991668/99991677/99991679、续期失败码 20064/20037/20026、表不存在码 1254003 等。验证：`design.md` §8 中所有已核实行都有来源链接，未核实行有宽松规则说明
- [x] 0.3 用户在自己的飞书企业里建企业自建应用：开通 0.2 确认的权限（Bitable 相关 + `offline_access`），在安全设置里打开「刷新 user_access_token」开关并加回调地址 `https://mysecretary.curryxu.com/api/plugins/oauth/callback`（本地联调另加一个本地地址），发布版本并通过企业管理员审批。验证：用户提供 `app_id`，确认 `app_secret` 已经放进 `deploy/secrets.local.yaml`，不贴到聊天或代码里

## 1. 后端：表结构与钥匙加密

- [x] 1.1 迁移三张表：新增迁移 `backend/migrations/<日期>-plugin-connections.sql`，建 `plugin_connections`（主键 `(user_id, plugin_id)`，`status` 只能是 `connected` 或 `needs_reauth`）、`plugin_oauth_states`（主键 `state`）、`plugin_feishu_notes_targets`（主键 `user_id`）；补实体并注册。验证：`cd backend && npx vitest run src/plugins/plugin-connections.migration.spec.ts` 通过——列、主键、约束都对，连续执行两次不报错，文件小于 5 KB
- [x] 1.2 钥匙加密：AES-256-GCM，密文带版本前缀，按版本解密，缺少主密钥时报"未配置"而不是让后端启动失败。验证：`npx vitest run src/plugins/token-crypto.spec.ts` 通过——加解密往返一致；同一明文两次加密密文不同；篡改密文、tag 或版本号时解密失败；旧版本密钥加密的内容在切换当前版本后仍能解密；没有主密钥时抛出可识别的错误

## 2. 后端：账号连接（通用）

- [x] 2.1 连接器接口与目录返回连接状态：插件方接口增加 `account: PluginAccount`（`serviceName: Localized` + `connector: AccountConnector`），`PluginUserContext.account` 增加 `{ status: ConnectionStatus; access: AccessHandle }`；`GET /api/plugins`、`GET /api/plugins/:id` 每项增加 `serviceName`（按请求语言）和 `connection`（`ConnectionStatus | null`），任何返回里都没有凭证。验证：`npx vitest run src/plugins/plugins.catalog.http.spec.ts` 新增用例通过；响应体序列化后不包含 `token` 字样的字段
- [x] 2.2 发起授权：`POST /api/plugins/:id/connection/start` 生成 32 字节随机 `state` 和 PKCE 参数，存入 `plugin_oauth_states`（10 分钟过期，记同意时间），顺手删掉过期超过一天的记录，返回授权地址；不需要连接账号的插件或对当前用户不可用时返回 404。验证：`npx vitest run src/plugins/plugin-connection.start.http.spec.ts` 通过——授权地址带 `state`、`code_challenge`、`redirect_uri`；同一用户连续发起两次得到两个不同的 `state`；`ai-news` 返回 404
- [x] 2.3 授权回调：`GET /api/plugins/oauth/callback`（`@Public()`，挂 `ThrottlerGuard` 按 IP 限频），抢占 `state`（只能用一次、未过期），换取钥匙、加密保存、调用 `onConnected`，返回 HTML（`Content-Type: text/html; charset=utf-8`，`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`，`Cache-Control: no-store`）——页面只有文字和 `mysecretary://` 链接按钮，无凭证，无 meta-refresh；拒绝授权、换取失败、首次准备失败、`state` 无效时分别给出固定原因，首次准备失败时不保留钥匙。验证：`npx vitest run src/plugins/plugin-connection.callback.http.spec.ts` 通过（连接器用假实现）——成功时有加密后的连接；第二次访问同一回调显示"链接已失效"且没有第二次换取；过期的 `state` 被拒；用户拒绝时没有连接；`onConnected` 抛错时没有连接；HTML 带 CSP 头，页面和链接按钮里都没有凭证
- [x] 2.4 取访问凭证与续期、运行时拦截：离到期 5 分钟以上直接用；否则在行锁里再判断一次再续期；续期失败标记 `needs_reauth` 并清空密文；未连接或需要重新连接时，运行时不调用插件方，直接返回带 `error` 的工具结果，文字按 `plugin.needsConnection` 键按对话语言取值。验证：`npx vitest run src/plugins/plugin-connection.access.spec.ts` 通过（真实数据库）——两个并发请求只续期一次；续期失败后状态为 `needs_reauth`、密文为空；未连接时插件方的能力没有被调用、工具结果带 `error`
- [x] 2.5 断开与卸载清理：`DELETE /api/plugins/:id/connection` 删除钥匙，插件保持已安装，重复调用成功；卸载时在同一事务里额外删 `plugin_connections` 和该用户该插件的 `plugin_oauth_states`（插件方 `onUninstall` 负责自己的表，飞书笔记删 `plugin_feishu_notes_targets`）。验证：`npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts` 通过——断开后状态为未连接、安装记录还在、`plugin_feishu_notes_targets` 还在；卸载后连接、`state` 和表位置记录都不在
- [x] 2.6 注销清理：`PERSONAL_TABLES` 加三张新表，`purge-entities.ts` 加实体。验证：`npx vitest run src/users/account-purge.service.spec.ts src/users/users.delete-account.http.spec.ts` 新增用例通过——注销后该用户的连接、`state` 和表位置记录都不存在，其他用户的不受影响

## 3. 后端：飞书笔记

- [x] 3.1 飞书客户端 `feishu.client.ts`：授权地址（`open.feishu.cn/open-apis/authen/v1/authorize`，参数 `client_id`）、换取（v2 token 端点，平铺响应）、续期（同端点）、建多维表格、建数据表、新增记录（带 `client_token`）、搜索记录；每次调用 10 秒超时；把错误归成四类：凭证失效、限流或暂时不可用、表不存在、其他；日志里不出现请求头和凭证。验证：`npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts` 通过（拦截 HTTP，按已核实的请求/响应格式造样例）——每个接口的地址、方法、请求体正确，四类错误归类正确，记日志的内容里没有 `Bearer`
- [x] 3.2 连接器建表：`onConnected` 建「我的秘书笔记」（五列：标题/内容/标签/记录时间/来源，均用中文），保存表位置；断开后重连复用已有的表位置，不新建。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts` 通过——首次连接建表的请求里有五列且列类型正确；已有表位置时不调用建表
- [x] 3.3 插件方登记表与三项能力：登记表（文案与规格逐字一致，中英文都要，白名单判断，配置为空时对谁都不可用）；三项能力：`add_note`（`changesData: true`，没标题取内容前 20 字，来源"聊天"，卡片带"在飞书打开"）、`search_notes`（`changesData: false`，标题或内容包含，最多 10 条）、`recent_notes`（`changesData: false`，缺省 7 天、最大 30 天，倒序取后代码里截断，最多 20 条）。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts` 通过，所有卡片都能通过框架的说明书检查
- [x] 3.4 插件页（第一阶段不含搜索框）："写一条"输入框（提交按钮"记下"，来源"插件页"，提交后提示"已记到飞书"）；按日期分组的最近 30 条（倒序取后代码里截断）；空状态文案；未连接和需要重新连接时只显示提示和动作为 `app:open_detail` 的"连接飞书"按钮。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts` 通过，文案与规格逐字一致
- [x] 3.5 出错处理：写入时表不存在就新建再写，并说明"原来的笔记表找不到了，已经新建了一张"；列表和搜索时表不存在只提示；限流和超时提示"飞书暂时不可用，请稍后再试"，不重复写入；凭证失效走续期，续不上提示"飞书连接已失效，请重新连接"。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.errors.spec.ts` 通过，覆盖每一种情况，并断言超时时新增记录只被调用一次
- [x] 3.6 配置与注册：`feishu`（`app_id`、`app_secret`、`base_url` 缺省 `https://open.feishu.cn`）、`plugins.oauth_redirect_url`、`plugins.token_keys`、`plugins.token_key_current`、`feishu_notes.allowed_user_ids` 写进 `backend/config.example.yaml`（只放占位值），在插件模块里注册飞书笔记。验证：`npx vitest run src/plugins/plugins.module.spec.ts` 新增用例通过——缺少飞书配置或主密钥时后端照常启动、飞书笔记对所有人不可用；`git diff backend/config.example.yaml` 里没有真实密钥
- [x] 3.7 后端整体通过。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功
- [x] 3.9 记笔记和建任务的分界（上线后补）：`add_note` 的中英文说明写明四条——要去做的事建任务，说了"记一下"也一样，"记一下"类说法没说时间先问什么时候做；要记住的信息记笔记；明确说"记到飞书""记到笔记里"就记笔记，有时间也一样；分不清就问放笔记还是日历。直接让排日程（"这周健身三次"）照旧自己排。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts` 通过——原来逐字断言「记一条笔记」/「Save a note」的用例改成按关键短语断言，中英文说明都含这四条、都不超过 200 字（按 `String.length`，和框架登记检查一致）；上线后用户在手机上逐句确认："记一下：王老师推荐的书是《置身事内》"进笔记；"记一下：明天下午三点给王老师回电话"进日历；"记到飞书：下周三和客户A过合同"进笔记；"记一下买牛奶"先问时间、答了再进日历；"这周健身三次"直接排好。（2026-12-22 实测：回电话、买牛奶、健身三次、记书名都对；"记到飞书"两句没调用就说记好了，由 3.10 处理；3.10、3.11 上线后复测通过）
- [x] 3.10 没调用就说记好了要拦住：`backend/src/chat/claim-guard.ts` 的"声称办好"说法加上"记到/存进……了""存上了""保存好了""已保存"和英文 "saved to …"，否定说法不算；纠正提示（中英文）加一句"要记笔记就调用对应插件的能力"。验证：`npx vitest run src/chat/claim-guard.notes.spec.ts` 通过——截图里的两句原话（"记到飞书了：下周三（12月30日）和客户过合同。""我查一下。这次确实没存上，我再记一遍：这次存上了，飞书里能看到「下周五和老婆出去吃饭」。"）在没调用工具时判为声称办好；"确实没存上""还没记到飞书"不算；原有用例全部仍通过；上线后用户再说一次"记到飞书：下周五和老婆出去吃饭"，第一次就进笔记、回复下方有这条笔记的卡片
- [x] 3.11 聊天里的笔记列表最多 3 条："搜笔记"和"看最近的笔记"的聊天卡片只列最新 3 条，多的在末尾写"还有 N 条，点「打开插件」看全部"（新键 `plugin.feishuNotes.moreInPlugin`，中英文），交给模型的结果不截。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts` 新增用例通过——12 条时卡片 3 条加"还有 9 条"、结果 12 条；3 条及以下没有这句；上线后用户问"我最近记了什么"，卡片不超过 3 条

## 4. 前端

- [x] 4.3 详情页连接与断开：需要连接账号的插件未安装或未连接时显示"同意并连接<服务名>"，点击后按顺序先安装（如需要）、再发起授权、再用系统浏览器打开授权地址；已连接时显示"断开连接"按钮（确认后调用断开接口，确认文案含"断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。"）；任一步失败都提示原因，并保持原状态。验证：`flutter test test/plugin_connect_flow_test.dart` 通过——请求顺序正确、用的是 `externalApplication`、失败时按钮不变
- [x] 4.4 连接状态显示：抽屉、列表、详情页显示未连接、已连接、需要重新连接，"需要重新连接"用 `context.colors.danger`。验证：`flutter test test/plugin_connection_status_test.dart` 通过
- [x] 4.7 回到前台刷新插件目录：在现有的根组件生命周期监听（找已有的 `WidgetsBindingObserver`，没有就在 `MySecretaryApp` 加）里，`AppLifecycleState.resumed` 且已登录时调用 `pluginsProvider.notifier.load()`；这样授权后手动切回 App，连接状态自动更新，无需 URL scheme。验证：`flutter test test/plugins_lifecycle_test.dart` 通过——模拟 resumed 事件后 `pluginsProvider` 的 `load()` 被调用；未登录时不调用；写法与已有的 WidgetsBindingObserver 保持一致
- [x] 4.6 前端整体通过。验证：`cd frontend && dart analyze --no-fatal-warnings && flutter test` 全部成功

## 5. 文档、校验与上线

- [x] 5.1 同步文档：`docs/architecture.md`（账号连接、新的公开回调接口）、`docs/database.md`（三张新表）、`docs/configuration.md`（新配置项）、`deploy/README.md`（飞书应用的建法、主密钥的生成和保管、回调地址、迁移文件）。验证：`grep -n "plugin_connections" docs/database.md`、`grep -n "oauth/callback" deploy/README.md`、`grep -n "token_keys" docs/configuration.md` 都有结果
- [x] 5.2 变更文档校验。验证：`openspec validate add-feishu-notes-plugin --strict` 通过
- [x] 5.3 第一阶段上线：写线上配置（`feishu`、`plugins.*`、`feishu_notes.allowed_user_ids` 只含开发者自己的用户 ID）到 Secrets Manager 并重启；合并后端（迁移自动执行）；发客户端。推送、开 PR 之前征得用户同意。验证：线上 `GET /api/plugins` 只在开发者本人账号下出现「飞书笔记」；用户手机走完"同意并连接→浏览器授权→手动切回 App→插件状态已连接→聊天记一条→飞书里看到这一行"全流程

---

# 第二阶段

## 3. 后端：飞书笔记（第二阶段补充）

- [ ] 3.8 插件页搜索框：在已连接时插件页顶部加搜索框；提交关键词后页面只显示搜索结果，并显示"清除搜索"按钮；清除后恢复最近笔记视图。验证：`npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts` 新增用例通过；`flutter test test/feishu_notes_page_search_test.dart` 通过（归档时没有做：2026-12-30 按实际上线的第一阶段归档，规格里对应的内容已去掉。要做时另开变更。）

## 4. 前端（第二阶段补充）

- [ ] 4.1 URL scheme 与 app_links：新增 `app_links`；`ios/Runner/Info.plist` 加 `CFBundleURLTypes`（scheme `mysecretary`）；`AndroidManifest.xml` 的 `MainActivity` 加 `VIEW`、`BROWSABLE`、`DEFAULT` 的 intent-filter（`scheme="mysecretary" host="plugins"`）。验证：`flutter pub get` 成功；`grep -n "mysecretary" ios/Runner/Info.plist android/app/src/main/AndroidManifest.xml` 各有结果；`flutter build apk --debug` 成功（归档时没有做：2026-12-30 按实际上线的第一阶段归档，规格里对应的内容已去掉。要做时另开变更。）
- [ ] 4.2 跳回链接处理：冷启动和运行中都能接住 connected 和 connect-failed，已登录时刷新插件状态、打开插件页并提示"已连接<服务名>"，失败时提示原因，未登录时交给现有的登录重定向。验证：`flutter test test/plugin_deep_link_test.dart` 通过（注入假的链接流），覆盖四种情况（归档时没有做：2026-12-30 按实际上线的第一阶段归档，规格里对应的内容已去掉。要做时另开变更。）
- [ ] 4.5 "已连接的账号"页：`/settings/plugins/connections` 列出每个连接的插件名、服务名和状态，可以断开；断开前弹出确认（文案与规格一致），取消不发请求。验证：`flutter test test/settings_plugin_connections_test.dart` 通过（归档时没有做：2026-12-30 按实际上线的第一阶段归档，规格里对应的内容已去掉。要做时另开变更。）

## 5. 文档、校验与归档（第二阶段）

- [x] 5.4 隐私政策披露飞书并升协议版本：在隐私政策（中英文）里补上飞书笔记的数据处理说明；用户协议标注飞书笔记为可选插件；`LEGAL_CURRENT_VERSION` 升版本号。验证：`cd backend && npx vitest run src/legal` 通过——版本号已更新，隐私政策含飞书笔记说明，英文版没有汉字（协议 2026-12-26 起归 curryxu 仓库，那边的隐私政策和用户协议已写明飞书笔记：保存哪些凭证、保存多久、只读写为用户建的那张表。）
- [ ] 5.5 真机全流程验证（需要用户配合）：同意并连接、飞书授权、URL scheme 自动跳回 App、聊天记一条、在飞书看到、搜到它、插件页搜索框、在飞书里删掉表后再记一条会自动新建、断开、重新连接仍写入原来的表。验证：用户逐条确认，`frontend/SETUP.md` 写明 URL scheme 名字和真机测试跳回的方法（归档时未完成：第一阶段的几步主人 2026-12-22 在手机上走过；自动跳回 App 和插件页搜索没有做，不用验。）
- [x] 5.6 归档：归档顺序为 `add-profile-names` → `add-plugin-framework` → 本变更（三者都修改了 `user/profile-settings` 的「账户注销」，本变更版本依次以前两者为基础）。验证：`ls openspec/changes/archive | grep add-profile-names` 和 `ls openspec/changes/archive | grep add-plugin-framework` 都有结果之后才执行归档；归档后运行 `openspec validate` 确认主规格一致（2026-12-30：「账户注销」那份增量没有并入，原因同 `add-plugin-framework` 的 7.6；现在的要求里已含第三方账号连接。）
