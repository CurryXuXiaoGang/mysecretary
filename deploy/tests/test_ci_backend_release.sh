#!/usr/bin/env bash
# deploy/ci/backend-release.sh：后端 release 的标签、说明和"不占 Latest"。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

REPO=""

# 新建仓库并模拟"上一次成功的后端发布"：打上 backend-aaaa1111 标签
new_repo_with_previous_release() {
  REPO="$(make_git_repo)"
  git -C "$REPO" tag backend-aaaa1111
}

release() { # 额外的 env 变量...
  run env IMAGE_TAG=bbbb2222 "$@" bash -c "cd '$REPO' && exec '$DEPLOY_DIR/ci/backend-release.sh'"
}

notes() { cat "$STUB_DIR/notes.txt"; }

assert_notes_contain() {
  notes | grep -qF -- "$2" || fail "$1：说明里没有「$2」。说明：$(notes)"
}
assert_notes_do_not_contain() {
  if notes | grep -qF -- "$2"; then fail "$1：说明里不该有「$2」。说明：$(notes)"; fi
}

test_creates_a_release_that_is_not_marked_latest() {
  new_repo_with_previous_release
  commit_file backend/src/app.ts "export const y = 2;" "修复登录 (#7)"
  release
  assert_rc "成功" 0
  assert_called "标签是 backend-<镜像标签>" 'gh release create backend-bbbb2222 '
  assert_called "不占 Latest" '--latest=false'
  assert_called "指向本次提交" "--target $(git -C "$REPO" rev-parse HEAD)"
}

test_notes_name_the_image_tag_and_list_backend_commit_titles() {
  new_repo_with_previous_release
  commit_file backend/src/app.ts "export const y = 2;" "修复登录 (#7)"
  release
  assert_notes_contain "镜像标签" 'bbbb2222'
  assert_notes_contain "后端提交的标题" '- 修复登录 (#7)'
}

test_notes_say_when_there_are_no_migrations() {
  new_repo_with_previous_release
  commit_file backend/src/app.ts "export const y = 2;" "改动 (#8)"
  release
  assert_notes_contain "写明没有迁移" '本次没有数据库迁移'
}

test_notes_list_the_migrations_that_were_run() {
  new_repo_with_previous_release
  commit_file backend/migrations/2026-12-10-add-col.sql "SELECT 1;" "加列 (#9)"
  release "MIGRATIONS=backend/migrations/2026-12-10-add-col.sql"
  assert_notes_contain "列出迁移文件名" 'backend/migrations/2026-12-10-add-col.sql'
  assert_notes_do_not_contain "有迁移时不写没有迁移" '本次没有数据库迁移'
}

test_frontend_only_commits_do_not_appear_in_backend_notes() {
  new_repo_with_previous_release
  commit_file backend/src/app.ts "export const y = 2;" "后端改动 (#10)"
  commit_file frontend/lib/main.dart "void main() {}" "前端改动 (#11)"
  release
  assert_notes_contain "后端提交在" '- 后端改动 (#10)'
  assert_notes_do_not_contain "前端提交不在" '前端改动 (#11)'
}

test_spec_only_commits_are_left_out() {
  new_repo_with_previous_release
  commit_file backend/src/app.spec.ts "// test" "只改测试 (#12)"
  commit_file backend/src/app.ts "export const y = 2;" "真正的改动 (#13)"
  release
  assert_notes_contain "真正的改动在" '- 真正的改动 (#13)'
  assert_notes_do_not_contain "只改测试的提交不在" '只改测试 (#12)'
}

test_web_commits_appear_in_backend_notes() {
  new_repo_with_previous_release
  commit_file web/src/App.tsx "export const a = 1;" "网页改动 (#14)"
  release
  assert_notes_contain "网页提交在" '- 网页改动 (#14)'
}

test_web_test_only_commits_are_left_out() {
  new_repo_with_previous_release
  commit_file web/src/App.test.tsx "// test" "只改网页测试 (#15)"
  commit_file web/src/api.test.ts "// test" "只改接口测试 (#16)"
  commit_file web/src/App.tsx "export const a = 1;" "真正的网页改动 (#17)"
  release
  assert_notes_contain "真正的改动在" '- 真正的网页改动 (#17)'
  assert_notes_do_not_contain "组件测试提交不在" '只改网页测试 (#15)'
  assert_notes_do_not_contain "接口测试提交不在" '只改接口测试 (#16)'
}

test_first_release_lists_only_this_commit() {
  REPO="$(make_git_repo)"
  commit_file backend/src/app.ts "export const a = 1;" "更早的后端改动 (#1)"
  commit_file backend/src/app.ts "export const b = 2;" "本次的后端改动 (#2)"
  release
  assert_rc "没有上一条 release 也不会失败" 0
  assert_notes_contain "只有本次提交" '- 本次的后端改动 (#2)'
  assert_notes_do_not_contain "更早的提交不在" '更早的后端改动 (#1)'
}

test_existing_release_is_skipped_without_failing() {
  new_repo_with_previous_release
  commit_file backend/src/app.ts "export const y = 2;" "改动 (#8)"
  release STUB_GH_VIEW_RC=0
  assert_rc "重复触发不失败" 0
  assert_out_contains "说明原因" "已经存在"
  assert_not_called "不再创建" 'gh release create'
}

test_requires_an_image_tag() {
  REPO="$(make_git_repo)"
  run env -u IMAGE_TAG bash -c "cd '$REPO' && exec '$DEPLOY_DIR/ci/backend-release.sh'"
  assert_rc_nonzero "没有镜像标签时失败"
  assert_not_called "不创建 release" 'gh release create'
}

run_tests
