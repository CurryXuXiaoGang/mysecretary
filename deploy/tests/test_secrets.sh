#!/usr/bin/env bash
# secrets.sh：拒绝被 git 跟踪或缺项的文件；内容没变就不写；密钥不出现在命令行参数里。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

GOOD_YAML=$'deepseek:\n  api_key: sk-real-key-123\n  model: deepseek-chat\njwt:\n  access_token_expires_in: 1h\n'

# 准备临时 git 仓库和密钥文件，并让脚本指向它；$1 = "tracked" 时把文件提交进仓库
prepare_secrets_file() {
  local repo
  repo="$(make_git_repo)"
  SECRETS_PATH="$repo/secrets.local.yaml"
  printf '%s' "${2:-$GOOD_YAML}" >"$SECRETS_PATH"
  printf 'secrets.local.yaml\n' >"$repo/.gitignore"
  if [ "${1:-}" = "tracked" ]; then
    git -C "$repo" add -f secrets.local.yaml
    git -C "$repo" commit -q -m "oops"
  fi
  write_env "SECRETS_FILE=$SECRETS_PATH" 'BUDGET_EMAIL=me@example.com'
}

test_tracked_file_is_refused_and_nothing_is_uploaded() {
  stub_happy_environment
  prepare_secrets_file tracked
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc_nonzero "被 git 跟踪时退出"
  assert_out_contains "说明原因" "git"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_missing_deepseek_key_is_named() {
  stub_happy_environment
  prepare_secrets_file untracked $'jwt:\n  access_token_expires_in: 1h\n'
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc_nonzero "缺必填项时退出"
  assert_out_contains "点名缺失项" "deepseek.api_key"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_placeholder_key_counts_as_missing() {
  stub_happy_environment
  prepare_secrets_file untracked $'deepseek:\n  api_key: YOUR_DEEPSEEK_API_KEY\n'
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc_nonzero "占位符等于没填"
  assert_out_contains "点名缺失项" "deepseek.api_key"
}

test_missing_file_explains_what_to_do() {
  stub_happy_environment
  write_env "SECRETS_FILE=$TEST_TMP/nope.yaml"
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc_nonzero "文件不存在时退出"
  assert_out_contains "提示复制示例文件" "secrets.example.yaml"
}

test_first_upload_creates_the_secret_without_putting_it_in_argv() {
  stub_happy_environment
  prepare_secrets_file untracked
  stub secretsmanager_get-secret-value <<'EOF'
echo "An error occurred (ResourceNotFoundException) when calling the GetSecretValue operation: Secrets Manager can't find the specified secret." >&2
exit 254
EOF
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc "创建成功" 0
  assert_call_count "创建一次" 'secretsmanager create-secret' 1
  assert_called "内容从文件读，不在命令行里" '--secret-string file://'
  assert_not_called "密钥值不出现在任何命令参数里" 'sk-real-key-123'
}

test_unchanged_content_creates_no_new_version() {
  stub_happy_environment
  prepare_secrets_file untracked
  stub secretsmanager_get-secret-value <<EOF
printf '%s' "$GOOD_YAML"
EOF
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc "成功" 0
  assert_not_called "内容没变不写入" 'put-secret-value'
  assert_not_called "内容没变不创建" 'create-secret'
  assert_out_contains "说明没有变化" "没有变化"
}

test_changed_content_is_uploaded_once() {
  stub_happy_environment
  prepare_secrets_file untracked
  stub secretsmanager_get-secret-value <<'EOF'
printf 'deepseek:\n  api_key: sk-old-key\n'
EOF
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc "成功" 0
  assert_call_count "写入一次新版本" 'secretsmanager put-secret-value' 1
  assert_not_called "密钥值不出现在命令参数里" 'sk-real-key-123'
}

test_secret_in_deletion_window_is_restored_first() {
  stub_happy_environment
  prepare_secrets_file untracked
  stub secretsmanager_get-secret-value <<'EOF'
echo "An error occurred (InvalidRequestException) when calling the GetSecretValue operation: You can't perform this operation on the secret because it was marked for deletion." >&2
exit 254
EOF
  run "$DEPLOY_DIR/secrets.sh"
  assert_rc "成功" 0
  assert_before "先恢复再写入" 'restore-secret' 'put-secret-value'
}

run_tests
