#!/usr/bin/env bash
# infra.sh：栈处于各种状态时的处理分支。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

NOT_FOUND='An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id mysecretary-base does not exist'

# 栈在 deploy 之前不存在，deploy 之后就绪
stub_stack_created_by_deploy() {
  stub cloudformation_deploy <<'EOF'
touch "$STUB_DIR/deployed"
echo "Successfully created/updated stack - mysecretary-base"
EOF
  stub cloudformation_describe-stacks <<EOF
if [ ! -f "\$STUB_DIR/deployed" ]; then
  echo "$NOT_FOUND" >&2
  exit 254
fi
case "\$*" in
  *StackStatus*) echo CREATE_COMPLETE ;;
  *OutputKey*Url*) echo https://mysecretary.curryxu.com ;;
  *) echo None ;;
esac
EOF
}

test_first_create_deploys_once_with_expected_parameters() {
  stub_happy_environment
  stub_stack_created_by_deploy
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "首次创建成功" 0
  assert_call_count "只部署一次" 'cloudformation deploy' 1
  assert_called "没变化也算成功" '--no-fail-on-empty-changeset'
  assert_called "带项目标签" '--tags Project=mysecretary'
  assert_called "数据库版本按数字排序取最新的 16.x（16.10 而不是 16.9）" 'DbEngineVersion=16.10'
  assert_called "子网顺序稳定" 'SubnetIds=subnet-a,subnet-b,subnet-c'
  assert_called "托管区 ID 去掉前缀" 'HostedZoneId=Z0TEST'
  assert_called "预算邮箱" 'BudgetEmail=me@example.com'
  assert_not_called "没有删除任何栈" 'delete-stack'
}

test_rolled_back_creation_is_deleted_before_recreating() {
  stub_happy_environment
  stub cloudformation_delete-stack <<'EOF'
touch "$STUB_DIR/deleted"
EOF
  stub cloudformation_deploy <<'EOF'
touch "$STUB_DIR/deployed"
EOF
  stub cloudformation_describe-stacks <<EOF
if [ -f "\$STUB_DIR/deployed" ]; then
  case "\$*" in *StackStatus*) echo CREATE_COMPLETE ;; *) echo None ;; esac
elif [ -f "\$STUB_DIR/deleted" ]; then
  echo "$NOT_FOUND" >&2
  exit 254
else
  case "\$*" in *StackStatus*) echo ROLLBACK_COMPLETE ;; *) echo None ;; esac
fi
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "清理后重建成功" 0
  assert_called "删除了失败的栈" 'cloudformation delete-stack --stack-name mysecretary-base'
  assert_before "先删除再部署" 'cloudformation delete-stack' 'cloudformation deploy'
  assert_called "等待删除完成" 'cloudformation wait stack-delete-complete'
}

test_rollback_failed_creation_disables_db_protection_then_deletes() {
  stub_happy_environment
  stub cloudformation_delete-stack <<'EOF'
touch "$STUB_DIR/deleted"
EOF
  stub cloudformation_deploy <<'EOF'
touch "$STUB_DIR/deployed"
EOF
  stub cloudformation_describe-stacks <<EOF
if [ -f "\$STUB_DIR/deployed" ]; then
  case "\$*" in *StackStatus*) echo CREATE_COMPLETE ;; *) echo None ;; esac
elif [ -f "\$STUB_DIR/deleted" ]; then
  echo "$NOT_FOUND" >&2
  exit 254
else
  case "\$*" in *StackStatus*) echo ROLLBACK_FAILED ;; *) echo None ;; esac
fi
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "清理后重建成功" 0
  assert_before "先关删除保护再删栈" 'modify-db-instance .*--no-deletion-protection' 'cloudformation delete-stack'
  assert_before "删除后才重建" 'cloudformation delete-stack' 'cloudformation deploy'
}

test_in_progress_stack_is_waited_for() {
  stub_happy_environment
  stub cloudformation_describe-stacks <<'EOF'
case "$*" in
  *StackStatus*)
    c=$(($(cat "$STUB_DIR/status_calls" 2>/dev/null || echo 0) + 1))
    echo "$c" >"$STUB_DIR/status_calls"
    if [ "$c" -le 2 ]; then echo UPDATE_IN_PROGRESS; else echo UPDATE_COMPLETE; fi
    ;;
  *ParameterKey*DbEngineVersion*) echo 16.4 ;;
  *OutputKey*Url*) echo https://mysecretary.curryxu.com ;;
  *) echo None ;;
esac
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "等到结束后部署成功" 0
  assert_out_contains "说明在等待" "等待"
  assert_call_count "只部署一次" 'cloudformation deploy' 1
  assert_not_called "没有删除栈" 'delete-stack'
}

test_up_to_date_stack_changes_nothing_and_exits_zero() {
  stub_happy_environment
  stub cloudformation_deploy <<'EOF'
echo "No changes to deploy. Stack mysecretary-base is up to date"
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "没有变化时退出 0" 0
  assert_called "部署命令带 --no-fail-on-empty-changeset" '--no-fail-on-empty-changeset'
  assert_called "沿用现有的数据库版本，不顺手升级" 'DbEngineVersion=16.4'
  assert_not_called "已有栈不再查数据库版本" 'describe-db-engine-versions'
  assert_not_called "已有栈不删除" 'delete-stack'
  assert_not_called "已有栈不清理密钥" 'delete-secret'
}

test_stack_in_unrecoverable_state_is_left_alone() {
  stub_happy_environment
  export STUB_STACK_STATUS=UPDATE_ROLLBACK_FAILED
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "无法自动处理的状态要退出"
  assert_out_contains "说出状态" "UPDATE_ROLLBACK_FAILED"
  assert_not_called "不部署" 'cloudformation deploy'
  assert_not_called "不删除" 'delete-stack'
}

test_missing_hosted_zone_stops_before_deploying() {
  stub_happy_environment
  stub route53_list-hosted-zones-by-name <<'EOF'
echo None
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "找不到托管区时退出"
  assert_out_contains "指出托管区" "托管区"
  assert_not_called "不部署" 'cloudformation deploy'
}

test_missing_budget_email_stops_before_deploying() {
  stub_happy_environment
  write_env 'SES_SANDBOX_RECIPIENTS=a@example.com'
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "缺预算邮箱时退出"
  assert_out_contains "指出缺哪一项" "BUDGET_EMAIL"
  assert_not_called "不部署" 'cloudformation deploy'
}

test_secret_left_in_deletion_window_is_purged_before_first_create() {
  stub_happy_environment
  stub_stack_created_by_deploy
  stub secretsmanager_describe-secret <<'EOF'
case "$*" in
  *mysecretary/db*) echo 1700000000 ;;
  *) echo None ;;
esac
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "首次创建成功" 0
  assert_called "强制删除等待期里的数据库密钥" 'delete-secret --secret-id mysecretary/db --force-delete-without-recovery'
  assert_not_called "没有等待期的密钥不动" 'delete-secret --secret-id mysecretary/app-db'
  assert_before "先清理密钥再部署" 'delete-secret' 'cloudformation deploy'
}

test_other_sites_secrets_in_deletion_window_are_never_purged() {
  local secret
  for secret in curryxu/db blog/db; do
    stub_happy_environment
    stub_stack_created_by_deploy
    stub secretsmanager_describe-secret <<EOF
case "\$*" in *$secret*) echo 1700000000 ;; *) echo None ;; esac
EOF
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "$secret 在等待期时停下"
    assert_out_contains "指出是哪个密钥" "$secret"
    assert_not_called "不删任何密钥" 'delete-secret'
    assert_not_called "不部署" 'cloudformation deploy'
  done
}

test_failed_base_stack_is_not_cleaned_while_other_sites_exist() {
  local status
  for status in ROLLBACK_FAILED ROLLBACK_COMPLETE CREATE_FAILED; do
    stub_happy_environment
    stub cloudformation_describe-stacks <<EOF
case "\$*" in *'Stacks[].StackName'*) echo curryxu-com-base ;; *StackStatus*) echo $status ;; *) echo None ;; esac
EOF
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "$status：别站还在时不清理"
    assert_out_contains "说明原因" "curryxu-com-base"
    assert_not_called "不删栈、不关删除保护" 'delete-stack|modify-db-instance|cloudformation deploy'
  done
}

run_tests
