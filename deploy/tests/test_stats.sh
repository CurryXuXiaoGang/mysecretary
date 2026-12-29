#!/usr/bin/env bash
# 使用统计报表：参数校验、送出去的 SQL、单人路径的命令。SQL 的结果在 backend/src/analytics/stats-report.spec.ts 里用真的库核对。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

STATS="$DEPLOY_DIR/stats.sh"

sent_sql() {
  sed -n 's/.*"SQL_BASE64","value":"\([^"]*\)".*/\1/p' "$STUB_LOG" | head -n 1 | base64 --decode
}

# 用法：assert_rejected 描述 参数...  —— 退出非 0，而且一条 aws 命令都没跑
assert_rejected() {
  local what="$1"
  shift
  : >"$STUB_LOG"
  run "$STATS" "$@"
  assert_rc_nonzero "$what"
  assert_eq "$what：没有碰 AWS" "" "$(cat "$STUB_LOG")"
}

test_reports_send_their_sql_with_the_given_range() {
  local report
  for report in active retention events hours; do
    stub_happy_environment
    : >"$STUB_LOG"
    run "$STATS" "$report" 2026-12-01 2026-12-28
    assert_rc "$report 成功" 0
    assert_called "$report 走 run-sql" 'run-task .*run-sql.js'
    assert_out_contains "$report 打印结果" "[task] ok"
    OUT="$(sent_sql)"
    assert_out_contains "$report 带开始日期" "date '2026-12-01'"
    assert_out_contains "$report 带结束日期" "date '2026-12-28'"
    assert_out_not_contains "$report 没有漏换的占位" "@"
  done
}

test_range_can_be_left_out() {
  stub_happy_environment
  run "$STATS" active
  assert_rc "不写日期也能跑" 0
  OUT="$(sent_sql)"
  assert_out_contains "结束是今天（北京时间）" "(now() AT TIME ZONE 'Asia/Shanghai')::date"
  assert_out_not_contains "没有漏换的占位" "@"

  : >"$STUB_LOG"
  run "$STATS" active 2026-12-01
  assert_rc "只写开始日期" 0
  OUT="$(sent_sql)"
  assert_out_contains "用给的开始日期" "date '2026-12-01'"
}

test_funnel_takes_steps_from_the_event_list() {
  stub_happy_environment
  run "$STATS" funnel app_open,message_sent,order_created 2026-12-01 2026-12-28
  assert_rc "漏斗成功" 0
  OUT="$(sent_sql)"
  assert_out_contains "步骤按顺序编号" "(1,'app_open'),(2,'message_sent'),(3,'order_created')"
  assert_out_contains "带日期" "date '2026-12-01'"

  : >"$STUB_LOG"
  run "$STATS" funnel plugin_builder_step,task_completion_toggled,plugin_record_added,account_first_seen,permission_result,feedback_submitted,plugin_uninstalled,account_connection
  assert_rc "8 个最长的步骤也放得下" 0
}

test_funnel_rejects_anything_not_in_the_event_list() {
  stub_happy_environment
  assert_rejected "没有步骤" funnel
  assert_rejected "只有日期" funnel 2026-12-01 2026-12-28
  assert_rejected "只有一步" funnel app_open
  assert_rejected "清单外的事件" funnel app_open,no_such_event
  assert_out_contains "点名是哪个" "no_such_event"
  assert_rejected "字段名不是事件" funnel app_open,source
  assert_rejected "正则写法不算" funnel 'app_open,message_.*'
  assert_rejected "带引号" funnel "app_open,message_sent'),(3,'x"
  assert_rejected "带分号" funnel 'app_open,message_sent;drop table users'
  assert_rejected "带空格" funnel 'app_open, message_sent'
  assert_rejected "带换行" funnel $'app_open,message_sent\n'
  assert_rejected "同一个事件写两次" funnel app_open,message_sent,app_open
  assert_rejected "空的一步" funnel app_open,,message_sent
  assert_rejected "结尾多逗号" funnel app_open,message_sent,
  assert_rejected "超过 8 步" funnel app_open,app_background,screen_view,app_error,message_sent,reply_finished,tool_used,task_created,task_changed
}

test_event_names_come_from_the_manifest() {
  OUT="$(. "$DEPLOY_DIR/lib/common.sh" && . "$DEPLOY_DIR/lib/stats.sh" && stats_event_names | sort)"
  assert_eq "认出来的事件名和清单一致" \
    "$(python3 -I -c 'import json,sys; print("\n".join(sorted(json.load(open(sys.argv[1]))["events"])))' "$DEPLOY_DIR/../backend/src/analytics/events.json")" \
    "$OUT"
}

test_bad_dates_are_rejected_before_any_aws_call() {
  stub_happy_environment
  local bad
  for bad in 2026-13-01 2026-00-10 2026-02-30 2025-02-29 2026-04-31 2026-12-00 2026-1-1 20261201 12/01/2026 today \
    "2026-12-01'" "2026-12-01; drop table users" $'2026-12-01\n' "'||(select 1)||'" " 2026-12-01" ""; do
    assert_rejected "开始日期「${bad}」" active "$bad" 2026-12-28
    assert_rejected "结束日期「${bad}」" active 2026-01-01 "$bad"
    assert_rejected "路径的日期「${bad}」" path 7 "$bad"
  done
  assert_rejected "开始晚于结束" active 2026-12-28 2026-12-01
  assert_rejected "多出来的参数" active 2026-12-01 2026-12-28 x
  run "$STATS" active 2028-02-29 2028-02-29
  assert_rc "闰年 2 月 29 日可以" 0
}

test_unknown_report_shows_usage() {
  stub_happy_environment
  assert_rejected "没有参数"
  assert_out_contains "给出用法" "用法"
  assert_rejected "不认识的报表" users
  assert_rejected "想用路径跳出去" ../../etc/passwd
}

test_path_passes_only_the_account_id_and_dates() {
  stub_happy_environment
  run "$STATS" path 7 2026-12-01 2026-12-28
  assert_rc "成功" 0
  assert_called "在容器里跑 usage-path.js，参数是编号和日期" \
    '"command":\["node","/app/deploy/admin/usage-path.js","7","2026-12-01","2026-12-28"\],"environment":\[\]'
  assert_not_called "不去读密钥" 'secretsmanager'
  assert_out_contains "打印结果" "[task] ok"

  : >"$STUB_LOG"
  run "$STATS" path 7
  assert_rc "可以不写日期" 0
  assert_called "只传编号" '"/app/deploy/admin/usage-path.js","7"\]'
}

test_path_rejects_bad_account_ids() {
  stub_happy_environment
  local bad
  for bad in "" 0 07 ７ 7² -1 1.5 1e3 abc "7 or 1=1" '7"]' "7'" $'7\n' 12345678901234567890 2026-12-01; do
    assert_rejected "账号编号「${bad}」" path "$bad"
  done
  assert_rejected "没给编号" path
}

test_failure_of_the_task_is_the_exit_code() {
  stub_happy_environment
  export STUB_TASK_EXIT=3
  run "$STATS" active
  assert_rc "SQL 报表失败原样传出" 3
  run "$STATS" path 7
  assert_rc "单人路径失败原样传出" 3
}

run_tests
