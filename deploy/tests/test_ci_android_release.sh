#!/usr/bin/env bash
# deploy/ci/android-release.sh：APK release 的标签、资产名、说明和 Latest。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

REPO=""
APK=""

# 新建仓库并模拟"上一条 APK release"：打上 app-v1.0.0-aaaa1111；准备一个假的 APK 文件
new_repo_with_previous_release() {
  REPO="$(make_git_repo)"
  git -C "$REPO" tag app-v1.0.0-aaaa1111
  new_apk
}

new_apk() {
  APK="$TEST_TMP/app-release.apk"
  printf 'pretend this is an apk\n' >"$APK"
}

release() { # 额外的 env 变量...
  run env VERSION_NAME=1.0.0 VERSION_CODE=481234 APK_PATH="$APK" "$@" \
    bash -c "cd '$REPO' && exec '$DEPLOY_DIR/ci/android-release.sh'"
}

notes() { cat "$STUB_DIR/notes.txt"; }
assert_notes_contain() { notes | grep -qF -- "$2" || fail "$1：说明里没有「$2」。说明：$(notes)"; }
assert_notes_do_not_contain() {
  if notes | grep -qF -- "$2"; then fail "$1：说明里不该有「$2」。说明：$(notes)"; fi
}

test_creates_a_latest_release_with_one_asset_named_mysecretary_apk() {
  new_repo_with_previous_release
  commit_file frontend/lib/main.dart "void main() {}" "改首页 (#3)"
  release
  assert_rc "成功" 0
  local sha8
  sha8="$(git -C "$REPO" rev-parse --short=8 HEAD)"
  assert_called "标签是 app-v<versionName>-<sha8>" "gh release create app-v1.0.0-${sha8} "
  assert_called "资产文件名固定为 mysecretary.apk" '/mysecretary\.apk '
  assert_called "占 Latest" ' --latest$'
  assert_not_called "不是 latest=false" '--latest=false'
  assert_called "指向本次提交" "--target $(git -C "$REPO" rev-parse HEAD)"
}

test_notes_have_versions_minimum_android_sha256_and_titles() {
  new_repo_with_previous_release
  commit_file frontend/lib/main.dart "void main() {}" "改首页 (#3)"
  release
  assert_notes_contain "versionName 和 versionCode" '1.0.0（versionCode 481234）'
  assert_notes_contain "最低 Android 版本" 'Android 8.0（API 26）'
  assert_notes_contain "前端提交标题" '- 改首页 (#3)'
}

test_sha256_in_the_notes_matches_the_asset() {
  new_repo_with_previous_release
  commit_file frontend/lib/main.dart "void main() {}" "改首页 (#3)"
  release
  local expected
  expected="$(shasum -a 256 "$APK" | cut -d' ' -f1)"
  assert_notes_contain "说明里的 SHA-256 等于 APK 文件的 SHA-256" "$expected"
}

test_backend_only_commits_do_not_appear_in_android_notes() {
  new_repo_with_previous_release
  commit_file frontend/lib/main.dart "void main() {}" "前端改动 (#4)"
  commit_file backend/src/app.ts "export const y = 2;" "后端改动 (#5)"
  release
  assert_notes_contain "前端提交在" '- 前端改动 (#4)'
  assert_notes_do_not_contain "后端提交不在" '后端改动 (#5)'
}

test_first_release_lists_only_this_commit() {
  REPO="$(make_git_repo)"
  new_apk
  commit_file frontend/lib/a.dart "// a" "更早的前端改动 (#1)"
  commit_file frontend/lib/b.dart "// b" "本次的前端改动 (#2)"
  release
  assert_rc "没有上一条 release 也不会失败" 0
  assert_notes_contain "只有本次提交" '- 本次的前端改动 (#2)'
  assert_notes_do_not_contain "更早的提交不在" '更早的前端改动 (#1)'
}

test_an_existing_release_for_the_same_tag_fails_without_overwriting() {
  new_repo_with_previous_release
  commit_file frontend/lib/main.dart "void main() {}" "改首页 (#3)"
  release STUB_GH_VIEW_RC=0
  assert_rc_nonzero "标签已存在时失败"
  assert_out_contains "说明原因" "已经存在"
  assert_not_called "没有创建也没有覆盖" 'gh release (create|upload|edit)'
}

test_the_old_v1_tag_does_not_count_as_the_previous_apk_release() {
  REPO="$(make_git_repo)"
  new_apk
  git -C "$REPO" tag v1.0.0
  commit_file frontend/lib/a.dart "// a" "更早的前端改动 (#1)"
  commit_file frontend/lib/b.dart "// b" "本次的前端改动 (#2)"
  release
  assert_notes_do_not_contain "v1.0.0 不当起点，按首次发布处理" '更早的前端改动 (#1)'
}

test_missing_apk_fails() {
  new_repo_with_previous_release
  release APK_PATH=/nonexistent/app.apk
  assert_rc_nonzero "找不到 APK"
  assert_not_called "不创建 release" 'gh release create'
}

test_requires_version_information() {
  new_repo_with_previous_release
  run env -u VERSION_NAME VERSION_CODE=1 APK_PATH="$APK" bash -c "cd '$REPO' && exec '$DEPLOY_DIR/ci/android-release.sh'"
  assert_rc_nonzero "没有 VERSION_NAME"
}

run_tests
