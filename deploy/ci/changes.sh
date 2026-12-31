#!/usr/bin/env bash
# 判断一个 PR 改动了哪几组，每行输出一个 key=true|false，可以直接追加到 $GITHUB_OUTPUT。
# 用法：changes.sh <基准提交> <PR 提交>（三点比较，只看 PR 自己的改动）
# 改了 .github/ 时四组全跑，因为无法判断这次改动影响哪一组。
set -euo pipefail

base="${1:?用法：changes.sh <基准提交> <PR 提交>}"
head="${2:?用法：changes.sh <基准提交> <PR 提交>}"

changed="$(git diff --name-only "${base}...${head}")"

backend=false
frontend=false
deploy_scripts=false
web=false
while IFS= read -r path; do
  [ -n "$path" ] || continue
  case "$path" in
    .github/*)
      backend=true
      frontend=true
      deploy_scripts=true
      web=true
      ;;
    # 两端的事件常量测试都读这份清单（frontend/test/usage_manifest_test.dart），deploy/lib/stats.sh 从里面认事件名
    backend/src/analytics/events.json)
      backend=true
      frontend=true
      deploy_scripts=true
      web=true
      ;;
    backend/* | .dockerignore) backend=true ;;
    deploy/docker/*)
      backend=true
      deploy_scripts=true
      ;;
    # backend/src/client-errors/client-errors.triage.spec.ts 引用这个目录里的分诊代码
    deploy/lambda/error-triage/*)
      backend=true
      deploy_scripts=true
      ;;
    # backend/src/analytics/stats-report.spec.ts 用真的库核对这里的 SQL
    deploy/lib/stats.sh)
      backend=true
      deploy_scripts=true
      ;;
    deploy/*) deploy_scripts=true ;;
    # backend/src/users/avatar-ids.spec.ts 读这个文件比对头像编号
    frontend/lib/widgets/avatar_widget.dart)
      backend=true
      frontend=true
      ;;
    # backend/src/plugins/recipes/user-plugins.http.spec.ts 拿这两份和接口的返回比
    frontend/test/fixtures/plugin_builder_*)
      backend=true
      frontend=true
      web=true
      ;;
    # 网页的测试读这些：文案逐字比对（web/src/sharedtexts.test.ts），插件的样例和手机同一份
    frontend/lib/l10n/*.arb | frontend/test/fixtures/plugin_*)
      frontend=true
      web=true
      ;;
    # backend/src/analytics/event-manifest.spec.ts 拿两端的路由表对照事件清单里的页面
    frontend/lib/main.dart)
      backend=true
      frontend=true
      ;;
    web/src/App.tsx)
      backend=true
      web=true
      ;;
    frontend/*) frontend=true ;;
    web/*) web=true ;;
  esac
done <<<"$changed"

printf 'backend=%s\nfrontend=%s\ndeploy_scripts=%s\nweb=%s\n' "$backend" "$frontend" "$deploy_scripts" "$web"
