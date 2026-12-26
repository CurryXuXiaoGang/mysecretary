#!/usr/bin/env bash
# deploy.sh all：首次部署的顺序，以及重复运行时的行为。
# 后端启动时会读数据库，空库会启动失败；建表要用任务定义，它在应用栈里——所以必须是
# "先 0 个任务建出任务定义 → 初始化数据库 → 再启动服务"。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

GOOD_YAML=$'deepseek:\n  api_key: sk-real-key-123\n'

# 基础栈一直就绪；应用栈在它自己的 deploy 之前不存在
prepare_full_environment() {
  stub_happy_environment
  RELEASE_REPO="$(make_git_repo)"
  printf '%s' "$GOOD_YAML" >"$TEST_TMP/secrets.local.yaml"
  write_env "SECRETS_FILE=$TEST_TMP/secrets.local.yaml" 'BUDGET_EMAIL=me@example.com' 'SES_SANDBOX_RECIPIENTS='
  stub secretsmanager_get-secret-value <<EOF
printf '%s' "$GOOD_YAML"
EOF
  stub cloudformation_deploy <<'EOF'
name=""; prev=""
for a in "$@"; do if [ "$prev" = "--stack-name" ]; then name="$a"; fi; prev="$a"; done
touch "$STUB_DIR/deployed_$name"
EOF
  stub_change_sets "Add HostRule"
  stub cloudformation_execute-change-set <<'EOF'
touch "$STUB_DIR/site"
EOF
  RUN_STDIN=$'yes\n'
  stub cloudformation_describe-stacks <<'EOF'
name=""; prev=""
for a in "$@"; do if [ "$prev" = "--stack-name" ]; then name="$a"; fi; prev="$a"; done
if [ "$name" = "mysecretary-app" ] && [ ! -f "$STUB_DIR/deployed_mysecretary-app" ]; then
  echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id $name does not exist" >&2
  exit 254
fi
case "$*" in
  *"--stack-name mysecretary-base "*OutputKey*TargetGroupArn*) echo None ;;
  *StackStatus*) echo CREATE_COMPLETE ;;
  *ParameterKey*DbEngineVersion*) echo 16.4 ;;
  *ParameterKey*ImageTag*) echo abc12345 ;;
  *OutputKey*ClusterName*) echo mysecretary ;;
  *OutputKey*TaskSecurityGroupId*) echo sg-0123 ;;
  *OutputKey*RepositoryUri*) echo 123456789012.dkr.ecr.ap-southeast-1.amazonaws.com/mysecretary-backend ;;
  *OutputKey*TaskDefinitionArn*) echo arn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7 ;;
  *OutputKey*Url*) echo https://mysecretary.curryxu.com ;;
  *OutputKey*) echo value ;;
  *) echo None ;;
esac
EOF
}

run_all() {
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" "$DEPLOY_DIR/deploy.sh" all
}

test_first_deployment_initializes_the_database_before_starting_the_service() {
  prepare_full_environment
  run_all
  assert_rc "首次部署成功" 0
  assert_before "先用 0 个任务建出任务定义" 'DesiredCount=0' 'ecs run-task'
  assert_before "初始化数据库之后才启动服务" 'ecs run-task' 'DesiredCount=1'
  assert_call_count "数据库初始化跑一次" 'ecs run-task' 1
  assert_called "初始化的是 db-init 脚本" 'run-task .*db-init.js'
  assert_before "基础设施先于发布" 'execute-change-set --stack-name mysecretary-site' 'DesiredCount=0'
  assert_call_count "SES 申请只提交一次" 'put-account-details' 1
  assert_not_called "all 不部署运维栈（它依赖应用栈和令牌，是可选的）" 'cloudformation deploy --stack-name mysecretary-ops'
  assert_not_called "all 不上传 GitHub 令牌" 'github-issue-token'
}

test_usage_lists_the_ops_command() {
  stub_happy_environment
  run "$DEPLOY_DIR/deploy.sh"
  assert_out_contains "用法里有 ops 命令" "ops "
  assert_out_contains "说明它不在 all 里" "不包含在 all 里"
}

test_final_summary_shows_url_stack_status_and_ses_status() {
  prepare_full_environment
  run_all
  assert_rc "成功" 0
  assert_out_contains "打印网址" "https://mysecretary.curryxu.com"
  assert_out_contains "打印共用栈状态" "mysecretary-base：CREATE_COMPLETE"
  assert_out_contains "打印应用栈状态" "mysecretary-app：CREATE_COMPLETE"
  assert_out_contains "打印 SES 申请状态" "SES 生产权限"
  assert_out_contains "打印下一步" "下一步"
}

test_rerun_skips_the_zero_task_step() {
  prepare_full_environment
  run_all
  assert_rc "第一次成功" 0
  : >"$STUB_LOG"
  run_all
  assert_rc "第二次成功" 0
  assert_not_called "应用栈已存在就不再先建 0 个任务" 'DesiredCount=0'
  assert_call_count "只发布一次" 'DesiredCount=1' 1
  assert_called "仍然检查数据库（已初始化会自行跳过）" 'ecs run-task'
  assert_not_called "镜像没变不重复推送" '^docker push'
}

test_unknown_command_prints_usage() {
  stub_happy_environment
  run "$DEPLOY_DIR/deploy.sh" frobnicate
  assert_rc_nonzero "未知命令时退出"
  assert_out_contains "打印用法" "用法"
  assert_not_called "没有 AWS 调用" '^aws '
}

run_tests
