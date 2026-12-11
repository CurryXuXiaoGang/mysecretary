#!/usr/bin/env bash
# status.sh：运维栈和错误分诊的状态。栈不存在要明确写"未部署"而不是报错；订阅在不在决定"运行中"还是"未运行"。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

stub_status_environment() {
  stub_happy_environment
  stub cloudformation_describe-stacks <<'EOF'
case "$*" in
  *mysecretary-ops*StackStatus*)
    if [ -f "$STUB_DIR/no_ops" ]; then
      echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id mysecretary-ops does not exist" >&2
      exit 254
    fi
    echo CREATE_COMPLETE
    ;;
  *StackStatus*) echo CREATE_COMPLETE ;;
  *ParameterKey*ImageTag*) echo abc12345 ;;
  *) echo None ;;
esac
EOF
  stub logs_describe-subscription-filters <<'EOF'
if [ -f "$STUB_DIR/filter_on" ]; then echo mysecretary-error-triage; else echo None; fi
EOF
}

test_triage_running_when_the_stack_and_the_subscription_exist() {
  stub_status_environment
  touch "$STUB_DIR/filter_on"
  run "$DEPLOY_DIR/status.sh"
  assert_rc "成功" 0
  assert_out_contains "显示运维栈状态" "运维栈 mysecretary-ops：CREATE_COMPLETE"
  assert_out_contains "显示分诊在运行" "错误分诊：运行中"
  assert_no_mutation "状态命令是只读的"
}

test_triage_not_running_when_the_subscription_is_missing() {
  stub_status_environment
  run "$DEPLOY_DIR/status.sh"
  assert_rc "成功" 0
  assert_out_contains "显示运维栈状态" "运维栈 mysecretary-ops：CREATE_COMPLETE"
  assert_out_contains "显示分诊未运行" "错误分诊：未运行"
  assert_out_not_contains "不能显示成运行中" "错误分诊：运行中"
}

test_missing_ops_stack_is_reported_as_not_deployed_and_does_not_fail() {
  stub_status_environment
  touch "$STUB_DIR/no_ops"
  run "$DEPLOY_DIR/status.sh"
  assert_rc "栈不存在时仍然成功" 0
  assert_out_contains "写明未部署" "运维栈 mysecretary-ops：未部署"
  assert_out_not_contains "不能显示分诊在运行" "错误分诊：运行中"
  assert_not_called "没有去查订阅" 'describe-subscription-filters'
}

run_tests
