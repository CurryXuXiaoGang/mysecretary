#!/usr/bin/env bash
# db-split.sh：不认识的步骤、没确认、镜像没发布时什么都不改；确认后用单独的任务定义跑指定步骤。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

test_unknown_step_does_nothing() {
  stub_happy_environment
  run "$DEPLOY_DIR/db-split.sh" step3
  assert_rc_nonzero "不认识的步骤"
  assert_no_mutation "不认识的步骤"
}

test_without_confirmation_nothing_runs() {
  stub_happy_environment
  RUN_STDIN=$'yes\n'
  run "$DEPLOY_DIR/db-split.sh" step2
  assert_rc_nonzero "没确认就退出"
  assert_no_mutation "没确认时"
}

test_missing_image_stops_before_any_change() {
  stub_happy_environment
  stub ecr_describe-images <<'X'
exit 254
X
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/db-split.sh" step1
  assert_rc_nonzero "镜像没发布时退出"
  assert_no_mutation "镜像没发布时"
}

test_confirmed_step_runs_on_the_admin_task_definition() {
  stub_happy_environment
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/db-split.sh" step1
  assert_rc "确认后成功" 0
  assert_called "部署管理任务定义" 'cloudformation deploy --stack-name mysecretary-db-admin'
  assert_called "用管理任务定义跑" 'ecs run-task .*--task-definition mysecretary-db-admin '
  assert_called "传入步骤名" '"command":\["step1"\]'
  assert_called "读管理任务自己的日志" 'logs get-log-events --log-group-name /ecs/mysecretary-db-admin'
}

run_tests
