## Why

`mysecretary-base` 里的数据库、负载均衡器和 ECS 集群现在由三个站共用（秘书、curryxu.com 的登录服务和主页、blog.curryxu.com），`curryxu/db`、`blog/db` 归登录服务和博客使用。`deploy/teardown.sh` 仍按「只有秘书一个站」写：会关数据库删除保护、删整个基础栈，并用 `--force-delete-without-recovery` 强删这两个密钥。跑一次就会让三个站一起下线，密钥无法找回。

## What Changes

- 销毁脚本在账号里还有 `curryxu-com-*` 或 `curryxu-blog-*` 的栈时直接拒绝运行，说明原因，什么都不删。
- 销毁脚本不再按名字删除 `curryxu/db`、`blog/db`。
- 基础栈部署前不再彻底删除处于删除等待期的 `curryxu/db`、`blog/db`，改为停下来说明原因，由主人决定。
- 基础栈处于创建失败状态需要清理时，若别站的栈还在，同样拒绝清理（清理会按名字关数据库删除保护）。
- 更新 `deploy/README.md` 里对销毁脚本的说明。

不做：不改任何 CloudFormation 模板；不做栈重构（那是 curryxu 仓库的 refactor-shared-infra-ownership）；不操作线上。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `deploy/deploy-scripts`: 「受保护的销毁操作」增加别站栈存在时拒绝、不删别站密钥；新增对基础栈清理路径的同样保护。

## Impact

`deploy/lib/common.sh`、`deploy/teardown.sh`、`deploy/tests/`、`deploy/README.md`。运行销毁脚本的身份需要能列出全部栈（`cloudformation:DescribeStacks`），读不到时脚本拒绝继续。openspec/prd.md、design.md、arch.md 不改。
