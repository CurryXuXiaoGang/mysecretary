## 1. 后端

- [x] 1.1 `yinxiang-notes/yinxiang.backend.ts`：先写对假服务器的测试（记、笔记本没了、各种出错、超时、日志不带内容），再实现；`npx vitest run src/plugins/yinxiang-notes` 通过
- [x] 1.2 插件说明和 `wording`、`flatFolders`：先写页面测试，对照 design.md 线框核对 1、2、3；`npx vitest run src/plugins` 通过且有道原有用例不改就过
- [x] 1.3 登记、名单（默认空）、配置样例、统计清单；名单为空的 HTTP 测试和清单一致性测试通过

## 2. 文档

- [x] 2.1 `deploy/README.md`、`docs/configuration.md`、`docs/architecture.md`、`openspec/prd.md`、`openspec/arch.md` 写上印象笔记；`openspec validate --strict add-yinxiang-notes` 通过

## 3. 上线

- [x] 3.1 本机跑 `deploy/ci/changes.sh` 指出的各组检查（lockf 排队）和后端类型检查全绿
- [x] 3.2 评审通过、diff 无密钥；把分支、提交号、数据清单报给协调会话后合并；Deploy backend 成功
- [x] 3.3 归档

## 上线记录

- PR #213，合并提交 `5fd5917a`，2027-01-02 Deploy backend 成功；名单为空，没开。
- 没验过：没有有效令牌，成功返回的字段、笔记本和时间过滤、新加坡到 `app.yinxiang.com` 的连通都没实测。开名单后按 `deploy/README.md` 用真账号逐项试。
- 开名单前：隐私政策先上线；让主人知道服务条款里限制非授权第三方软件的那一条（官方 Skill 页允许把令牌交给第三方 AI Agent，服务器端产品算不算没有说法）。
