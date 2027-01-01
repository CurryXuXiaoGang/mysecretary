## 1. 后端

- [x] 1.1 `yinxiang-notes/yinxiang.backend.ts`：先写对假服务器的测试（记、笔记本没了、各种出错、超时、日志不带内容），再实现；`npx vitest run src/plugins/yinxiang-notes` 通过
- [x] 1.2 插件说明和 `wording`、`flatFolders`：先写页面测试，对照 design.md 线框核对 1、2、3；`npx vitest run src/plugins` 通过且有道原有用例不改就过
- [x] 1.3 登记、名单（默认空）、配置样例、统计清单；名单为空的 HTTP 测试和清单一致性测试通过

## 2. 文档

- [x] 2.1 `deploy/README.md`、`docs/configuration.md`、`docs/architecture.md`、`openspec/prd.md`、`openspec/arch.md` 写上印象笔记；`openspec validate --strict add-yinxiang-notes` 通过

## 3. 上线

- [ ] 3.1 本机跑 `deploy/ci/changes.sh` 指出的各组检查（lockf 排队）和后端类型检查全绿
- [ ] 3.2 评审通过、diff 无密钥；把分支、提交号、数据清单报给协调会话后合并；Deploy backend 成功
- [ ] 3.3 归档
