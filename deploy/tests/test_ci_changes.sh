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
  changes_for frontend/lib/main.dart
  assert_rc "成功" 0
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "iOS 构建组要跑" "frontend_ios=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_only_ios_project_changed_runs_frontend_and_ios_build() {
  changes_for frontend/ios/Runner/AppDelegate.swift
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "iOS 构建组要跑" "frontend_ios=true"
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_only_frontend_tests_changed_skips_ios_build() {
  changes_for frontend/test/task_reminder_scheduler_test.dart
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "iOS 构建组跳过" "frontend_ios=false"
}

test_only_android_project_changed_skips_ios_build() {
  changes_for frontend/android/app/build.gradle.kts
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "iOS 构建组跳过" "frontend_ios=false"
}

test_only_frontend_markdown_changed_skips_ios_build() {
  changes_for frontend/SETUP.md
  assert_out_contains "前端组要跑" "frontend=true"
  assert_out_contains "iOS 构建组跳过" "frontend_ios=false"
}

test_pubspec_lock_change_runs_ios_build() {
  changes_for frontend/pubspec.lock
  assert_out_contains "iOS 构建组要跑" "frontend_ios=true"
}

test_only_docs_changed_runs_nothing() {
  changes_for README.md docs/architecture.md openspec/specs/x/spec.md
  assert_rc "成功" 0
  assert_out_contains "后端组跳过" "backend=false"
  assert_out_contains "前端组跳过" "frontend=false"
  assert_out_contains "iOS 构建组跳过" "frontend_ios=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_backend_source_changed() {
  changes_for backend/src/app.ts
  assert_out_contains "后端组要跑" "backend=true"
  assert_out_contains "前端组跳过" "frontend=false"
  assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
}

test_ops_stack_template_or_lambda_code_changed_only_runs_the_deploy_scripts_group() {
  changes_for deploy/cfn/ops.yaml deploy/lambda/error-triage/triage.mjs deploy/lambda/error-triage/triage.test.mjs
  assert_rc "成功" 0
  assert_out_contains "部署脚本组要跑（里面有分诊程序的测试）" "deploy_scripts=true"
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
  assert_out_contains "iOS 构建组要跑" "frontend_ios=true"
  assert_out_contains "部署脚本组要跑" "deploy_scripts=true"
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

test_missing_arguments_fail() {
  run "$DEPLOY_DIR/ci/changes.sh"
  assert_rc_nonzero "缺参数时退出"
}

run_tests
