#!/usr/bin/env bash
# restart.sh：强制重启不换镜像；靠部署编号识别"被回滚"。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

# 主部署编号：update-service 之前是 dep-old，之后是 dep-new（回滚的场景下仍是 dep-old）
stub_services() { # $1 = 重启后的编号
  stub ecs_describe-services <<EOF2
case "\$*" in
  *"PRIMARY"*"].id"*)
    if grep -q 'ecs update-service' "\$STUB_LOG"; then echo "$1"; else echo dep-old; fi ;;
  *"deployments[].[status"*) printf 'PRIMARY\tCOMPLETED\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7\n' ;;
  *taskDefinition*) echo arn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7 ;;
  *runningCount*) printf '1\t1\n' ;;
esac
EOF2
}

test_restart_forces_a_new_deployment_and_waits_for_it() {
  stub_happy_environment
  stub_services dep-new
  run "$DEPLOY_DIR/restart.sh"
  assert_rc "重启成功" 0
  assert_call_count "强制新部署一次" 'ecs update-service .*--force-new-deployment' 1
  assert_called "指向正确的集群和服务" 'update-service --cluster mysecretary --service mysecretary-backend'
  assert_before "先下达重启再等稳定" 'ecs update-service' 'ecs wait services-stable'
  assert_not_called "不构建镜像" '^docker'
  assert_not_called "不动 CloudFormation" 'cloudformation deploy'
}

test_restart_that_was_rolled_back_is_a_failure() {
  stub_happy_environment
  stub_services dep-old
  run "$DEPLOY_DIR/restart.sh"
  assert_rc_nonzero "被回滚时退出"
  assert_out_contains "说明已回滚、旧任务一直在服务" "回滚"
}

test_restart_requires_a_ready_app_stack() {
  stub_happy_environment
  export STUB_STACK_STATUS=ROLLBACK_COMPLETE
  run "$DEPLOY_DIR/restart.sh"
  assert_rc_nonzero "应用栈没就绪时退出"
  assert_out_contains "提示先发布" "release.sh"
  assert_not_called "不重启" 'update-service'
}

test_deploy_sh_routes_restart() {
  stub_happy_environment
  stub_services dep-new
  run "$DEPLOY_DIR/deploy.sh" restart
  assert_rc "成功" 0
  assert_called "确实走了重启" 'update-service .*--force-new-deployment'
}

run_tests
