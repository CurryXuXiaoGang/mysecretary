## 0. 对齐

- [x] 0.1 主人审 `alignment.md`，定下共享资源最终归属（A14）；验证：主人确认，改动同步到规格和设计，`openspec validate split-login-service --strict` 通过
- [ ] 0.2 归档 `add-plugin-framework`、`add-feishu-notes-plugin` 后，按主规格更新「账户注销」增量；验证：同上校验通过，插件数据的清除没有丢，`legal/consent` 的移除清单包含插件新增的「披露插件存的数据」；`add-feishu-notes-plugin` 的任务 5.4 改由登录模块做（归档它时在那里注明，不再在秘书仓库实现）

## 1. 先修初始化风险（单独 PR，可立即做）

- [x] 1.1 `deploy/docker/db-init.js` 改为库名是 `mysecretary` 且没有任何表才建；验证：新增单测覆盖空库、有表无 `users`、库名不对三种情况

## 2. 数据库和基础设施

2.1 到 2.3 单独一个 PR，先于主体改动合并（登录服务要先有库）。2.1 的代码已写完，变更集要在线上核对后才算完成。

- [x] 2.1 `deploy/cfn/base.yaml` 增加 `mysecretary/app-db`、`curryxu/db`、`blog/db` 三个密钥，输出登录服务和博客要当参数用的值（监听器、数据库安全组等，不做 `Export` 依赖）；验证：变更集里数据库实例没有替换或重启（2026-12-25 已部署）
- [x] 2.2 写建库脚本，分两步（D7），第一步不碰秘书库；验证：本地 PostgreSQL 用只有 `CREATEDB`、`CREATEROLE` 的账号把两步各跑两遍成功，第一步后两个新库的所有者分别是 `curryxu_app`、`blog_app`、两者能在自己库的 `public` 建表、秘书表属主不变，第二步后 `mysecretary_app` 能 `ALTER TABLE`、连不了 `curryxu`，原账号仍能读写秘书表
- [x] 2.3 写搬账号脚本（D9）；写登录库用 `curryxu_app`，临时读密钥权限只给这个一次性任务；验证：本地两库跑一遍行数一致、列值相同；最大编号不小于 10001、缺密码摘要、同邮箱三种情况和重复执行都报错且不写入任何行
- [x] 2.4 迁移：加 `onboarded_at` 并回填老账号、停用旧测试账户（数据由补扫清掉）；验证：迁移测试跑两遍通过

## 3. 后端

- [x] 3.1 令牌校验器（JWKS、RS256、`iss`/`aud`）替换 HS256，守卫和语音握手共用；取不到公钥返回 503；时间误差容忍 30 秒，令牌可以没有 `nickname`；配置加 `app.public_url`（必填）和 `auth.login_url`（默认线上），签发方和公钥地址由后者得出；验证：单测覆盖 `auth/session-guard` 的令牌场景（含 503、事件令牌被普通接口拒绝），用本地生成的密钥对
- [x] 3.2 Cookie 取令牌、来源校验、去掉 CORS、CSP 加登录域名、HSTS；验证：HTTP 测试覆盖来源校验和无跨域响应头
- [x] 3.3 资料按需创建并赠点、`needsOnboarding`；验证：并发首次请求只建一份、只赠一次
- [x] 3.4 `POST /api/internal/account-events`（认事件令牌），删 `DELETE /users/me`；验证：HTTP 测试覆盖 `auth/account-events` 全部场景
- [x] 3.5 删 `auth/`、`email/`、限流和验证码清理，实体去掉身份字段和编号自增；验证：`npm test` 和 `tsc --noEmit -p tsconfig.build.json` 通过，`/api/auth/login` 返回 404
- [x] 3.6 测试账户改用 `X-Test-Account` 头、编号固定为 0；验证：测试覆盖 `auth/test-account` 场景
- [x] 3.7 确认登录模块已从 `main` 读完四份协议 HTML 和 `legal/consent` 规格后，删 `legal/` 模块、`recordTermsConsent` 和实体里的两个同意字段；验证：`/api/legal/terms` 返回 404，`npm test` 通过（2026-12-26 随 PR 122 完成）

## 4. 网页

- [x] 4.1 `web/src/api.ts` 改用 Cookie、向登录服务续期和退出、测试账户头、多标签页同步；调登录服务单独封装（带凭证、只带 `Content-Type` 和 `Accept-Language`、2xx 即成功、续期不读响应里的令牌）；清掉 `localStorage` 里的旧令牌；登录服务地址取构建变量 `VITE_LOGIN_URL`；验证：vitest 覆盖续期成功、续期后仍 401 显示错误不跳转、被拒跳转带 `next`、断网和 503 不退出
- [x] 4.2 删账号页面、协议页、确认页和路由，协议链接指向 curryxu.com，引导页按 `needsOnboarding`，注销调登录服务的 `account/delete`（直接跨域带凭证调，401 时跳登录）；验证：对照 design.md「界面」的编号 1、2、3，现有网页测试通过

## 5. App

- [x] 5.1 `app_config.dart` 加登录服务地址，登录、注册、重置、续期、退出、注销改发过去（带 `X-Client: app`），续期后两个令牌都存，登录后取资料；协议页、版本检查和同意改走登录服务，注册带 `termsVersion`；任何 2xx 算成功，退出请求失败也清本机令牌；限流 429 和发信上限 503 照常显示返回的提示，发码按钮按 `retryAfterSeconds` 倒计时；验证：测试覆盖 `auth/app-sign-in` 场景，页面外观无变化
- [x] 5.2 启动时清掉旧令牌，测试账户改用记号和请求头（含语音握手）；验证：`flutter test` 通过

## 6. 部署脚本和文档

- [x] 6.1 `app.yaml`、`entrypoint.js` 换成秘书应用账号、注入秘书和登录服务两个地址，去掉 `JWT_SECRET`、SES 权限和博客通道配置；删 `list-users`；验证：`deploy/tests` 和 `entrypoint.test.js` 通过
- [x] 6.2 更新 `openspec/prd.md`、`openspec/arch.md`、`openspec/config.yaml`、`docs/`、`deploy/README.md`、各 `SETUP.md`；验证：文档里不再描述秘书发令牌或收密码
- [ ] 6.3 本机联调：按 A24 的地址配 `config.example.yaml`、`web/` 的构建变量和 App 的 `--dart-define`，写进各 `SETUP.md`（注明要先启动主页，本机登录服务地址是 `http://localhost:5174`）；验证：和本机登录服务一起跑，网页能登录、续期、收到注销通知

## 7. 切换

线上建库的两步（7.1、7.3）执行前都要先问主人。

- [x] 7.1 问过主人后执行 2.1 和建库第一步；验证：秘书健康检查照常、表属主未变（2026-12-25 完成）
- [x] 7.2 登录服务和主页单独上线；核对他们起草的协议里秘书部分（对照 `legal/consent` 规格、`add-plugin-framework` 的插件数据披露，以及飞书笔记和自建插件的数据），再交主人审；验证：公钥地址返回 JWKS，协议已上线，主人没有提前用自己的邮箱注册（2026-12-26 完成，协议版本 2026-12-26）
- [x] 7.3 切换窗口：先确认登录服务和博客的切换都已上线并检查过（博客不再调秘书任何接口）；问过主人后执行建库第二步；确认秘书最大编号小于 10001；搬账号；合并秘书的切换 PR；先拉线上配置真值，删掉 `auth.trusted_client_ip_keys` 后上传；装新 App；验证：主人用原密码在 App、网页登录，在 curryxu.com 登录状态正常，被要求重新同意一次协议，数据都在，点数不变（2026-12-26 完成：step2、move-users、迁移、release.sh、合并 PR 122、删线上访客 IP 密钥、装新 App；旧验证码表同日清空）
- [x] 7.4 用一个临时账号注销；验证：秘书收到通知，数据清除（2026-12-26 临时账号编号 10002：聊天和任务清零，点数流水保留，编号 3 不变）
- [ ] 7.5 观察稳定后单独 PR：删身份和同意字段、验证码表、`legal_documents`、编号默认值；撤销 `app` 对 `mysecretary_app` 的成员授权，收回搬账号任务读 `curryxu/db` 的权限，删 `mysecretary/jwt` 密钥；验证：迁移后线上登录和聊天正常
- [ ] 7.6 和 curryxu 仓库商定并执行共享资源（ALB、集群、数据库）的移交，单独的变更，线上每一步先问主人；验证：资源没有重建，三站照常
- [x] 7.7 归档时删掉已清空的 `auth/`、`legal/consent` 规格目录，手改 `auth/session-guard` 的 Purpose；验证：`openspec validate --all --strict` 通过

## 8. 归档时遗留（2026-12-26）

0.2、7.5、7.6 归档时没做，原样保留在上面，做的时候按这里办：

- [ ] 8.1 `add-plugin-framework`、`add-feishu-notes-plugin` 归档时：两者的「账户注销」增量已过时（主规格里这条要求已换成 `user/profile-settings` 的「注销在登录服务发起、秘书清除数据」），改成修改新要求并保留插件数据的清除范围；`add-plugin-framework` 的 `legal/consent` 增量整个去掉（该规格已删除，协议在 curryxu 仓库）；飞书任务 5.4 由登录模块做（原任务 0.2）
- [ ] 8.2 任务 7.5 单独开变更做
- [ ] 8.3 任务 7.6 和 curryxu 仓库商定后做
- [ ] 8.4 `deploy/restart.sh` 在 2026-12-26 重启成功后仍报「部署状态不对」，查原因
