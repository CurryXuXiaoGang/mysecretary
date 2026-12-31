## 1. 测试数据库

- [ ] 1.1 加 `deploy/ci/start-test-db.sh`，两个流水线用它代替数据库服务容器。验证：PR 上 backend 检查通过，测试条数不少于主线

## 2. 基础镜像

- [ ] 2.1 `backend/Dockerfile` 用 `ARG NODE_IMAGE`，默认值不变；`deploy/release.sh` 拉不到时换 Docker Hub。验证：`deploy/tests/run.sh` 在 PR 上通过
- [ ] 2.2 在 GitHub 的 arm64 runner 上用临时作业分别用两个来源构建一次，通过后删掉临时作业。验证：临时作业日志

## 3. 文档

- [ ] 3.1 更新 `deploy/README.md`。验证：读一遍
