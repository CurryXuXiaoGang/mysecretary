#!/usr/bin/env bash
# 前置检查：Docker 没开、CLI 是 v1、凭证无效、区域不对，都要在改动任何资源之前以非 0 退出。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

test_docker_not_running() {
  stub_happy_environment
  export STUB_DOCKER_INFO_RC=1
  run "$DEPLOY_DIR/deploy.sh" all
  assert_rc_nonzero "Docker 没启动时退出"
  assert_out_contains "提示启动 Docker" "Docker"
  assert_no_mutation "Docker 没启动时"
}

test_old_aws_cli() {
  stub_happy_environment
  export STUB_AWS_VERSION="aws-cli/1.27.0 Python/3.9.0 Darwin/25.4.0 botocore/1.29.0"
  run "$DEPLOY_DIR/deploy.sh" all
  assert_rc_nonzero "CLI 是 v1 时退出"
  assert_out_contains "提示安装 v2" "AWS CLI v2"
  assert_not_called "CLI 太旧时不调用任何服务" '^aws [a-z0-9]+ '
}

test_invalid_credentials() {
  stub_happy_environment
  stub sts_get-caller-identity <<'EOF'
echo "An error occurred (ExpiredToken) when calling the GetCallerIdentity operation" >&2
exit 255
EOF
  run "$DEPLOY_DIR/deploy.sh" all
  assert_rc_nonzero "凭证无效时退出"
  assert_out_contains "提示凭证问题" "凭证"
  assert_no_mutation "凭证无效时"
}

test_wrong_region() {
  stub_happy_environment
  write_env 'AWS_REGION=us-east-1' 'BUDGET_EMAIL=me@example.com'
  run "$DEPLOY_DIR/deploy.sh" all
  assert_rc_nonzero "区域不对时退出"
  assert_out_contains "提示区域" "ap-southeast-1"
  assert_no_mutation "区域不对时"
}

test_unexpected_account() {
  stub_happy_environment
  write_env 'EXPECTED_ACCOUNT_ID=999999999999' 'BUDGET_EMAIL=me@example.com'
  run "$DEPLOY_DIR/status.sh"
  assert_rc_nonzero "账号不是期望的账号时退出"
  assert_out_contains "指出期望的账号" "999999999999"
}

test_preflight_passes_when_everything_is_fine() {
  stub_happy_environment
  run "$DEPLOY_DIR/status.sh"
  assert_rc "一切正常时 status 成功" 0
  assert_out_contains "健康检查结果来自桩" "GET /health：200"
  assert_out_contains "打印项目状态" "mysecretary-base"
  assert_no_mutation "status 是只读的"
}

run_tests
