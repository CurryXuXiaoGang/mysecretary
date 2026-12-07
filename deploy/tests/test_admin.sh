#!/usr/bin/env bash
# 一次性任务和管理工具：db-init、list-users、run-sql。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

test_db_init_runs_the_init_script_in_a_one_off_task() {
  stub_happy_environment
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc "成功" 0
  assert_called "跑的是初始化脚本" 'run-task .*db-init.js'
  assert_called "用已发布的任务定义" 'run-task .*--task-definition mysecretary-backend'
  assert_called "用任务安全组和默认 VPC 的子网" 'subnets=\[subnet-a,subnet-b,subnet-c\],securityGroups=\[sg-0123\],assignPublicIp=ENABLED'
  assert_called "等任务结束" 'ecs wait tasks-stopped'
  assert_out_contains "把容器日志打印到本机" "[task] ok"
}

test_the_exit_code_of_the_task_is_the_exit_code_of_the_script() {
  stub_happy_environment
  export STUB_TASK_EXIT=3
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc "容器退出码原样传出" 3
}

test_db_init_needs_a_published_task_definition() {
  stub_happy_environment
  stub ecs_describe-task-definition <<'EOF'
echo "Unable to describe task definition." >&2
exit 254
EOF
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc_nonzero "没有任务定义时退出"
  assert_out_contains "提示先发布" "release.sh"
  assert_not_called "不启动任务" 'run-task'
}

test_task_that_cannot_start_reports_the_reason() {
  stub_happy_environment
  stub ecs_run-task <<'EOF'
printf 'None\tCapacity is unavailable at this time\n'
EOF
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc_nonzero "任务没启动时退出"
  assert_out_contains "带上原因" "Capacity is unavailable"
}

test_missing_logs_do_not_hide_the_result() {
  stub_happy_environment
  stub logs_get-log-events <<'EOF'
:
EOF
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc "任务本身成功时仍然成功" 0
  assert_out_contains "提示没取到日志" "没有取到任务日志"
}

test_list_users_runs_the_listing_script() {
  stub_happy_environment
  run "$DEPLOY_DIR/admin-list-users.sh"
  assert_rc "成功" 0
  assert_called "跑的是用户列表脚本" 'run-task .*list-users.js'
}

test_run_sql_sends_the_file_content_and_prints_the_output() {
  stub_happy_environment
  printf 'select 1;\n' >"$TEST_TMP/query.sql"
  run "$DEPLOY_DIR/admin-run-sql.sh" "$TEST_TMP/query.sql"
  assert_rc "成功" 0
  assert_called "跑的是 SQL 脚本" 'run-task .*run-sql.js'
  assert_called "SQL 以 base64 传入" 'SQL_BASE64.*c2VsZWN0IDE7Cg=='
  assert_out_contains "输出打印到本机" "[task] ok"
}

test_run_sql_failure_is_reported_with_the_task_exit_code() {
  stub_happy_environment
  export STUB_TASK_EXIT=1
  printf 'select * from nope;\n' >"$TEST_TMP/bad.sql"
  run "$DEPLOY_DIR/admin-run-sql.sh" "$TEST_TMP/bad.sql"
  assert_rc "SQL 出错时退出码为 1" 1
}

test_oversized_sql_is_rejected_before_any_aws_call() {
  stub_happy_environment
  head -c 6000 /dev/zero | tr '\0' 'x' >"$TEST_TMP/big.sql"
  run "$DEPLOY_DIR/admin-run-sql.sh" "$TEST_TMP/big.sql"
  assert_rc_nonzero "SQL 太大时退出"
  assert_out_contains "说明太大" "太大"
  assert_not_called "没有启动任务" 'run-task'
}

test_run_sql_requires_an_existing_file() {
  stub_happy_environment
  run "$DEPLOY_DIR/admin-run-sql.sh" "$TEST_TMP/missing.sql"
  assert_rc_nonzero "文件不存在时退出"
  assert_not_called "没有启动任务" 'run-task'
}

run_tests
