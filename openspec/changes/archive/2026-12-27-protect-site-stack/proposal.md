## Why

`mysecretary-site` 里是秘书正在用的镜像仓库、目标组、应用库密钥和接流量的规则。原来的基础栈开着终止保护，新栈没有。主人 2026-12-27 同意给它开上。

## What Changes

- `infra.sh` 部署后保证 `mysecretary-site` 开着终止保护；开不了时告警。
- `teardown.sh` 动手之前发现保护开着就退出，什么都不删；不自己关保护。
- 主规格里过时的「基础栈保持终止保护」换成秘书栈的版本（基础栈归 curryxu 仓库管，本仓库已不部署它）。

不做什么：不改共用栈；不改线上（线上开保护另行操作）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deploy/deploy-scripts`：终止保护的对象从基础栈换成秘书的栈。

## Impact

`deploy/lib/common.sh`、`infra.sh`、`teardown.sh`、部署测试、`deploy/README.md`、`docs/aws-deployment.md`。`openspec/prd.md`、`design.md`、`arch.md` 不变。
