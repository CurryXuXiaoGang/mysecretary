#!/usr/bin/env bash
# deploy/ci/android-version.sh：versionName 取自 pubspec，versionCode 由时间推导。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

EPOCH_START=1767225600 # 2026-01-01T00:00:00Z

write_pubspec() { # version 那一行的完整内容
  printf 'name: mysecretary\n%s\ndescription: x\n' "$1" >"$TEST_TMP/pubspec.yaml"
}

version_at() { # 当前 UNIX 秒
  run "$DEPLOY_DIR/ci/android-version.sh" "$TEST_TMP/pubspec.yaml" "$1"
}

test_version_name_drops_the_build_number() {
  write_pubspec 'version: 1.0.0+2'
  version_at $((EPOCH_START + 60 * 500000))
  assert_rc "成功" 0
  assert_out_contains "取出 x.y.z" "version_name=1.0.0"
}

test_version_name_without_build_number() {
  write_pubspec 'version: 2.3.4'
  version_at $((EPOCH_START + 60 * 500000))
  assert_out_contains "没有 +N 也行" "version_name=2.3.4"
}

test_version_name_ignores_trailing_spaces_and_comments() {
  write_pubspec 'version: 1.2.3+9   # 手动改这里'
  version_at $((EPOCH_START + 60 * 500000))
  assert_rc "成功" 0
  assert_out_contains "去掉注释" "version_name=1.2.3"
}

test_version_code_is_minutes_since_the_start_date() {
  write_pubspec 'version: 1.0.0+2'
  version_at $((EPOCH_START + 60 * 500000 + 59))
  assert_out_contains "不满一分钟的部分舍去" "version_code=500000"
}

test_version_code_is_larger_than_the_published_one() {
  write_pubspec 'version: 1.0.0+2'
  version_at $((EPOCH_START + 60 * 480000))
  assert_rc "成功" 0
  assert_out_contains "远大于 v1.0.0 的 2" "version_code=480000"
}

test_version_code_increases_with_time() {
  write_pubspec 'version: 1.0.0+2'
  version_at $((EPOCH_START + 60 * 500000))
  local first
  first="$(printf '%s' "$OUT" | sed -n 's/^version_code=//p')"
  version_at $((EPOCH_START + 60 * 500007))
  local second
  second="$(printf '%s' "$OUT" | sed -n 's/^version_code=//p')"
  [ "$second" -gt "$first" ] || fail "后一次的 versionCode（$second）应该大于前一次（$first）"
}

test_uses_the_current_time_when_none_is_given() {
  write_pubspec 'version: 1.0.0+2'
  run "$DEPLOY_DIR/ci/android-version.sh" "$TEST_TMP/pubspec.yaml"
  assert_rc "成功" 0
  local code
  code="$(printf '%s' "$OUT" | sed -n 's/^version_code=//p')"
  [ "$code" -gt 2 ] || fail "当前时间推导出的 versionCode（$code）应该大于 2"
}

test_a_time_before_the_start_date_fails() {
  write_pubspec 'version: 1.0.0+2'
  version_at $((EPOCH_START - 3600))
  assert_rc_nonzero "时间早于起点"
}

test_a_malformed_version_fails() {
  write_pubspec 'version: 1.0+2'
  version_at $((EPOCH_START + 60 * 500000))
  assert_rc_nonzero "不是 x.y.z"
  assert_out_contains "说明原因" "x.y.z"
}

test_a_missing_version_line_fails() {
  printf 'name: mysecretary\n' >"$TEST_TMP/pubspec.yaml"
  version_at $((EPOCH_START + 60 * 500000))
  assert_rc_nonzero "没有 version 行"
}

run_tests
