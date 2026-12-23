#!/usr/bin/env bash
# 判断一个 PR 改动了哪几组，每行输出一个 key=true|false，可以直接追加到 $GITHUB_OUTPUT。
# 用法：changes.sh <基准提交> <PR 提交>（三点比较，只看 PR 自己的改动）
# frontend_ios 是 frontend 的子集：只有可能影响 iOS 编译的前端改动才为 true（不含 Android 工程、测试和 Markdown 文档）。
# 改了 .github/ 时各组全跑，因为无法判断这次改动影响哪一组。
set -euo pipefail

base="${1:?用法：changes.sh <基准提交> <PR 提交>}"
head="${2:?用法：changes.sh <基准提交> <PR 提交>}"

changed="$(git diff --name-only "${base}...${head}")"

backend=false
frontend=false
frontend_ios=false
deploy_scripts=false
while IFS= read -r path; do
  [ -n "$path" ] || continue
  case "$path" in
    .github/*)
      backend=true
      frontend=true
      frontend_ios=true
      deploy_scripts=true
      ;;
    backend/* | .dockerignore) backend=true ;;
    deploy/docker/*)
      backend=true
      deploy_scripts=true
      ;;
    deploy/*) deploy_scripts=true ;;
    frontend/*)
      frontend=true
      case "$path" in
        frontend/android/* | frontend/android_backup/* | frontend/test/* | frontend/*.md) ;;
        *) frontend_ios=true ;;
      esac
      ;;
  esac
done <<<"$changed"

printf 'backend=%s\nfrontend=%s\nfrontend_ios=%s\ndeploy_scripts=%s\n' "$backend" "$frontend" "$frontend_ios" "$deploy_scripts"
