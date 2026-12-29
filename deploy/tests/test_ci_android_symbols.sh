#!/usr/bin/env bash
# 发版流水线把 Android 没剥离的符号存成 Actions 构建产物（保留 90 天），不进公开的 release。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

WORKFLOW="$DEPLOY_DIR/../.github/workflows/release-android.yml"

# 取出名字匹配的那一个步骤（从 "- name:/- uses:" 到下一个步骤之前）
step_with() {
  awk -v want="$1" '
    /^      - / { if (index(block, want)) { printf "%s", block; found = 1 } block = "" }
    /^  [a-z]/ { if (index(block, want)) { printf "%s", block; found = 1 } block = "" }
    { block = block $0 "\n" }
    END { if (!found && index(block, want)) printf "%s", block }
  ' "$WORKFLOW"
}

assert_step() { # 说明 步骤 期望内容
  printf '%s' "$2" | grep -qF -- "$3" || fail "$1：步骤里没有「$3」。步骤：$2"
}

test_collects_unstripped_libraries_with_the_same_script_used_locally() {
  local step
  step="$(step_with 'save-symbols.sh')"
  assert_step "用 save-symbols.sh 收集" "$step" 'deploy/save-symbols.sh frontend/build/app/intermediates/merged_native_libs/release'
  assert_step "收进临时目录" "$step" 'MYSECRETARY_SYMBOLS_DIR: ${{ runner.temp }}/symbols'
}

test_uploads_symbols_as_an_artifact_named_by_version_and_build_for_90_days() {
  local step
  step="$(step_with 'name: android-symbols-')"
  assert_step "用固定版本的 upload-artifact" "$step" 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'
  assert_step "名字带版本和构建编号" "$step" 'name: android-symbols-${{ steps.version.outputs.version_name }}+${{ steps.version.outputs.version_code }}'
  assert_step "上传收集到的目录" "$step" 'path: ${{ runner.temp }}/symbols'
  assert_step "保留 90 天" "$step" 'retention-days: 90'
  assert_step "没有文件就失败" "$step" 'if-no-files-found: error'
}

test_symbols_never_reach_the_public_release() {
  if awk '/^  release:/ { on = 1 } on' "$WORKFLOW" | grep -qi 'symbol'; then
    fail "release 作业里不该出现符号文件"
  fi
  if grep -qi 'symbol' "$DEPLOY_DIR/ci/android-release.sh"; then
    fail "android-release.sh 不该处理符号文件"
  fi
}

run_tests
