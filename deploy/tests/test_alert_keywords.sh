#!/usr/bin/env bash
# 告警是靠日志关键字触发的：模板里的过滤条件写错一个字，后端打了日志也不会有邮件。
# 这里检查：每个告警关键字既出现在 cfn/app.yaml 的 FilterPattern 里，也出现在后端的非测试源码里。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

BACKEND_SRC="$(cd "$DEPLOY_DIR/.." && pwd)/backend/src"

test_every_alert_keyword_is_in_the_template_and_in_the_backend() {
  local keyword filter_lines
  filter_lines="$(grep 'FilterPattern' "$DEPLOY_DIR/cfn/app.yaml")"
  for keyword in ALIPAY_OUTBOUND_DOWN ALIPAY_REFUND_FAILED ALIPAY_REFUND_STUCK; do
    case "$filter_lines" in
      *"\"$keyword\""*) assert_eq "$keyword 在告警过滤条件里" "yes" "yes" ;;
      *) assert_eq "$keyword 在告警过滤条件里" "yes" "no" ;;
    esac
    if grep -rq --include='*.ts' --exclude='*.spec.ts' "$keyword" "$BACKEND_SRC"; then
      assert_eq "$keyword 在后端源码里" "yes" "yes"
    else
      assert_eq "$keyword 在后端源码里" "yes" "no"
    fi
  done
}

test_quota_alarm_keyword_is_in_the_ops_template_and_in_the_triage_code() {
  local keyword="TRIAGE_QUOTA_EXCEEDED" filter_lines
  filter_lines="$(grep 'FilterPattern' "$DEPLOY_DIR/cfn/ops.yaml")"
  case "$filter_lines" in
    *"\"$keyword\""*) assert_eq "$keyword 在 ops.yaml 的告警过滤条件里" "yes" "yes" ;;
    *) assert_eq "$keyword 在 ops.yaml 的告警过滤条件里" "yes" "no" ;;
  esac
  if grep -q "$keyword" "$DEPLOY_DIR/lambda/error-triage/triage.mjs"; then
    assert_eq "$keyword 在分诊程序里" "yes" "yes"
  else
    assert_eq "$keyword 在分诊程序里" "yes" "no"
  fi
}

test_refund_alarm_notifies_the_shared_alert_topic() {
  local block
  block="$(sed -n '/RefundProblemAlarm:/,/^  [A-Za-z]*:$/p' "$DEPLOY_DIR/cfn/app.yaml")"
  case "$block" in
    *"AlertTopicArn"*) assert_eq "退款告警通知共用的告警主题" "yes" "yes" ;;
    *) assert_eq "退款告警通知共用的告警主题" "yes" "no" ;;
  esac
}

run_tests
