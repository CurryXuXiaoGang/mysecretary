## Why

检查和发布要从 public.ecr.aws 匿名拉镜像，被限流时（`toomanyrequests: Data limit exceeded`）后端检查十几秒就失败，重跑也不一定过。2027-01-01 当晚有多个功能 PR 要过检查、要发布，所以现在做。

## What Changes

- 检查和发布里的后端测试改用 GitHub runner 自带的 PostgreSQL 16（大版本和线上一样），不再拉任何数据库镜像。
- 发布时的 node 基础镜像默认来源不变（ECR Public）；拉不到时自动换 Docker Hub 上同名的官方镜像。本机 `docker build` 的用法不变。
- 不做：不改 IAM、不建镜像仓库、不加密钥、不手动触发发布；不固定镜像摘要（否则基础镜像收不到安全更新）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deploy/branch-protection`：PR 检查的测试数据库不依赖外部镜像仓库。
- `deploy/backend-pipeline`：发布前测试同样如此；基础镜像有备用来源。

## Impact

- `.github/workflows/ci.yml`、`.github/workflows/deploy-backend.yml`、新增 `deploy/ci/start-test-db.sh`、`deploy/release.sh`、`backend/Dockerfile`、`deploy/tests/test_release.sh`、`deploy/README.md`。
- 网页和手机没有用户看得到的变化。
- 不改变 openspec/prd.md、design.md、arch.md。
- 只改流水线和脚本，不写 design.md。
- `backend/Dockerfile` 在自动部署的触发路径里，合并后会发布一次。
