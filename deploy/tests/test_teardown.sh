#!/usr/bin/env bash
# teardown.sh：确认不对就什么都不删；确认后只删秘书自己的东西，不碰共用栈和数据库。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

stub_teardown_environment() {
  stub_happy_environment
  stub_stack_files
  stub_route53_files
  write_stack mysecretary-base UPDATE_COMPLETE base HttpsListenerArn
  local name
  for name in ops app site; do write_stack "mysecretary-$name" UPDATE_COMPLETE "$name"; done
  stub cloudformation_delete-stack <<'EOF'
name=""; prev=""
for a in "$@"; do if [ "$prev" = "--stack-name" ]; then name="$a"; fi; prev="$a"; done
mv "$STUB_DIR/stacks/$name.json" "$STUB_DIR/deleted-$name.json"
EOF
  write_record 'alb.example.com.'
}

run_teardown() { # 输入
  RUN_STDIN="$1"
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
}

test_wrong_or_empty_confirmation_deletes_nothing() {
  local input
  for input in $'not-the-name\n' "" $'mysecretary-extra\n'; do
    stub_teardown_environment
    : >"$STUB_LOG"
    run_teardown "$input"
    assert_rc_nonzero "确认不对时退出"
    assert_no_mutation "确认不对时"
    assert_out_contains "说明没有删除" "没有删除"
  done
}

test_confirmed_teardown_removes_everything_of_the_secretary_and_nothing_shared() {
  stub_teardown_environment
  run_teardown $'mysecretary\n'
  assert_rc "确认后成功" 0
  assert_before "先删运维栈再删应用栈" 'delete-stack --stack-name mysecretary-ops' 'delete-stack --stack-name mysecretary-app'
  assert_before "应用栈删完才能删秘书的栈（服务还在用目标组）" 'delete-stack --stack-name mysecretary-app' 'delete-stack --stack-name mysecretary-site'
  assert_called "删解析记录，内容和线上一致" 'change-resource-record-sets --hosted-zone-id Z0TEST .*DELETE.*"Name": "mysecretary.curryxu.com.".*alb.example.com.'
  assert_not_called "不删共用栈" 'delete-stack --stack-name mysecretary-base'
  assert_not_called "不碰数据库和日志桶" '^aws (rds|s3|s3api) '
  assert_call_count "只按名字删应用配置和 GitHub 令牌两个密钥" 'delete-secret .*--force-delete-without-recovery' 2
  assert_not_called "不删数据库密钥" 'delete-secret --secret-id [a-z]+/(db|app-db) '
  assert_called "删除沙盒收件人身份" 'delete-email-identity --email-identity a@example.com'
}

test_teardown_needs_no_other_site_to_be_gone() {
  stub_teardown_environment
  write_stack curryxu-com-base UPDATE_COMPLETE other
  write_stack curryxu-blog-app UPDATE_COMPLETE other
  run_teardown $'mysecretary\n'
  assert_rc "别的站在也能拆秘书" 0
}

test_unfinished_migration_blocks_teardown() {
  stub_teardown_environment
  write_stack mysecretary-base UPDATE_COMPLETE base TargetGroupArn
  run_teardown $'mysecretary\n'
  assert_rc_nonzero "共用栈里还有秘书的资源时拒绝"
  assert_no_mutation "切换没做完时"
}

test_protected_site_stack_blocks_teardown_before_anything_is_deleted() {
  stub_teardown_environment
  printf '{"Stacks":[{"StackStatus":"UPDATE_COMPLETE","EnableTerminationProtection":true,"Outputs":[]}]}\n' \
    >"$STUB_DIR/stacks/mysecretary-site.json"
  run_teardown $'mysecretary\n'
  assert_rc_nonzero "开着终止保护时退出"
  assert_out_contains "说明怎么关" "--no-enable-termination-protection"
  assert_no_mutation "开着终止保护时"
}

test_missing_stacks_and_record_are_skipped() {
  stub_teardown_environment
  mkdir "$STUB_DIR/gone" && mv "$STUB_DIR"/stacks/mysecretary-{ops,app,site}.json "$STUB_DIR/gone/"
  printf '{"ResourceRecordSets":[]}\n' >"$STUB_DIR/records.json"
  run_teardown $'mysecretary\n'
  assert_rc "什么都没有时也成功" 0
  assert_not_called "没有可删的栈和记录" 'delete-stack|change-resource-record-sets'
  assert_out_contains "说明跳过" "栈 mysecretary-ops 不存在，跳过"
}

run_tests
