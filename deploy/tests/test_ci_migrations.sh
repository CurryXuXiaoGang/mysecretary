#!/usr/bin/env bash
# deploy/ci/migrations-to-run.sh：只列上一次成功的后端发布之后新增的迁移文件。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

REPO=""

# 新建一个仓库，里面已有一个旧迁移 backend/migrations/2026-11-30-old.sql
new_repo() {
  REPO="$(make_git_repo)"
  commit_file backend/migrations/2026-11-30-old.sql "SELECT 'old';" "old migration"
}

tag_release() { # 模拟一次成功的后端发布
  git -C "$REPO" tag "$1"
}

list_migrations() {
  run bash -c "cd '$REPO' && '$DEPLOY_DIR/ci/migrations-to-run.sh'"
}

test_no_backend_release_yet_runs_nothing() {
  new_repo
  commit_file backend/migrations/2026-12-01-new.sql "SELECT 1;"
  list_migrations
  assert_rc "第一次自动部署" 0
  assert_eq "已有的迁移都手工执行过，不重跑" "" "$OUT"
}

test_lists_a_migration_added_after_the_last_release() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/2026-12-10-add-column.sql "SELECT 1;"
  list_migrations
  assert_rc "成功" 0
  assert_eq "只列新增的" "backend/migrations/2026-12-10-add-column.sql" "$OUT"
}

test_no_new_migration_prints_nothing() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/src/app.ts "export const y = 2;"
  list_migrations
  assert_rc "成功" 0
  assert_eq "没有新迁移就什么都不输出" "" "$OUT"
}

test_modifying_an_old_migration_does_not_rerun_it() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/2026-11-30-old.sql "SELECT 'old, edited';"
  list_migrations
  assert_rc "成功" 0
  assert_eq "改旧文件不重跑" "" "$OUT"
}

test_several_migrations_are_listed_in_file_name_order() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/2026-12-11-b.sql "SELECT 2;"
  commit_file backend/migrations/2026-12-09-a.sql "SELECT 1;"
  list_migrations
  assert_eq "按文件名升序而不是提交顺序" $'backend/migrations/2026-12-09-a.sql\nbackend/migrations/2026-12-11-b.sql' "$OUT"
}

test_migrations_left_over_from_a_failed_deploy_are_included() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/2026-12-10-from-failed-deploy.sql "SELECT 1;"
  commit_file backend/migrations/2026-12-12-latest.sql "SELECT 2;"
  list_migrations
  assert_eq "没有成功发布的那次里新增的迁移也在" $'backend/migrations/2026-12-10-from-failed-deploy.sql\nbackend/migrations/2026-12-12-latest.sql' "$OUT"
}

test_migrations_already_covered_by_a_release_are_not_listed_again() {
  new_repo
  commit_file backend/migrations/2026-12-10-done.sql "SELECT 1;"
  tag_release backend-bbbb2222
  commit_file backend/migrations/2026-12-12-next.sql "SELECT 2;"
  list_migrations
  assert_eq "起点是最近一次成功发布" "backend/migrations/2026-12-12-next.sql" "$OUT"
}

test_only_sql_files_under_the_migrations_directory_count() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/README.md "notes"
  commit_file backend/src/seed.sql "SELECT 1;"
  commit_file docs/example.sql "SELECT 1;"
  list_migrations
  assert_eq "只认 backend/migrations 下的 .sql" "" "$OUT"
}

test_a_tag_that_is_not_an_ancestor_is_ignored() {
  new_repo
  local main_branch
  main_branch="$(git -C "$REPO" rev-parse --abbrev-ref HEAD)"
  git -C "$REPO" checkout -q -b side
  commit_file backend/migrations/2026-12-05-side.sql "SELECT 1;"
  tag_release backend-side0000
  git -C "$REPO" checkout -q "$main_branch"
  commit_file backend/migrations/2026-12-10-new.sql "SELECT 1;"
  list_migrations
  assert_rc "成功" 0
  assert_eq "不在 HEAD 历史里的 tag 不当起点，等同第一次自动部署" "" "$OUT"
}

test_an_oversized_migration_fails_before_listing_anything() {
  new_repo
  tag_release backend-aaaa1111
  commit_file backend/migrations/2026-12-10-small.sql "SELECT 1;"
  commit_file backend/migrations/2026-12-11-huge.sql "$(head -c 6000 /dev/zero | tr '\0' 'a')"
  list_migrations
  assert_rc_nonzero "有超限文件时失败"
  assert_out_contains "指出是哪个文件" "2026-12-11-huge.sql"
  assert_out_not_contains "一个文件名都不输出，调用方不会执行任何迁移" "backend/migrations/2026-12-10-small.sql"
}

run_tests
