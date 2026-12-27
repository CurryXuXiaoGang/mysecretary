#!/usr/bin/env bash
# ops.sh：令牌文件先于一切检查；应用栈不在就不改任何东西；首次部署先换好代码再开日志订阅；
# 令牌、栈、代码三样都是"没变就不动"；开关关闭只停订阅，不删东西；令牌不出现在命令行参数里。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

TOKEN_TEXT='github_pat_FAKE_TOKEN_VALUE'

# 一切正常的运维栈环境：基础栈和应用栈就绪；运维栈、令牌密钥、函数代码都有"状态"，由桩模拟 AWS 的变化
stub_ops_environment() {
  stub_happy_environment
  local repo
  repo="$(make_git_repo)"
  TOKEN_PATH="$repo/github-issue-token.local"
  printf '%s\n' "$TOKEN_TEXT" >"$TOKEN_PATH"
  printf 'github-issue-token.local\n' >"$repo/.gitignore"
  TOKEN_REPO="$repo"
  write_env "GITHUB_TOKEN_FILE=$TOKEN_PATH" "$@"

  stub cloudformation_describe-stacks <<'EOF'
case "$*" in
  *mysecretary-ops*StackStatus*)
    if [ -f "$STUB_DIR/ops_deployed" ]; then
      echo CREATE_COMPLETE
    else
      echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id mysecretary-ops does not exist" >&2
      exit 254
    fi
    ;;
  *mysecretary-app*StackStatus*)
    if [ -f "$STUB_DIR/no_app_stack" ]; then
      echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id mysecretary-app does not exist" >&2
      exit 254
    fi
    echo CREATE_COMPLETE
    ;;
  *StackStatus*) echo CREATE_COMPLETE ;;
  *OutputKey*AlertTopicArn*) echo arn:aws:sns:ap-southeast-1:123456789012:mysecretary-alerts ;;
  *) echo None ;;
esac
EOF
  stub cloudformation_deploy <<'EOF'
touch "$STUB_DIR/ops_deployed"
case "$*" in
  *TriageEnabled=true*) touch "$STUB_DIR/filter_on" ;;
  *TriageEnabled=false*) rm -f "$STUB_DIR/filter_on" ;;
esac
echo "Successfully created/updated stack - mysecretary-ops"
EOF
  stub logs_describe-log-groups <<'EOF'
if [ -f "$STUB_DIR/no_log_group" ]; then exit 0; fi
echo /ecs/mysecretary
EOF
  stub logs_describe-subscription-filters <<'EOF'
if [ -f "$STUB_DIR/filter_on" ]; then echo mysecretary-error-triage; else echo None; fi
EOF
  stub secretsmanager_get-secret-value <<'EOF'
if [ -f "$STUB_DIR/secret_value" ]; then
  cat "$STUB_DIR/secret_value"
else
  echo "An error occurred (ResourceNotFoundException) when calling the GetSecretValue operation: Secrets Manager can't find the specified secret." >&2
  exit 254
fi
EOF
  # 模拟 Secrets Manager：创建和更新时把 file:// 里的内容存下来，读取时返回的是"云上存的值"，不是本地文件的当前内容
  stub secretsmanager_create-secret <<'EOF'
for a in "$@"; do case "$a" in file://*) cp "${a#file://}" "$STUB_DIR/secret_value" ;; esac; done
EOF
  stub secretsmanager_put-secret-value <<'EOF'
for a in "$@"; do case "$a" in file://*) cp "${a#file://}" "$STUB_DIR/secret_value" ;; esac; done
EOF
  stub lambda_get-function-configuration <<'EOF'
if [ -f "$STUB_DIR/code_sha" ]; then cat "$STUB_DIR/code_sha"; else echo "PLACEHOLDER/sha="; fi
EOF
  # 模拟 Lambda：收到新代码后，函数的 CodeSha256 就是这个 zip 的 SHA-256（Base64）
  stub lambda_update-function-code <<'EOF'
zip=""
for a in "$@"; do case "$a" in fileb://*) zip="${a#fileb://}" ;; esac; done
openssl dgst -sha256 -binary "$zip" | base64 >"$STUB_DIR/code_sha"
EOF
}

reset_calls() { : >"$STUB_LOG"; }

test_first_deploy_creates_the_token_secret_and_turns_triage_on_only_after_the_code_is_in_place() {
  stub_ops_environment
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "首次部署成功" 0
  assert_call_count "创建一次令牌密钥" 'secretsmanager create-secret --name mysecretary/github-issue-token' 1
  assert_call_count "栈部署两次（先关订阅，换好代码再开）" 'cloudformation deploy --stack-name mysecretary-ops' 2
  assert_before "先用关闭订阅的参数部署" 'TriageEnabled=false' 'lambda update-function-code'
  assert_before "代码换好之后才打开订阅" 'lambda update-function-code' 'TriageEnabled=true'
  assert_call_count "代码只更新一次" 'lambda update-function-code' 1
  assert_called "栈参数里有 Issue 仓库（默认是本仓库）" 'IssueRepo=CurryXuXiaoGang/mysecretary'
  assert_called "栈参数里默认不放行公开仓库" 'AllowPublicIssueRepo=false'
  assert_called "栈参数里有每日上限" 'DailyNewIssueLimit=10'
  assert_called "栈参数里有反馈每日上限" 'DailyFeedbackLimit=30'
  assert_called "告警主题从基础栈读出后传入" 'AlertTopicArn=arn:aws:sns:ap-southeast-1:123456789012:mysecretary-alerts'
  assert_out_contains "最后显示反馈上限" "用户反馈：每天最多新开 30 个 Issue"
  assert_out_contains "最后显示分诊在运行" "错误分诊：运行中"
  assert_not_called "令牌不出现在命令行参数里" "$TOKEN_TEXT"
  assert_called "令牌通过文件传入" '--secret-string file://'
}

test_second_run_changes_nothing() {
  stub_ops_environment
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "首次部署成功" 0
  reset_calls
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "第二次运行成功" 0
  assert_call_count "栈只走一次 deploy（没有变化时是空操作）" 'cloudformation deploy --stack-name mysecretary-ops' 1
  assert_not_called "没有重新创建或更新令牌" 'create-secret|put-secret-value'
  assert_not_called "没有更新代码" 'lambda update-function-code'
  assert_out_contains "说明令牌没变" "没有变化"
  assert_out_contains "说明代码没变" "分诊程序代码没有变化"
}

test_only_changed_code_updates_only_the_code() {
  stub_ops_environment
  run "$DEPLOY_DIR/ops.sh"
  echo "OLD/sha=" >"$STUB_DIR/code_sha"
  reset_calls
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "成功" 0
  assert_call_count "只更新一次代码" 'lambda update-function-code' 1
  assert_call_count "栈只走一次 deploy" 'cloudformation deploy --stack-name mysecretary-ops' 1
  assert_not_called "令牌没动" 'create-secret|put-secret-value'
}

test_changed_token_is_uploaded_again_without_putting_it_in_argv() {
  stub_ops_environment
  run "$DEPLOY_DIR/ops.sh"
  printf 'github_pat_NEW_TOKEN_VALUE\n' >"$TOKEN_PATH"
  reset_calls
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "成功" 0
  assert_call_count "令牌更新一次" 'secretsmanager put-secret-value --secret-id mysecretary/github-issue-token' 1
  assert_not_called "新令牌不出现在命令行参数里" 'github_pat_NEW'
}

test_rerun_after_a_failed_first_run_uploads_the_code_before_turning_the_subscription_on() {
  stub_ops_environment
  # 模拟首次部署在"栈已建好（订阅关闭）、代码还没换"时失败：栈存在，没有订阅，函数还是占位代码
  touch "$STUB_DIR/ops_deployed" "$STUB_DIR/secret_value"
  cp "$TOKEN_PATH" "$STUB_DIR/secret_value"
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "重跑成功" 0
  assert_call_count "代码更新一次" 'lambda update-function-code' 1
  assert_call_count "栈只部署一次" 'cloudformation deploy --stack-name mysecretary-ops' 1
  assert_before "先换代码，再打开订阅" 'lambda update-function-code' 'TriageEnabled=true'
  assert_not_called "没有先用开启订阅的参数部署" 'TriageEnabled=false'
}

test_app_container_cannot_read_the_github_token() {
  # 应用容器的执行角色只列了固定的三个密钥；令牌密钥的名字不能出现在应用栈或秘书的栈里
  assert_eq "应用栈模板里没有令牌密钥" "0" "$(grep -c 'github-issue-token' "$DEPLOY_DIR/cfn/app.yaml" || true)"
  assert_eq "秘书的栈模板里没有令牌密钥" "0" "$(grep -c 'github-issue-token' "$DEPLOY_DIR/cfn/site.yaml" || true)"
  # 令牌也不会跟着个人配置一起上传：secrets.sh 只处理 app-config
  assert_eq "secrets.sh 不碰令牌密钥" "0" "$(grep -c 'github-issue-token\|TOKEN_SECRET_NAME' "$DEPLOY_DIR/secrets.sh" || true)"
  # 只有分诊函数的角色授权读它
  assert_eq "ops.yaml 里只有一处授权读取令牌" "1" "$(grep -c 'secret:${ProjectName}/github-issue-token' "$DEPLOY_DIR/cfn/ops.yaml" || true)"
}

test_missing_app_stack_exits_before_changing_anything() {
  stub_ops_environment
  touch "$STUB_DIR/no_app_stack"
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "应用栈不存在时退出"
  assert_out_contains "说明要先发布应用" "请先发布应用"
  assert_no_mutation "没有改动任何资源"
}

test_missing_log_group_exits_before_changing_anything() {
  stub_ops_environment
  touch "$STUB_DIR/no_log_group"
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "日志组不存在时退出"
  assert_out_contains "点名日志组" "/ecs/mysecretary"
  assert_no_mutation "没有改动任何资源"
}

test_token_file_tracked_by_git_is_refused_without_any_aws_call() {
  stub_ops_environment
  git -C "$TOKEN_REPO" add -f github-issue-token.local
  git -C "$TOKEN_REPO" commit -q -m oops
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "令牌文件被 git 跟踪时退出"
  assert_out_contains "说明原因" "git"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_missing_token_file_names_the_file() {
  stub_ops_environment
  rm -f "$TOKEN_PATH"
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "缺文件时退出"
  assert_out_contains "点名文件" "github-issue-token.local"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_placeholder_token_counts_as_missing() {
  stub_ops_environment
  printf 'YOUR_GITHUB_TOKEN\n' >"$TOKEN_PATH"
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "占位符等于没填"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_switching_triage_off_stops_it_without_deleting_anything() {
  stub_ops_environment 'TRIAGE_ENABLED=false'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "成功" 0
  assert_call_count "栈只部署一次" 'cloudformation deploy --stack-name mysecretary-ops' 1
  assert_called "开关关闭传给栈" 'TriageEnabled=false'
  assert_not_called "没有任何删除" 'delete-'
  assert_out_contains "显示分诊已停止" "错误分诊：已停止"
}

test_switching_triage_back_on_restores_it() {
  stub_ops_environment 'TRIAGE_ENABLED=false'
  run "$DEPLOY_DIR/ops.sh"
  write_env "GITHUB_TOKEN_FILE=$TOKEN_PATH" 'TRIAGE_ENABLED=true'
  reset_calls
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "成功" 0
  assert_called "开关打开传给栈" 'TriageEnabled=true'
  assert_out_contains "显示分诊在运行" "错误分诊：运行中"
}

test_invalid_switch_value_is_rejected_before_any_aws_call() {
  stub_ops_environment 'TRIAGE_ENABLED=maybe'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "非法开关值时退出"
  assert_out_contains "说明合法取值" "true 或 false"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_public_repo_switch_is_passed_to_the_stack_when_set() {
  stub_ops_environment 'ALLOW_PUBLIC_ISSUE_REPO=true'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "成功" 0
  assert_called "放行开关传给栈" 'AllowPublicIssueRepo=true'
  assert_not_called "没有传 false" 'AllowPublicIssueRepo=false'
}

test_invalid_public_repo_switch_is_rejected_before_any_aws_call() {
  stub_ops_environment 'ALLOW_PUBLIC_ISSUE_REPO=yes'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "非法放行值时退出"
  assert_out_contains "点名这个开关" "ALLOW_PUBLIC_ISSUE_REPO"
  assert_out_contains "说明合法取值" "true 或 false"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

test_feedback_limit_zero_is_accepted_and_means_pause() {
  stub_ops_environment 'FEEDBACK_DAILY_LIMIT=0'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "0 是合法值" 0
  assert_called "上限 0 传给栈" 'DailyFeedbackLimit=0'
  assert_out_contains "摘要里说明已暂停" "已暂停开 Issue"
}

test_invalid_feedback_limit_is_rejected_before_any_aws_call() {
  stub_ops_environment 'FEEDBACK_DAILY_LIMIT=-1'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "非法上限时退出"
  assert_out_contains "点名这个变量" "FEEDBACK_DAILY_LIMIT"
  assert_out_contains "说明 0 的含义" "0 表示暂停"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

run_tests
