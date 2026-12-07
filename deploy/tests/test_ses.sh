#!/usr/bin/env bash
# ses-access.sh：生产权限申请只提交一次；沙盒收件人按需创建。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

test_not_requested_submits_exactly_once_with_the_right_details() {
  stub_happy_environment
  stub sesv2_get-account <<'EOF'
if [ "$STUB_CALL_N" -le 1 ]; then printf 'False\tNone\n'; else printf 'False\tPENDING\n'; fi
EOF
  run "$DEPLOY_DIR/ses-access.sh"
  assert_rc "提交成功" 0
  assert_call_count "只提交一次" 'sesv2 put-account-details' 1
  assert_called "事务类邮件" '--mail-type TRANSACTIONAL'
  assert_called "网站是 GitHub 主页" '--website-url https://github.com/CurryXuXiaoGang'
  assert_called "申请生产权限" '--production-access-enabled'
  assert_called "联系语言英文" '--contact-language EN'
  assert_called "用途描述说明只发验证码" 'one-time verification code'
  assert_out_contains "打印当前状态" "审核中"
}

test_pending_request_is_not_resubmitted() {
  stub_happy_environment
  stub sesv2_get-account <<'EOF'
printf 'False\tPENDING\n'
EOF
  run "$DEPLOY_DIR/ses-access.sh"
  assert_rc "待审时成功退出" 0
  assert_not_called "待审时不重复提交" 'put-account-details'
  assert_out_contains "说明在审核中" "审核中"
}

test_denied_request_is_not_resubmitted() {
  stub_happy_environment
  stub sesv2_get-account <<'EOF'
printf 'False\tDENIED\n'
EOF
  run "$DEPLOY_DIR/ses-access.sh"
  assert_rc "被拒绝时成功退出" 0
  assert_not_called "被拒绝时不重复提交" 'put-account-details'
  assert_out_contains "说明被拒绝" "拒绝"
}

test_enabled_account_is_left_alone() {
  stub_happy_environment
  stub sesv2_get-account <<'EOF'
printf 'True\tGRANTED\n'
EOF
  run "$DEPLOY_DIR/ses-access.sh"
  assert_rc "已开通时成功退出" 0
  assert_not_called "已开通时不提交" 'put-account-details'
  assert_not_called "已开通时不再创建沙盒收件人" 'create-email-identity'
  assert_out_contains "说明已开通" "已开通"
}

test_sandbox_recipients_are_created_only_when_missing() {
  stub_happy_environment
  write_env 'BUDGET_EMAIL=me@example.com' 'SES_SANDBOX_RECIPIENTS=exists@example.com,new@example.com'
  stub sesv2_get-email-identity <<'EOF'
case "$*" in
  *exists@example.com*) echo "{}" ;;
  *new@example.com*) echo "NotFoundException" >&2; exit 254 ;;
  *) echo "NotFoundException" >&2; exit 254 ;;
esac
EOF
  run "$DEPLOY_DIR/ses-access.sh"
  assert_rc "成功" 0
  assert_call_count "只为不存在的创建一次" 'create-email-identity' 1
  assert_called "为新邮箱创建" 'create-email-identity --email-identity new@example.com'
  assert_not_called "已存在的跳过" 'create-email-identity --email-identity exists@example.com'
  assert_out_contains "提醒去点确认链接" "确认链接"
}

run_tests
