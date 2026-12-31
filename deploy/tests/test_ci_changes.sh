#!/usr/bin/env bash
# deploy/ci/changes.sh：按 PR 的改动路径判断该跑哪几组检查。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

# 在 $1 仓库里提交一个改动了其余这些路径的提交；设置 BASE（提交前）和 HEAD_SHA（提交后）
commit_paths() {
  local repo="$1" p
  shift
  BASE="$(git -C "$repo" rev-parse HEAD)"
  for p in "$@"; do
    mkdir -p "$repo/$(dirname "$p")"
    printf 'change\n' >>"$repo/$p"
    git -C "$repo" add "$p"
  done
  git -C "$repo" commit -q -m change
  HEAD_SHA="$(git -C "$repo" rev-parse HEAD)"
}

changes_for() { # 路径...
  local repo
  repo="$(make_git_repo)"
  commit_paths "$repo" "$@"
  run bash -c "cd '$repo' && '$DEPLOY_DIR/ci/changes.sh' '$BASE' '$HEAD_SHA'"
}

test_only_frontend_changed() {
  changes_for frontend/lib/pages/chat/chat_page.dart
  assert_rc "成功" 0
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
  assert_out_contains "网页组跳过" "web=false"
}

test_only_docs_changed_runs_nothing() {
  changes_for README.md docs/architecture.md openspec/specs/x/spec.md
  assert_rc "成功" 0
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_backend_source_changed() {
  changes_for backend/src/app.ts
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "前端组跳过" "frontend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_ops_stack_template_changed_only_runs_the_deploy_scripts_group() {
  changes_for deploy/cfn/ops.yaml
  assert_rc "成功" 0
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
}

test_deploy_scripts_changed() {
  changes_for deploy/deploy.sh
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
}

test_container_entrypoint_belongs_to_backend_and_deploy_scripts() {
  changes_for deploy/docker/entrypoint.js
  assert_out_contains "后端组要跑（它在镜像里）" "backend=true"
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
}

test_dockerignore_only_affects_backend() {
  changes_for .dockerignore
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_workflow_change_runs_everything() {
  changes_for .github/workflows/ci.yml
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
  assert_out_contains "网页组要跑" "web=true"
}

test_backend_and_frontend_together() {
  changes_for backend/src/app.ts frontend/lib/main.dart
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_compares_against_merge_base_not_the_tip_of_main() {
  local repo main_branch pr_sha main_sha
  repo="$(make_git_repo)"
  main_branch="$(git -C "$repo" rev-parse --abbrev-ref HEAD)"
  git -C "$repo" checkout -q -b pr
  commit_paths "$repo" backend/src/app.ts
  pr_sha="$HEAD_SHA"
  git -C "$repo" checkout -q "$main_branch"
  commit_paths "$repo" frontend/lib/main.dart
  main_sha="$HEAD_SHA"
  run bash -c "cd '$repo' && '$DEPLOY_DIR/ci/changes.sh' '$main_sha' '$pr_sha'"
  assert_out_contains "PR 自己改了后端" "backend=true"
  assert_out_contains "main 上后来的前端改动不算在 PR 头上" "frontend=false"
}

test_app_route_table_also_runs_backend() {
  changes_for frontend/lib/main.dart
  assert_out_contains "后端组要跑（路由要和事件清单对照）" "backend=true"
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "网页组跳过" "web=false"
}

test_web_route_table_also_runs_backend() {
  changes_for web/src/App.tsx
  assert_out_contains "后端组要跑（路由要和事件清单对照）" "backend=true"
  assert_out_contains "网页组要跑" "web=true"
  assert_out_contains "前端组跳过" "frontend=false"
}

test_event_manifest_runs_both_clients_too() {
  changes_for backend/src/analytics/events.json
  assert_rc "成功" 0
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "前端组要跑（客户端事件和清单对照）" "frontend=true"
  assert_out_contains "网页组要跑（客户端事件和清单对照）" "web=true"
  assert_out_contains "部署脚本组要跑（stats.sh 从清单里认事件名）" "deploy_scripts=true"
}

test_stats_sql_also_runs_backend() {
  changes_for deploy/lib/stats.sh
  assert_out_contains "后端组要跑（报表的 SQL 在那边用真的库核对）" "backend=true"
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
  assert_out_contains "前端组跳过" "frontend=false"
}

test_missing_arguments_fail() {
  run "$DEPLOY_DIR/ci/changes.sh"
  assert_rc_nonzero "缺参数时退出"
}

test_only_web_changed() {
  changes_for web/src/api.ts
  assert_out_contains "网页组要跑" "web=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
}

test_phone_texts_run_web_too() {
  changes_for frontend/lib/l10n/app_en.arb
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "网页组要跑（sharedtexts.test.ts 逐字比对）" "web=true"
  assert_out_contains "后端组跳过" "backend=false"
}

test_phone_samples_run_web_too() {
  changes_for frontend/test/fixtures/plugin_scenes_zh.json
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "网页组要跑（和手机读同一份样例）" "web=true"
}

test_builder_samples_run_backend_too() {
  changes_for frontend/test/fixtures/plugin_builder_zh.json
  assert_out_contains "后端组要跑（接口的返回要和它一模一样）" "backend=true"
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "网页组要跑" "web=true"
}

test_backend_only_change_skips_web() {
  changes_for backend/src/app.ts
  assert_out_contains "网页组跳过" "web=false"
}

test_avatar_list_runs_backend_too() {
  changes_for frontend/lib/widgets/avatar_widget.dart
  assert_rc "成功" 0
  assert_out_contains "后端组要跑（avatar-ids.spec.ts 读这个文件）" "backend=true"
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_error_triage_code_runs_backend_too() {
  changes_for deploy/lambda/error-triage/fingerprint.mjs
  assert_rc "成功" 0
  assert_out_contains "后端组要跑（client-errors.triage.spec.ts 用这个目录）" "backend=true"
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
  assert_out_contains "前端组跳过" "frontend=false"
}

run_tests
