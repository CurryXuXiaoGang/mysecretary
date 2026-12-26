#!/usr/bin/env bash
# 秘书自己的值先读 mysecretary-site、读不到再读基础栈。
# 假 aws 只按命令行匹配，--query 写错了测不出来，所以这里用真的 jmespath 对样例 JSON 执行脚本发出的查询。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

OWN_KEYS="RepositoryUri TargetGroupArn TaskSecurityGroupId AppDbSecretArn"
SHARED_KEYS="ClusterName DbEndpoint AlertTopicArn DbSecretArn CurryxuDbSecretArn BlogDbSecretArn"

# 写一个样例栈：write_stack 栈名 状态 值前缀 输出名...
write_stack() {
  local name="$1" status="$2" prefix="$3" key outputs=""
  shift 3
  for key in "$@"; do
    outputs="${outputs}${outputs:+,}{\"OutputKey\":\"${key}\",\"OutputValue\":\"${prefix}-${key}\"}"
  done
  mkdir -p "$STUB_DIR/stacks"
  printf '{"Stacks":[{"StackName":"%s","StackStatus":"%s","Parameters":[{"ParameterKey":"ImageTag","ParameterValue":"abc12345"}],"Outputs":[%s]}]}\n' \
    "$name" "$status" "$outputs" >"$STUB_DIR/stacks/$name.json"
}

stub_real_queries() {
  python3 -c 'import jmespath' 2>/dev/null || fail "这组测试需要 python 的 jmespath：pip3 install jmespath"
  stub_happy_environment
  touch "$STUB_DIR/site" # 让本测试自己决定 mysecretary-site 在不在
  stub cloudformation_describe-stacks <<EOF
name=""; query=""; prev=""
for a in "\$@"; do
  case "\$prev" in --stack-name) name="\$a" ;; --query) query="\$a" ;; esac
  prev="\$a"
done
file="\$STUB_DIR/stacks/\$name.json"
if [ ! -f "\$file" ]; then
  echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id \$name does not exist" >&2
  exit 254
fi
python3 -I "$TESTS_DIR/jmes.py" "\$query" "\$file"
EOF
  # shellcheck disable=SC2086
  write_stack mysecretary-base UPDATE_COMPLETE base $OWN_KEYS $SHARED_KEYS
  write_stack mysecretary-app UPDATE_COMPLETE app TaskDefinitionArn
  stub ecs_describe-services <<'EOF'
case "$*" in
  *deployments*) printf 'PRIMARY\tCOMPLETED\tapp-TaskDefinitionArn\n' ;;
  *runningCount*) printf '1\t1\n' ;;
esac
EOF
  RELEASE_REPO="$(make_git_repo)"
}

run_release() { run env DEPLOY_REPO_ROOT="$RELEASE_REPO" "$DEPLOY_DIR/release.sh"; }

# 发布传给应用栈的值：assert_deployed 自己的值来自哪里
assert_deployed() {
  local key
  assert_rc "发布成功" 0
  for key in $OWN_KEYS; do
    assert_called "$key 来自 $1" "cloudformation deploy .* ${key}=$1-${key}( |\$)"
  done
  for key in ClusterName DbEndpoint AlertTopicArn; do
    assert_called "共用值 $key 来自基础栈" "cloudformation deploy .* ${key}=base-${key}( |\$)"
  done
}

test_release_reads_base_while_the_site_stack_does_not_exist() {
  stub_real_queries
  run_release
  assert_deployed base
}

test_release_reads_base_while_the_new_site_stack_has_no_outputs_yet() {
  stub_real_queries
  write_stack mysecretary-site CREATE_COMPLETE site
  run_release
  assert_deployed base
}

test_release_reads_base_while_the_site_stack_is_not_ready() {
  stub_real_queries
  # shellcheck disable=SC2086
  write_stack mysecretary-site ROLLBACK_COMPLETE site $OWN_KEYS
  run_release
  assert_deployed base
}

test_release_reads_its_own_values_from_the_site_stack() {
  stub_real_queries
  # shellcheck disable=SC2086
  write_stack mysecretary-site IMPORT_COMPLETE site $OWN_KEYS
  run_release
  assert_deployed site
}

test_release_still_works_after_base_drops_the_own_values() {
  stub_real_queries
  # shellcheck disable=SC2086
  write_stack mysecretary-site UPDATE_COMPLETE site $OWN_KEYS
  # shellcheck disable=SC2086
  write_stack mysecretary-base UPDATE_COMPLETE base $SHARED_KEYS
  run_release
  assert_deployed site
}

test_value_missing_in_both_stacks_stops_before_building() {
  stub_real_queries
  # shellcheck disable=SC2086
  write_stack mysecretary-base UPDATE_COMPLETE base $SHARED_KEYS
  run_release
  assert_rc_nonzero "两处都没有时退出"
  assert_out_contains "指出缺哪个值" "RepositoryUri"
  assert_not_called "不构建不部署" '^docker (build|push|login)|cloudformation deploy'
}

test_denied_site_stack_query_is_not_treated_as_missing() {
  stub_real_queries
  # shellcheck disable=SC2016
  { printf 'case "$*" in *mysecretary-site*) echo "AccessDenied" >&2; exit 254 ;; esac\n'
    cat "$STUB_DIR/responses/cloudformation_describe-stacks.sh"; } >"$STUB_DIR/denied.sh"
  cp "$STUB_DIR/denied.sh" "$STUB_DIR/responses/cloudformation_describe-stacks.sh"
  run_release
  assert_rc_nonzero "没权限读新栈时退出"
  assert_out_contains "说明原因" "AccessDenied"
  assert_not_called "不部署" 'cloudformation deploy'
}

test_oneoff_task_uses_the_site_security_group_and_the_shared_cluster() {
  stub_real_queries
  write_stack mysecretary-site UPDATE_COMPLETE site TaskSecurityGroupId
  run "$DEPLOY_DIR/db-init.sh"
  assert_rc "成功" 0
  assert_called "安全组来自新栈" 'ecs run-task .*securityGroups=\[site-TaskSecurityGroupId\]'
  assert_called "集群来自基础栈" 'ecs run-task --cluster base-ClusterName '
}

test_db_split_passes_every_value_to_the_admin_stack() {
  stub_real_queries
  write_stack mysecretary-site UPDATE_COMPLETE site RepositoryUri AppDbSecretArn
  RUN_STDIN=$'mysecretary\n'
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" "$DEPLOY_DIR/db-split.sh" step1
  RUN_STDIN=""
  assert_rc "成功" 0
  local pair
  for pair in ImageUri=site-RepositoryUri: AppDbSecretArn=site-AppDbSecretArn DbEndpoint=base-DbEndpoint \
    DbSecretArn=base-DbSecretArn CurryxuDbSecretArn=base-CurryxuDbSecretArn BlogDbSecretArn=base-BlogDbSecretArn; do
    assert_called "传入 $pair" "cloudformation deploy --stack-name mysecretary-db-admin .* ${pair}"
  done
}

test_infra_refuses_once_the_site_stack_exists() {
  local status
  for status in CREATE_COMPLETE REVIEW_IN_PROGRESS ROLLBACK_COMPLETE; do
    stub_real_queries
    write_stack mysecretary-site "$status" site
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "$status：拒绝"
    assert_out_contains "说明原因" "mysecretary-site 已经存在"
    assert_no_mutation "$status"
  done
}

test_status_shows_the_site_stack() {
  stub_real_queries
  run "$DEPLOY_DIR/status.sh"
  assert_out_contains "新栈不存在" "mysecretary-site：未部署"
  write_stack mysecretary-site CREATE_COMPLETE site
  run "$DEPLOY_DIR/status.sh"
  assert_out_contains "新栈状态" "mysecretary-site：CREATE_COMPLETE"
  assert_out_contains "镜像标签查询正确" "当前镜像标签：abc12345"
}

# 模板不再引用别的栈的导出；没有默认值的参数，部署它的脚本都传了
test_templates_take_values_as_parameters_and_scripts_pass_them() {
  local pair template script param
  for pair in app:release.sh ops:ops.sh db-admin:db-split.sh; do
    template="$DEPLOY_DIR/cfn/${pair%%:*}.yaml"
    script="$DEPLOY_DIR/${pair#*:}"
    assert_eq "${pair%%:*}.yaml 没有 ImportValue" 0 "$(grep -c 'ImportValue' "$template" || true)"
    for param in $(awk '/^Parameters:/ {on = 1; next} on && /^[A-Za-z]/ {on = 0}
      on && /^  [A-Za-z0-9]+:$/ {if (name != "" && !has_default) print name; name = substr($1, 1, length($1) - 1); has_default = 0}
      on && /^    Default:/ {has_default = 1}
      END {if (name != "" && !has_default) print name}' "$template"); do
      grep -q "\"${param}=" "$script" || fail "${pair#*:} 没有给 ${pair%%:*}.yaml 传参数 ${param}"
    done
  done
}

test_ci_role_can_read_the_site_stack() {
  grep -q 'stack/mysecretary-site/\*' "$DEPLOY_DIR/ci/github-deploy-policy.template.json" ||
    fail "CI 角色模板没有读 mysecretary-site 的权限"
}

run_tests
