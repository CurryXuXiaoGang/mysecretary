#!/usr/bin/env bash
# deploy/ci/ci-ok.sh：聚合检查，被触发的检查失败或被取消就失败，被跳过不算失败。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

test_all_groups_passed() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success success success success
  assert_rc "全部通过" 0
}

test_skipped_groups_do_not_fail() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success skipped success skipped
  assert_rc "有跳过但没失败" 0
}

test_all_groups_skipped_passes_when_paths_were_determined() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success skipped skipped skipped skipped
  assert_rc "只改文档时四组都被跳过，仍然通过" 0
}

test_a_failed_ios_build_fails() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success skipped success failure skipped
  assert_rc_nonzero "iOS 构建失败时聚合检查失败"
  assert_out_contains "说明原因" "failure"
}

test_a_cancelled_ios_build_fails_and_is_not_treated_as_skipped() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success skipped success cancelled skipped
  assert_rc_nonzero "iOS 构建被取消时聚合检查失败"
  assert_out_contains "说明原因" "cancelled"
}

test_a_failed_group_fails() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success failure success skipped
  assert_rc_nonzero "有失败"
  assert_out_contains "说明原因" "failure"
}

test_a_cancelled_group_fails_and_is_not_treated_as_skipped() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success success cancelled skipped
  assert_rc_nonzero "有取消"
  assert_out_contains "说明原因" "cancelled"
}

test_failed_path_detection_fails_even_though_everything_else_is_skipped() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" failure skipped skipped skipped
  assert_rc_nonzero "判断改动路径失败时，后面的组都会被跳过，不能因此通过"
  assert_out_contains "说明原因" "判断改动路径"
}

test_cancelled_path_detection_fails() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" cancelled skipped skipped skipped
  assert_rc_nonzero "判断改动路径被取消"
}

test_unknown_result_fails() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success success weird
  assert_rc_nonzero "无法识别的结果按失败处理"
}

test_missing_arguments_fail() {
  run "$DEPLOY_DIR/ci/ci-ok.sh" success
  assert_rc_nonzero "没有检查组的结果时不能通过"
}

run_tests
