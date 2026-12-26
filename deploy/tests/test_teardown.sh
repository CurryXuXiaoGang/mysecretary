#!/usr/bin/env bash
# teardown.sh：确认不对就什么都不删；确认后先留快照、再删栈，不碰域名和托管区。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

# 栈在 delete-stack 之前存在、之后消失
stub_deletable_stacks() {
  stub cloudformation_delete-stack <<'EOF'
name=""; prev=""
for a in "$@"; do if [ "$prev" = "--stack-name" ]; then name="$a"; fi; prev="$a"; done
touch "$STUB_DIR/deleted_$name"
EOF
  stub cloudformation_describe-stacks <<'EOF'
case "$*" in *'Stacks[].StackName'*) printf 'mysecretary-base\tmysecretary-app\n'; exit 0 ;; esac
name=""; prev=""
for a in "$@"; do if [ "$prev" = "--stack-name" ]; then name="$a"; fi; prev="$a"; done
if [ -f "$STUB_DIR/deleted_$name" ]; then
  echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id $name does not exist" >&2
  exit 254
fi
case "$*" in *StackStatus*) echo CREATE_COMPLETE ;; *) echo None ;; esac
EOF
}

test_wrong_confirmation_deletes_nothing() {
  stub_happy_environment
  stub_deletable_stacks
  RUN_STDIN=$'not-the-name\n'
  run "$DEPLOY_DIR/teardown.sh"
  assert_rc_nonzero "确认不对时退出"
  assert_no_mutation "确认不对时"
  assert_not_called "没有任何删除命令" 'delete-'
  assert_not_called "没有关闭删除保护" 'modify-db-instance'
  assert_not_called "没有创建快照" 'create-db-snapshot'
  assert_out_contains "说明没有删除" "没有删除"
}

test_empty_confirmation_deletes_nothing() {
  stub_happy_environment
  stub_deletable_stacks
  RUN_STDIN=""
  run "$DEPLOY_DIR/teardown.sh"
  assert_rc_nonzero "没有输入时退出"
  assert_no_mutation "没有输入时"
}

test_project_name_prefix_is_not_enough() {
  stub_happy_environment
  stub_deletable_stacks
  RUN_STDIN=$'mysecretary-extra\n'
  run "$DEPLOY_DIR/teardown.sh"
  assert_rc_nonzero "项目名必须完全一致"
  assert_no_mutation "项目名不完全一致时"
}

test_confirmed_teardown_snapshots_first_and_leaves_the_domain_alone() {
  stub_happy_environment
  stub_deletable_stacks
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc "确认后成功" 0
  assert_call_count "留一份最终快照" 'rds create-db-snapshot' 1
  assert_called "快照名带项目名和 final" 'db-snapshot-identifier mysecretary-final-'
  assert_before "先快照再删基础栈" 'create-db-snapshot' 'delete-stack --stack-name mysecretary-base'
  assert_before "先关删除保护再删基础栈" 'modify-db-instance .*--no-deletion-protection' 'delete-stack --stack-name mysecretary-base'
  assert_before "先删应用栈再删基础栈" 'delete-stack --stack-name mysecretary-app' 'delete-stack --stack-name mysecretary-base'
  assert_call_count "秘书自己的四个密钥彻底删除（含 GitHub 令牌）" 'delete-secret .*--force-delete-without-recovery' 4
  assert_not_called "不按名字删登录服务和博客的密钥" 'delete-secret --secret-id (curryxu|blog)/db'
  assert_called "令牌密钥被删除" 'delete-secret --secret-id mysecretary/github-issue-token --force-delete-without-recovery'
  assert_called "删除沙盒收件人身份" 'delete-email-identity --email-identity a@example.com'
  assert_called "清空负载均衡访问日志桶" 's3 rm s3://mysecretary-alb-logs-123456789012-ap-southeast-1 --recursive'
  assert_before "先清空日志桶再删基础栈（有文件的桶删不掉）" 's3 rm s3://mysecretary-alb-logs' 'delete-stack --stack-name mysecretary-base'
  assert_not_called "不碰托管区和域名" 'route53'
  assert_not_called "不碰域名注册" 'route53domains'
}

test_ops_stack_is_deleted_before_the_app_and_base_stacks() {
  stub_happy_environment
  stub_deletable_stacks
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc "确认后成功" 0
  assert_call_count "运维栈被删除一次" 'delete-stack --stack-name mysecretary-ops' 1
  assert_before "先删运维栈再删应用栈" 'delete-stack --stack-name mysecretary-ops' 'delete-stack --stack-name mysecretary-app'
  assert_before "先删运维栈再删基础栈（它用了基础栈的告警主题）" 'delete-stack --stack-name mysecretary-ops' 'delete-stack --stack-name mysecretary-base'
  assert_not_called "不碰收件箱仓库里的 Issue" '^(gh|curl) '
}

test_missing_ops_stack_is_skipped_without_error() {
  stub_happy_environment
  stub_deletable_stacks
  touch "$STUB_DIR/deleted_mysecretary-ops"
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc "运维栈不存在时销毁照常完成" 0
  assert_not_called "没有尝试删除不存在的运维栈" 'delete-stack --stack-name mysecretary-ops'
  assert_out_contains "说明跳过" "栈 mysecretary-ops 不存在，跳过"
  assert_called "应用栈和基础栈照常删除" 'delete-stack --stack-name mysecretary-base'
}

test_missing_log_bucket_is_not_an_error() {
  stub_happy_environment
  stub_deletable_stacks
  stub s3api_head-bucket <<'EOF'
echo "An error occurred (404) when calling the HeadBucket operation: Not Found" >&2
exit 254
EOF
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc "桶不存在时也成功" 0
  assert_not_called "没有桶就不清空" 's3 rm'
  assert_called "照常删基础栈" 'delete-stack --stack-name mysecretary-base'
}

test_teardown_is_safe_to_rerun_when_nothing_is_left() {
  stub_happy_environment
  stub cloudformation_describe-stacks <<'EOF'
case "$*" in *'Stacks[].StackName'*) exit 0 ;; esac
echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id x does not exist" >&2
exit 254
EOF
  stub rds_describe-db-instances <<'EOF'
echo "DBInstanceNotFound" >&2
exit 254
EOF
  stub secretsmanager_describe-secret <<'EOF'
echo "ResourceNotFoundException" >&2
exit 254
EOF
  stub sesv2_get-email-identity <<'EOF'
echo "NotFoundException" >&2
exit 254
EOF
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc "什么都没有时也成功" 0
  assert_not_called "没有可删的东西" 'delete-stack|delete-secret|create-db-snapshot|delete-email-identity'
}

# 账号里还有别站的栈时，确认都不问，什么都不动
assert_refused_for_sibling() { # 栈名
  stub_happy_environment
  stub cloudformation_describe-stacks <<EOF
case "\$*" in *'Stacks[].StackName'*) printf 'mysecretary-base\\t$1\\n' ;; *StackStatus*) echo CREATE_COMPLETE ;; *) echo None ;; esac
EOF
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc_nonzero "$1 还在时拒绝"
  assert_out_contains "列出那个栈" "$1"
  assert_no_mutation "$1 还在时"
  assert_not_called "不清日志桶" 's3 rm'
}

test_login_service_stack_blocks_teardown() {
  assert_refused_for_sibling curryxu-com-base
}

test_blog_stack_blocks_teardown() {
  assert_refused_for_sibling curryxu-blog-app
}

test_unlistable_stacks_block_teardown() {
  stub_happy_environment
  stub cloudformation_describe-stacks <<'EOF'
echo "AccessDenied" >&2
exit 254
EOF
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc_nonzero "查不到栈列表时拒绝"
  assert_out_contains "说明原因" "无法确认"
  assert_no_mutation "查不到栈列表时"
}

run_tests
